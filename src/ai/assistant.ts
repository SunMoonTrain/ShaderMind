import type { ShaderDiagnostic } from "../glsl";
import { describeView, type ModelView } from "../model/orbit";
import type { FilterMode, WrapMode } from "../renderer";
import type { EditorSettings } from "../settings";
import { AiPanel, type RequestView } from "../ui/ai-panel";
import { retryModelFor } from "../settings";
import { Cancelled, createMessage, errorText, type ContentBlockParam, type Message, type Usage } from "./api";
import { describeChange, diffLines, sameCode } from "./diff";
import { rebaseChanges, type AppliedEdit, type Change } from "./patch";
import { atSeconds, describeStats, firstVisibleFrame } from "./precheck";
import {
  CHECK_STEP_TOOLS,
  TOOLS,
  buildMessages,
  compileFailureFeedback,
  firstStepTools,
  fixStepTools,
  formatCompileErrors,
  modeFor,
  precheckFeedback,
  selfCheckContent,
  systemFor,
  trimHistory,
  withHistoryBreakpoint,
  type FrameAttachment,
  type Turn,
} from "./prompt";
import { interpret, type Outcome, type ToolName } from "./reply";
import { referenceDataUrl, type ReferenceImage } from "./reference";
import { translateToUnity } from "./translate";
import { UNITY_TARGET_LABELS, type UnityTarget } from "./unity";

/** 助手需要从 ShaderMind 拿到 / 交还的东西。 */
export interface AssistantHost {
  getSource(): string;
  /** 整段替换编辑器内容（单独一步撤销） */
  replaceSource(code: string): void;
  /** 按修改块改编辑器内容，位置相对于当前内容（单独一步撤销） */
  applyChanges(changes: Change[]): void;
  /**
   * 立即编译编辑器里的代码（预览和问题面板照常更新），返回诊断；编译失败时预览停在上一次成功的画面。
   * 显卡上下文丢了时编译不了，返回空数组（见 gpuLost）
   */
  compile(): ShaderDiagnostic[];
  /**
   * 按设置的宽度和质量截一帧（JPEG data URL + 缩小后的像素）：fixedTime 为空时是当前画面，
   * 给了就按这个时间画（截帧自检用）。还没有能画的着色器、显卡上下文丢了时返回 null。
   * view：画的是 3D 模型时用的模型和视角，画平面时是 null
   */
  captureFrame(fixedTime?: number): Shot | null;
  /** 预览的显卡上下文丢了（显卡重置）：编译检查和截帧都做不了，等它恢复 */
  gpuLost(): boolean;
  /** 预览画布的像素尺寸 */
  canvasSize(): { width: number; height: number };
  settings(): EditorSettings;
  /** 在助手面板里换了模型或思考强度：写回设置（设置面板跟着变） */
  updateSettings(change: Partial<EditorSettings>): void;
  /** 助手面板占编辑区高度的比例，拖动面板上沿后写回配置 */
  panelRatio(): number;
  setPanelRatio(ratio: number): void;
  /** 「附上当前画面」勾没勾，改了写回配置 */
  attachFrame(): boolean;
  setAttachFrame(on: boolean): void;
  /** 一键翻译选的是贴物体还是全屏，改了写回配置 */
  translateTarget(): UnityTarget;
  setTranslateTarget(target: UnityTarget): void;
  /** 编辑器里的代码对应的文件；还没保存时为空 */
  shaderPath(): string | null;
  /** 各纹理槽的设置；空槽为 null */
  channels(): ({ wrap: WrapMode; filter: FilterMode } | null)[];
  /** 弹出保存对话框，把翻译结果写进去；返回保存到的路径，取消时为 null */
  saveUnityShader(defaultPath: string, contents: string): Promise<string | null>;
  /** 弹出选图片的对话框，返回选中图片的 data URL 和文件名；取消时为空数组 */
  pickReferenceImages(): Promise<{ dataUrl: string; name: string }[]>;
}

interface Shot {
  dataUrl: string;
  width: number;
  height: number;
  time: number;
  pixels: Uint8ClampedArray;
  view: ModelView | null;
}

/** 发给模型的一帧 */
const attachmentOf = (shot: Shot): FrameAttachment => ({
  data: shot.dataUrl.slice(shot.dataUrl.indexOf(",") + 1),
  width: shot.width,
  height: shot.height,
  time: shot.time,
  model: shot.view && describeView(shot.view),
});

type Done = Extract<Outcome, { kind: "done" }> & { message: Message };

/** 一次成功应用的改动；撤销时要求编辑器还停在 after，重新应用时要求还停在 before */
interface Version {
  before: string;
  after: string;
  /** 用户这次的原话，撤销和重新应用时记进对话历史 */
  request: string;
}

/** 「用大模型再试」要重做的那一次修改 */
interface Attempt {
  /** 重做的起点：那次修改之前的代码，发给模型的是它 */
  base: string;
  /** 那次修改的结果：编辑器此刻的内容。新结果回来之前一直留着，失败了也不动 */
  result: string;
  /** 起点的编译报错和当时附的画面：编辑器里已经不是起点，现在编译、截图都拿不到 */
  errors: string[];
  frame?: FrameAttachment;
  /** 把那一条显示成已撤销，或者恢复 */
  markUndone(undone: boolean): void;
}

/** 撤销和重新应用记成新的一轮，不改历史里的旧内容：对话只追加，前面的缓存才读得到 */
const actionTurn = (action: string): Turn => ({ request: `（${action}）`, summary: "好的，以编辑器里现在的代码为准。" });
const undoTurn = (request: string) => actionTurn(`我撤销了「${request}」这次修改，代码回到了改之前`);

const errorsOf = (diagnostics: ShaderDiagnostic[]) => diagnostics.filter((d) => d.severity === "error");

/** 显卡重置了：编译和截帧都做不了，改动照样应用，只是不检查（等回复的时候恢复了就照常检查） */
const GPU_LOST_NOTE = "显卡重置了，这次截不到画面；回复回来时还没恢复的话，改完也没法编译检查，改动照样应用";
const GPU_LOST_FINISH = {
  message: "显卡重置了，这次没法检查：改完的代码没编译，也没截帧自检。等预览恢复以后看看能不能编译、画面对不对",
  note: "（显卡重置了，改完没有编译检查和截帧自检）",
};

/** 流程中途停下的原因（给用户看的一句话） */
class Stop extends Error {}

/**
 * 一次用户请求的完整流程：组装上下文 → 调模型（修改块对不上就回传原因让它重给）→
 * 比对编辑器版本 → 应用 → 编译，编译不过就把报错回传让模型修，最多 aiFixAttempts 次 →
 * 截帧自检：本地预检不通过就打回重改，通过了让模型对照要求看一眼，不符合再改一轮。
 * 所有调用加起来不超过 aiMaxCalls 次。
 */
export class Assistant {
  private readonly panel: AiPanel;
  private history: Turn[] = [];
  private busy = false;
  /** 正在等回复：回来的结果要应用到当前标签的代码上 */
  get waiting(): boolean {
    return this.busy;
  }
  private destroyed = false;
  /** 进行中的请求：点「停止」时 abort */
  private abort: AbortController | null = null;

  constructor(private readonly host: AssistantHost, parent: HTMLElement) {
    this.panel = new AiPanel({
      parent,
      height: host.panelRatio(),
      attach: host.attachFrame(),
      target: host.translateTarget(),
      onResize: (ratio) => host.setPanelRatio(ratio),
      onAttachChange: (on) => host.setAttachFrame(on),
      onTargetChange: (target) => host.setTranslateTarget(target),
      onModelChange: (aiModel) => host.updateSettings({ aiModel }),
      onEffortChange: (aiEffort) => host.updateSettings({ aiEffort }),
      onSend: (text, attach, references) => void this.send(text, attach, references),
      pickReferences: () => host.pickReferenceImages(),
      onTranslate: (target) => void this.translate(target),
      onClear: () => (this.history = []),
      onStop: () => this.stop(),
    });
    this.applySettings(host.settings());
  }

  applySettings(settings: EditorSettings): void {
    this.panel.setModel(settings.aiModel, settings.aiEffort, retryModelFor(settings));
  }

  focus(): void {
    this.panel.focus();
  }

  /** 停掉进行中的请求：正在等的回复不要了，后面的修复、自检也不做；已经应用的改动留在编辑器里 */
  stop(): void {
    this.abort?.abort();
  }

  /** 拖放的落点（CSS 像素）在助手面板上：拖进来的图片当参考图 */
  containsPoint(x: number, y: number): boolean {
    return this.panel.containsPoint(x, y);
  }

  addReferenceImages(images: { dataUrl: string; name: string }[]): void {
    void this.panel.addReferences(images.map((image) => ({ source: image.dataUrl, name: image.name })));
  }

  destroy(): void {
    this.destroyed = true;
    this.panel.destroy();
  }

  private remember(turn: Turn): void {
    this.history.push(turn);
  }

  /** 一键撤销：编辑器还停在这一版时回到改之前；返回 null 表示成功，否则是不能撤销的原因 */
  private undo(version: Version): string | null {
    if (this.host.getSource() !== version.after) {
      return "这次修改之后代码又改过了，不能一键撤销（可以用 Ctrl+Z 逐步撤销）";
    }
    this.host.replaceSource(version.before);
    this.remember(undoTurn(version.request));
    return null;
  }

  /** 撤销之后重新应用：编辑器还停在撤销后的样子时回到这一版 */
  private redo(version: Version): string | null {
    if (this.host.getSource() !== version.before) {
      return "撤销之后代码又改过了，不能重新应用（可以用 Ctrl+Y 逐步重做）";
    }
    this.host.replaceSource(version.after);
    this.remember(actionTurn(`我重新应用了「${version.request}」这次修改`));
    return null;
  }

  /**
   * 「用大模型再试」一次改过代码的请求。编辑器还停在这次的结果：模型从改之前的代码重做，结果回来之前不动编辑器。
   * 已经撤销了：和普通请求一样从现在的代码开始。之后又改过代码就不发，免得在改过的代码上再改一遍。
   * 返回 null 表示发出去了，否则是不能再试的原因。
   */
  private retryAttempt(request: string, attach: boolean, references: ReferenceImage[], attempt: Attempt): string | null {
    const current = this.host.getSource();
    if (current === attempt.result) void this.send(request, attach, references, true, attempt);
    else if (current === attempt.base) void this.send(request, attach, references, true);
    else return "这次修改之后代码又改过了，不能用大模型重做（可以直接发一句新的要求）";
    return null;
  }

  /**
   * 一键翻译（第 6 级）：把编辑器里的代码翻译成 Unity URP 的 .shader 文件，可以复制或保存；流程见 translate.ts。
   * upgrade：用户点了「用大模型再试」，这次用升级模型。
   */
  async translate(target: UnityTarget, upgrade = false): Promise<void> {
    if (this.busy || this.destroyed) return;
    const source = this.host.getSource();
    const view = this.panel.begin(`翻译成 Unity 着色器（${UNITY_TARGET_LABELS[target]}）`);
    const abort = (this.abort = new AbortController());
    await translateToUnity(
      {
        source,
        target,
        shaderPath: this.host.shaderPath(),
        canvas: this.host.canvasSize(),
        channels: () => this.host.channels(),
        settings: this.host.settings(),
        upgrade,
        gpuLost: () => this.host.gpuLost(),
        compileErrors: () => formatCompileErrors(this.host.compile(), source),
        stopped: () => (this.destroyed ? "AI 助手已关闭，后面的请求没有发" : null),
        onBusy: (busy) => {
          this.busy = busy;
          this.panel.setBusy(busy);
        },
        save: (defaultPath, contents) => this.host.saveUnityShader(defaultPath, contents),
        retry: () => void this.translate(target, true),
        signal: abort.signal,
      },
      view,
    );
  }

  /**
   * attach：用户勾了「附上当前画面」。references：用户附的参考图（想要的效果），再试时原样再发。
   * upgrade：用户点了「用大模型再试」，这次请求的修改、修复、自检都用升级模型。
   * from：再试的是一次改过代码的请求。模型从那次修改之前的代码重做，编辑器等结果回来才替换：
   * 等待期间、失败时、模型没改时，那次的结果都原样留着。
   */
  async send(request: string, attach = false, references: ReferenceImage[] = [], upgrade = false, from?: Attempt): Promise<void> {
    if (this.busy || this.destroyed) return;
    const settings = this.host.settings();
    const model = upgrade ? retryModelFor(settings) : settings.aiModel;
    const abort = (this.abort = new AbortController());
    const view = this.panel.begin(request);
    if (upgrade) view.note(from ? `用 ${model} 再试：从上一次改之前的代码重做` : `用 ${model} 再试`);
    const retry = () =>
      void this.send(request, attach, references, true, from && this.host.getSource() === from.result ? from : undefined);
    references.forEach((ref, i) =>
      view.attachment(referenceDataUrl(ref), `参考图${references.length > 1 ? ` ${i + 1}` : ""}：${ref.name ? `${ref.name}，` : ""}${ref.width}×${ref.height}`),
    );

    // 发给模型的代码：第一次的修改块对照它定位
    const snapshot = from ? from.base : this.host.getSource();
    // 编辑器为空开始的还是已有代码开始的：决定每一步接受哪些工具（请求里的工具永远是 TOOLS）
    const mode = modeFor(snapshot);
    // 先编译再截图：能编译时截到的就是这份代码的画面，不能编译时是上一次成功的画面（消息里会说明）
    const errors = from ? from.errors : snapshot.trim() ? formatCompileErrors(this.host.compile(), snapshot) : [];
    let frame = from?.frame;
    // 显卡重置了：照样发（比如让模型把卡住显卡的循环改轻），只是编译、截帧都做不了
    const gpuLost = this.host.gpuLost();
    if (gpuLost) view.note(GPU_LOST_NOTE, "warn");
    if (attach && !from && !gpuLost) {
      const shot = this.host.captureFrame();
      if (shot) {
        frame = attachmentOf(shot);
      } else {
        view.note("预览还没有能画的着色器，这次没附画面", "warn");
      }
    }
    if (frame) view.attachment(`data:image/jpeg;base64,${frame.data}`, `附上的画面：第 ${frame.time.toFixed(2)} 秒，${frame.width}×${frame.height}${frame.model ? `，${frame.model}` : ""}`);
    this.history = trimHistory(this.history, settings.aiHistoryTurns);
    const messages = buildMessages({
      request,
      source: snapshot,
      canvas: this.host.canvasSize(),
      // 再试时模型看到的是改之前的代码，要让它知道上一次的结果被撤了；编辑器真的换了才记进历史（见 finish）
      history: from ? [...this.history, undoTurn(request)] : this.history,
      errors,
      frame,
      references,
    });

    const usages: Usage[] = [];
    /** 上一次普通调用（不是自检）发了多少条消息：对话断点按那时的位置打 */
    let markedUpTo = 0;
    /** frozenMark：断点留在上一次普通调用的位置，只读不写（见 withHistoryBreakpoint） */
    const call = async (status: string, frozenMark: boolean): Promise<Message> => {
      // 关掉开关之后不再发任何请求（中途关掉时，正在等的那次回复回来后不会再往下走）
      if (this.destroyed) throw new Stop("AI 助手已关闭，后面的请求没有发");
      if (abort.signal.aborted) throw new Cancelled();
      // 修改、重给、修复、自检都算在一次请求的调用总数里
      if (usages.length >= settings.aiMaxCalls) {
        throw new Stop(`这次请求已经调用了 ${usages.length} 次模型，到了「单次请求调用总上限」，停下了`);
      }
      view.status(`${status}（第 ${usages.length + 1}/${settings.aiMaxCalls} 次调用）`);
      if (!frozenMark) markedUpTo = messages.length;
      const message = await createMessage({
        model,
        max_tokens: settings.aiMaxTokens,
        system: systemFor(settings.aiPromptCache),
        tools: TOOLS,
        // 这一代模型不支持强制 tool_choice，靠提示词要求调用；一次只调一个工具
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: settings.aiPromptCache ? withHistoryBreakpoint(messages, markedUpTo) : messages,
      }, settings.aiEffort, abort.signal, settings.aiTaskBudget);
      usages.push(message.usage);
      view.usage(usages, settings.aiMaxCalls);
      return message;
    };

    /** 一步：调模型，修改块对不上就回传原因让它重给；返回能应用的结果，不行就 Stop */
    const step = async (base: string, allowed: readonly ToolName[], status: string): Promise<Done> => {
      const frozenMark = allowed === CHECK_STEP_TOOLS;
      let message = await call(status, frozenMark);
      let outcome = interpret(message, base, allowed);
      for (let retry = 1; outcome.kind === "retry" && retry <= settings.aiPatchRetries; retry++) {
        view.note(`${outcome.reason}，已把原因回传给模型重给（${retry}/${settings.aiPatchRetries}）`, "warn");
        // 原样接上模型的回复（含思考块），再回传原因：对话只追加，不改前面的内容。作废的回复（被截断、格式不合要求）工具调用不完整，不接进去
        if (!outcome.discard) messages.push({ role: "assistant", content: message.content as ContentBlockParam[] });
        messages.push(outcome.reply);
        message = await call(`正在让模型重给（${retry}/${settings.aiPatchRetries}）…`, frozenMark);
        outcome = interpret(message, base, allowed);
      }
      if (outcome.kind === "retry") throw new Stop(`${outcome.reason}，这一步没有改代码`);
      if (outcome.kind === "fail") throw new Stop(outcome.reason);
      return { ...outcome, message };
    };

    /** 模型认为现在的代码：它的修改块对照这个定位 */
    let expected = snapshot;
    /** 编辑器此刻应该是的内容；和它不一样说明用户在等待期间改过，不能再往上改。只有再试的第一步和 expected 不同 */
    let shown = from ? from.result : snapshot;
    /** 第一步应用之前编辑器里的代码：一般就是 snapshot；等待期间用户改了代码、模型的修改块套到改过的代码上时是改过之后的。撤销回到它，差异相对它算 */
    let base = snapshot;
    /** 模型最近一次看到的完整代码：发请求时的代码、它自己整段写的、报错或预检打回时发给它的。自检时只发这之后改了什么 */
    let seen = snapshot;
    /** 第一步应用成功后才有值：之后再出问题，编辑器里已经是改过的代码 */
    let first: Done | null = null;
    const apply = (done: Done) => {
      if (this.destroyed) throw new Stop("AI 助手已关闭，后面的结果没有应用");
      if (this.host.getSource() !== shown) {
        throw new Stop(
          first
            ? "等待修复结果期间你改了代码，后面的修复没有应用；之前的改动还在编辑器里"
            : "等待回复期间编辑器里的代码改过了，这次的结果没有应用，请重新发送",
        );
      }
      if (done.code !== shown) {
        // 再试的第一步：修改块是对照改之前的代码算的，编辑器里还是上一次的结果，只能整段替换（Ctrl+Z 一步回到上一次的结果）
        if (done.changes && shown === expected) this.host.applyChanges(done.changes);
        else this.host.replaceSource(done.code);
      }
      // 以编辑器里实际的内容为准（比如模型给的 \r\n 会被编辑器统一成 \n），下一步的比对才不会误判
      expected = shown = this.host.getSource();
      if (!done.changes) seen = expected;
    };

    this.busy = true;
    this.panel.setBusy(true);
    const explains: AppliedEdit[] = [];
    let fixes = 0;
    /** 截帧自检的结论，记进对话历史 */
    let checkNote = "";
    /**
     * 收尾。failed 为空表示编译通过；否则 message 是给用户看的原因，
     * note 是记进对话历史的一句（下一次请求时模型能知道这次没做完）。
     */
    const finish = (failed?: { message: string; note: string }) => {
      if (!first) return view.fail(failed?.message ?? "没有改代码", retry);
      const note = failed ? failed.note : `${fixes ? `（编译报错自动修了 ${fixes} 次）` : ""}${checkNote}`;
      // 历史里不存图片，只记一句当时附过画面，后面说「刚才那张图」时模型知道指的是什么
      const attached = [references.length ? `${references.length} 张参考图` : "", frame ? "当时的画面" : ""].filter(Boolean).join("和");
      const turn: Turn = { request: attached ? `${request}（附了${attached}）` : request, summary: `${first.summary}${note}` };
      if (from) this.remember(undoTurn(request));
      this.remember(turn);
      // 再试的结果换掉了上一次的：那一条显示成已撤销，这一条的撤销回到上一次的结果
      const superseded = from && expected !== from.result ? from : undefined;
      superseded?.markUndone(true);
      if (expected === base) {
        return failed ? view.fail(failed.message, retry) : view.done(`${first.summary}（代码没有变化）`, retry);
      }
      const version: Version = { before: superseded ? superseded.result : base, after: expected, request };
      view.applied({
        summary: first.summary,
        explains,
        // 差异和说明都是模型相对它看到的代码做的，再试时也是相对改之前的代码，不是相对上一次的结果
        diff: diffLines(base, expected),
        failed: failed?.message,
        notice:
          from && !superseded
            ? { text: "结果和上一次一样，编辑器里的代码没有变", warn: false }
            : describeChange(base, expected, mode === "edit" && !first.changes),
        retry: (markUndone) => this.retryAttempt(request, attach, references, { base, result: expected, errors, frame, markUndone }),
        undo: () => {
          const problem = this.undo(version);
          if (!problem) superseded?.markUndone(false);
          return problem;
        },
        redo: () => {
          const problem = this.redo(version);
          if (!problem) superseded?.markUndone(true);
          return problem;
        },
      });
    };

    try {
      let firstDone = await step(snapshot, firstStepTools(mode), `正在请求 ${model}…`);
      // 再试时模型没有改（它认为改之前的代码就满足要求）：不退回去，上一次的结果留着
      if (from && firstDone.code === snapshot) {
        return view.done(`${firstDone.summary}（模型没有改，编辑器里还是上一次的结果）`, retry);
      }
      const current = this.host.getSource();
      if (!this.destroyed && current !== shown) {
        // 等待期间编辑器里的代码改过了（自己改了，或者换了标签页）。回复可能花了几万 token，不能直接扔掉：
        // 修改块改的地方用户没动过，就套到现在的代码上照常往下走；套不上（整段重写、改到了同一处、再试）就把结果留在日志里让用户决定
        const rebased = from || !firstDone.changes ? null : rebaseChanges(snapshot, firstDone.changes, firstDone.applied, current);
        if (!rebased) return this.offer(view, request, firstDone, current, retry);
        view.note("等待回复期间编辑器里的代码改过了；模型改的几处你没有动过，已经套到现在的代码上", "warn");
        firstDone = { ...firstDone, ...rebased };
        base = expected = shown = current;
      }
      apply(firstDone);
      first = firstDone;
      explains.push(...first.applied);

      /** 模型最近一次被接受的回复：后面的修复 / 重改 / 自检都接在它的工具调用后面 */
      let done = first;
      // 修复次数和调用总数都有上限；调用次数用完了就不再回传（否则提示「已回传」却发不出去）
      const outOfCalls = () => usages.length >= settings.aiMaxCalls;
      /** 接在 done 的工具调用后面回一条工具结果，再走一步 */
      const followUp = async (content: string | ContentBlockParam[], allowed: readonly ToolName[], status: string) => {
        messages.push(
          { role: "assistant", content: done.message.content as ContentBlockParam[] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: done.toolUseId, content: content as never }] },
        );
        done = await step(expected, allowed, status);
      };

      /** 编译，编译不过就回传报错让模型修（第 3 级）；返回修完还剩的报错，能编译时为空 */
      const compileAndFix = async (): Promise<string[]> => {
        let errors = errorsOf(this.host.compile());
        while (errors.length && fixes < settings.aiFixAttempts && !outOfCalls()) {
          fixes++;
          const lines = formatCompileErrors(errors, expected);
          view.note(`编译失败（${lines.length} 个错误：${lines[0]}），已把报错回传给模型修（${fixes}/${settings.aiFixAttempts}）`, "warn");
          // 告诉它改动已应用、但编译不过，附上新代码
          seen = expected;
          await followUp(compileFailureFeedback(lines, expected, mode), fixStepTools(mode), `编译失败，正在修第 ${fixes}/${settings.aiFixAttempts} 次…`);
          apply(done);
          explains.push(...done.applied.map((a) => ({ ...a, explain: `修复：${a.explain}` })));
          errors = errorsOf(this.host.compile());
          if (!errors.length) view.note(`第 ${fixes} 次修复后编译通过`);
        }
        return errors.length ? formatCompileErrors(errors, expected) : [];
      };
      const compileFailure = (lastErrors: string[]) => {
        const tried =
          fixes < settings.aiFixAttempts && outOfCalls()
            ? `自动修了 ${fixes} 次还是编译不过，这次请求的 ${usages.length} 次调用用完了（「单次请求调用总上限」），已停下`
            : settings.aiFixAttempts
              ? `自动修了 ${fixes} 次还是编译不过，已停下`
              : "编译不过（自动修复已关闭）";
        return {
          message: `${tried}：代码保留在最后一版，预览停在上一个能编译的版本。最后的报错：${lastErrors.join("；")}`,
          note: `（改完编译没通过：${lastErrors[0]}）`,
        };
      };

      // 显卡重置了（发请求前就丢了，或者等回复的时候丢的）：编译返回空、截不到帧，不能当成编译通过、自检过了
      if (this.host.gpuLost()) return finish(GPU_LOST_FINISH);
      let lastErrors = await compileAndFix();
      if (lastErrors.length) return finish(compileFailure(lastErrors));

      // 截帧自检（第 5 级）：这次请求改了程序才查；只动了注释和空白时画面不会变，本地预检和模型自检都不做
      // （本来就全黑的着色器，加条注释也会被预检打回，白花一次调用）。每一轮按固定时间截帧（判为单色时再看备用时间点）做本地预检：
      // 都是单色：带着「画面几乎全黑」打回重改，最多 aiPrecheckRetries 次，不算自检轮数。
      // 通过：让模型对照要求自检，最多 aiSelfCheckRounds 轮，不符合按它的修改块再改；轮数用完后再截一帧，只报告本地预检的结果
      const checkTimes = [...new Set([settings.aiCaptureTime, ...settings.aiCaptureBackupTimes])];
      let checkFailed: string | null = null;
      let rejected = 0;
      for (let round = 0; settings.aiSelfCheckRounds > 0 && !sameCode(base, expected); ) {
        const checked = firstVisibleFrame(checkTimes, (time) => this.host.captureFrame(time), settings.aiFlatThreshold);
        if (!checked) {
          // 截不到帧是因为显卡重置了（比如这次改出来的循环太重）：自检没做成，照实说
          if (this.host.gpuLost()) return finish(GPU_LOST_FINISH);
          break;
        }
        const { shot } = checked;
        view.attachment(shot.dataUrl, `自检截图：第 ${shot.time.toFixed(2)} 秒，${shot.width}×${shot.height}，${shot.view ? describeView(shot.view) : describeStats(checked.stats)}`);
        if (!checked.passed) {
          const problem = `${atSeconds(checked.flat.times)}${checked.flat.message}`;
          if (rejected >= settings.aiPrecheckRetries || outOfCalls()) {
            checkFailed = outOfCalls()
              ? `这次请求的调用次数用完了（「单次请求调用总上限」），本地预检没通过：${problem}`
              : rejected
                ? `打回重改 ${rejected} 次后，本地预检还是没通过：${problem}`
                : `本地预检没通过（打回重改已关闭）：${problem}`;
            break;
          }
          rejected++;
          view.note(`本地预检：${problem}，已打回给模型重改（${rejected}/${settings.aiPrecheckRetries}，没有花自检调用）`, "warn");
          seen = expected;
          await followUp(precheckFeedback(checked.flat, expected, mode), fixStepTools(mode), `画面不对，正在重改（${rejected}/${settings.aiPrecheckRetries}）…`);
          if (done.code === expected) {
            // 模型说明画面本来就该这样、没改代码（比如用户要的就是一种纯色）：不再当成问题
            view.note(`模型认为画面本来就该这样，没有改代码：${done.summary}`);
            checkNote = `（本地预检：${problem}；模型说明本来就该这样：${done.summary}）`;
            break;
          }
          apply(done);
          explains.push(...done.applied.map((a) => ({ ...a, explain: `重改：${a.explain}` })));
          checkNote = `（本地预检：${problem}，已重改）`;
        } else {
          if (checked.flat) {
            view.note(
              `本地预检：${atSeconds(checked.flat.times)}${checked.flat.message}，但第 ${shot.time.toFixed(2)} 秒不是，` +
                "应该只是那一刻没东西（比如周期效果正好在一轮的开头），用这一帧继续",
            );
          }
          if (round >= settings.aiSelfCheckRounds) break;
          if (outOfCalls()) {
            view.note("这次请求的调用次数用完了（「单次请求调用总上限」），没有做模型自检", "warn");
            checkNote = "（调用次数用完，没有做模型自检）";
            break;
          }
          round++;
          await followUp(
            selfCheckContent(request, attachmentOf(shot), expected, seen, checked.flat, references.length) as ContentBlockParam[],
            CHECK_STEP_TOOLS,
            `正在自检第 ${shot.time.toFixed(2)} 秒的画面…`,
          );
          const check = done.check!;
          if (check.matches) {
            view.note("自检：符合要求");
            checkNote = "（自检：符合）";
            break;
          }
          checkNote = `（自检：不符合——${check.problems}）`;
          if (!done.changes?.length) {
            view.note(`自检：不符合——${check.problems}（模型没有给出修改块，代码没再改）`, "warn");
            break;
          }
          view.note(`自检：不符合——${check.problems}，按它给的修改块再改一轮`, "warn");
          apply(done);
          explains.push(...done.applied.map((a) => ({ ...a, explain: `自检：${a.explain}` })));
        }
        lastErrors = await compileAndFix();
        if (lastErrors.length) return finish(compileFailure(lastErrors));
      }

      if (checkFailed) {
        finish({ message: `${checkFailed}。代码保留在最后一版，请检查`, note: `（${checkFailed}）` });
      } else {
        finish();
      }
    } catch (err) {
      if (err instanceof Cancelled) {
        if (!first) {
          // 还没改代码：把原话和参考图放回输入框，改一改可以直接再发（再试的请求不放回，日志里那一条的按钮还在）
          if (!upgrade && !from) this.panel.restoreDraft(request, references);
          return view.fail("已停止，没有改代码", retry);
        }
        return finish({
          message: `已停止：之前应用的改动留在编辑器里，后面的修复和自检没有做${errorsOf(this.host.compile()).length ? "；现在编译不过，预览停在上一个能编译的版本" : ""}`,
          note: "（我中途停止了，后面的检查没有做）",
        });
      }
      const message = errorText(err);
      // 停在修复中途时，编辑器里是最后一版、可能编译不过，预览停在上一个能编译的版本
      const tail = first && errorsOf(this.host.compile()).length ? "。代码保留在最后一版，预览停在上一个能编译的版本" : "";
      finish({ message: `${message}${tail}`, note: `（中途停下：${message}）` });
    } finally {
      this.busy = false;
      this.panel.setBusy(false);
    }
  }

  /** 第一步的结果回来时编辑器已经改过、又套不上：不自动应用，结果留在日志里，可以手动整段应用或复制 */
  private offer(view: RequestView, request: string, done: Done, current: string, retry: () => void): void {
    view.pending(
      {
        summary: done.summary,
        reason: done.changes
          ? "等待回复期间编辑器里的代码改过了（或者换了标签页），模型要改的地方对不上现在的代码，这次的结果没有自动应用（原始响应在日志目录的 ai-responses 里也存了一份）"
          : "等待回复期间编辑器里的代码改过了（或者换了标签页），模型整段重写的结果会盖掉你的改动，这次没有自动应用（原始响应在日志目录的 ai-responses 里也存了一份）",
        diff: diffLines(current, done.code),
        code: done.code,
        apply: () => {
          if (this.busy) return "还有请求在进行，等它结束再应用";
          this.host.replaceSource(done.code);
          this.remember({ request, summary: `${done.summary}（等待期间我改过代码，这次是我手动整段应用的，没有编译检查和自检）` });
          return null;
        },
      },
      retry,
    );
  }
}

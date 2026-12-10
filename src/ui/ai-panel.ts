import type { Usage } from "../ai/api";
import type { DiffResult } from "../ai/diff";
import { MAX_REFERENCES, prepareReference, referenceDataUrl, type ReferenceImage } from "../ai/reference";
import { UNITY_TARGET_LABELS, type UnityTarget } from "../ai/unity";
import { AI_EFFORTS, AI_EFFORT_LABELS, AI_MODEL_PRESETS, AI_PANEL_RATIO, type AiEffort } from "../settings";
import { icon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-US");

/** 一次调用的 token 用量，写成「输入 1,234（缓存读 800 / 写 0）· 输出 567 · 缓存命中 65%」；没读到缓存时不写命中率。 */
export function describeUsage(usage: Usage): string {
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const input = usage.input_tokens + cacheRead + cacheWrite;
  const hit = cacheRead ? ` · 缓存命中 ${Math.round((cacheRead / input) * 100)}%` : "";
  return `输入 ${fmt(input)}（缓存读 ${fmt(cacheRead)} / 写 ${fmt(cacheWrite)}）· 输出 ${fmt(usage.output_tokens)}${hit}`;
}

function sumUsage(list: Usage[]): Usage {
  const total = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  for (const u of list) {
    total.input_tokens += u.input_tokens;
    total.output_tokens += u.output_tokens;
    total.cache_read_input_tokens += u.cache_read_input_tokens ?? 0;
    total.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0;
  }
  return total as Usage;
}

/** 应用了的一次修改：说明、每块改了什么、差异，以及一键撤销 / 重新应用 */
export interface AppliedInfo {
  summary: string;
  explains: { line: number; explain: string }[];
  diff: DiffResult;
  /** 改动已经应用、但最后没成功（比如自动修复后还是编译不过）时的原因 */
  failed?: string;
  /** 看差异之前要先知道的一句话（整段重写后代码和数值变没变） */
  notice?: { text: string; warn: boolean };
  /** 返回 null 表示撤销成功，否则是不能撤销的原因 */
  undo(): string | null;
  /** 撤销之后重新应用；返回值同上 */
  redo(): string | null;
  /**
   * 用升级模型把这句话重做一次，结果回来之前编辑器不动。markUndone 把这一条显示成已撤销（新结果换掉了它）或恢复。
   * 返回 null 表示发出去了，否则是不能再试的原因
   */
  retry(markUndone: (undone: boolean) => void): string | null;
}

/** 回来了但没有自动应用的结果 */
export interface PendingInfo {
  summary: string;
  /** 为什么没有自动应用 */
  reason: string;
  /** 编辑器现在的代码 → 这次的结果 */
  diff: DiffResult;
  code: string;
  /** 手动应用；返回 null 表示应用了，否则是不能应用的原因 */
  apply(): string | null;
}

/** 一次翻译的结果：说明、要注意的事、代码，可以复制或保存 */
export interface TranslatedInfo {
  summary: string;
  /** 本地检查没过的地方 */
  problems: string[];
  /** 模型提醒用户在 Unity 里要注意的事 */
  notes: string[];
  /** 这份着色器在 Unity 里怎么用 */
  howTo: string;
  code: string;
  /** 弹出保存对话框；返回保存到的路径，取消时为 null */
  save(): Promise<string | null>;
  /** 用升级模型重新翻译一次 */
  retry(): void;
}

/** 「用大模型再试」用的模型的显示名：AI 助手按设置更新（课页的翻译浮层也读它） */
let retryModelName = "";
const retryText = () => (retryModelName ? `用 ${retryModelName} 再试` : "用大模型再试");
const RETRY_TITLE = "用更强的模型把这个请求重做一次，费用更高；结果回来之前编辑器里的代码不动。设置里的「升级模型」比主模型强时用它，否则用比主模型强一档的模型";

/** 「用大模型再试」：请求进行中时由 AiPanel.setBusy 禁用 */
function retryLink(onClick: () => void): HTMLButtonElement {
  const link = el("button", "ai-link ai-retry", retryText());
  link.title = RETRY_TITLE;
  link.addEventListener("click", onClick);
  return link;
}

function renderDiff(diff: DiffResult): HTMLElement {
  const box = el("div", "ai-diff");
  diff.hunks.forEach((hunk, i) => {
    if (i > 0) box.append(el("div", "ai-dsep", "⋯"));
    for (const line of hunk) {
      const row = el("div", `ai-dl ${line.kind}`);
      row.append(
        el("span", "ai-ln", line.oldLine === null ? "" : String(line.oldLine)),
        el("span", "ai-ln", line.newLine === null ? "" : String(line.newLine)),
        el("span", "ai-dt", `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "} ${line.text}`),
      );
      box.append(row);
    }
  });
  return box;
}

/**
 * 日志里的一次请求：用户的原话、进行中的状态、结果或错误、token 用量。
 */
export class RequestView {
  private readonly statusEl: HTMLElement;
  private readonly usageEl: HTMLElement;
  private readonly started = performance.now();
  private statusText = "";
  private timer = 0;
  private ended = false;
  private usageTotal = "";

  /** onChange：内容变了，参数是结束后的结果那一行；还在进行中时是 null */
  constructor(private readonly root: HTMLElement, private readonly onChange: (result: HTMLElement | null) => void) {
    this.statusEl = el("div", "ai-line ai-status");
    this.usageEl = el("div", "ai-line ai-usage");
    this.usageEl.hidden = true;
    root.append(this.statusEl, this.usageEl);
    this.timer = window.setInterval(() => this.renderStatus(), 1000);
  }

  private changed(): void {
    this.onChange(this.ended ? this.statusEl : null);
  }

  private renderStatus(): void {
    const secs = Math.floor((performance.now() - this.started) / 1000);
    this.statusEl.textContent = `${this.statusText}　${secs}s`;
  }

  status(text: string): void {
    this.statusText = text;
    this.renderStatus();
    this.changed();
  }

  /** 每次调用的用量和本次请求的合计；max 是这次请求的调用总上限 */
  usage(calls: Usage[], max: number): void {
    const lines = calls.map((u, i) => `第 ${i + 1}/${max} 次调用：${describeUsage(u)}`);
    if (calls.length > 1) lines.push(`合计：${describeUsage(sumUsage(calls))}`);
    this.usageEl.textContent = lines.join("\n");
    this.usageEl.hidden = calls.length === 0;
    this.usageTotal = calls.length ? `共 ${calls.length} 次调用 · ${describeUsage(sumUsage(calls))}` : "";
    this.changed();
  }

  note(text: string, kind: "info" | "warn" = "info"): void {
    this.root.insertBefore(el("div", `ai-line ai-note ${kind}`, text), this.statusEl);
    this.changed();
  }

  /** 这次请求附上的画面：缩略图，点一下看原尺寸 */
  attachment(dataUrl: string, caption: string): void {
    const figure = el("button", "ai-thumb");
    figure.title = `${caption}（点击查看原尺寸）`;
    const img = el("img");
    img.src = dataUrl;
    img.alt = caption;
    img.addEventListener("load", () => this.changed(), { once: true });
    figure.append(img, el("span", "ai-thumb-caption", caption));
    figure.addEventListener("click", () => figure.classList.toggle("expanded"));
    this.root.insertBefore(figure, this.statusEl);
    this.changed();
  }

  private end(cls: string, text: string): void {
    clearInterval(this.timer);
    this.ended = true;
    const secs = ((performance.now() - this.started) / 1000).toFixed(1);
    this.statusEl.className = `ai-line ${cls}`;
    this.statusEl.textContent = text;
    this.statusEl.title = `用时 ${secs}s`;
    this.changed();
  }

  done(summary: string, retry?: () => void): void {
    this.end("ai-reply", summary);
    this.retryBar(retry);
  }

  /** retry：这个失败换个模型可能有用时才给（比如代码编译不过就不给，先修好才行） */
  fail(message: string, retry?: () => void): void {
    this.end("ai-error", message);
    this.retryBar(retry);
  }

  /** 没有改代码时没有差异栏，「用大模型再试」单独放一行 */
  private retryBar(retry?: () => void): void {
    if (!retry) return;
    const bar = el("div", "ai-diff-bar");
    bar.append(retryLink(retry));
    this.root.insertBefore(bar, this.usageEl);
    this.changed();
  }

  /** 改动已应用：列出每块的说明、差异和撤销按钮；没成功时在说明下面标出原因 */
  applied(info: AppliedInfo): void {
    this.end(info.failed ? "ai-reply partial" : "ai-reply", info.summary);
    if (info.failed) this.statusEl.after(el("div", "ai-line ai-error", info.failed));
    const details = el("div", "ai-details");

    // 和结果挨着：差异放不下时日志从结果这一行开始显示，写在 note 里会被滚到上面去
    if (info.notice) details.append(el("div", `ai-line ai-note ${info.notice.warn ? "warn" : "info"}`, info.notice.text));
    // 每次调用的明细在差异下面，这里先写一行合计：不用滚动就能看到这次花了多少
    if (this.usageTotal) details.append(el("div", "ai-line ai-usage", this.usageTotal));
    for (const { line, explain } of info.explains) {
      details.append(el("div", "ai-line ai-explain", `行 ${line}：${explain}`));
    }

    const bar = el("div", "ai-diff-bar");
    const stats = info.explains.length ? `改动 ${info.explains.length} 处 · ` : "";
    bar.append(el("span", "ai-diff-stat", `${stats}+${info.diff.added} −${info.diff.removed} 行`));
    const toggle = el("button", "ai-link", "收起差异");
    toggle.addEventListener("click", () => {
      const collapsed = this.root.classList.toggle("diff-collapsed");
      toggle.textContent = collapsed ? "显示差异" : "收起差异";
      this.changed();
    });
    // 同一个按钮在「撤销这次修改」和「重新应用」之间切换
    const undo = el("button", "ai-link");
    let undone = false;
    const syncUndo = () => {
      undo.textContent = undone ? "重新应用" : "撤销这次修改";
      undo.title = undone
        ? "把这次修改重新应用上（撤销之后没有再改过代码时才可以）"
        : "回到这次修改之前的代码（这之后没有再改过代码时才可以）";
      this.root.classList.toggle("undone", undone);
    };
    syncUndo();
    /** 用户点了按钮，或者「用大模型再试」的结果换掉了这次修改。后者发生在别的条目进行中，这里不动日志的滚动位置 */
    const setUndone = (on: boolean) => {
      undone = on;
      if (undone) {
        this.root.classList.add("diff-collapsed");
        toggle.textContent = "显示差异";
      }
      syncUndo();
    };
    /** 按钮下面的一行：不能撤销或不能再试的原因 */
    const report = (problem: string | null) => {
      details.querySelector(".ai-undo-note")?.remove();
      if (problem) bar.after(el("div", "ai-line ai-note warn ai-undo-note", problem));
      this.changed();
    };
    undo.addEventListener("click", () => {
      const problem = undone ? info.redo() : info.undo();
      if (!problem) setUndone(!undone);
      report(problem);
    });
    bar.append(
      toggle,
      undo,
      retryLink(() => {
        const problem = info.retry(setUndone);
        if (problem) report(problem);
        // 发出去了：新的一条已经开始，日志要跟着它，这里不再滚动
        else details.querySelector(".ai-undo-note")?.remove();
      }),
    );
    details.append(bar, renderDiff(info.diff));

    this.root.insertBefore(details, this.usageEl);
    this.changed();
  }

  /**
   * 结果回来了但没有自动应用（等待期间编辑器里的代码改过了，模型的修改又套不上去）：结果留在这里，
   * 差异是相对编辑器现在的代码；可以手动应用（整段替换，Ctrl+Z 一步撤回）或复制。
   */
  pending(info: PendingInfo, retry?: () => void): void {
    this.end("ai-reply partial", info.summary);
    this.statusEl.after(el("div", "ai-line ai-note warn", info.reason));
    const details = el("div", "ai-details");
    if (this.usageTotal) details.append(el("div", "ai-line ai-usage", this.usageTotal));

    const bar = el("div", "ai-diff-bar");
    bar.append(el("span", "ai-diff-stat", `相对现在的代码 +${info.diff.added} −${info.diff.removed} 行`));
    const report = (text: string, kind: "info" | "warn" = "info") => {
      details.querySelector(".ai-pending-note")?.remove();
      bar.after(el("div", `ai-line ai-note ${kind} ai-pending-note`, text));
      this.changed();
    };
    const apply = el("button", "ai-link", "应用到编辑器");
    apply.title = "用这次的结果整段替换编辑器里现在的代码（Ctrl+Z 可以一步撤回）；不做编译修复和截帧自检";
    apply.addEventListener("click", () => {
      const problem = info.apply();
      if (problem) return report(problem, "warn");
      apply.disabled = true;
      apply.textContent = "已应用";
      report("已应用到编辑器，Ctrl+Z 可以撤回；这次没有自动修编译错误，也没有截帧自检");
    });
    const copy = el("button", "ai-link", "复制代码");
    copy.addEventListener("click", () => {
      navigator.clipboard.writeText(info.code).then(
        () => report("已复制到剪贴板"),
        (err) => report(`复制失败：${String(err)}`, "warn"),
      );
    });
    const toggle = el("button", "ai-link", "收起差异");
    toggle.addEventListener("click", () => {
      const collapsed = this.root.classList.toggle("diff-collapsed");
      toggle.textContent = collapsed ? "显示差异" : "收起差异";
      this.changed();
    });
    bar.append(apply, copy, toggle);
    if (retry) bar.append(retryLink(retry));
    details.append(bar, renderDiff(info.diff));

    this.root.insertBefore(details, this.usageEl);
    this.changed();
  }

  /** 翻译完成：「未经 Unity 编译验证」、用法、要注意的事、复制和保存、代码 */
  translated(info: TranslatedInfo): void {
    this.end("ai-reply", info.summary);
    const details = el("div", "ai-details");
    details.append(el("div", "ai-line ai-note warn", "未经 Unity 编译验证：这里没有 Unity，只做了本地的文本检查"));
    for (const problem of info.problems) details.append(el("div", "ai-line ai-note warn", `本地检查没过：${problem}`));
    details.append(el("div", "ai-line ai-note", info.howTo));
    for (const note of info.notes) details.append(el("div", "ai-line ai-explain", note));
    if (this.usageTotal) details.append(el("div", "ai-line ai-usage", this.usageTotal));

    const bar = el("div", "ai-diff-bar");
    bar.append(el("span", "ai-diff-stat", `${info.code.split("\n").length} 行`));
    /** 按钮下面的一行结果：复制或保存成功、失败的原因 */
    const report = (text: string, kind: "info" | "warn" = "info") => {
      details.querySelector(".ai-save-note")?.remove();
      bar.after(el("div", `ai-line ai-note ${kind} ai-save-note`, text));
      this.changed();
    };
    const copy = el("button", "ai-link", "复制");
    copy.addEventListener("click", () => {
      navigator.clipboard.writeText(info.code).then(
        () => report("已复制到剪贴板"),
        (err) => report(`复制失败：${String(err)}`, "warn"),
      );
    });
    const save = el("button", "ai-link", "保存为 .shader…");
    save.addEventListener("click", () => {
      // 对话框还开着时不再弹一个
      save.disabled = true;
      info
        .save()
        .then(
          (path) => {
            if (path) report(`已保存到 ${path}`);
          },
          (err) => report(`保存失败：${String(err)}`, "warn"),
        )
        .finally(() => (save.disabled = false));
    });
    const toggle = el("button", "ai-link", "收起代码");
    toggle.addEventListener("click", () => {
      const collapsed = this.root.classList.toggle("diff-collapsed");
      toggle.textContent = collapsed ? "显示代码" : "收起代码";
      this.changed();
    });
    bar.append(copy, save, toggle, retryLink(info.retry));
    details.append(bar, el("pre", "ai-diff ai-code", info.code));

    this.root.insertBefore(details, this.usageEl);
    this.changed();
  }
}

export interface AiPanelOptions {
  parent: HTMLElement;
  /** 面板占 parent 高度的比例 */
  height: number;
  /** 「附上当前画面」一开始勾没勾 */
  attach: boolean;
  /** 一键翻译一开始选的是贴物体还是全屏 */
  target: UnityTarget;
  /** 拖动上沿调整高度后调用（松手时） */
  onResize(height: number): void;
  onAttachChange(on: boolean): void;
  onTargetChange(target: UnityTarget): void;
  /** 标题栏里换了主模型 / 思考强度 */
  onModelChange(model: string): void;
  onEffortChange(effort: AiEffort): void;
  /** attach：勾了「附上当前画面」；references：这次附的参考图（发出后面板里就清空了） */
  onSend(text: string, attach: boolean, references: ReferenceImage[]): void;
  /** 「参考图…」：弹出选文件对话框，返回选中图片的 data URL；取消时为空数组 */
  pickReferences(): Promise<{ dataUrl: string; name: string }[]>;
  onTranslate(target: UnityTarget): void;
  onClear(): void;
  /** 进行中点了「停止」（或在输入框里按 Esc） */
  onStop(): void;
}

/**
 * 编辑区下方的助手面板：上面是对话日志，下面是输入框。
 * 只在 AI 助手开启时创建，关闭时整个移除。
 */
export class AiPanel {
  private readonly root: HTMLElement;
  private readonly log: HTMLElement;
  private readonly input: HTMLTextAreaElement;
  private readonly sendBtn: HTMLButtonElement;
  private readonly translateBtn: HTMLButtonElement;
  private readonly attach: HTMLInputElement;
  private readonly modelSelect: HTMLSelectElement;
  private readonly effortSelect: HTMLSelectElement;
  private readonly refsEl: HTMLElement;
  private readonly refsNote: HTMLElement;
  private readonly refButton: HTMLButtonElement;
  private references: ReferenceImage[] = [];
  /** 正在解码、缩小的张数：算进上限，免得一次粘贴好几张时超出 */
  private pendingReferences = 0;
  private busy = false;
  private height = AI_PANEL_RATIO.default;

  constructor(private readonly options: AiPanelOptions) {
    const root = el("div", "ai-panel");
    this.root = root;
    this.setHeight(options.height);

    // 上沿的拖动条：和左右分隔条一样，拖动调整高度，双击恢复默认
    const resizer = el("div", "ai-resizer");
    resizer.title = "拖动调整高度，双击恢复默认";
    resizer.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      resizer.classList.add("dragging");
      const onMove = (move: PointerEvent) => {
        const rect = options.parent.getBoundingClientRect();
        this.setHeight((rect.bottom - move.clientY) / Math.max(rect.height, 1));
      };
      const onUp = () => {
        resizer.classList.remove("dragging");
        resizer.removeEventListener("pointermove", onMove);
        resizer.removeEventListener("pointerup", onUp);
        options.onResize(this.height);
      };
      resizer.addEventListener("pointermove", onMove);
      resizer.addEventListener("pointerup", onUp);
    });
    resizer.addEventListener("dblclick", () => {
      this.setHeight(AI_PANEL_RATIO.default);
      options.onResize(this.height);
    });

    const header = el("div", "ai-header");
    const title = el("span", "ai-title");
    title.innerHTML = icon("ai");
    title.append("AI 助手");
    header.append(title);
    // 主模型和思考强度：改了立刻写回设置，下一次请求生效（进行中的请求不受影响）
    this.modelSelect = el("select", "ai-select ai-model");
    this.modelSelect.title = "主模型：修改、修复、自检都用它。和设置里的「主模型」是同一项";
    this.modelSelect.addEventListener("change", () => options.onModelChange(this.modelSelect.value));
    this.effortSelect = el("select", "ai-select ai-effort");
    this.effortSelect.title =
      "思考强度：越高想得越久、越费 token，复杂效果更容易一次做对。「默认」不指定，用模型自己的默认值（Sonnet 5.5 是高，Opus 5.5 和 Haiku 5.5 是中）。「最高」非常费 token，Fable 5.2 开到最高可能光思考就用完单次回复上限，一般用「高」就够";
    for (const effort of AI_EFFORTS) {
      const option = el("option", "", effort ? `思考：${AI_EFFORT_LABELS[effort]}` : "思考：默认");
      option.value = effort;
      this.effortSelect.append(option);
    }
    this.effortSelect.addEventListener("change", () => options.onEffortChange(this.effortSelect.value as AiEffort));
    header.append(this.modelSelect, this.effortSelect, el("span", "ai-fill"));
    const clear = el("button", "icon-btn");
    clear.title = "清空对话（之后的请求不再带上之前的几轮）";
    clear.innerHTML = icon("reset", 14);
    clear.addEventListener("click", () => {
      this.log.innerHTML = "";
      this.renderEmpty();
      options.onClear();
    });
    header.append(clear);

    this.log = el("div", "ai-log");

    const compose = el("div", "ai-compose");
    this.input = el("textarea", "ai-input");
    this.input.rows = 2;
    this.input.placeholder = "描述想要的效果或修改，可以粘贴参考图；Enter 发送，Shift+Enter 换行";
    this.input.spellcheck = false;
    // 粘贴图片（截图工具复制的、浏览器里复制的图）当成参考图；粘贴文字照常
    this.input.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void this.addReferences(files.map((file) => ({ source: file })));
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.busy && !e.isComposing) {
        e.preventDefault();
        options.onStop();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.submit();
      }
    });
    this.sendBtn = el("button", "btn primary ai-send", "发送");
    // 进行中变成「停止」
    this.sendBtn.addEventListener("click", () => (this.busy ? options.onStop() : this.submit()));
    compose.append(this.input, this.sendBtn);

    // 输入框上面：待发送的参考图，每张可以单独去掉
    this.refsEl = el("div", "ai-refs");
    this.refsNote = el("span", "ai-refs-note");
    this.refsEl.hidden = true;

    // 输入框下面：附上当前画面（勾上后一直保留，直到手动取消；记在配置里，重开也还在）
    const tools = el("div", "ai-compose-tools");
    const attachLabel = el("label", "ai-attach");
    attachLabel.title = "发送时截一张当前预览画面一起发给模型，可以说「中间这块太亮」这样的指代；会多花一些输入 token";
    this.attach = el("input");
    this.attach.type = "checkbox";
    this.attach.checked = options.attach;
    this.attach.addEventListener("change", () => options.onAttachChange(this.attach.checked));
    attachLabel.append(this.attach, el("span", "", "附上当前画面"));
    this.refButton = el("button", "ai-link ai-ref-add");
    this.refButton.innerHTML = `${icon("image", 13)}<span>参考图…</span>`;
    this.refButton.title = `附上想要的效果的图片（最多 ${MAX_REFERENCES} 张），模型照着它写着色器；也可以在输入框里直接粘贴图片，或者把图片文件拖到助手面板上`;
    this.refButton.addEventListener("click", () => {
      options.pickReferences().then(
        (picked) => this.addReferences(picked.map((p) => ({ source: p.dataUrl, name: p.name }))),
        (err) => this.showRefsNote(`读不了图片：${String(err)}`),
      );
    });
    tools.append(attachLabel, this.refButton, el("span", "ai-fill"));

    // 一键翻译：贴物体 / 全屏二选一（记在配置里），翻译的是编辑器里现在的代码
    let target = options.target;
    const segmented = el("div", "segmented ai-target");
    const targetButtons = (["object", "fullscreen"] as const).map((value) => {
      const button = el("button", value === target ? "on" : "", UNITY_TARGET_LABELS[value]);
      button.title = value === "object" ? "材质贴在模型上，模型的 uv 对应整个画布" : "配合 URP 的 Full Screen Pass Renderer Feature，铺满屏幕";
      button.addEventListener("click", () => {
        target = value;
        targetButtons.forEach((b) => b.classList.toggle("on", b === button));
        options.onTargetChange(value);
      });
      return button;
    });
    segmented.append(...targetButtons);
    this.translateBtn = el("button", "btn ai-translate btn-translate");
    this.translateBtn.innerHTML = icon("translate");
    this.translateBtn.append(el("span", "", "翻译成 Unity"));
    this.translateBtn.title = "把编辑器里的代码翻译成 Unity URP 的 .shader 文件，不改编辑器里的代码。未经 Unity 编译验证";
    this.translateBtn.addEventListener("click", () => {
      if (!this.busy) options.onTranslate(target);
    });
    tools.append(segmented, this.translateBtn);

    root.append(resizer, header, this.log, this.refsEl, compose, tools);
    options.parent.append(root);
    this.renderEmpty();
  }

  private setHeight(ratio: number): void {
    this.height = Math.min(Math.max(ratio, AI_PANEL_RATIO.min), AI_PANEL_RATIO.max);
    this.root.style.height = `${this.height * 100}%`;
  }

  private renderEmpty(): void {
    this.log.append(
      el(
        "div",
        "ai-empty",
        "说一句想要的效果，比如「从中心向外扩散的白色圆环，每秒扩散一次」。已有代码时只改需要改的几行；每次改动都可以一键撤销，也可以用 Ctrl+Z。",
      ),
    );
  }

  private submit(): void {
    const typed = this.input.value.trim();
    // 只附了参考图、没写字：照着参考图做
    const text = typed || (this.references.length ? "照着参考图做出这个效果" : "");
    if (!text || this.busy || this.pendingReferences) return;
    this.input.value = "";
    const references = this.references;
    this.references = [];
    this.renderReferences();
    this.options.onSend(text, this.attach.checked, references);
  }

  /** 屏幕坐标（CSS 像素）是否落在面板上：拖进来的图片落在这里就当参考图 */
  containsPoint(x: number, y: number): boolean {
    const rect = this.root.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  /** 加参考图：超出上限的不加，解不出来的跳过，原因写在参考图那一行 */
  async addReferences(sources: { source: string | Blob; name?: string }[]): Promise<void> {
    const room = MAX_REFERENCES - this.references.length - this.pendingReferences;
    const taken = sources.slice(0, Math.max(room, 0));
    const problems: string[] = [];
    if (sources.length > taken.length) problems.push(`一次最多附 ${MAX_REFERENCES} 张参考图，多出的 ${sources.length - taken.length} 张没有加`);
    this.pendingReferences += taken.length;
    this.showRefsNote(taken.length ? "正在读取图片…" : "");
    const results = await Promise.allSettled(taken.map((s) => prepareReference(s.source, s.name)));
    this.pendingReferences -= taken.length;
    results.forEach((result, i) => {
      if (result.status === "fulfilled") this.references.push(result.value);
      else problems.push(`${taken[i].name ?? "粘贴的图片"} 读不出来`);
    });
    this.renderReferences();
    this.showRefsNote(problems.join("；"));
  }

  private showRefsNote(text: string): void {
    this.refsNote.textContent = text;
    this.refsNote.hidden = !text;
    this.refsEl.hidden = !this.references.length && !text;
  }

  private renderReferences(): void {
    this.refsEl.replaceChildren(
      ...this.references.map((ref, i) => {
        const chip = el("div", "ai-ref");
        const img = el("img");
        img.src = referenceDataUrl(ref);
        img.alt = ref.name ?? `参考图 ${i + 1}`;
        chip.title = `${ref.name ? `${ref.name}，` : ""}缩成 ${ref.width}×${ref.height} 像素发送`;
        const remove = el("button", "ai-ref-remove");
        remove.innerHTML = icon("close", 10);
        remove.title = "去掉这张参考图";
        remove.addEventListener("click", () => {
          this.references.splice(this.references.indexOf(ref), 1);
          this.renderReferences();
          this.showRefsNote("");
        });
        chip.append(img, remove);
        return chip;
      }),
      this.refsNote,
    );
    this.refButton.disabled = this.references.length >= MAX_REFERENCES;
    this.showRefsNote(this.refsNote.textContent ?? "");
  }

  /** 设置变了（或刚创建）：两个下拉框跟着变。设置里填的不是预设模型时，把它也列进去 */
  setModel(model: string, effort: AiEffort, retryModel: string): void {
    retryModelName = AI_MODEL_PRESETS.find((p) => p.id === retryModel)?.label ?? retryModel;
    this.log.querySelectorAll<HTMLButtonElement>(".ai-retry").forEach((link) => (link.textContent = retryText()));
    const presets = AI_MODEL_PRESETS.some((p) => p.id === model) ? AI_MODEL_PRESETS : [...AI_MODEL_PRESETS, { id: model, label: model, hint: "设置里填的模型" }];
    this.modelSelect.replaceChildren(
      ...presets.map((preset) => {
        const option = el("option", "", preset.label);
        option.value = preset.id;
        option.title = `${preset.id}：${preset.hint}`;
        return option;
      }),
    );
    this.modelSelect.value = model;
    this.effortSelect.value = effort;
  }

  /** 停止时还没改代码：原话和参考图放回去（输入框里已经写了新内容就不覆盖） */
  restoreDraft(text: string, references: ReferenceImage[]): void {
    if (!this.input.value.trim()) this.input.value = text;
    if (!this.references.length) {
      this.references = references.slice(0, MAX_REFERENCES);
      this.renderReferences();
    }
    this.input.focus();
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    this.sendBtn.textContent = busy ? "停止" : "发送";
    this.sendBtn.title = busy ? "停止这次请求（Esc）：正在等的回复不要了，已经应用的改动留在编辑器里" : "";
    this.sendBtn.classList.toggle("stop", busy);
    this.translateBtn.disabled = busy;
    this.log.querySelectorAll<HTMLButtonElement>(".ai-retry").forEach((link) => (link.disabled = busy));
  }

  focus(): void {
    this.input.focus();
  }

  /** 日志里开一条新请求；之前各条的差异收起来，只展开最新的 */
  begin(request: string): RequestView {
    return beginRequest(this.log, request);
  }

  destroy(): void {
    this.root.remove();
  }
}

/**
 * 进行中（result 为空）：滚到底，看得到最新的状态和用量。
 * 结束后：整条放得下就让它对齐日志顶部（最后一条会停在底部，点旧条目上的按钮也不会跳走）；
 * 放不下（带着截图和差异）就让结果对齐顶部，先看到说明和差异，上面的过程往回滚能看到。
 */
function reveal(log: HTMLElement, entry: HTMLElement, result: HTMLElement | null): void {
  if (!result) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  const target = entry.offsetHeight <= log.clientHeight ? entry : result;
  log.scrollTop += target.getBoundingClientRect().top - log.getBoundingClientRect().top;
}

/**
 * 在一个日志（.ai-log）里开一条新请求；之前各条的差异收起来，只展开最新的。
 * AI 面板和课页的「翻译成 Unity」浮层都用它
 */
export function beginRequest(log: HTMLElement, request: string): RequestView {
  log.querySelector(".ai-empty")?.remove();
  log.querySelectorAll(".ai-entry:not(.diff-collapsed)").forEach((entry) => {
    entry.classList.add("diff-collapsed");
    entry.querySelectorAll<HTMLButtonElement>(".ai-diff-bar .ai-link").forEach((b) => {
      if (b.textContent?.startsWith("收起")) b.textContent = b.textContent.replace("收起", "显示");
    });
  });
  const entry = el("div", "ai-entry");
  entry.append(el("div", "ai-line ai-request", request));
  log.append(entry);
  return new RequestView(entry, (result) => reveal(log, entry, result));
}

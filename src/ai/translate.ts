/**
 * 一键翻译成 Unity 的流程（第 6 级）：自由模式的 AI 助手和课程模式的课页都调用它，各自给源码、目标、尺寸、
 * 纹理槽、名字和保存函数（docs/course-plan.md「存进 shader 库和翻译成 Unity」）。
 *
 * 不改编辑器里的代码，也不记进对话历史。本地检查没过就回传原因重给，次数和调用上限沿用修改的设置；
 * 用完了还没过，结果连同问题一起显示给用户（检查只看文本，可能误报）。
 */
import type { FilterMode, WrapMode } from "../renderer";
import type { EditorSettings } from "../settings";
import type { TranslatedInfo } from "../ui/ai-panel";
import { shaderMode } from "../glsl";
import { retryModelFor } from "../settings";
import { Cancelled, createMessage, errorText, type ContentBlockParam, type MessageParam, type Usage } from "./api";
import { withHistoryBreakpoint } from "./prompt";
import {
  WRITE_UNITY_SHADER_TOOL,
  buildTranslateMessage,
  interpretTranslation,
  translateSystemFor,
  unityChannelNotes,
  unityCourseNotes,
  unityFilePath,
  unityHowTo,
  unityModelNotes,
  withFileHeader,
  type CourseTranslation,
  type Translation,
  type UnityTarget,
} from "./unity";

/** 显示过程和结果的地方：AI 面板日志里的一条（RequestView），课页的翻译浮层用的也是它 */
export interface TranslateView {
  status(text: string): void;
  usage(calls: Usage[], max: number): void;
  note(text: string, kind?: "info" | "warn"): void;
  fail(message: string, retry?: () => void): void;
  translated(info: TranslatedInfo): void;
}

export interface TranslateJob {
  source: string;
  target: UnityTarget;
  /** 自由模式：编辑器里的代码对应的文件，还没保存时为空。课页为空，名字用 course 里的课名 */
  shaderPath: string | null;
  /** _Resolution 的默认值：自由模式是预览画布现在的尺寸，课页是这道挑战的判定尺寸 */
  canvas: { width: number; height: number };
  /** 各纹理槽的设置，空槽为 null；翻译完写用法时才读 */
  channels(): ({ wrap: WrapMode; filter: FilterMode } | null)[];
  /** 课页翻译时的约定；自由模式不传 */
  course?: CourseTranslation;
  settings: EditorSettings;
  /** 用户点了「用大模型再试」：这次用升级模型 */
  upgrade: boolean;
  /** 预览的显卡上下文丢了：编译不了，跳过编译预检照常翻译 */
  gpuLost(): boolean;
  /** 现在的编译错误（formatCompileErrors 整理过）；编译不过的代码翻译出来也跑不了，先不花这次调用 */
  compileErrors(): string[];
  /** 每次调用模型之前问一下：返回原因就停下（比如 AI 助手关了） */
  stopped(): string | null;
  /** 开始调用模型、结束了（成没成都算）：调用方据此禁用按钮 */
  onBusy(busy: boolean): void;
  /** 弹出保存对话框写进去；返回保存到的路径，取消时为 null */
  save(defaultPath: string, contents: string): Promise<string | null>;
  /** 「用大模型再试」 */
  retry(): void;
  /** 用户点了「停止」 */
  signal?: AbortSignal;
}

export async function translateToUnity(job: TranslateJob, view: TranslateView): Promise<void> {
  const { settings, source, target, course } = job;
  const aiModel = job.upgrade ? retryModelFor(settings) : settings.aiModel;
  if (job.upgrade) view.note(`用 ${aiModel} 再试`);
  if (!source.trim()) return view.fail("编辑器是空的，没有可以翻译的代码");
  const model = !course && shaderMode(source).model;
  if (model && target === "fullscreen") return view.fail("模型着色器只能翻译成「贴物体」，请换成贴物体再翻译");
  // 编译不过的代码翻译出来也跑不了，先不花这次调用；显卡重置了编译不了，照常翻译
  if (job.gpuLost()) {
    view.note("显卡重置了，没法先确认代码能编译，照常翻译", "warn");
  } else {
    const errors = job.compileErrors();
    if (errors.length) return view.fail(`代码现在编译不过，先修好再翻译。第一个错误：${errors[0]}`);
  }

  const messages: MessageParam[] = [buildTranslateMessage({ source, target, shaderPath: job.shaderPath, canvas: job.canvas, course })];
  const usages: Usage[] = [];
  job.onBusy(true);
  try {
    let result: Translation | null = null;
    for (let retry = 0; !result; retry++) {
      const stop = job.stopped();
      if (stop) throw new Error(stop);
      view.status(`正在翻译成 Unity 着色器（第 ${usages.length + 1}/${settings.aiMaxCalls} 次调用）`);
      const message = await createMessage({
        model: aiModel,
        max_tokens: settings.aiMaxTokens,
        system: translateSystemFor(settings.aiPromptCache),
        tools: [WRITE_UNITY_SHADER_TOOL],
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
        messages: settings.aiPromptCache ? withHistoryBreakpoint(messages) : messages,
      }, settings.aiEffort, job.signal, settings.aiTaskBudget);
      usages.push(message.usage);
      view.usage(usages, settings.aiMaxCalls);
      const outcome = interpretTranslation(message, target, course, model ? source : undefined);
      if (outcome.kind === "fail") throw new Error(outcome.reason);
      if (outcome.kind === "done") {
        result = outcome.translation;
      } else if (retry >= settings.aiPatchRetries || usages.length >= settings.aiMaxCalls) {
        if (!outcome.draft) throw new Error(`${outcome.reason}，没有翻译结果`);
        result = outcome.draft;
      } else {
        view.note(`${outcome.reason}，已把原因回传给模型重给（${retry + 1}/${settings.aiPatchRetries}）`, "warn");
        // 作废的回复里工具调用不完整，不接进对话
        if (!outcome.discard) messages.push({ role: "assistant", content: message.content as ContentBlockParam[] });
        messages.push(outcome.reply);
      }
    }
    const code = withFileHeader(result.shader, job.shaderPath, target, course);
    view.translated({
      summary: result.summary,
      problems: result.problems,
      notes: [...unityCourseNotes(target, course), ...(model ? unityModelNotes(source) : []), ...unityChannelNotes(source, job.channels(), course), ...result.notes],
      howTo: unityHowTo(target, course, model),
      code,
      save: () => job.save(unityFilePath(job.shaderPath, target, course), code),
      retry: job.retry,
    });
  } catch (err) {
    view.fail(err instanceof Cancelled ? "已停止，没有翻译结果" : errorText(err), job.retry);
  } finally {
    job.onBusy(false);
  }
}

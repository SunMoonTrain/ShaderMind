/**
 * 解读模型的一次回复：能不能应用，不能应用时回给它什么。纯函数，不碰编辑器，方便测试。
 */
import { schemaFailed, type Message, type MessageParam } from "./api";
import { applyEdits, describeFailure, type AppliedEdit, type Change, type EditBlock } from "./patch";
import {
  CHECK_FRAME_TOOL,
  TRUNCATED_EDIT_FEEDBACK,
  WRITE_SHADER_TOOL,
  currentCodeBlock,
  patchFailureFeedback,
  type CheckFrameInput,
  type EditShaderInput,
  type WriteShaderInput,
} from "./prompt";

export type ToolName = "edit_shader" | "write_shader" | "check_frame";

/**
 * 模型一次回复的结论：可以应用 / 回传原因让它重给 / 没法继续。
 * check 只在 check_frame 的回复里有：自检是否符合、看出的问题；不符合且给了修改块时 code / changes 是改后的代码。
 */
export type Outcome =
  | {
      kind: "done";
      toolUseId: string;
      code: string;
      changes: Change[] | null;
      summary: string;
      applied: AppliedEdit[];
      check?: { matches: boolean; problems: string };
    }
  // discard：这条回复被截断了或者格式不合要求，里面的工具调用不完整，不能接进对话
  | { kind: "retry"; reason: string; reply: MessageParam; discard?: boolean }
  | { kind: "fail"; reason: string };

/** 模型偶尔会把代码包在 ``` 里，只剥掉最外层这一对。 */
function stripFence(code: string): string {
  const m = /^\s*```[\w-]*\n([\s\S]*?)\n?```\s*$/.exec(code);
  return m ? m[1] : code;
}

/** 已有代码是带「行号| 」前缀发给模型的，整段写回来时可能连前缀一起抄：每一行都带才剥，正常的 GLSL 不会这样开头。 */
function stripLineNumbers(code: string): string {
  const lines = code.split("\n");
  if (!lines.every((line) => !line.trim() || /^\s*\d+\|( |$)/.test(line))) return code;
  return lines.map((line) => line.replace(/^\s*\d+\| ?/, "")).join("\n");
}

function isEditBlock(value: unknown): value is EditBlock {
  const v = value as Partial<EditBlock> | null;
  return !!v && typeof v.old === "string" && typeof v.new === "string" && typeof v.explain === "string";
}

const summaryOf = (summary: unknown) => (typeof summary === "string" && summary.trim()) || "（模型没有给出说明）";

/**
 * source 是修改块要对照的代码；allowed 是这一步能用的工具（不一定等于请求里声明的全部工具，
 * 比如从空编辑器开始的请求都声明了，但第一步只能 write_shader）。
 */
export function interpret(message: Message, source: string, allowed: readonly ToolName[]): Outcome {
  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category;
    return { kind: "fail", reason: `模型拒绝了这个请求${category ? `（类别：${category}）` : ""}` };
  }
  if (message.stop_reason === "max_tokens") {
    const used = `写到 ${message.usage.output_tokens.toLocaleString("en-US")} token`;
    const cut = message.content.find((block) => block.type === "tool_use");
    // 修改块要把新旧代码各写一遍，放不下时换成整段写还有机会；整段都放不下，同样的上限再来一次也一样
    if (cut?.type === "tool_use" && cut.name === "edit_shader" && allowed.includes("write_shader") && source.trim()) {
      return {
        kind: "retry",
        discard: true,
        reason: `修改块${used} 超过了「单次回复上限」，被截断了`,
        reply: { role: "user", content: [{ type: "text", text: TRUNCATED_EDIT_FEEDBACK }] },
      };
    }
    // 一个工具调用都没有：思考就把上限用完了。上限再调大也常常一样，降低思考强度更管用
    if (!cut) {
      return {
        kind: "fail",
        reason: `模型还没开始写代码，思考就${used}，用完了「单次回复上限」，这一步没有应用。把标题栏的思考强度调低一档（比如从「最高」调到「高」）通常就能解决；也可以在设置里调大上限，或者打开「任务预算」（模型会保证写出代码，但想得少一些）`,
      };
    }
    return { kind: "fail", reason: `回复${used} 超过了「单次回复上限」，被截断了，这一步没有应用。可以在设置里调大后重发` };
  }

  const expected = allowed.join(" 或 ");
  if (schemaFailed(message)) {
    return {
      kind: "retry",
      discard: true,
      reason: "模型的回复不符合工具的参数格式，作废了",
      reply: { role: "user", content: [{ type: "text", text: `你上一次的回复不符合工具的参数格式，没有应用。请重新调用 ${expected}，参数按工具定义填写。` }] },
    };
  }
  const use = message.content.find((block) => block.type === "tool_use");
  if (!use || use.type !== "tool_use") {
    const text = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();
    return {
      kind: "retry",
      reason: `模型没有调用工具${text ? `，它的回复：${text}` : ""}`,
      reply: { role: "user", content: [{ type: "text", text: `你没有调用工具，代码没有改。请调用 ${expected}。` }] },
    };
  }

  const toolError = (reason: string, feedback: string): Outcome => ({
    kind: "retry",
    reason,
    reply: { role: "user", content: [{ type: "tool_result", tool_use_id: use.id, is_error: true, content: feedback }] },
  });

  if (!(allowed as readonly string[]).includes(use.name)) {
    if (use.name === WRITE_SHADER_TOOL.name && source.trim() && !allowed.includes("check_frame")) {
      return toolError("模型想整段重写已有的代码", `这一步不能整段重写，这次没有应用。请调用 ${expected}，只改需要改的地方。`);
    }
    if (use.name === "edit_shader" && !source.trim()) {
      return toolError("编辑器是空的，模型却给了修改块", `编辑器是空的，没有可以修改的代码。请调用 ${expected} 给出完整代码。`);
    }
    return toolError(`模型调用了这一步不能用的工具 ${use.name}`, `这一步只能用 ${expected}。`);
  }

  if (use.name === CHECK_FRAME_TOOL.name) {
    const input = use.input as Partial<CheckFrameInput>;
    if (typeof input.matches !== "boolean" || typeof input.problems !== "string" || !Array.isArray(input.edits) || !input.edits.every(isEditBlock)) {
      return toolError(
        "check_frame 的参数格式不对",
        "参数格式不对：matches 是布尔值，problems 是字符串，edits 是 {old, new, explain} 的数组。",
      );
    }
    const problems = input.problems.trim() || (input.matches ? "无" : "（模型没有写出问题）");
    const check = { matches: input.matches, problems };
    // 符合，或者不符合但没给修改块：代码不动
    if (input.matches || input.edits.length === 0) {
      return { kind: "done", toolUseId: use.id, code: source, changes: [], summary: problems, applied: [], check };
    }
    const result = applyEdits(source, input.edits);
    if (!result.ok) {
      return toolError(
        `自检给的修改块对不上（${result.failures.map(describeFailure).join("；")}）`,
        // 自检时没有发完整代码，对不上时补上，重给才有依据
        `${patchFailureFeedback(result.failures, input.edits).replace("前面给出的当前代码", "下面的当前代码").replace("重新调用 edit_shader", "重新调用 check_frame")}\n\n${currentCodeBlock(source)}`,
      );
    }
    return { kind: "done", toolUseId: use.id, code: result.code, changes: result.changes, summary: problems, applied: result.applied, check };
  }

  if (use.name === WRITE_SHADER_TOOL.name) {
    const input = use.input as Partial<WriteShaderInput>;
    if (typeof input.code !== "string" || !input.code.trim()) {
      return toolError("write_shader 的参数不完整", "参数不完整：code 必须是非空的完整着色器源码。");
    }
    return {
      kind: "done",
      toolUseId: use.id,
      code: stripLineNumbers(stripFence(input.code)),
      changes: null,
      summary: summaryOf(input.summary),
      applied: [],
    };
  }

  const input = use.input as Partial<EditShaderInput>;
  if (!Array.isArray(input.edits) || !input.edits.every(isEditBlock)) {
    return toolError("edit_shader 的参数格式不对", "参数格式不对：edits 必须是 {old, new, explain} 的数组。");
  }
  const result = applyEdits(source, input.edits);
  if (!result.ok) {
    return toolError(
      `修改块对不上（${result.failures.map(describeFailure).join("；")}）`,
      patchFailureFeedback(result.failures, input.edits),
    );
  }
  return {
    kind: "done",
    toolUseId: use.id,
    code: result.code,
    changes: result.changes,
    summary: summaryOf(input.summary),
    applied: result.applied,
  };
}

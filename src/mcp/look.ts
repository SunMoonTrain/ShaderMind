/** 「看」：把 ShaderMind 现在的样子写成一段文字给 Claude。纯函数，不碰界面 */
import type { SlotInfo } from "../channels";
import type { ShaderDiagnostic } from "../glsl";
import { McpError } from "./error";

export interface TabInfo {
  /** 从 1 开始、只增不减，这次运行期间不变 */
  id: number;
  name: string;
  path: string | null;
  dirty: boolean;
  active: boolean;
  /** Claude 放的，还没存成文件 */
  claude: boolean;
  /** 编辑器里现在的代码，包括没保存的 */
  source: string;
}

/** 当前标签的编译情况。stale：手上的结果不是这份代码的 */
export type CompileState = { kind: "done"; diagnostics: ShaderDiagnostic[] } | { kind: "stale" } | { kind: "gpuLost" };

export interface LookState {
  version: string;
  dev: boolean;
  course: boolean;
  tabs: TabInfo[];
  compile: CompileState;
  slots: SlotInfo[];
  /** model：画面是 3D 模型时，哪个模型、从哪边看；画平面时是 null */
  preview: { width: number; height: number; time: number; paused: boolean; model: string | null };
}

/** 一条报错写成一行；没有行号的（比如链接失败）不写行号 */
export function describeDiagnostic(d: ShaderDiagnostic): string {
  return `${d.severity === "warning" ? "警告" : "错误"}${d.line === null ? "" : `，第 ${d.line} 行`}：${d.message}`;
}

function describeTab(tab: TabInfo): string {
  const where = tab.claude
    ? `Claude 放的，还没存成文件，用户${tab.dirty ? "改过" : "没改过"}`
    : `${tab.path ?? "还没存成文件"}，${tab.dirty ? "有没保存的改动" : "没有没保存的改动"}`;
  return `- ${tab.id}「${tab.name}」${tab.active ? "（当前）" : ""}：${where}`;
}

function describeCompile(state: CompileState): string {
  if (state.kind === "gpuLost") return "显卡刚重置，等恢复后再看，不是代码的问题";
  if (state.kind === "stale") return "还没编完，手上的结果不是这份代码的，过一秒再看";
  if (!state.diagnostics.length) return "通过";
  return ["没通过", ...state.diagnostics.map((d) => `- ${describeDiagnostic(d)}`)].join("\n");
}

/** 一个纹理槽现在是什么。看、拍、放说的是同一句话 */
export function describeSlot(slot: SlotInfo): string {
  if (slot.path === null) return "空";
  if (slot.image === null) return `读不出来：${slot.path}`;
  return `${slot.path}，${slot.width}×${slot.height}，${slot.wrap}，${slot.filter}`;
}

/** 列出所有标签；编号写错时也用它告诉 Claude 现在有哪些 */
export function listTabs(tabs: TabInfo[]): string {
  return tabs.map(describeTab).join("\n");
}

/** 按编号找标签；不给编号就是当前的 */
export function findTab(tabs: TabInfo[], id: number | undefined): TabInfo {
  const tab = id === undefined ? tabs.find((t) => t.active) : tabs.find((t) => t.id === id);
  if (!tab) throw new McpError(`没有 ${id} 号标签。现在有这些：\n${listTabs(tabs)}`);
  return tab;
}

export function look(state: LookState, id: number | undefined, withCode: boolean): string {
  const tab = findTab(state.tabs, id);
  const { width, height, time, paused, model } = state.preview;
  const parts = [
    `ShaderMind ${state.version}${state.dev ? "（开发版）" : ""}，现在是${
      state.course ? "课程模式：用户眼前是课程，下面说的都是自由模式的标签" : "自由模式"
    }`,
    `标签：\n${listTabs(state.tabs)}`,
    `「${tab.name}」的编译：${tab.active ? describeCompile(state.compile) : "没编译（只编当前标签），不要当成通过"}`,
    `纹理槽：\n${state.slots.map((slot, i) => `- iChannel${i}：${describeSlot(slot)}`).join("\n")}`,
    `预览：${width}×${height}，iTime ${time.toFixed(2)} 秒，${paused ? "暂停着" : "在播放"}${model ? `。画的是 3D 模型：${model}（shadermind_shoot 拍的固定是球和默认视角）` : ""}`,
  ];
  if (withCode) parts.push(`${tab.id}「${tab.name}」的代码：\n\`\`\`glsl\n${tab.source}\n\`\`\``);
  return parts.join("\n\n");
}

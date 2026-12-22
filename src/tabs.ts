/**
 * 多文件标签页的纯逻辑：配置里的标签怎么收敛成合法值、关掉一个标签后该停在哪个、重命名的文件名检查。
 * 不碰编辑器和 Tauri，方便单测；main.ts 用它们。
 */
import { isShaderFile } from "./explorer";

/** Claude 放进来的标签记着的东西；存成文件以后就没有了 */
export interface ClaudeMark {
  /** Claude 当初给的名字 */
  given: string;
  /** 标签上显示的名字 */
  shown: string;
  /** 上次放进去以后编辑器里的内容：和现在的不一样就是用户改过 */
  source: string;
  /** 放的先后，越大越新 */
  seq: number;
}

/** 配置里存的一个标签 */
export interface TabConfig {
  /** 对应的文件；还没保存过的「未命名」为 null */
  path: string | null;
  /** 关掉应用时编辑器里的代码（没保存的改动也能恢复） */
  source: string;
  /** 有没有改过没保存 */
  dirty: boolean;
  /** 光标位置（文档里的偏移量），恢复时超出文档长度会被夹住 */
  cursor: number;
  /** Claude 放的，还没存成文件 */
  claude?: ClaudeMark;
}

export interface TabsConfig {
  tabs: TabConfig[];
  /** 当前标签在 tabs 里的下标 */
  activeTab: number;
}

/** 标签最多恢复这么多个，防止配置被改坏时一次开出几百个 */
export const MAX_TABS = 50;

function sanitizeClaude(value: unknown, migrate: (source: string) => string): ClaudeMark | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { given, shown, source, seq } = value as Record<string, unknown>;
  if (typeof given !== "string" || !given || typeof shown !== "string" || !shown || typeof source !== "string") return undefined;
  return { given, shown, source: migrate(source), seq: typeof seq === "number" && Number.isFinite(seq) ? seq : 0 };
}

function sanitizeTab(value: unknown, migrate: (source: string) => string): TabConfig | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.source !== "string") return null;
  const path = typeof raw.path === "string" && raw.path ? raw.path : null;
  const cursor = typeof raw.cursor === "number" && Number.isFinite(raw.cursor) ? Math.max(0, Math.floor(raw.cursor)) : 0;
  const source = migrate(raw.source);
  const claude = path === null ? sanitizeClaude(raw.claude, migrate) : undefined;
  if (claude) return { path, source, dirty: source !== claude.source, cursor, claude };
  return { path, source, dirty: raw.dirty === true, cursor };
}

/**
 * 配置里的标签收敛成合法值。旧版配置没有 tabs，只有 source / shaderPath：当成只开了一个标签。
 * 同一个文件出现两次只留第一个；一个合法的都没有时退回旧字段。
 */
export function sanitizeTabs(
  raw: Record<string, unknown>,
  fallback: { source: string; shaderPath: string | null },
  migrate: (source: string) => string = (s) => s,
): TabsConfig {
  const legacy: TabsConfig = {
    tabs: [{ path: fallback.shaderPath, source: fallback.source, dirty: false, cursor: 0 }],
    activeTab: 0,
  };
  if (!Array.isArray(raw.tabs)) return legacy;

  const tabs: TabConfig[] = [];
  /** 原下标 → 新下标：去掉坏的和重复的之后，activeTab 要跟着挪 */
  const remap = new Map<number, number>();
  raw.tabs.forEach((value, i) => {
    if (tabs.length >= MAX_TABS) return;
    const tab = sanitizeTab(value, migrate);
    if (!tab) return;
    const same = tab.path === null ? -1 : tabs.findIndex((t) => t.path !== null && samePath(t.path, tab.path!));
    if (same >= 0) {
      remap.set(i, same);
      return;
    }
    remap.set(i, tabs.length);
    tabs.push(tab);
  });
  if (tabs.length === 0) return legacy;

  const wanted = typeof raw.activeTab === "number" ? remap.get(raw.activeTab) : undefined;
  return { tabs, activeTab: wanted ?? 0 };
}

/**
 * 关掉 closing 之后该停在哪个标签（返回关掉以后的下标）。关的不是当前的：当前的不变（下标可能前移一位）；
 * 关的是当前的：停在右边那个，没有右边就停在左边那个。关完一个不剩时返回 -1（调用方新开一个「未命名」）。
 */
export function activeAfterClose(count: number, active: number, closing: number): number {
  if (count <= 1) return -1;
  if (closing < active) return active - 1;
  if (closing > active) return active;
  return closing < count - 1 ? closing : closing - 1;
}

/** Ctrl+Tab / Ctrl+Shift+Tab：往后 / 往前换一个，首尾相接 */
export function cycleIndex(count: number, active: number, step: number): number {
  if (count <= 0) return 0;
  return (((active + step) % count) + count) % count;
}

/** 两个路径是不是同一个文件：Windows 的路径不分大小写，斜杠正反都行 */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return norm(a) === norm(b);
}

/** 文件名里不能有的字符（Windows 的规则，也挡掉了 macOS / Linux 不允许的 /） */
const INVALID_NAME = /[<>:"/\\|?*\u0000-\u001f]/;
/** Windows 保留的设备名，不分大小写，带不带扩展名都不行 */
const RESERVED_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

/** 检查重命名时输入的文件名；合法返回 null，否则返回给用户看的原因 */
export function fileNameError(name: string): string | null {
  if (!name.trim()) return "文件名不能为空";
  if (name !== name.trim()) return "文件名前后不能有空格";
  if (INVALID_NAME.test(name)) return '文件名里不能有 \\ / : * ? " < > | 这些字符';
  if (/\.$/.test(name)) return "文件名不能以点结尾";
  if (name === "." || name === "..") return "不能用这个文件名";
  if (RESERVED_NAME.test(name)) return "这是 Windows 保留的名字，换一个";
  return null;
}

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
}

/**
 * 重命名后的完整路径：文件夹不变，只换最后的文件名，分隔符沿用原路径里的。
 * 输入的名字没写扩展名时沿用原来的（「wave」→「wave.glsl」）。
 */
export function renamedPath(oldPath: string, newName: string): string {
  const cut = Math.max(oldPath.lastIndexOf("/"), oldPath.lastIndexOf("\\"));
  const dir = cut >= 0 ? oldPath.slice(0, cut + 1) : "";
  const oldName = oldPath.slice(cut + 1);
  const name = extension(newName) ? newName : newName + extension(oldName);
  return dir + name;
}

/**
 * 重命名前在已打开的标签里查冲突：新路径已经在别的标签里打开着就不能改（磁盘上的冲突由 Rust 侧的 rename_file 挡）。
 * 返回给用户看的原因，没冲突返回 null。
 */
export function openTabConflict(paths: (string | null)[], self: number, target: string): string | null {
  const other = paths.findIndex((p, i) => i !== self && p !== null && samePath(p, target));
  return other >= 0 ? "这个文件已经在另一个标签里打开了" : null;
}

// ------------------------------------------------------------ Claude 放进来的标签

const MAX_TAB_NAME = 60;

/** Claude 给的标签名（已经去掉头尾空格）行不行；行就返回 null */
export function tabNameError(name: string): string | null {
  if (!name) return "名字是空的";
  if ([...name].length > MAX_TAB_NAME) return `名字超过 ${MAX_TAB_NAME} 个字`;
  if (/[\r\n]/.test(name)) return "名字里有换行";
  return null;
}

/** 放的那一刻，一个标签是什么样 */
export interface PlaceCandidate {
  /** 标签上显示的名字 */
  name: string;
  /** 不是 Claude 放的就没有 */
  claude?: ClaudeMark;
  /** 用户改过，或者正在用它：不能换掉里面的内容 */
  keep: boolean;
}

/**
 * Claude 要放一个叫 name 的：更新哪个标签（下标），还是新开一个、叫什么。
 * 只在 Claude 放的里面找同名的（当初给的名字或显示的名字），看最后放的那个；它不能动就另开。
 */
export function placeFromClaude(name: string, tabs: readonly PlaceCandidate[]): { update: number } | { given: string; shown: string } {
  let last = -1;
  tabs.forEach(({ claude }, i) => {
    if (!claude || (claude.given !== name && claude.shown !== name)) return;
    if (last < 0 || claude.seq > tabs[last].claude!.seq) last = i;
  });
  if (last >= 0 && !tabs[last].keep) return { update: last };
  const given = last >= 0 ? tabs[last].claude!.given : name;
  const taken = (shown: string) => tabs.some((tab) => tab.name === shown);
  let shown = name;
  for (let n = 2; taken(shown); n++) shown = `${given} ${n}`;
  return { given, shown };
}

/** 另存为时的默认文件名：不能当文件名的字符换成空格，没有着色器的扩展名就补上 */
export function defaultFileName(shown: string): string {
  const cleaned = shown.replace(new RegExp(INVALID_NAME, "g"), " ").trim();
  const name = isShaderFile(cleaned) ? cleaned : `${cleaned}.glsl`;
  return cleaned && !fileNameError(name) ? name : "shader.glsl";
}

/** 重命名输入框里默认选中的部分：扩展名前面那段（和 VS Code 一样） */
export function stemSelection(name: string): [number, number] {
  const dot = name.lastIndexOf(".");
  return [0, dot > 0 ? dot : name.length];
}

/**
 * 多文件标签页的纯逻辑：配置里的标签怎么收敛成合法值、关掉一个标签后该停在哪个、重命名的文件名检查。
 * 不碰编辑器和 Tauri，方便单测；main.ts 用它们。
 */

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
}

export interface TabsConfig {
  tabs: TabConfig[];
  /** 当前标签在 tabs 里的下标 */
  activeTab: number;
}

/** 标签最多恢复这么多个，防止配置被改坏时一次开出几百个 */
export const MAX_TABS = 50;

function sanitizeTab(value: unknown, migrate: (source: string) => string): TabConfig | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.source !== "string") return null;
  const path = typeof raw.path === "string" && raw.path ? raw.path : null;
  const cursor = typeof raw.cursor === "number" && Number.isFinite(raw.cursor) ? Math.max(0, Math.floor(raw.cursor)) : 0;
  return { path, source: migrate(raw.source), dirty: raw.dirty === true, cursor };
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

/** 重命名输入框里默认选中的部分：扩展名前面那段（和 VS Code 一样） */
export function stemSelection(name: string): [number, number] {
  const dot = name.lastIndexOf(".");
  return [0, dot > 0 ? dot : name.length];
}

/**
 * 文件浏览侧边栏的纯逻辑：路径的上一级 / 拼接、目录条目的过滤和排序、配置收敛。
 * 不碰 DOM 和 Tauri，方便单测；界面在 ui/explorer-panel.ts。
 */

/** 能当着色器打开的扩展名（和 Rust 侧 file_open.rs 的 SHADER_EXTENSIONS 一致），「打开」对话框也用它 */
export const SHADER_EXTENSIONS = ["glsl", "frag", "fs", "fsh", "txt"];

/** 侧边栏宽度（像素） */
export const EXPLORER_WIDTH = { min: 160, max: 480, default: 240 };

/** list_dir 返回的一项 */
export interface DirEntry {
  name: string;
  dir: boolean;
}

/** 侧边栏要显示的一项：kind 决定图标和能不能点 */
export interface ExplorerItem {
  name: string;
  kind: "dir" | "shader" | "other";
}

export function isShaderFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && SHADER_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
}

/** 路径开头不能再往上走的那段：「C:\」「\\server\share\」「/」；相对路径没有，返回 "" */
function rootOf(path: string): string {
  const drive = /^[a-zA-Z]:[\\/]?/.exec(path);
  if (drive) return drive[0].length === 2 ? drive[0] + "\\" : drive[0];
  const unc = /^[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?/.exec(path);
  if (unc) return unc[0];
  return /^[\\/]/.test(path) ? path[0] : "";
}

/** 去掉末尾多余的分隔符，根（「C:\」「/」）保持原样 */
function trimTrailing(path: string): string {
  const root = rootOf(path);
  let end = path.length;
  while (end > root.length && /[\\/]/.test(path[end - 1])) end--;
  return path.slice(0, Math.max(end, root.length));
}

/** 已经到根了（没有上一级） */
export function isRoot(path: string): boolean {
  return parentDir(path) === null;
}

/**
 * 上一级文件夹；已经是根（「C:\」「/」「\\server\share」）或者没有上一级时返回 null。
 * 「C:\a」的上一级是「C:\」，「/a」的上一级是「/」，分隔符沿用原路径里的。
 */
export function parentDir(path: string): string | null {
  const trimmed = trimTrailing(path);
  const root = rootOf(trimmed);
  if (trimmed.length <= root.length) return null;
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < root.length) return root || null;
  return trimmed.slice(0, cut);
}

/** 文件所在的文件夹 */
export function dirOf(filePath: string): string | null {
  return parentDir(filePath);
}

/** 文件夹 + 名字；分隔符跟着文件夹路径走（里面有反斜杠就用反斜杠） */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") || /^[a-zA-Z]:$/.test(dir) ? "\\" : "/";
  return /[\\/]$/.test(dir) ? dir + name : dir + sep + name;
}

/** 比较用：斜杠统一成反斜杠、去掉末尾分隔符、不分大小写（和 tabs.ts 的 samePath 同一套规则） */
const normPath = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/** path 就是 dir，或者在 dir 里面（任意层） */
export function isInside(path: string, dir: string): boolean {
  const p = normPath(path);
  const d = normPath(dir);
  return p === d || p.startsWith(d + "\\");
}

/**
 * from 改名或移动成 to 之后，path 变成什么：就是 from 本身，或者在 from 这个文件夹里面的，换掉前面那段；
 * 不受影响的返回 null。（重命名、移动以后更新打开着的标签用）
 */
export function remapPath(path: string, from: string, to: string): string | null {
  if (!isInside(path, from)) return null;
  const rest = path.replace(/[\\/]+$/, "").slice(from.replace(/[\\/]+$/, "").length);
  return to.replace(/[\\/]+$/, "") + rest;
}

/** 把 from（文件或文件夹）移进 dir 之前检查：能移返回 null，不能返回给用户看的原因 */
export function moveError(from: string, dir: string): string | null {
  const parent = parentDir(from);
  if (parent && normPath(parent) === normPath(dir)) return "已经在这个文件夹里了";
  if (isInside(dir, from)) return "不能把文件夹移到它自己里面";
  return null;
}

/**
 * 「保留两者」时给移过去的那个起的新名字：和 Windows 资源管理器一样在扩展名前加「 (2)」「 (3)」……，
 * 挑 taken 里没有的（不分大小写）。本来就带「 (n)」的接着往上数。文件夹不拆扩展名。
 */
export function uniqueName(name: string, taken: string[], isDir = false): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  const dot = isDir ? -1 : name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : "";
  const stem = (dot > 0 ? name.slice(0, dot) : name).replace(/ \(\d+\)$/, "");
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** 标题上显示的文件夹名：最后一段；根就显示根本身（「C:\」「/」） */
export function dirLabel(path: string): string {
  const trimmed = trimTrailing(path);
  const root = rootOf(trimmed);
  if (trimmed.length <= root.length) return root || trimmed;
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return trimmed.slice(cut + 1);
}

/** 按名字排的比较：不分大小写，数字按数值（wave2 在 wave10 前面） */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * list_dir 的结果变成要显示的列表：去掉点开头的隐藏文件（.git、.DS_Store），
 * 文件夹在前，然后按名字排；文件按扩展名分成着色器和其它。
 */
export function toItems(entries: DirEntry[]): ExplorerItem[] {
  return entries
    .filter((e) => e.name && !e.name.startsWith("."))
    .map((e): ExplorerItem => ({ name: e.name, kind: e.dir ? "dir" : isShaderFile(e.name) ? "shader" : "other" }))
    .sort((a, b) => Number(b.kind === "dir") - Number(a.kind === "dir") || collator.compare(a.name, b.name));
}

// ---------------------------------------------------------------- 搜索

/** 当前文件夹和子文件夹里的一项（搜索用的索引） */
export interface IndexEntry {
  name: string;
  kind: ExplorerItem["kind"];
  /** 完整路径 */
  path: string;
  /** 所在文件夹相对当前文件夹的路径，用「/」连；就在当前文件夹里的是 "" */
  rel: string;
  /** 当前文件夹里的是 0，子文件夹里的是 1，依此类推 */
  depth: number;
}

/** 往下最多走多少层、最多列多少个文件夹、最多显示多少条结果：防止在盘符根上搜把整个盘扫一遍 */
export const SEARCH_LIMITS = { maxDepth: 8, maxDirs: 2000, maxResults: 200 };

/** 不往里搜的文件夹（点开头的已经被 toItems 去掉了） */
const SKIP_DIRS = new Set(["node_modules", "$recycle.bin", "system volume information"]);

/**
 * 从 root 往下一层一层列文件夹（先列浅的），每列完一个就把新条目交给 onEntries，界面可以边搜边出结果。
 * cancelled() 返回 true 时停下（换了文件夹、又改了搜索词）。列不出来的子文件夹（没权限）跳过。
 * 返回 complete：false 表示碰到了层数或文件夹数的上限，没搜完。
 */
export async function walkDir(
  root: string,
  listDir: (path: string) => Promise<DirEntry[]>,
  options: {
    onEntries: (entries: IndexEntry[]) => void;
    cancelled?: () => boolean;
    maxDepth?: number;
    maxDirs?: number;
  },
): Promise<{ complete: boolean }> {
  const { onEntries, cancelled = () => false, maxDepth = SEARCH_LIMITS.maxDepth, maxDirs = SEARCH_LIMITS.maxDirs } = options;
  const queue: { path: string; rel: string; depth: number }[] = [{ path: root, rel: "", depth: 0 }];
  let listed = 0;
  let complete = true;
  while (queue.length > 0) {
    if (cancelled()) return { complete: false };
    if (listed >= maxDirs) return { complete: false };
    const dir = queue.shift()!;
    listed++;
    let items: ExplorerItem[];
    try {
      items = toItems(await listDir(dir.path));
    } catch (err) {
      // 当前文件夹本身列不出来要报出去；子文件夹列不出来（没权限）就跳过
      if (dir.depth === 0) throw err;
      continue;
    }
    if (cancelled()) return { complete: false };
    const entries = items.map((item) => ({
      name: item.name,
      kind: item.kind,
      path: joinPath(dir.path, item.name),
      rel: dir.rel,
      depth: dir.depth,
    }));
    for (const entry of entries) {
      if (entry.kind !== "dir" || SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      if (dir.depth + 1 > maxDepth) complete = false;
      else queue.push({ path: entry.path, rel: dir.rel ? `${dir.rel}/${entry.name}` : entry.name, depth: dir.depth + 1 });
    }
    onEntries(entries);
  }
  return { complete };
}

/** 名字里匹配上的那段，用来高亮；通配符搜索时整段不高亮（start === end） */
export interface NameMatch {
  start: number;
  end: number;
}

/**
 * 名字和搜索词匹配吗：不分大小写；搜索词里有 * 或 ? 时按通配符匹配整个名字（「*.frag」），否则是包含。
 */
export function matchName(query: string, name: string): NameMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const lower = name.toLowerCase();
  if (/[*?]/.test(q)) {
    const pattern = q.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
    return new RegExp(`^${pattern}$`).test(lower) ? { start: 0, end: 0 } : null;
  }
  const start = lower.indexOf(q);
  return start < 0 ? null : { start, end: start + q.length };
}

export interface SearchResult extends IndexEntry {
  match: NameMatch;
}

/**
 * 在索引里搜：名字正好等于搜索词的排最前，然后是开头就匹配的，再按层数（浅的在前）、名字排。
 * 最多返回 limit 条，total 是一共匹配了多少条。
 */
export function searchIndex(index: IndexEntry[], query: string, limit = SEARCH_LIMITS.maxResults): { results: SearchResult[]; total: number } {
  const q = query.trim().toLowerCase();
  const matched: SearchResult[] = [];
  for (const entry of index) {
    const match = matchName(q, entry.name);
    if (match) matched.push({ ...entry, match });
  }
  const rank = (r: SearchResult) => (r.name.toLowerCase() === q ? 0 : r.match.start === 0 && r.match.end > 0 ? 1 : 2);
  matched.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.depth - b.depth ||
      collator.compare(a.rel, b.rel) ||
      Number(b.kind === "dir") - Number(a.kind === "dir") ||
      collator.compare(a.name, b.name),
  );
  return { results: matched.slice(0, limit), total: matched.length };
}

export interface ExplorerConfig {
  explorerOpen: boolean;
  explorerWidth: number;
  /** 上次浏览的文件夹；当前标签没保存过时显示它 */
  explorerDir: string | null;
}

export function sanitizeExplorer(raw: Record<string, unknown>): ExplorerConfig {
  const width = typeof raw.explorerWidth === "number" && Number.isFinite(raw.explorerWidth) ? raw.explorerWidth : EXPLORER_WIDTH.default;
  return {
    // 没有这个字段（旧版配置）时默认展开
    explorerOpen: raw.explorerOpen !== false,
    explorerWidth: clampWidth(width),
    explorerDir: typeof raw.explorerDir === "string" && raw.explorerDir ? raw.explorerDir : null,
  };
}

export function clampWidth(width: number): number {
  return Math.round(Math.min(Math.max(width, EXPLORER_WIDTH.min), EXPLORER_WIDTH.max));
}

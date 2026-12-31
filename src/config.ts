import { invoke } from "@tauri-apps/api/core";
import type { UnityTarget } from "./ai/unity";
import { CHANNEL_COUNT, type FilterMode, type WrapMode } from "./renderer";
import { DEFAULT_SHADER } from "./glsl";
import { sanitizeExplorer, type DirEntry, type ExplorerConfig } from "./explorer";
import { sanitizeView, type ModelView } from "./model/orbit";
import { sanitizeTabs, type TabConfig } from "./tabs";
import { AI_PANEL_RATIO, DEFAULT_SETTINGS, sanitizeSettings, type EditorSettings, type FormulaDetail, type FormulaRect, type FormulaTab } from "./settings";

/** 单个纹理槽的持久化内容 —— 只存路径，不存图片数据。 */
export interface ChannelConfig {
  path: string;
  wrap: WrapMode;
  filter: FilterMode;
}

/** 文件浏览侧边栏的字段（展开没有、宽度、上次浏览的文件夹）见 ExplorerConfig */
export interface AppConfig extends ExplorerConfig {
  /** 编辑器中的着色器源码（即使没保存成文件也能恢复现场）。 */
  source: string;
  /** 最近一次打开 / 保存的 .glsl 路径。 */
  shaderPath: string | null;
  /** 打开着的标签（多文件）。source / shaderPath 仍写当前标签的，旧版本读得懂 */
  tabs: TabConfig[];
  /** 当前标签在 tabs 里的下标 */
  activeTab: number;
  channels: (ChannelConfig | null)[];
  paused: boolean;
  /** 左侧编辑区占窗口宽度的比例，0~1。 */
  editorRatio: number;
  /** 画布比例 [宽, 高]，模拟特效所贴面片的形状；null 表示填满预览区。 */
  canvasAspect: [number, number] | null;
  /** 模型模式的模型、视角、光，所有文件共用 */
  modelView: ModelView;
  /** AI 助手面板占编辑区高度的比例 */
  aiPanelRatio: number;
  /** AI 助手的「附上当前画面」勾没勾 */
  aiAttachFrame: boolean;
  /** AI 助手的一键翻译选的是贴物体还是全屏 */
  aiTranslateTarget: UnityTarget;
  /** 公式浮窗开着没有 */
  formulaOpen: boolean;
  /**
   * 公式浮窗的位置和大小；没有拖过时是 null，默认贴着主窗口底边。
   * 0.3.5 以前存在 formulaRect 里，那是竖窗口的位置，不再读
   */
  formulaWindow: FormulaRect | null;
  /** 依赖图里内容面板拖成了多大 */
  formulaDetail: FormulaDetail;
  /** 公式浮窗显示哪个页签 */
  formulaPanelTab: FormulaTab;
  /** 编辑器外观与行为设置 */
  settings: EditorSettings;
}

export function defaultConfig(): AppConfig {
  return {
    source: DEFAULT_SHADER,
    shaderPath: null,
    tabs: [{ path: null, source: DEFAULT_SHADER, dirty: false, cursor: 0 }],
    activeTab: 0,
    channels: Array(CHANNEL_COUNT).fill(null),
    paused: false,
    editorRatio: 0.5,
    canvasAspect: null,
    modelView: sanitizeView(null),
    aiPanelRatio: AI_PANEL_RATIO.default,
    aiAttachFrame: false,
    aiTranslateTarget: "object",
    formulaOpen: false,
    formulaWindow: null,
    formulaDetail: { width: null, ratio: null },
    formulaPanelTab: "graph",
    settings: { ...DEFAULT_SETTINGS },
    ...sanitizeExplorer({}),
  };
}

function sanitizeAspect(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [w, h] = value;
  if (typeof w !== "number" || typeof h !== "number" || !(w > 0) || !(h > 0)) return null;
  const ratio = w / h;
  return ratio >= 0.05 && ratio <= 20 ? [w, h] : null;
}

function sanitizeRect(value: unknown): FormulaRect | null {
  if (!value || typeof value !== "object") return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return { x, y, width, height } as FormulaRect;
}

function sanitizeDetail(value: unknown): FormulaDetail {
  const { width, ratio } = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    width: typeof width === "number" && width > 0 && Number.isFinite(width) ? width : null,
    ratio: typeof ratio === "number" && ratio > 0 && ratio < 1 ? ratio : null,
  };
}

function sanitizeChannel(value: unknown): ChannelConfig | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.path !== "string" || !raw.path) return null;
  return {
    path: raw.path,
    wrap: raw.wrap === "clamp" ? "clamp" : "repeat",
    filter: raw.filter === "nearest" ? "nearest" : "linear",
  };
}

/**
 * 改成 Shadertoy 写法之前的示例代码（FNV-1a 哈希）。旧示例用的是 vec2 的 iResolution / iMouse，
 * 在新版里编译不过；没改动过的旧示例在读配置时直接换成新示例，改过的保持原样。
 */
const LEGACY_DEFAULT_HASHES = new Set(["24fa260e"]);

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

function migrateSource(source: string): string {
  return LEGACY_DEFAULT_HASHES.has(fnv1a(source.replace(/\r\n/g, "\n"))) ? DEFAULT_SHADER : source;
}

/** 磁盘上的配置可能来自旧版本或被手工改坏，这里逐字段收敛到合法值。 */
function sanitize(value: unknown): AppConfig {
  const fallback = defaultConfig();
  if (!value || typeof value !== "object") return fallback;
  const raw = value as Record<string, unknown>;

  const channels: (ChannelConfig | null)[] = Array(CHANNEL_COUNT).fill(null);
  if (Array.isArray(raw.channels)) {
    for (let i = 0; i < CHANNEL_COUNT; i++) channels[i] = sanitizeChannel(raw.channels[i]);
  }

  const ratio = typeof raw.editorRatio === "number" ? raw.editorRatio : fallback.editorRatio;
  const aiRatio = typeof raw.aiPanelRatio === "number" ? raw.aiPanelRatio : fallback.aiPanelRatio;

  const source = typeof raw.source === "string" ? migrateSource(raw.source) : fallback.source;
  const shaderPath = typeof raw.shaderPath === "string" && raw.shaderPath ? raw.shaderPath : null;
  const { tabs, activeTab } = sanitizeTabs(raw, { source, shaderPath }, migrateSource);

  return {
    source,
    shaderPath,
    tabs,
    activeTab,
    channels,
    paused: raw.paused === true,
    editorRatio: Math.min(Math.max(ratio, 0.15), 0.85),
    canvasAspect: sanitizeAspect(raw.canvasAspect),
    modelView: sanitizeView(raw.modelView),
    aiPanelRatio: Math.min(Math.max(aiRatio, AI_PANEL_RATIO.min), AI_PANEL_RATIO.max),
    aiAttachFrame: raw.aiAttachFrame === true,
    aiTranslateTarget: raw.aiTranslateTarget === "fullscreen" ? "fullscreen" : "object",
    formulaOpen: raw.formulaOpen === true,
    formulaWindow: sanitizeRect(raw.formulaWindow),
    formulaDetail: sanitizeDetail(raw.formulaDetail),
    formulaPanelTab: raw.formulaPanelTab === "rows" ? "rows" : "graph",
    settings: sanitizeSettings(raw.settings),
    ...sanitizeExplorer(raw),
  };
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    return sanitize(await invoke<unknown>("load_config"));
  } catch (err) {
    console.warn("读取配置失败，使用默认配置", err);
    return defaultConfig();
  }
}

export async function saveConfig(config: AppConfig): Promise<void> {
  try {
    await invoke("save_config", { config });
  } catch (err) {
    console.warn("写入配置失败", err);
  }
}

/** 把本地图片读成 data URL —— 避免为任意路径开放 asset 协议。 */
export function loadImageDataUrl(path: string): Promise<string> {
  return invoke<string>("load_image", { path });
}

export function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_file", { path });
}

export function writeTextFile(path: string, contents: string): Promise<void> {
  return invoke("write_text_file", { path, contents });
}

/** 列出文件夹里的条目（文件浏览侧边栏用），Rust 侧按名字排好了，显示顺序由 explorer.ts 的 toItems 再排 */
export function listDir(path: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>("list_dir", { path });
}

/** 文件或文件夹在不在（课程「存进 shader 库」挑不重名的名字用） */
export function pathExists(path: string): Promise<boolean> {
  return invoke<boolean>("path_exists", { path });
}

/** 建一个新文件夹；已经有了就失败 */
export function createDir(path: string): Promise<void> {
  return invoke("create_dir", { path });
}

/** 复制文件；目标已经在了就失败，不覆盖 */
export function copyFile(from: string, to: string): Promise<void> {
  return invoke("copy_file", { from, to });
}

/**
 * 重命名或移动文件、文件夹；目标已经在了就失败，不覆盖（只改大小写时照常改）。
 * overwrite：目标是同名文件时，先把它移到回收站再改过去（两边都得是文件）
 */
export function renameFile(from: string, to: string, overwrite = false): Promise<void> {
  return invoke("rename_file", { from, to, overwrite });
}

/** 删除文件或文件夹：移到回收站（macOS 上是废纸篓） */
export function moveToTrash(path: string): Promise<void> {
  return invoke("move_to_trash", { path });
}

/** 在资源管理器（macOS 上是访达）里显示并选中这个文件或文件夹 */
export function revealInFileManager(path: string): Promise<void> {
  return invoke("reveal_in_file_manager", { path });
}

/** dir 这个文件夹的缩略图缓存（.shadermind/thumbs/）里现有的图：缓存文件名 → data URL；还没有缓存时是空的 */
export async function loadThumbnails(dir: string): Promise<Record<string, string>> {
  const thumbs = await invoke<{ name: string; dataUrl: string }[]>("load_thumbnails", { dir });
  return Object.fromEntries(thumbs.map((t) => [t.name, t.dataUrl]));
}

/** 存一张缩略图（PNG 的 data URL）；名字以 prefix 开头的其它图是同一个文件以前的，一起删掉 */
export function saveThumbnail(dir: string, name: string, dataUrl: string, prefix: string): Promise<void> {
  return invoke("save_thumbnail", { dir, name, dataUrl, prefix });
}

/** 把路径压成用于标题栏 / 槽位说明的短名字。 */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

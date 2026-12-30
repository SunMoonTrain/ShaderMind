/**
 * 图标统一用 Lucide（ISC 许可，https://lucide.dev），24×24 视框、currentColor 描边、线宽一律 ICON_STROKE。
 * 这里把用到的图标按「用途」起名：换一个图形只改这张表。
 */
import {
  ArrowLeft,
  ArrowUp,
  Blocks,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Copy,
  File,
  FileCode,
  Folder,
  FolderOpen,
  Image,
  Info,
  Keyboard,
  Languages,
  Lock,
  Minus,
  Palette,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SaveAll,
  Search,
  Settings,
  Sigma,
  Sparkles,
  Square,
  SquarePen,
  TriangleAlert,
  X,
  type IconNode,
} from "lucide";

/** 所有图标同一个线宽（按 24 的视框算；16px 显示时约 1.2px） */
export const ICON_STROKE = 1.75;

const ICONS = {
  folder: Folder,
  folderOpen: FolderOpen,
  save: Save,
  saveAs: SaveAll,
  pause: Pause,
  play: Play,
  reset: RotateCcw,
  settings: Settings,
  search: Search,
  error: CircleX,
  warning: TriangleAlert,
  success: CircleCheck,
  close: X,
  file: FileCode,
  filePlain: File,
  image: Image,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  back: ArrowLeft,
  check: Check,
  lock: Lock,
  minus: Minus,
  plus: Plus,
  keyboard: Keyboard,
  appearance: Palette,
  edit: SquarePen,
  features: Blocks,
  formula: Sigma,
  course: BookOpen,
  ai: Sparkles,
  translate: Languages,
  sidebar: PanelLeft,
  panelClose: PanelLeftClose,
  panelOpen: PanelLeftOpen,
  arrowUp: ArrowUp,
  refresh: RefreshCw,
  about: Info,
  // 窗口按钮
  winMin: Minus,
  winMax: Square,
  winRestore: Copy,
  winClose: X,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function body(node: IconNode): string {
  return node
    .map(([tag, attrs]) => {
      const text = Object.entries(attrs)
        .filter(([key]) => key !== "key")
        .map(([key, value]) => `${key}="${escapeAttr(String(value))}"`)
        .join(" ");
      return `<${tag} ${text}/>`;
    })
    .join("");
}

/** size 是默认界面字号（14px）下的像素数；实际大小由 CSS 按界面字号缩放（styles.css 的 .icon 读 --icon-size） */
export function icon(name: IconName | string, size = 16): string {
  const node = (ICONS as Record<string, IconNode>)[name];
  return `<svg class="icon" width="${size}" height="${size}" style="--icon-size:${size}px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${node ? body(node) : ""}</svg>`;
}

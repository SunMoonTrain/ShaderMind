import "@fontsource-variable/jetbrains-mono";
import "./theme.css";
import "./styles.css";

import { startCompletion } from "@codemirror/autocomplete";
import { foldAll, unfoldAll } from "@codemirror/language";
import { nextDiagnostic } from "@codemirror/lint";
import { gotoLine, openSearchPanel, selectSelectionMatches } from "@codemirror/search";
import { toggleComment } from "@codemirror/commands";
import type { EditorState, StateEffect } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { Assistant } from "./ai/assistant";
import { ChannelPanel, IMAGE_EXTENSIONS } from "./channels";
import { usedChannels } from "./channel-usage";
import { UpdateChecker, updateText } from "./updates";
import { GitStatusStore, gitHeadText, parentDir } from "./git";
import {
  baseName,
  loadConfig,
  listDir,
  loadImageDataUrl,
  loadThumbnails,
  readTextFile,
  renameFile,
  moveToTrash,
  revealInFileManager,
  saveConfig,
  saveThumbnail,
  writeTextFile,
  type AppConfig,
} from "./config";
import type { CourseView } from "./course/view";
import { ask, dialogShowing, message, open, save } from "./dialogs";
import { createEditor, cursorInfo, type CursorInfo } from "./editor";
import { goToDefinition, navigateBack, navigateForward } from "./editor/definition";
import { formatDocument } from "./editor/format";
import { showParameterHints } from "./editor/signature-help";
import { EXPLORER_WIDTH, SHADER_EXTENSIONS, clampWidth, isInside, remapPath } from "./explorer";
import { connectFileOpens, tauriFileOpenBridge } from "./file-open";
import { THEMES, applyTheme, applyUiFontSize, findTheme, themeValue } from "./editor/themes";
import type { FormulaTarget, FormulaView } from "./formula/view";
import { peekWith } from "./peek";
import type { McpLink } from "./mcp/link";
import type { PutResult } from "./mcp/put";
import { DEFAULT_SHADER, shaderMode, type ShaderDiagnostic } from "./glsl";
import { LatestJob } from "./latest-job";
import { LiveKnob } from "./live-knob";
import { SHAPES, type Shape } from "./model/mesh";
import { describeView, lightBehind, orbit, resetView, turnLight, zoomBy, type ModelView } from "./model/orbit";
import { ThumbStore, thumbKey } from "./thumbs";
import { CHANNEL_COUNT, Renderer } from "./renderer";
import { FONT_SIZE_RANGE, UI_FONT_SIZE_RANGE, sanitizeSettings, type EditorSettings } from "./settings";
import { compilingHint } from "./ui/compiling";
import { compileDot } from "./ui/compile-dot";
import { REVEAL_LABEL, copyPath, showContextMenu } from "./ui/context-menu";
import { previewHead } from "./ui/preview-head";
import { fileThumb, repaintThumbs, setFileThumb } from "./ui/file-thumb";
import { chipColor } from "./ui/file-chip";
import { imageTint } from "./ui/title-tint";
import { ThumbRenderer, captureWidth, pixelsToThumb } from "./ui/thumb-render";
import { installTooltips } from "./ui/tooltip";
import { gpuLostHint } from "./ui/gpu-lost";
import { icon } from "./ui/icons";
import { ExplorerPanel } from "./ui/explorer-panel";
import { CommandPalette, type PaletteCommand } from "./ui/palette";
import { SettingsPanel } from "./ui/settings-panel";
import { statusStrip } from "./ui/status-strip";
import {
  activeAfterClose,
  cycleIndex,
  defaultFileName,
  fileNameError,
  openTabConflict,
  placeFromClaude,
  renamedPath,
  samePath,
  stemSelection,
  type ClaudeMark,
  type TabConfig,
} from "./tabs";

const CONFIG_DEBOUNCE_MS = 600;
/** 拖完参数最多等多久编真正的代码 */
const MAX_SETTLE_MS = 5000;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const el = {
  paneEditor: $("pane-editor"),
  panePreview: document.querySelector<HTMLElement>(".pane-preview")!,
  explorer: $("explorer"),
  explorerResizer: $("explorer-resizer"),
  btnExplorer: $<HTMLButtonElement>("btn-explorer"),
  editor: $("editor"),
  problems: $("problems"),
  canvas: $<HTMLCanvasElement>("gl"),
  previewBadge: $("preview-badge"),
  canvasWrap: $("canvas-wrap"),
  modelControl: $("model-control"),
  modelSelect: $<HTMLSelectElement>("model-select"),
  aspectControl: $("aspect-control"),
  aspectSelect: $<HTMLSelectElement>("aspect-select"),
  aspectCustom: $("aspect-custom"),
  aspectW: $<HTMLInputElement>("aspect-w"),
  aspectH: $<HTMLInputElement>("aspect-h"),
  app: $("app"),
  toolbar: document.querySelector<HTMLElement>(".toolbar")!,
  workspace: document.querySelector<HTMLElement>(".workspace")!,
  splitter: $("splitter"),
  fileWidget: $<HTMLButtonElement>("file-widget"),
  fileChip: $("file-chip"),
  fileName: $("file-name"),
  fileDirty: $("file-dirty"),
  viewSwitch: $("view-switch"),
  btnPalette: $<HTMLButtonElement>("btn-palette"),
  btnSettings: $<HTMLButtonElement>("btn-settings"),
  winMin: $<HTMLButtonElement>("win-min"),
  winMax: $<HTMLButtonElement>("win-max"),
  winClose: $<HTMLButtonElement>("win-close"),
  tabs: document.querySelector<HTMLElement>(".tabs")!,
  sbPointer: $("sb-pointer"),
  sbCursor: $<HTMLButtonElement>("sb-cursor"),
  sbSelection: $("sb-selection"),
  sbIndent: $<HTMLButtonElement>("sb-indent"),
  sbFont: $<HTMLButtonElement>("sb-font"),
  sbUpdate: $<HTMLButtonElement>("sb-update"),
};

/** 把 data-icon 占位替换成 SVG 图标（插在元素最前面）。 */
function hydrateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-icon]").forEach((node) => {
    node.querySelector(":scope > svg.icon")?.remove();
    node.insertAdjacentHTML("afterbegin", icon(node.dataset.icon!));
  });
}

function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: () => number) {
  let timer = 0;
  const call = (...args: A) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), ms());
  };
  call.cancel = () => clearTimeout(timer);
  return call;
}

/**
 * 一个打开着的文件。不是当前标签时 state 存着它的编辑器状态（源码、撤销历史、光标）；
 * 当前标签的状态在编辑器里（editor.view.state），这时 state 是换走之前的旧值，不能用。
 */
interface Tab {
  /** 从 1 开始、只增不减，这次运行期间不变，不存进配置：Claude 用它说是哪个标签 */
  id: number;
  path: string | null;
  /** 有没有改过没保存 */
  dirty: boolean;
  state: EditorState;
  /** 换走时记下的滚动位置 */
  scroll?: StateEffect<unknown>;
  /** Claude 放的，还没存成文件。这种标签的 dirty 是「内容和 Claude 放的不一样」，拧过去又拧回来不算 */
  claude?: ClaudeMark;
}

/**
 * 启动时恢复标签：没改过的文件按磁盘上现在的内容打开（关掉应用期间可能在别处改过）；
 * 读不出来（被删了、挪走了）就用配置里存的代码，标成没保存，免得内容悄悄丢掉。改过没保存的直接用存的代码。
 */
async function restoreTabs(tabs: TabConfig[]): Promise<TabConfig[]> {
  return Promise.all(
    tabs.map(async (tab) => {
      if (!tab.path || tab.dirty) return tab;
      try {
        return { ...tab, source: await readTextFile(tab.path) };
      } catch (err) {
        console.warn("恢复标签时读不出文件", tab.path, err);
        return { ...tab, dirty: true };
      }
    }),
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return !!target.closest("input, select, textarea, .cm-editor, .overlay");
}

/** 窗口和 WebView 的底色跟随主题的底层颜色：页面还没画出来时（启动、重新加载）露出的就是它。主题换上之后再调 */
async function setWindowBackground(): Promise<void> {
  try {
    await getCurrentWebviewWindow().setBackgroundColor(themeValue("--bg-base"));
  } catch (err) {
    console.warn("设置窗口底色失败", err);
  }
}

async function main(): Promise<void> {
  const config = await loadConfig();
  // 浏览器里打开 dev server（没有 Tauri）时，文件浏览侧边栏用一棵假的目录树，方便看布局；正式打包里没有这段
  const explorerDemo =
    import.meta.env.DEV && !("__TAURI_INTERNALS__" in window) ? await import("./ui/explorer-demo") : null;
  let settings: EditorSettings = config.settings;
  applyTheme(findTheme(settings.theme));
  applyUiFontSize(settings.uiFontSize);
  await setWindowBackground();
  hydrateIcons();
  installTooltips();

  let renderer: Renderer;
  try {
    renderer = new Renderer(el.canvas);
  } catch (err) {
    el.problems.hidden = false;
    el.problems.textContent = String(err);
    return;
  }

  // ------------------------------------------------------------ 文件缩略图

  // 浏览器预览里假目录树的文件读写在内存里（explorer-demo.ts），缩略图的缓存也只放内存
  const readFile = explorerDemo ? explorerDemo.demoReadFile : readTextFile;
  const writeFile = explorerDemo ? explorerDemo.demoWriteFile : writeTextFile;
  const demoThumbCache: Record<string, Record<string, string>> = {};
  /** 后台渲染缩略图：自己的画布和 WebGL 上下文，不碰预览 */
  const thumbRenderer = new ThumbRenderer();
  /** 每个着色器文件用自己渲染出来的画面当图标：文件树、标签页、顶栏的文件小部件用同一张（见 thumbs.ts） */
  const thumbs = new ThumbStore({
    load: explorerDemo ? async (dir) => demoThumbCache[dir] ?? {} : loadThumbnails,
    save: explorerDemo
      ? async (dir, name, dataUrl, prefix) => {
          const cache = (demoThumbCache[dir] ??= {});
          for (const old of Object.keys(cache)) if (old.startsWith(prefix)) delete cache[old];
          cache[name] = dataUrl;
        }
      : saveThumbnail,
    readText: readFile,
    render: (source) => thumbRenderer.render(source),
    // 两个文件之间歇一下，把主线程让给界面
    pause: () => new Promise((resolve) => setTimeout(resolve, 30)),
  });
  thumbs.onChange = (path) => {
    repaintThumbs(thumbs, path);
    // 顶栏的文件图标换了图：标题栏渐变的颜色跟着重取
    if (el.fileChip.dataset.thumb === thumbKey(path)) updateTitleTint();
  };

  /**
   * 标题栏渐变（styles.css 的 #app，铺在整个窗口底层的左上角）：--title-tint 是当前文件的代表色。
   * 顶栏文件小部件里的图标就是当前文件的：有缩略图取图里的主色，没有（或者图里全是黑白灰）用文件名哈希出来的图标色。
   * 取色是异步的（要先把图解出来），换得快时只认最后一次。
   */
  let tintRequest = 0;
  function updateTitleTint(): void {
    const request = ++tintRequest;
    const set = (color: string) => {
      if (request === tintRequest) el.app.style.setProperty("--title-tint", color);
    };
    if (!settings.titleGradient) return set("transparent");
    const fallback = `var(--icon-${chipColor(el.fileChip.dataset.name ?? "")})`;
    const img = el.fileChip.querySelector("img");
    if (!img) return set(fallback);
    void imageTint(img.src).then((color) => set(color ?? fallback));
  }

  // ------------------------------------------------------------ Git：行号旁的改动标记、文件名上色

  /** 文件树、标签页里的文件和 HEAD 比的状态（改过的警告色、没跟踪的成功色） */
  const gitStatuses = new GitStatusStore();
  gitStatuses.onChange = () => {
    explorer?.repaintGit();
    for (const tab of tabs) syncTabEl(tab);
  };
  /** 每个标签的编辑器状态里现在放着的 HEAD 内容：一样就不再塞一遍（塞一遍会关掉开着的改动浮层） */
  const gitBaseOf = new WeakMap<Tab, string | null>();

  /** 当前标签的文件在 HEAD 里的内容交给编辑器；没保存过的标签、不在仓库里、没被跟踪的是 null（不画标记） */
  async function refreshGitBase(): Promise<void> {
    const tab = active;
    const path = tab.path;
    const text = path ? await gitHeadText(path) : null;
    // 等 git 的时候换了标签、改了名：这次的结果不算
    if (tab !== active || tab.path !== path) return;
    if (gitBaseOf.has(tab) && gitBaseOf.get(tab) === text) return;
    gitBaseOf.set(tab, text);
    editor.setGitBase(text);
  }

  let gitRefreshTimer = 0;
  /**
   * 重新问 git：当前标签的 HEAD 内容，以及文件树当前文件夹和各标签所在文件夹的状态。
   * 换标签、打开、保存、改名、文件树刷新、窗口切回来时调；挨得近的几次并成一次
   */
  function scheduleGitRefresh(): void {
    clearTimeout(gitRefreshTimer);
    gitRefreshTimer = window.setTimeout(() => {
      void refreshGitBase();
      const dirs = [explorer?.currentDir ?? null, ...tabs.map((tab) => (tab.path ? parentDir(tab.path) : null))];
      void gitStatuses.refresh(dirs.filter((dir): dir is string => !!dir));
    }, 80);
  }

  // ------------------------------------------------------------ 应用状态

  /** 打开着的标签，按标签栏上的顺序；至少有一个。active 是当前的那个 */
  let tabs: Tab[] = [];
  let active!: Tab;
  let nextTabId = 1;
  const restoredTabs = await restoreTabs(config.tabs);
  let editorRatio = config.editorRatio;
  let canvasAspect = config.canvasAspect;
  let aiPanelRatio = config.aiPanelRatio;
  let aiAttachFrame = config.aiAttachFrame;
  let aiTranslateTarget = config.aiTranslateTarget;
  let formulaOpen = config.formulaOpen;
  let formulaWindow = config.formulaWindow;
  let formulaDetail = config.formulaDetail;
  let formulaPanelTab = config.formulaPanelTab;
  let explorerOpen = config.explorerOpen;
  let explorerWidth = config.explorerWidth;
  /** 文件浏览侧边栏：在工作区那段创建，比编辑器晚 */
  let explorer: ExplorerPanel | null = null;
  /** 是否编译成功过：决定出错时预览区的提示文字 */
  let everCompiled = false;
  /** 公式视图：第一次打开浮窗时才有。声明在编辑器前面，因为编辑器一创建就会回调 onCursor */
  let formula: FormulaView | null = null;
  /** 课程模式：第一次进入时才加载。courseActive 表示现在显示的是课程（自由模式的界面藏起来了） */
  let course: CourseView | null = null;
  let courseActive = false;

  /** 状态栏的光标位置：自由模式的编辑器和课页的编辑器都往这里写 */
  function showCursor(info: CursorInfo): void {
    el.sbCursor.textContent = `行 ${info.line}，列 ${info.col}`;
    el.sbSelection.hidden = info.selectedChars === 0 && info.selections === 1;
    el.sbSelection.textContent =
      info.selections > 1 ? `${info.selections} 个光标（已选 ${info.selectedChars}）` : `已选 ${info.selectedChars}`;
  }

  const editor = createEditor({
    parent: el.editor,
    doc: "",
    settings,
    onChange: (source, live) => {
      const dirty = active.claude ? source !== active.claude.source : true;
      if (active.dirty !== dirty) {
        active.dirty = dirty;
        updateFileLabel();
      }
      // 换成了只传数值的话，停下来再编真正的代码。公式浮窗开着时照旧每次重编：探针、节点里的图要跟着编好的代码走
      if (live && !formulaShown() && liveKnob.drag(source, live.from, live.to)) {
        recompiling = false;
        settleKnob();
      } else if (live) {
        recompileLive();
      } else {
        recompiling = false;
        liveKnob.end();
        scheduleCompile();
      }
      updateLiveHint();
      scheduleSave();
    },
    onSliderOpen: (source, range) => {
      if (formulaShown()) return;
      liveKnob.prepare(source, range.from, range.to);
      if (liveKnob.compiling) scheduleCompile.cancel();
    },
    onCursor: (info) => {
      showCursor(info);
      formula?.cursorMoved();
    },
    peek: peekWith(renderer, togglePause),
    peekStays: (target) => renderer.showsModel && (el.canvas.contains(target) || el.modelSelect.contains(target)),
  });

  tabs = restoredTabs.map((t) => ({ id: nextTabId++, path: t.path, dirty: t.dirty, state: editor.createState(t.source, t.cursor), claude: t.claude }));
  active = tabs[Math.min(config.activeTab, tabs.length - 1)];
  editor.swap(active.state);

  // 纹理：按钮放进预览卡片的标题栏（下面建标题栏时），浮层挂在 #app 上；图片拖到预览卡片上任意位置都算
  const channels = new ChannelPanel(renderer, () => scheduleSave(), el.panePreview);
  el.app.append(channels.popover);
  // 后台渲染缩略图时 iChannel 用的是界面上四个槽现在的图
  if (thumbRenderer.renderer) channels.mirror(thumbRenderer.renderer);

  // ------------------------------------------------------------ 持久化

  function snapshot(): AppConfig {
    return {
      source: editor.getSource(),
      shaderPath: active.path,
      tabs: tabs.map((tab) => {
        const state = tabState(tab);
        return { path: tab.path, source: state.doc.toString(), dirty: tab.dirty, cursor: state.selection.main.head, claude: tab.claude };
      }),
      activeTab: tabs.indexOf(active),
      channels: channels.toConfig(),
      paused: renderer.isPaused(),
      editorRatio,
      canvasAspect,
      modelView: renderer.modelView,
      aiPanelRatio,
      aiAttachFrame,
      aiTranslateTarget,
      formulaOpen,
      formulaWindow,
      formulaDetail,
      formulaPanelTab,
      settings,
      explorerOpen,
      explorerWidth,
      explorerDir: explorer?.currentDir ?? config.explorerDir,
    };
  }

  const scheduleSave = debounce(() => void saveConfig(snapshot()), () => CONFIG_DEBOUNCE_MS);

  // ------------------------------------------------------------ 设置

  // 浏览器里预览时没有版本号，也不检查更新
  const version = await getVersion().catch(() => null);
  const updates = version === null ? null : new UpdateChecker(version, onUpdateState);
  const settingsPanel = new SettingsPanel((change) => updateSettings(change, false), () => mcpStatus, updates);

  /** 有新版时底栏多一个提示，点它去 设置 → 关于 */
  function onUpdateState(): void {
    const { state } = updates!;
    // 再查一次的那几秒先留着
    if (state.kind !== "checking") {
      el.sbUpdate.hidden = state.kind !== "available";
      el.sbUpdate.textContent = updateText(state);
    }
    settingsPanel.refreshUpdates();
  }

  function updateSettings(change: Partial<EditorSettings>, syncPanel = true): void {
    const next = sanitizeSettings({ ...settings, ...change });
    if (next.theme !== settings.theme) {
      applyTheme(findTheme(next.theme));
      void setWindowBackground();
    }
    const uiFontChanged = next.uiFontSize !== settings.uiFontSize;
    const gradientChanged = next.titleGradient !== settings.titleGradient;
    settings = next;
    if (uiFontChanged) applyUiFontSize(settings.uiFontSize);
    if (gradientChanged) updateTitleTint();
    editor.applySettings(settings);
    syncAssistant();
    syncFormula();
    syncCourse();
    syncMcp();
    updates?.setAuto(settings.autoCheckUpdates);
    renderSettingsStatus();
    if (syncPanel) settingsPanel.sync(settings);
    scheduleSave();
  }

  function renderSettingsStatus(): void {
    el.sbIndent.textContent = `空格: ${settings.tabSize}`;
    el.sbFont.textContent = `${settings.fontSize}px`;
  }

  /** 界面字号：Ctrl+Alt+= / - / 0，和代码字号的 Ctrl+= / - / 0 对应 */
  function zoomUi(delta: number): void {
    const r = UI_FONT_SIZE_RANGE;
    const size = delta === 0 ? r.default : settings.uiFontSize + delta;
    updateSettings({ uiFontSize: Math.min(Math.max(size, r.min), r.max) });
  }

  function zoomFont(delta: number): void {
    const size = delta === 0 ? 14 : settings.fontSize + delta;
    updateSettings({ fontSize: Math.min(Math.max(size, FONT_SIZE_RANGE.min), FONT_SIZE_RANGE.max) });
  }

  // ------------------------------------------------------------ 编译

  function showDiagnostics(diagnostics: ShaderDiagnostic[]): void {
    const errors = diagnostics.filter((d) => d.severity === "error");

    editor.setProblems(diagnostics);
    const { rival } = shaderMode(editor.getSource());
    const failed = errors.length > 0;
    el.previewBadge.hidden = !failed && !rival;
    el.previewBadge.classList.toggle("notice", !failed);
    el.previewBadge.querySelector<HTMLElement>("[data-icon]")!.dataset.icon = failed ? "error" : "warning";
    hydrateIcons(el.previewBadge);
    el.previewBadge.lastElementChild!.textContent = !failed
      ? `同时定义了 ${rival}，未使用 mainSurface`
      : everCompiled
        ? "编译失败，显示的是上一次成功的画面"
        : "编译失败";

    el.problems.innerHTML = "";
    el.problems.hidden = diagnostics.length === 0;
    for (const d of diagnostics) {
      const row = document.createElement("div");
      row.className = d.severity === "warning" ? "err-row warn" : "err-row";

      const iconEl = document.createElement("span");
      iconEl.dataset.icon = d.severity === "warning" ? "warning" : "error";
      const msgEl = document.createElement("span");
      msgEl.className = "err-msg";
      msgEl.textContent = d.message;
      const lineEl = document.createElement("span");
      lineEl.className = "err-line";
      lineEl.textContent = d.line === null ? "" : `[行 ${d.line}]`;

      row.append(iconEl, msgEl, lineEl);
      if (d.line !== null) row.addEventListener("click", () => editor.goToLine(d.line!));
      el.problems.appendChild(row);
    }
    hydrateIcons(el.problems);
  }

  // 编译通过时编辑器底边闪一下「编译通过」。报的问题在上面那个列表里，一条一条的
  const passStrip = statusStrip();
  el.editor.append(passStrip.el);
  // 标签栏右边的编译状态小圆点：通过绿、报错红
  const dot = compileDot();
  el.tabs.append(dot.el);
  /** 上一次编译有没有报错：从报错变成通过时一定提示 */
  let lastCompileFailed = false;
  /** 报错和预览对应的是哪份代码（编译不过时是没编过去的那份；编完时代码又改了是 null）：保存时用来判断要不要先编一次再截缩略图 */
  let compiledSource: string | null = null;
  /** 上一次编译的是哪份代码、报了什么：Claude 来看时用。显卡上下文丢了就不作数 */
  let checked: { source: string; diagnostics: ShaderDiagnostic[] } | null = null;

  /** quiet：不是改代码触发的编译（换标签、打开文件、启动），通过了不用特地说；刚从报错变成通过的照样说 */
  function compiled(diagnostics: ShaderDiagnostic[], quiet = false): void {
    const failed = diagnostics.some((d) => d.severity === "error");
    checked = { source: editor.getSource(), diagnostics };
    if (!failed) everCompiled = true;
    showDiagnostics(diagnostics);
    if (diagnostics.length || (quiet && !lastCompileFailed)) passStrip.clear();
    else passStrip.showPass();
    lastCompileFailed = failed;
    dot.set(diagnostics.filter((d) => d.severity === "error").length);
    // 代码用到了没绑定的 iChannelN 时「纹理」按钮变警告色，浮层顶上显示提示
    channels.setUsedChannels(usedChannels(editor.getSource()));
    formula?.update();
  }

  // 后台编译超过这么久才弹「正在编译」，快的不闪一下
  const COMPILING_HINT_DELAY = 300;
  const compilingBox = compilingHint();
  el.canvasWrap.append(compilingBox);
  let compilingTimer = 0;

  // 拖参数时画面要等编译才会变：不说的话像是拖了没反应
  const liveHint = compilingHint("正在编译，编好后画面会跟着变", true);
  el.canvasWrap.append(liveHint);
  let liveHintTimer = 0;
  /** 拖的数换不了，只能每次重新编译，正等着编好 */
  let recompiling = false;

  function updateLiveHint(): void {
    const waiting = recompiling || (liveKnob.compiling && liveKnob.moved);
    if (!waiting) {
      clearTimeout(liveHintTimer);
      liveHintTimer = 0;
      liveHint.hidden = true;
    } else if (!liveHintTimer) {
      liveHintTimer = window.setTimeout(() => (liveHint.hidden = false), COMPILING_HINT_DELAY);
    }
  }

  function hideCompiling(): void {
    clearTimeout(compilingTimer);
    compilingBox.hidden = true;
    dot.setBusy(false);
  }

  /** 同步编译，界面会卡到编完为止：只给要马上拿到报错、接着截图的地方用（AI 助手） */
  function compileNow(): ShaderDiagnostic[] {
    compileJob.cancel();
    hideCompiling();
    // 显卡上下文丢了编译不了：报错和公式视图先不动，恢复后 onContextChange 里再编
    if (renderer.isContextLost()) return [];
    const source = editor.getSource();
    const diagnostics = renderer.compile(source);
    recompiling = false;
    updateLiveHint();
    compiledSource = source;
    compiled(diagnostics);
    return diagnostics;
  }

  /** 排着的编译是哪种：打开文件、换标签、启动是 true；改了代码是 false */
  let compilingOpened = false;
  /** 后台编译编辑器里现在的代码。编的时候界面不卡，画面照旧画上一份，编完换上 */
  const compileJob = new LatestJob(async (wanted) => {
    hideCompiling();
    // 上下文丢了：恢复后 onContextChange 里再编
    if (renderer.isContextLost()) {
      recompiling = false;
      updateLiveHint();
      return;
    }
    if (compilingOpened) compilingTimer = window.setTimeout(() => (compilingBox.hidden = false), COMPILING_HINT_DELAY);
    else dot.setBusy(true);
    const source = editor.getSource();
    // 公式不用等编译
    formula?.update();
    const diagnostics = await renderer.compileAsync(source);
    if (!wanted()) return;
    hideCompiling();
    recompiling = false;
    updateLiveHint();
    if (!diagnostics) return;
    if (source === editor.getSource()) {
      compiledSource = source;
      compiled(diagnostics, compilingOpened);
      return;
    }
    // 编的时候代码又改了：画面先跟上，报错的行号对不上了，等下一份编完再说
    compiledSource = null;
    if (!diagnostics.some((d) => d.severity === "error")) everCompiled = true;
  });

  /** 打开文件、换标签、启动时用：顶掉正在编的；编得久就在预览上盖「正在编译」 */
  function compileOpened(): void {
    liveKnob.end();
    recompiling = false;
    updateLiveHint();
    compilingOpened = true;
    compileJob.start();
  }

  /** 改了代码时用：正在编的编完再编最新的；编得久时标签栏右边的小圆点闪，不挡画面 */
  function compileEdited(): void {
    compilingOpened = false;
    compileJob.request();
  }

  // 拖参数时画面已经是最新的，真正的代码等久一点再编（编一次要多久就等多久）：
  // 重的着色器接着去拖别的数时，不会有一份正在编、跟它抢
  const scheduleCompile = debounce(compileEdited, () =>
    Math.max(settings.compileDelay, liveKnob.ready ? Math.min(liveKnob.compileMs, MAX_SETTLE_MS) : 0),
  );

  // 拖动调值时画面跟手：正在拖的数换成 uniform，只传数值；换不了的（整数、数组大小）不等停手，每次重新编译
  const liveKnob = new LiveKnob(renderer, (ok) => {
    if (compiledSource !== editor.getSource()) {
      if (ok) scheduleCompile();
      else recompileLive();
    }
    updateLiveHint();
  });

  /** 拖的是 liveKnob 管着的数：它编好之前不编真正的代码，编好以后等停手 */
  function settleKnob(): void {
    if (liveKnob.compiling) scheduleCompile.cancel();
    else scheduleCompile();
  }

  function recompileLive(): void {
    recompiling = true;
    compileNextFrame();
  }

  let compileFrame = 0;
  function compileNextFrame(): void {
    if (compileFrame) return;
    compileFrame = requestAnimationFrame(() => {
      compileFrame = 0;
      compileEdited();
    });
  }

  // ------------------------------------------------------------ AI 助手

  let assistant: Assistant | null = null;

  /** 翻译成 Unity 的结果：弹出保存对话框写进去，返回保存到的路径，取消时为 null（自由模式的助手和课页共用） */
  async function saveUnityShader(defaultPath: string, contents: string): Promise<string | null> {
    const chosen = await save({ defaultPath, filters: [{ name: "Unity 着色器", extensions: ["shader"] }] });
    if (typeof chosen !== "string") return null;
    await writeTextFile(chosen, contents);
    return chosen;
  }

  /** 把图片文件读成 data URL（给 AI 助手当参考图）；读不出来的跳过 */
  async function readReferenceImages(paths: string[]): Promise<{ dataUrl: string; name: string }[]> {
    const results = await Promise.allSettled(paths.map(async (path) => ({ dataUrl: await loadImageDataUrl(path), name: baseName(path) })));
    return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  }

  async function pickReferenceImages(): Promise<{ dataUrl: string; name: string }[]> {
    const selected = await open({ multiple: true, directory: false, filters: [{ name: "图片", extensions: IMAGE_EXTENSIONS }] });
    if (!selected) return [];
    return readReferenceImages(Array.isArray(selected) ? selected : [selected]);
  }

  /** 按开关挂上 / 拆掉助手。关闭时不留面板、不发请求，其余行为和没有这个功能时完全一样。 */
  function syncAssistant(): void {
    if (settings.aiEnabled && !assistant) {
      assistant = new Assistant(
        {
          getSource: () => editor.getSource(),
          replaceSource: (code) => editor.replaceAll(code),
          applyChanges: (changes) => editor.applyChanges(changes),
          compile: compileNow,
          captureFrame: (fixedTime) => renderer.capture(settings.aiCaptureWidth, settings.aiCaptureQuality, fixedTime),
          gpuLost: () => renderer.isContextLost(),
          canvasSize: () => ({ width: el.canvas.width, height: el.canvas.height }),
          settings: () => settings,
          updateSettings: (change) => updateSettings(change),
          panelRatio: () => aiPanelRatio,
          setPanelRatio: (ratio) => {
            aiPanelRatio = ratio;
            scheduleSave();
          },
          attachFrame: () => aiAttachFrame,
          setAttachFrame: (on) => {
            aiAttachFrame = on;
            scheduleSave();
          },
          translateTarget: () => aiTranslateTarget,
          setTranslateTarget: (target) => {
            aiTranslateTarget = target;
            scheduleSave();
          },
          shaderPath: () => active.path,
          channels: () => channels.toConfig(),
          saveUnityShader,
          pickReferenceImages,
        },
        el.paneEditor,
      );
    } else if (!settings.aiEnabled && assistant) {
      assistant.destroy();
      assistant = null;
    }
    assistant?.applySettings(settings);
  }

  // ------------------------------------------------------------ 公式视图

  let formulaLoading = false;
  const formulaShown = (): boolean => settings.formulaView && formulaOpen;
  let formulaButton: HTMLButtonElement | null = null;

  /** 顶栏右边那组分段按钮里的一个（「公式」「课程」）：图标 + 短文字，开着时用主色底（.on） */
  function viewSwitchButton(id: string, iconName: string, label: string, title: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.id = id;
    button.className = "seg";
    button.title = title;
    button.innerHTML = `${icon(iconName)}<span>${label}</span>`;
    // 不抢焦点：点完还能接着在编辑器里打字
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", onClick);
    return button;
  }

  /** 顶栏上的「公式」按钮：开关打开时才有，开关关闭时界面上什么都不多。两个按钮都没有时整组藏起来 */
  function syncFormulaButton(): void {
    if (!settings.formulaView) {
      formulaButton?.remove();
      formulaButton = null;
    } else {
      if (!formulaButton) {
        formulaButton = viewSwitchButton("btn-formula", "formula", "公式", "打开 / 关闭公式视图", () => setFormulaOpen(!formulaOpen));
        // 「公式」总在「课程」前面
        el.viewSwitch.prepend(formulaButton);
      }
      formulaButton.classList.toggle("on", formulaOpen);
      formulaButton.setAttribute("aria-pressed", String(formulaOpen));
    }
    el.viewSwitch.hidden = el.viewSwitch.childElementCount === 0;
  }

  function setFormulaOpen(open: boolean): void {
    formulaOpen = open;
    syncFormula();
    scheduleSave();
  }

  /** 自由模式的编辑器和预览：公式视图平时看它，在课程模式的课页上换成课页的（course.formulaTarget） */
  const freeFormulaTarget: FormulaTarget = {
    getSource: () => editor.getSource(),
    cursor: () => editor.view.state.selection.main.head,
    renderer,
    canvasWrap: el.canvasWrap,
  };

  /** 公式视图现在该看哪份代码：自由模式看自由模式的；课程模式只在课页上看课页编辑器里的，在课程地图上为 null（浮窗藏起来） */
  function formulaTarget(): FormulaTarget | null {
    return courseActive ? (course?.formulaTarget ?? null) : freeFormulaTarget;
  }

  /**
   * 按开关和按钮挂上 / 藏起 / 拆掉公式浮窗。解析器和 KaTeX 第一次打开浮窗时才加载（动态 import），
   * 没打开过就不会运行，开关关闭时其余行为和没有这个功能时完全一样。
   * 自由模式和课页共用一个浮窗（开没开、位置、大小、页签都共用），看的是现在显示的那个编辑器。
   */
  function syncFormula(): void {
    syncFormulaButton();
    if (!settings.formulaView) {
      formula?.destroy();
      formula = null;
      return;
    }
    const target = formulaTarget();
    if (formula) {
      // 先换再显示：换的时候在原来的预览上退出探针
      if (target) formula.setTarget(target);
      formula.setVisible(formulaOpen && target !== null);
      return;
    }
    if (!formulaOpen || formulaLoading || !target) return;
    formulaLoading = true;
    import("./formula/view")
      .then(({ FormulaView }) => {
        // 加载期间又关掉了，或者回到了课程地图
        const current = formulaTarget();
        if (!settings.formulaView || !formulaOpen || !current) return;
        formula = new FormulaView({
          parent: el.app,
          toolbar: el.toolbar,
          target: current,
          panelRect: formulaWindow,
          panelDetail: formulaDetail,
          panelTab: formulaPanelTab,
          setPanelRect: (rect) => {
            formulaWindow = rect;
            scheduleSave();
          },
          setPanelDetail: (detail) => {
            formulaDetail = detail;
            scheduleSave();
          },
          setPanelTab: (tab) => {
            formulaPanelTab = tab;
            scheduleSave();
          },
          closePanel: () => setFormulaOpen(false),
        });
      })
      .catch((err) => reportFileError("加载公式视图", err))
      .finally(() => {
        formulaLoading = false;
      });
  }

  // ------------------------------------------------------------ 课程模式

  const inTauri = "__TAURI_INTERNALS__" in window;
  let courseLoading = false;
  let courseButton: HTMLButtonElement | null = null;
  /** 课程模式里禁用：课程盖住了整个工作区，侧边栏跟着藏起来（打开 / 保存 / 另存为在文件小部件的菜单里，那里也是禁用的） */
  const fileButtons = [el.btnExplorer];

  /** 顶栏上的「课程」按钮：开关打开时才有，开关关闭时界面上什么都不多 */
  function syncCourseButton(): void {
    if (!settings.courseMode) {
      courseButton?.remove();
      courseButton = null;
    } else {
      if (!courseButton) {
        courseButton = viewSwitchButton("btn-course", "course", "课程", "进入 / 退出课程模式", () => (courseActive ? exitCourse() : void enterCourse()));
        el.viewSwitch.append(courseButton);
      }
      courseButton.classList.toggle("on", courseActive);
      courseButton.setAttribute("aria-pressed", String(courseActive));
    }
    el.viewSwitch.hidden = el.viewSwitch.childElementCount === 0;
  }

  /** 按开关挂上 / 拆掉课程模式。关闭时不加载课程的代码，也不扫描课程文件夹 */
  function syncCourse(): void {
    if (!settings.courseMode) {
      exitCourse();
      course?.destroy();
      course = null;
    } else {
      course?.applySettings(settings);
    }
    syncCourseButton();
  }

  /** 弹出选文件夹的对话框，选了就写进设置的这一项；返回选中的路径，取消时为 null */
  async function chooseDirInto(key: "courseDir" | "shaderLibraryDir", what: string): Promise<string | null> {
    try {
      const chosen = await open({ directory: true, multiple: false, defaultPath: settings[key] || undefined });
      if (typeof chosen !== "string") return null;
      updateSettings({ [key]: chosen });
      return chosen;
    } catch (err) {
      console.warn(`选择${what}失败`, err);
      return null;
    }
  }

  const chooseCourseDir = () => chooseDirInto("courseDir", "课程文件夹");

  /** 进入课程模式：藏起自由模式的界面、停掉它的渲染循环；自由模式的代码、纹理槽、画布比例和配置都不动 */
  async function enterCourse(): Promise<void> {
    if (courseActive || courseLoading || !settings.courseMode) return;
    if (!course) {
      courseLoading = true;
      try {
        const { CourseView } = await import("./course/view");
        if (!settings.courseMode) return;
        course = new CourseView({
          parent: el.app,
          settings: () => settings,
          chooseDir: chooseCourseDir,
          chooseLibraryDir: () => chooseDirInto("shaderLibraryDir", "shader 库文件夹"),
          saveUnityShader,
          exit: () => exitCourse(),
          onCursor: (info) => {
            showCursor(info);
            formula?.cursorMoved();
          },
          onSourceChange: () => formula?.update(),
          onLessonPageChange: () => syncFormula(),
          onFileChange: updateFileWidget,
        });
      } catch (err) {
        reportFileError("加载课程模式", err);
        return;
      } finally {
        courseLoading = false;
      }
    }
    courseActive = true;
    // 自由模式的画面藏起来了，鼠标离开的事件不一定来
    el.sbPointer.hidden = true;
    channels.close();
    el.app.classList.add("course-active");
    renderer.stop();
    for (const button of fileButtons) button.disabled = true;
    course.show();
    // 公式浮窗换成看课页的编辑器：上次停在课页上就接着显示，在地图上就先藏着，进了课页再出来
    syncFormula();
    syncCourseButton();
    updateFileWidget();
    if (inTauri && !settings.courseDir) void chooseCourseDir();
  }

  function exitCourse(): void {
    if (!courseActive) return;
    courseActive = false;
    course?.hide();
    el.app.classList.remove("course-active");
    for (const button of fileButtons) button.disabled = false;
    renderer.start();
    syncFormula();
    syncCourseButton();
    updateFileWidget();
    showCursor(cursorInfo(editor.view.state));
    editor.focus();
  }

  // ------------------------------------------------------------ 让 Claude 连进来

  let mcp: McpLink | null = null;
  let mcpLoading = false;
  /** 设置里那行小字 */
  let mcpStatus = "没开";
  /** 启动时那几张纹理图都读完了（读失败也算）：在这之前不让 Claude 连，不然有图的槽会说成空的 */
  let texturesRestored = Promise.resolve();

  function setMcpStatus(text: string): void {
    mcpStatus = text;
    settingsPanel.refreshMcpStatus();
  }

  /** 按开关接上 / 断开。从没开过时不加载 src/mcp/，也不监听、不写文件 */
  function syncMcp(): void {
    if (!settings.mcpEnabled) {
      mcp?.destroy();
      mcp = null;
      setMcpStatus("没开");
      return;
    }
    if (mcp || mcpLoading) return;
    mcpLoading = true;
    Promise.all([import("./mcp/link"), texturesRestored])
      .then(([{ McpLink, statusText }]) => {
        // 加载期间又关掉了
        if (!settings.mcpEnabled) return;
        mcp = new McpLink(
          {
            courseActive: () => courseActive,
            tabs: () =>
              tabs.map((tab) => ({
                id: tab.id,
                name: tabName(tab),
                path: tab.path,
                dirty: tab.dirty,
                active: tab === active,
                claude: !!tab.claude,
                source: tabState(tab).doc.toString(),
              })),
            compileState: () => {
              if (renderer.isContextLost()) return { kind: "gpuLost" };
              if (checked?.source !== editor.getSource()) return { kind: "stale" };
              return { kind: "done", diagnostics: checked.diagnostics };
            },
            slots: () => channels.info(),
            preview: () => ({
              ...renderer.size,
              time: renderer.getTime(),
              paused: renderer.isPaused(),
              model: renderer.showsModel ? describeView(renderer.modelView) : null,
            }),
            put: putFromClaude,
          },
          (status) => setMcpStatus(statusText(status)),
        );
      })
      .catch((err) => setMcpStatus(`开不起来：${String(err)}`))
      .finally(() => {
        mcpLoading = false;
      });
  }

  // ------------------------------------------------------------ 文件和标签

  /** 标签的编辑器状态：当前标签的在编辑器里 */
  const tabState = (tab: Tab): EditorState => (tab === active ? editor.view.state : tab.state);
  const tabName = (tab: Tab): string => (tab.path ? baseName(tab.path) : (tab.claude?.shown ?? "未命名"));
  /** 鼠标停在标签、顶栏的文件名上时写的：在哪个文件里 */
  const tabWhere = (tab: Tab): string => tab.path ?? (tab.claude ? "Claude 放的，还没存成文件" : "尚未保存到文件");
  const findOpenTab = (path: string): Tab | undefined => tabs.find((t) => t.path !== null && samePath(t.path, path));

  const tabList = document.createElement("div");
  tabList.className = "tab-list";
  tabList.setAttribute("role", "tablist");
  el.tabs.prepend(tabList);
  // 竖着滚滚轮时横着滚标签栏（标签多到放不下时）
  tabList.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || event.deltaX !== 0) return;
      tabList.scrollLeft += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );
  const tabEls = new Map<Tab, HTMLElement>();

  /** 标签上的名字、未保存的点、当前与否 */
  function syncTabEl(tab: Tab): void {
    const node = tabEls.get(tab);
    if (!node) return;
    const name = node.querySelector(".tab-name");
    if (name) name.textContent = tabName(tab);
    const thumb = node.querySelector<HTMLElement>(".file-thumb");
    if (thumb) setFileThumb(thumb, thumbs, tab.path, tabName(tab));
    node.classList.toggle("active", tab === active);
    node.classList.toggle("dirty", tab.dirty);
    // 文件名的颜色跟文件树一样：和 HEAD 比改过的、Git 没跟踪的（按磁盘上的文件算）
    const git = gitStatuses.get(tab.path);
    node.classList.toggle("git-modified", git === "modified");
    node.classList.toggle("git-untracked", git === "untracked");
    node.setAttribute("aria-selected", String(tab === active));
    node.querySelector<HTMLElement>(".tab-claude")!.hidden = !tab.claude;
    node.title = tab.path || tab.claude ? `${tabWhere(tab)}\n${tab.path ? "双击重命名" : "双击另存为"}` : "尚未保存到文件（双击另存为）";
  }

  function buildTabEl(tab: Tab): HTMLElement {
    const node = document.createElement("div");
    node.className = "tab";
    node.setAttribute("role", "tab");
    // 文件名前面是这个文件的缩略图（还没有图时是彩色方块 + 首字）
    const name = document.createElement("span");
    name.className = "tab-name";
    const mark = document.createElement("span");
    mark.className = "tab-claude";
    mark.innerHTML = icon("ai", 12);
    node.append(fileThumb(thumbs, tab.path, tabName(tab)), name, mark);
    const close = document.createElement("button");
    close.className = "tab-close";
    close.title = "关闭 (Ctrl+W)";
    close.innerHTML = icon("close", 14);
    node.append(close);

    node.addEventListener("mousedown", (event) => {
      if ((event.target as HTMLElement).closest(".tab-rename, .tab-close")) return;
      // 不抢焦点：点完接着在编辑器里打字；中键是关闭，不要出自动滚动
      event.preventDefault();
      if (event.button === 0) {
        activate(tab);
        editor.focus();
      }
    });
    node.addEventListener("auxclick", (event) => {
      if (event.button === 1) void closeTab(tab);
    });
    node.addEventListener("dblclick", (event) => {
      if (!(event.target as HTMLElement).closest(".tab-rename, .tab-close")) startRename(tab);
    });
    node.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (!(event.target as HTMLElement).closest(".tab-rename")) openTabMenu(tab, event.clientX, event.clientY);
    });
    close.addEventListener("mousedown", (event) => event.preventDefault());
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      void closeTab(tab);
    });
    return node;
  }

  /** 标签多了、少了、换了顺序时整个重建；只换当前标签或改了名字时用 syncTabEl */
  function renderTabs(): void {
    cancelRename();
    tabEls.clear();
    tabList.replaceChildren(
      ...tabs.map((tab) => {
        const node = buildTabEl(tab);
        tabEls.set(tab, node);
        syncTabEl(tab);
        return node;
      }),
    );
    revealActiveTab();
  }

  function revealActiveTab(): void {
    tabEls.get(active)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /**
   * 顶栏的文件小部件：文件的缩略图（还没有图时是彩色方块 + 首字，颜色由名字哈希出来）+ 名字 + 未保存的点。
   * 自由模式是当前标签的文件；课程模式里没有文件，显示的是课页上这道题（在课程地图上就写「课程地图」），只有彩色方块。
   */
  function updateFileWidget(): void {
    const lesson = courseActive ? (course?.fileLabel ?? null) : null;
    const name = courseActive ? (lesson?.name ?? "课程地图") : tabName(active);
    // 方块的字和颜色：课页上跟着这一节走，换题不变色
    const key = courseActive ? (lesson?.key ?? name) : name;
    setFileThumb(el.fileChip, thumbs, courseActive ? null : active.path, key);
    el.fileName.textContent = name;
    // 未保存的点用 CSS 画：文字「●」跟着字体走，在中文字体里又大又粗
    el.fileDirty.hidden = courseActive || !active.dirty;
    el.fileWidget.title = courseActive ? (lesson?.title ?? "课程模式") : tabWhere(active);
    updateTitleTint();
  }

  /** 文件小部件的下拉菜单：打开、保存、另存为。课程模式里不打开、不保存文件（代码自动存进进度），三项都禁用 */
  let fileMenuClosedAt = 0;
  /** 这一下点击的 mousedown 刚把菜单关掉：菜单开着时点小部件是关，不要马上又打开 */
  let fileMenuSwallowClick = false;
  el.fileWidget.addEventListener("mousedown", () => {
    // 菜单自己的监听挂在 window 的捕获阶段，比这里先跑：同一次按下里关的，时间差接近 0
    fileMenuSwallowClick = performance.now() - fileMenuClosedAt < 30;
  });
  function openFileMenu(): void {
    if (fileMenuSwallowClick) {
      fileMenuSwallowClick = false;
      return;
    }
    const rect = el.fileWidget.getBoundingClientRect();
    el.fileWidget.setAttribute("aria-expanded", "true");
    showContextMenu(
      rect.left,
      rect.bottom + 4,
      [
        { label: "打开…", keys: "Ctrl+O", disabled: courseActive, run: () => void openShader() },
        { label: "保存", keys: "Ctrl+S", disabled: courseActive, run: () => void saveShader(false) },
        { label: "另存为…", keys: "Ctrl+Shift+S", disabled: courseActive, run: () => void saveShader(true) },
      ],
      () => {
        fileMenuClosedAt = performance.now();
        el.fileWidget.setAttribute("aria-expanded", "false");
      },
    );
  }

  /** 当前文件变了（换了标签、改了名、保存了、第一次改动）：标签、状态栏、顶栏、窗口标题跟着变 */
  function updateFileLabel(): void {
    for (const tab of tabs) syncTabEl(tab);
    const name = tabName(active);
    explorer?.follow(active.path);
    updateFileWidget();
    // 标签上的文件都要有缩略图：缓存里有的读出来，没有的排队在后台渲染
    thumbs.want(tabs.flatMap((tab) => (tab.path ? [tab.path] : [])));
    scheduleGitRefresh();
    try {
      void getCurrentWindow().setTitle(`${active.dirty ? "● " : ""}${name} — ShaderMind`);
    } catch {
      // 不在 Tauri 环境里（比如直接用浏览器打开 dev server）时忽略
    }
  }

  function reportFileError(action: string, err: unknown): void {
    showDiagnostics([{ severity: "error", line: null, message: `${action}失败：${String(err)}`, raw: String(err) }]);
  }

  /**
   * 换到另一个标签：把当前的编辑器状态（撤销历史、光标）和滚动位置存回它的标签，换上新标签的，马上编译、渲染新标签的代码。
   * AI 助手、公式视图拿的都是「当前编辑器」，换完自然看的是新标签；助手等回复期间换了标签，回来的结果会因为代码对不上而不应用。
   */
  function activate(tab: Tab): void {
    if (tab === active || courseActive) return;
    cancelRename();
    active.state = editor.view.state;
    active.scroll = editor.view.scrollSnapshot();
    active = tab;
    editor.swap(tab.state, tab.scroll);
    tab.scroll = undefined;
    updateFileLabel();
    revealActiveTab();
    compileOpened();
    scheduleSave();
  }

  function cycleTab(step: number): void {
    if (tabs.length > 1) activate(tabs[cycleIndex(tabs.length, tabs.indexOf(active), step)]);
  }

  /** 新开一个标签放在当前标签右边并换过去 */
  function addTab(path: string | null, source: string): Tab {
    const tab: Tab = { id: nextTabId++, path, dirty: false, state: editor.createState(source) };
    tabs.splice(tabs.indexOf(active) + 1, 0, tab);
    renderTabs();
    activate(tab);
    return tab;
  }

  /** 用户现在正用着 ShaderMind 的原因；没在用是 null。窗口露着、但输入焦点在别的程序上不算 */
  function busyReason(): string | null {
    if (dialogShowing()) return "用户开着一个对话框";
    if (assistant?.waiting) return "AI 助手正在等回复";
    if (document.hasFocus()) return "用户正在用 ShaderMind";
    return null;
  }

  /**
   * Claude 放代码进来（source 已经编过）：更新它上次放的，或者在最右边新开一个。用户改过的、正在用的不动。
   * 用户在忙就不换标签，只让那个标签闪一下。从看条件到放完中间不能有 await。
   */
  function putFromClaude(name: string, source: string): PutResult {
    const busy = busyReason();
    const place = placeFromClaude(
      name,
      tabs.map((tab) => ({
        name: tabName(tab),
        claude: tab.claude,
        keep: tab.dirty || saving.has(tab) || (busy !== null && tab === active),
      })),
    );
    const seq = Math.max(0, ...tabs.map((tab) => tab.claude?.seq ?? 0)) + 1;
    const updated = "update" in place;
    let tab: Tab;
    if (updated) {
      tab = tabs[place.update];
      if (tab === active) {
        editor.replaceAll(source);
      } else {
        tab.state = editor.replaceIn(tab.state, source);
        tab.scroll = undefined;
      }
      tab.claude = { ...tab.claude!, source: tabState(tab).doc.toString(), seq };
      tab.dirty = false;
    } else {
      const state = editor.createState(source);
      tab = { id: nextTabId++, path: null, dirty: false, state, claude: { ...place, source: state.doc.toString(), seq } };
      // 只加这一个元素，不用 renderTabs：它会收掉正在改名的输入框
      tabs.push(tab);
      const node = buildTabEl(tab);
      tabEls.set(tab, node);
      tabList.append(node);
    }
    updateFileLabel();
    scheduleSave();
    if (busy) flashTab(tab);
    else activate(tab);
    return { id: tab.id, name: tabName(tab), updated, stayed: busy };
  }

  /** 把标签栏滚到看得见这个标签，让它闪一下 */
  function flashTab(tab: Tab): void {
    const node = tabEls.get(tab);
    if (!node) return;
    node.scrollIntoView({ block: "nearest", inline: "nearest" });
    // 上一次还没闪完时从头闪
    node.classList.remove("flash");
    void node.offsetWidth;
    node.classList.add("flash");
    node.addEventListener("animationend", () => node.classList.remove("flash"), { once: true });
  }

  /** 没动过的「未命名」示例：打开文件时直接被换掉，不留一个没用的标签 */
  const isPristine = (tab: Tab) => tab.path === null && !tab.claude && !tab.dirty && tabState(tab).doc.toString() === DEFAULT_SHADER;

  /** 打开文件，一个文件一个标签；已经开着的换过去，不再开一个 */
  async function openFiles(paths: string[]): Promise<void> {
    for (const path of paths) {
      const existing = findOpenTab(path);
      if (existing) {
        activate(existing);
        continue;
      }
      try {
        const text = await readFile(path);
        const replace = isPristine(active) ? active : null;
        addTab(path, text);
        if (replace) {
          tabs.splice(tabs.indexOf(replace), 1);
          renderTabs();
          scheduleSave();
        }
      } catch (err) {
        reportFileError("打开", err);
      }
    }
    editor.focus();
  }

  async function openShader(): Promise<void> {
    const selected = await open({
      multiple: true,
      directory: false,
      filters: [{ name: "GLSL 片段着色器", extensions: SHADER_EXTENSIONS }],
    });
    if (selected) await openFiles(Array.isArray(selected) ? selected : [selected]);
  }

  /** 正在保存的标签（包括等另存为对话框）：这期间 Claude 不能换掉它的内容，存的才是按下去时的那版 */
  const saving = new Set<Tab>();

  /** 保存当前标签；forceDialog 或者还没保存过时先选文件 */
  async function saveShader(forceDialog: boolean): Promise<void> {
    const tab = active;
    saving.add(tab);
    try {
      await saveTab(tab, forceDialog);
    } finally {
      saving.delete(tab);
    }
  }

  async function saveTab(tab: Tab, forceDialog: boolean): Promise<void> {
    let target = tab.path;
    if (forceDialog || !target) {
      const chosen = await save({
        defaultPath: target ?? (tab.claude ? defaultFileName(tab.claude.shown) : "shader.glsl"),
        filters: [{ name: "GLSL 片段着色器", extensions: SHADER_EXTENSIONS }],
      });
      if (typeof chosen !== "string") return;
      const other = findOpenTab(chosen);
      if (other && other !== tab) {
        await message(`「${baseName(chosen)}」正在另一个标签里打开着，先关掉那个标签再保存到这里。`, { title: "没有保存", kind: "warning" });
        return;
      }
      target = chosen;
    }
    try {
      // 保存前格式化（单独一步撤销）。等对话框期间换走了的标签不在编辑器里，不格式化
      if (settings.formatOnSave && tab === active && !courseActive) formatDocument(editor.view);
      // 等对话框期间可能换了标签：存的是发起保存的那个标签
      const content = tabState(tab).doc.toString();
      await writeFile(target, content);
      tab.path = target;
      tab.claude = undefined;
      tab.dirty = false;
      updateFileLabel();
      scheduleSave();
      thumbOnSave(tab, target, content);
    } catch (err) {
      reportFileError("保存", err);
    }
  }

  /**
   * 保存之后更新这个文件的缩略图：截当前预览的那一帧。预览画的不是刚存下去的这份内容（停止输入后还没到自动编译的时间）
   * 就先编一次；编译不过的文件没有缩略图。存的不是当前标签、或者现在截不了（显卡上下文丢了），交给后台去渲染。
   * 含 mainSurface 的也交给后台：预览里的模型、视角、光是所有文件共用的，截下来每次都不一样。
   */
  function thumbOnSave(tab: Tab, path: string, content: string): void {
    if (shaderMode(content).surface) return thumbs.refresh(path);
    if (tab !== active || courseActive || renderer.isContextLost()) return thumbs.want([path]);
    if (editor.getSource() !== content) return thumbs.want([path]);
    if (compiledSource !== content) {
      compileEdited();
      void compileJob.idle().then(() => {
        if (compiledSource === content) thumbOnSave(tab, path, content);
        else thumbs.want([path]);
      });
      return;
    }
    if (lastCompileFailed) return void thumbs.saved(path, content, "failed");
    const shot = renderer.capture(captureWidth(el.canvas), 1);
    const image = shot && pixelsToThumb(shot.pixels, shot.width, shot.height, false);
    if (image) void thumbs.saved(path, content, image);
    else thumbs.want([path]);
  }

  function newShader(): void {
    if (courseActive) return;
    addTab(null, DEFAULT_SHADER);
    editor.focus();
  }

  /** 正在问「确定要关闭吗」的标签：对话框开着时再按 Ctrl+W、再点叉不重复弹 */
  const confirmingClose = new Set<Tab>();

  /**
   * 关掉一个标签；有没保存的改动先用原生对话框确认（实测 window.confirm 在 Tauri 的 WebView 里不弹框就放行了，不能用）。
   * 关完一个不剩时新开一个「未命名」。
   */
  async function closeTab(tab: Tab): Promise<void> {
    if (courseActive || confirmingClose.has(tab)) return;
    if (tab.dirty) {
      confirmingClose.add(tab);
      let yes = false;
      try {
        yes = await ask(`「${tabName(tab)}」有未保存的改动，关闭后这些改动会丢失。`, {
          title: "关闭标签",
          kind: "warning",
          okLabel: "不保存，关闭",
          cancelLabel: "取消",
        });
      } catch (err) {
        console.warn("确认对话框打不开", err);
      } finally {
        confirmingClose.delete(tab);
      }
      // 等对话框期间可能进了课程模式，或者标签已经被别的操作关掉
      if (!yes || !tabs.includes(tab) || courseActive) return;
    }
    const next = activeAfterClose(tabs.length, tabs.indexOf(active), tabs.indexOf(tab));
    tabs.splice(tabs.indexOf(tab), 1);
    if (next < 0) {
      // 先放进去一个占位再换过去：activate 会把编辑器状态存回被关掉的那个标签，无害
      const fresh: Tab = { id: nextTabId++, path: null, dirty: false, state: editor.createState(DEFAULT_SHADER) };
      tabs.push(fresh);
      renderTabs();
      activate(fresh);
    } else if (tab === active) {
      renderTabs();
      activate(tabs[next]);
    } else {
      renderTabs();
      scheduleSave();
    }
    editor.focus();
  }

  // ---------------- 重命名：双击标签或 F2，在标签上直接改文件名

  let renaming: { tab: Tab; input: HTMLInputElement; busy: boolean } | null = null;
  let renameTip: HTMLElement | null = null;
  let renameTipTimer = 0;

  /** 标签下面的一行提示（重命名失败的原因）；ms 之后自己消失，0 表示一直显示到下次输入 */
  function showRenameTip(tab: Tab, message: string, ms: number): void {
    hideRenameTip();
    const node = tabEls.get(tab);
    if (!node) return;
    const rect = node.getBoundingClientRect();
    renameTip = document.createElement("div");
    renameTip.className = "tab-tip";
    renameTip.setAttribute("role", "alert");
    renameTip.textContent = message;
    renameTip.style.left = `${Math.round(rect.left)}px`;
    renameTip.style.top = `${Math.round(rect.bottom + 4)}px`;
    document.body.append(renameTip);
    if (ms) renameTipTimer = window.setTimeout(hideRenameTip, ms);
  }

  function hideRenameTip(): void {
    clearTimeout(renameTipTimer);
    renameTip?.remove();
    renameTip = null;
  }

  /**
   * 开始重命名：标签上的名字换成输入框，默认选中扩展名前面那段。
   * 还没保存过的「未命名」没有文件可改名，相当于另存为。
   */
  function startRename(tab: Tab): void {
    if (courseActive) return;
    if (!tab.path) {
      activate(tab);
      void saveShader(true);
      return;
    }
    cancelRename();
    const name = tabEls.get(tab)?.querySelector<HTMLElement>(".tab-name");
    if (!name) return;
    const input = document.createElement("input");
    input.className = "tab-rename";
    input.value = baseName(tab.path);
    input.spellcheck = false;
    input.setAttribute("aria-label", "新文件名");
    input.style.width = `${Math.max(input.value.length + 2, 8)}ch`;
    name.replaceWith(input);
    renaming = { tab, input, busy: false };
    input.focus();
    input.setSelectionRange(...stemSelection(input.value));

    input.addEventListener("keydown", (event) => {
      // 不让编辑器、命令面板的快捷键（空格暂停、Esc 退出探针）接到
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        void commitRename(false);
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancelRename();
        editor.focus();
      }
    });
    input.addEventListener("input", () => {
      input.classList.remove("invalid");
      input.style.width = `${Math.max(input.value.length + 2, 8)}ch`;
      hideRenameTip();
    });
    input.addEventListener("mousedown", (event) => event.stopPropagation());
    input.addEventListener("dblclick", (event) => event.stopPropagation());
    input.addEventListener("blur", () => void commitRename(true));
  }

  /** 收起输入框，换回名字（不改名），连同失败的提示 */
  function cancelRename(): void {
    if (!renaming) return;
    hideRenameTip();
    const { tab, input } = renaming;
    renaming = null;
    const name = document.createElement("span");
    name.className = "tab-name";
    name.textContent = tabName(tab);
    input.replaceWith(name);
  }

  /**
   * 确认改名。名字不合法、目标已经在了（磁盘上或别的标签里）都不改，告诉用户原因：
   * 按回车确认的留着输入框接着改；点别处失焦的收起输入框，提示留几秒。
   */
  async function commitRename(fromBlur: boolean): Promise<void> {
    const current = renaming;
    if (!current || current.busy || !current.tab.path) return;
    const { tab, input } = current;
    const oldPath = tab.path!;
    const newName = input.value;
    if (newName === baseName(oldPath)) return cancelRename();

    const fail = (message: string) => {
      if (fromBlur) {
        cancelRename();
        showRenameTip(tab, `没有重命名：${message}`, 4000);
      } else {
        input.classList.add("invalid");
        showRenameTip(tab, message, 0);
        input.focus();
      }
    };

    const invalid = fileNameError(newName);
    if (invalid) return fail(invalid);
    const target = renamedPath(oldPath, newName);
    const conflict = openTabConflict(
      tabs.map((t) => t.path),
      tabs.indexOf(tab),
      target,
    );
    if (conflict) return fail(conflict);

    current.busy = true;
    try {
      await renameFile(oldPath, target);
    } catch (err) {
      current.busy = false;
      // 等待期间输入框可能已经被收起（换了标签、关了标签）
      if (renaming === current) fail(String(err));
      else showRenameTip(tab, `没有重命名：${String(err)}`, 4000);
      return;
    }
    tab.path = target;
    if (renaming === current) cancelRename();
    hideRenameTip();
    updateFileLabel();
    // 侧边栏正列着这个文件夹的话，换成新名字
    explorer?.refresh();
    scheduleSave();
    if (!fromBlur) editor.focus();
  }

  /**
   * 改名或移动文件、文件夹（侧边栏用）：打开着的标签路径跟着改（移动文件夹时，里面的文件也是）。
   * 失败时抛出原因，标签不动。
   */
  async function movePath(from: string, to: string, overwrite = false): Promise<void> {
    const moved = tabs.filter((t) => t.path !== null && remapPath(t.path, from, to) !== null);
    // 替换时，被替换的那个文件开着的标签：没改动的等移完关掉（文件已经换成别的了），有改动的不让替换
    const replaced = overwrite ? tabs.filter((t) => !moved.includes(t) && t.path !== null && samePath(t.path, to)) : [];
    if (replaced.some((t) => t.dirty)) {
      throw new Error(`「${baseName(to)}」开着，还有未保存的改动：先保存或关掉再替换`);
    }
    for (const tab of moved) {
      const next = remapPath(tab.path!, from, to)!;
      // 新路径已经在别的标签里开着（那个文件之前被删了、标签还留着）：不改，免得两个标签指着同一个文件
      if (tabs.some((t) => !moved.includes(t) && !replaced.includes(t) && t.path !== null && samePath(t.path, next))) {
        throw new Error(`「${baseName(next)}」已经在另一个标签里打开了`);
      }
    }
    await (explorerDemo ? explorerDemo.demoRename : renameFile)(from, to, overwrite);
    for (const tab of replaced) if (tabs.includes(tab)) await closeTab(tab);
    for (const tab of moved) tab.path = remapPath(tab.path!, from, to);
    if (moved.length) {
      updateFileLabel();
      scheduleSave();
    }
  }

  /** 拖进的文件夹里有同名的：替换（原来的移到回收站）/ 保留两者 / 取消。任一边是文件夹时没有替换 */
  async function askMoveConflict(name: string, dir: string, canReplace: boolean): Promise<"replace" | "keep" | "cancel"> {
    const trash = IS_MAC ? "废纸篓" : "回收站";
    const text =
      `「${dir}」里已经有一个「${name}」了。\n\n` +
      (canReplace ? `替换的话，原来那个会移到${trash}；保留两者的话，移过去的这个会改名。` : "同名的是文件夹，不能替换；保留两者的话，移过去的这个会改名。");
    const REPLACE = "替换";
    const KEEP = "保留两者";
    if (explorerDemo) {
      // 浏览器预览里没有 Tauri 的对话框：两个 confirm 凑合
      if (canReplace && window.confirm(`${text}\n\n确定 = 替换`)) return "replace";
      return window.confirm(`${text}\n\n确定 = 保留两者`) ? "keep" : "cancel";
    }
    const result = await message(text, {
      title: "同名",
      kind: "warning",
      buttons: canReplace ? { yes: REPLACE, no: KEEP, cancel: "取消" } : { ok: KEEP, cancel: "取消" },
    });
    // 自定义按钮返回按钮上的字；以防某些平台返回的是 Yes / No / Ok，一起认
    if (canReplace && (result === REPLACE || result === "Yes")) return "replace";
    if (result === KEEP || (canReplace ? result === "No" : result === "Ok")) return "keep";
    return "cancel";
  }

  /**
   * 删除文件或文件夹（侧边栏）：先问，再移到回收站。打开着的标签：没改动的关掉；有未保存改动的留着，
   * 内容还在编辑器里，存一下就回来了。用户取消返回 false。
   */
  async function deletePath(path: string, isDir: boolean): Promise<boolean> {
    if (courseActive) return false;
    const affected = tabs.filter((t) => t.path !== null && isInside(t.path, path));
    const dirty = affected.filter((t) => t.dirty);
    const trash = IS_MAC ? "废纸篓" : "回收站";
    const lines = [isDir ? `把文件夹「${baseName(path)}」和里面的所有内容移到${trash}？` : `把「${baseName(path)}」移到${trash}？`];
    if (dirty.length) lines.push(`有 ${dirty.length} 个打开着的标签有未保存的改动，会留着不关，需要的话再存一次。`);
    else if (affected.length) lines.push("打开着的标签会一起关掉。");
    const message = lines.join("\n\n");
    // 浏览器预览里没有 Tauri 的对话框
    const yes = explorerDemo
      ? window.confirm(message)
      : await ask(message, { title: "删除", kind: "warning", okLabel: `移到${trash}`, cancelLabel: "取消" });
    if (!yes) return false;
    await (explorerDemo ? explorerDemo.demoDelete : moveToTrash)(path);
    for (const tab of affected) {
      // 等对话框期间可能被关掉、改了内容
      if (tabs.includes(tab) && !tab.dirty) await closeTab(tab);
    }
    return true;
  }

  function reveal(path: string): void {
    if (explorerDemo) return reportFileError(REVEAL_LABEL, "浏览器预览里打不开资源管理器");
    revealInFileManager(path).catch((err) => reportFileError(REVEAL_LABEL, err));
  }

  /** 关掉除 keep 以外的标签；有未保存改动的照常一个个问 */
  async function closeOtherTabs(keep: Tab): Promise<void> {
    activate(keep);
    for (const tab of tabs.filter((t) => t !== keep)) await closeTab(tab);
  }

  function openTabMenu(tab: Tab, x: number, y: number): void {
    if (courseActive) return;
    const saved = tab.path !== null;
    showContextMenu(x, y, [
      { label: saved ? "重命名…" : "另存为…", keys: saved ? "F2" : undefined, run: () => startRename(tab) },
      "-",
      { label: REVEAL_LABEL, disabled: !saved, run: () => tab.path && reveal(tab.path) },
      { label: "复制路径", disabled: !saved, run: () => tab.path && copyPath(tab.path) },
      "-",
      { label: "关闭", keys: tab === active ? "Ctrl+W" : undefined, run: () => void closeTab(tab) },
      { label: "关闭其他标签", disabled: tabs.length < 2, run: () => void closeOtherTabs(tab) },
    ]);
  }

  // ------------------------------------------------------------ 播放控制

  /**
   * 预览卡片的标题栏：标题、画布比例、读数（分辨率、fps、iTime）、暂停和归零。
   * 课页的预览卡片有它自己的一份（course/view.ts），按钮管的是课页的时钟。
   */
  const head = previewHead({ title: "预览", onTogglePause: togglePause, onReset: resetTime });
  el.panePreview.prepend(head.el);
  head.extras.append(el.aspectControl, el.modelControl);
  head.addAction(channels.button);

  /** 暂停、归零（空格、Ctrl+R、命令面板）：课程模式里作用于课页的时钟（预览和目标窗口一起），不动自由模式的 */
  function togglePause(): void {
    if (courseActive && course) return course.togglePause();
    renderer.setPaused(!renderer.isPaused());
    head.setPaused(renderer.isPaused());
    scheduleSave();
  }

  function resetTime(): void {
    if (courseActive && course) course.resetTime();
    else renderer.resetTime();
  }

  // ------------------------------------------------------------ 命令

  /** 现在用的编辑器：课程模式里是课页的 */
  const activeView = () => (courseActive && course ? course.editorView : editor.view);

  /** 在编辑器上执行一个 CodeMirror 命令（先把焦点给编辑器） */
  const inEditor = (cmd: Command) => () => {
    const view = activeView();
    view.focus();
    cmd(view);
  };

  /** 课程模式里没有文件、纹理槽和 AI 助手，也不编译自由模式的代码 */
  const commands = (): PaletteCommand[] => {
    const all = allCommands();
    const courseCommand: PaletteCommand[] = settings.courseMode
      ? [
          {
            id: "course.toggle",
            category: "课程",
            title: courseActive ? "回到自由模式" : "进入课程模式",
            aliases: "course lesson",
            run: () => (courseActive ? exitCourse() : void enterCourse()),
          },
        ]
      : [];
    return [...courseCommand, ...(courseActive ? all.filter((c) => !/^(file|channel|ai|build)\./.test(c.id)) : all)];
  };

  const allCommands = (): PaletteCommand[] => [
    { id: "file.new", category: "文件", title: "新建标签（示例着色器）", aliases: "new tab", run: newShader },
    { id: "file.open", category: "文件", title: "打开…", keys: "Ctrl+O", aliases: "open", run: () => void openShader() },
    { id: "file.save", category: "文件", title: "保存", keys: "Ctrl+S", aliases: "save", run: () => void saveShader(false) },
    { id: "file.saveAs", category: "文件", title: "另存为…", keys: "Ctrl+Shift+S", aliases: "save as", run: () => void saveShader(true) },
    { id: "file.rename", category: "文件", title: "重命名当前文件…", keys: "F2", aliases: "rename", run: () => startRename(active) },
    { id: "file.close", category: "文件", title: "关闭当前标签", keys: "Ctrl+W", aliases: "close tab", run: () => void closeTab(active) },
    {
      id: "file.explorer",
      category: "视图",
      title: explorerOpen ? "收起文件浏览侧边栏" : "展开文件浏览侧边栏",
      keys: "Ctrl+B",
      aliases: "explorer sidebar files folder",
      run: () => setExplorerOpen(!explorerOpen),
    },
    {
      id: "file.searchFiles",
      category: "文件",
      title: "在当前文件夹里搜索文件名…",
      keys: "Ctrl+Shift+F",
      aliases: "search find files folder explorer",
      run: searchFiles,
    },
    { id: "file.nextTab", category: "文件", title: "下一个标签", keys: "Ctrl+Tab", aliases: "next tab", run: () => cycleTab(1) },
    { id: "file.prevTab", category: "文件", title: "上一个标签", keys: "Ctrl+Shift+Tab", aliases: "previous tab", run: () => cycleTab(-1) },
    ...tabs.map((tab, i) => ({
      id: `file.tab${i}`,
      category: "标签",
      title: tabName(tab) + (tab === active ? "（当前）" : ""),
      aliases: `tab switch ${tab.path ?? ""}`,
      run: () => activate(tab),
    })),
    { id: "time.toggle", category: "播放", title: renderer.isPaused() ? "继续时间" : "暂停时间", keys: "空格", aliases: "pause play", run: togglePause },
    { id: "time.reset", category: "播放", title: "时间归零", keys: "Ctrl+R", aliases: "reset time", run: resetTime },
    { id: "build.compile", category: "编译", title: "立即编译", aliases: "compile", run: compileEdited },
    { id: "edit.find", category: "编辑", title: "查找", keys: "Ctrl+F", aliases: "find search", run: inEditor(openSearchPanel) },
    { id: "edit.replace", category: "编辑", title: "替换", keys: "Ctrl+H", aliases: "replace", run: inEditor(openSearchPanel) },
    { id: "edit.gotoLine", category: "编辑", title: "跳转到行…", keys: "Ctrl+G", aliases: "goto line", run: inEditor(gotoLine) },
    { id: "edit.definition", category: "编辑", title: "转到定义（在定义处：列出用法）", keys: "F12", aliases: "go to definition symbol usages references 用法", run: inEditor(goToDefinition) },
    { id: "edit.navBack", category: "编辑", title: "返回跳转前的位置", keys: "Alt+←", aliases: "go back navigate", run: inEditor(navigateBack) },
    { id: "edit.navForward", category: "编辑", title: "前进到下一个位置", keys: "Alt+→", aliases: "go forward navigate", run: inEditor(navigateForward) },
    { id: "edit.format", category: "编辑", title: "格式化代码", keys: "Shift+Alt+F", aliases: "format document reformat code 格式化", run: inEditor(formatDocument) },
    { id: "edit.comment", category: "编辑", title: "切换行注释", keys: "Ctrl+/", aliases: "comment", run: inEditor(toggleComment) },
    { id: "edit.selectAll", category: "编辑", title: "选中所有相同内容", keys: "Ctrl+Shift+L", aliases: "select occurrences", run: inEditor(selectSelectionMatches) },
    { id: "edit.complete", category: "编辑", title: "触发自动补全", keys: "Ctrl+Space", aliases: "suggest", run: inEditor(startCompletion) },
    { id: "edit.parameterHints", category: "编辑", title: "显示参数提示", keys: "Ctrl+Shift+Space", aliases: "parameter hints signature help 参数", run: inEditor(showParameterHints) },
    { id: "edit.foldAll", category: "编辑", title: "折叠全部", aliases: "fold", run: inEditor(foldAll) },
    { id: "edit.unfoldAll", category: "编辑", title: "展开全部", aliases: "unfold", run: inEditor(unfoldAll) },
    { id: "edit.nextProblem", category: "编辑", title: "跳到下一个问题", keys: "F8", aliases: "error problem", run: inEditor(nextDiagnostic) },
    { id: "view.settings", category: "首选项", title: "打开设置", keys: "Ctrl+,", aliases: "settings preferences", run: () => settingsPanel.open(settings) },
    { id: "view.zoomIn", category: "视图", title: "放大字号", keys: "Ctrl+=", aliases: "zoom in font", run: () => zoomFont(1) },
    { id: "view.zoomOut", category: "视图", title: "缩小字号", keys: "Ctrl+-", aliases: "zoom out font", run: () => zoomFont(-1) },
    { id: "view.zoomReset", category: "视图", title: "重置字号", keys: "Ctrl+0", aliases: "zoom reset font", run: () => zoomFont(0) },
    { id: "view.wrap", category: "视图", title: `${settings.wordWrap ? "关闭" : "开启"}自动折行`, aliases: "word wrap 自动换行", run: () => updateSettings({ wordWrap: !settings.wordWrap }) },
    { id: "view.lineNumbers", category: "视图", title: `${settings.lineNumbers ? "隐藏" : "显示"}行号`, aliases: "line numbers", run: () => updateSettings({ lineNumbers: !settings.lineNumbers }) },
    { id: "view.brackets", category: "视图", title: `${settings.bracketColors ? "关闭" : "开启"}括号配对着色`, aliases: "bracket colors", run: () => updateSettings({ bracketColors: !settings.bracketColors }) },
    { id: "view.guides", category: "视图", title: `${settings.indentGuides ? "隐藏" : "显示"}缩进参考线`, aliases: "indent guides", run: () => updateSettings({ indentGuides: !settings.indentGuides }) },
    { id: "view.ligatures", category: "视图", title: `${settings.ligatures ? "关闭" : "开启"}字体连字`, aliases: "ligatures", run: () => updateSettings({ ligatures: !settings.ligatures }) },
    ...THEMES.map((t) => ({
      id: `theme.${t.id}`,
      category: "主题",
      title: t.name + (t.id === settings.theme ? "（当前）" : ""),
      aliases: `theme color ${t.name}`,
      run: () => updateSettings({ theme: t.id }),
    })),
    ...Array.from({ length: CHANNEL_COUNT }, (_, i) => ({
      id: `channel.pick${i}`,
      category: "纹理",
      title: `为 iChannel${i} 选择图片…`,
      aliases: `texture channel ${i}`,
      run: () => void channels.pickImage(i),
    })),
    {
      id: "channel.clearAll",
      category: "纹理",
      title: "清空所有纹理槽",
      aliases: "clear textures",
      run: () => {
        for (let i = 0; i < CHANNEL_COUNT; i++) channels.clear(i);
      },
    },
    // AI 助手关闭时不出现在命令面板里
    ...(assistant
      ? [{ id: "ai.focus", category: "AI 助手", title: "聚焦输入框", aliases: "ai assistant chat claude", run: () => assistant?.focus() }]
      : []),
  ];

  const palette = new CommandPalette(commands, (line) => (courseActive && course ? course.goToLine(line) : editor.goToLine(line)));

  // ------------------------------------------------------------ 界面事件

  el.fileWidget.addEventListener("click", openFileMenu);
  el.btnPalette.addEventListener("click", () => palette.open());
  el.btnSettings.addEventListener("click", () => settingsPanel.open(settings));

  el.sbCursor.addEventListener("click", inEditor(gotoLine));
  el.sbIndent.addEventListener("click", () => {
    const sizes = [2, 4, 8];
    updateSettings({ tabSize: sizes[(sizes.indexOf(settings.tabSize) + 1) % sizes.length] });
  });
  el.sbUpdate.addEventListener("click", () => settingsPanel.open(settings, "about"));
  el.sbFont.addEventListener("click", () => settingsPanel.open(settings, "appearance"));

  window.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if ((mod && event.shiftKey && key === "p") || event.key === "F1") {
      event.preventDefault();
      palette.open();
      return;
    }
    if (mod && key === ",") {
      event.preventDefault();
      settingsPanel.open(settings);
      return;
    }
    // 界面字号：Ctrl+Alt+加号 / 减号 / 0。按 code 认键（数字小键盘也算），要在下面代码字号的 Ctrl+= 之前拦
    if (mod && event.altKey) {
      const code = event.code;
      const step =
        code === "Equal" || code === "NumpadAdd" ? 1
        : code === "Minus" || code === "NumpadSubtract" ? -1
        : code === "Digit0" || code === "Numpad0" ? 0
        : null;
      if (step !== null) {
        event.preventDefault();
        zoomUi(step);
        return;
      }
    }
    // 字号缩放；同时拦住 WebView 自带的整页缩放
    if (mod && (key === "=" || key === "+")) {
      event.preventDefault();
      zoomFont(1);
      return;
    }
    if (mod && (key === "-" || key === "_")) {
      event.preventDefault();
      zoomFont(-1);
      return;
    }
    if (mod && key === "0") {
      event.preventDefault();
      zoomFont(0);
      return;
    }
    if (palette.isOpen || settingsPanel.isOpen) return;

    // defaultPrevented：这次 Esc 已经被别的东西用掉了（关补全、关滑条、关查找框、关命令面板）
    if (event.key === "Escape" && !event.defaultPrevented && formula?.exitProbe()) {
      event.preventDefault();
      return;
    }
    if (event.key === " " && !isTypingTarget(event.target) && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      togglePause();
      return;
    }
    if (mod && key === "r") {
      event.preventDefault();
      resetTime();
      return;
    }
    // 标签：课程模式里没有标签栏，这些键都不管
    if (mod && key === "w") {
      event.preventDefault();
      if (!courseActive) void closeTab(active);
      return;
    }
    if (mod && (event.key === "Tab" || event.key === "PageDown" || event.key === "PageUp")) {
      event.preventDefault();
      if (!courseActive) cycleTab(event.key === "PageUp" || (event.key === "Tab" && event.shiftKey) ? -1 : 1);
      return;
    }
    if (event.key === "F2" && !mod) {
      event.preventDefault();
      if (!courseActive) startRename(active);
      return;
    }
    // 课程模式里不打开、不保存文件：代码自动存进进度，Ctrl+S 只按设置格式化（只动 TODO 区）
    if (mod && key === "s") {
      event.preventDefault();
      if (!courseActive) void saveShader(event.shiftKey);
      else if (settings.formatOnSave) formatDocument(activeView());
      return;
    }
    if (mod && key === "o") {
      event.preventDefault();
      if (!courseActive) void openShader();
      return;
    }
    // 和 VS Code 一样 Ctrl+B 收起 / 展开侧边栏
    if (mod && key === "b" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (!courseActive) setExplorerOpen(!explorerOpen);
    }
  });

  // Ctrl+Shift+F：在当前文件夹里按名字搜（侧边栏收着就先展开）。
  // 要在捕获阶段拦：CodeMirror 找不到 Shift-Mod-f 时会退回 Mod-f，冒泡到 window 之前编辑器的查找框已经弹出来了
  window.addEventListener(
    "keydown",
    (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod || !event.shiftKey || event.altKey || event.key.toLowerCase() !== "f") return;
      if (courseActive || palette.isOpen || settingsPanel.isOpen) return;
      event.preventDefault();
      event.stopPropagation();
      searchFiles();
    },
    true,
  );

  // Ctrl+滚轮：在编辑区缩放字号，其它地方仅阻止整页缩放
  window.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if ((event.target as HTMLElement).closest?.(".cm-editor")) zoomFont(event.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );

  // ------------------------------------------------------------ 鼠标

  // 和 Shadertoy 一样只在按住左键时更新 iMouse；捕获指针，拖出画布也能继续跟踪
  function canvasPoint(event: PointerEvent): [number, number] {
    const rect = el.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(rect.width, 1);
    // 翻转 Y，让原点落在左下角，和 gl_FragCoord 一致
    const y = 1 - (event.clientY - rect.top) / Math.max(rect.height, 1);
    return [Math.min(Math.max(x, 0), 1), Math.min(Math.max(y, 0), 1)];
  }

  // 画面是 3D 模型时左键转视角、右键转光，iMouse 不动。看的是画面，不是编辑器里的代码：编译不过时两边可能不一样
  let turning: { x: number; y: number; turn: (dx: number, dy: number) => ModelView } | null = null;

  el.canvas.addEventListener("pointerdown", (event) => {
    const model = renderer.showsModel;
    if (event.button !== 0 && !(model && event.button === 2)) return;
    el.canvas.setPointerCapture(event.pointerId);
    if (!model) return renderer.pointerDown(...canvasPoint(event));
    const behind = lightBehind(renderer.modelView);
    const turn =
      event.button === 0
        ? (dx: number, dy: number) => orbit(renderer.modelView, dx, dy)
        : (dx: number, dy: number) => turnLight(renderer.modelView, dx, dy, behind);
    turning = { x: event.clientX, y: event.clientY, turn };
  });
  el.canvas.addEventListener("contextmenu", (event) => {
    if (renderer.showsModel) event.preventDefault();
  });
  el.canvas.addEventListener("pointermove", (event) => {
    const [x, y] = canvasPoint(event);
    if (turning) {
      if (renderer.showsModel) setModelView(turning.turn(event.clientX - turning.x, event.clientY - turning.y));
      turning = { ...turning, x: event.clientX, y: event.clientY };
    } else renderer.pointerMove(x, y);
    showPointer(x, y);
  });
  const pointerEnd = () => {
    turning = null;
    renderer.pointerUp();
  };
  el.canvas.addEventListener("pointerup", pointerEnd);
  el.canvas.addEventListener("pointercancel", pointerEnd);
  el.canvas.addEventListener("dblclick", () => {
    if (renderer.showsModel) setModelView(resetView(renderer.modelView));
  });
  el.canvas.addEventListener(
    "wheel",
    (event) => {
      if (!renderer.showsModel || event.ctrlKey) return;
      event.preventDefault();
      // 有的鼠标按行报，不按像素
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
      setModelView(zoomBy(renderer.modelView, pixels));
    },
    { passive: false },
  );
  el.canvas.addEventListener("pointerleave", () => (el.sbPointer.hidden = true));

  /**
   * 底栏里的读数：鼠标下那个像素的坐标（和 gl_FragCoord 一样左下角为原点，
   * 该像素的 fragCoord 是它加 0.5），以及这个像素中心的 vUV。画面是 3D 模型时 vUV 是模型的贴图坐标，不写。
   */
  function showPointer(x: number, y: number): void {
    const w = el.canvas.width;
    const h = el.canvas.height;
    const px = Math.min(Math.floor(x * w), w - 1);
    const py = Math.min(Math.floor(y * h), h - 1);
    const u = ((px + 0.5) / w).toFixed(3);
    const v = ((py + 0.5) / h).toFixed(3);
    // 坐标按画布尺寸的位数补齐（前面补空格），鼠标移动时读数的宽度不跳
    const pad = (n: number, max: number) => String(n).padStart(String(max).length, " ");
    const uv = renderer.showsModel ? "" : `  uv ${u}, ${v}`;
    el.sbPointer.textContent = `px ${pad(px, w - 1)}, ${pad(py, h - 1)}${uv}`;
    el.sbPointer.hidden = false;
  }

  // ------------------------------------------------------------ 模型

  el.modelSelect.append(...SHAPES.map(({ id, name }) => new Option(name, id)));
  el.modelSelect.addEventListener("change", () => setModelView({ ...renderer.modelView, shape: el.modelSelect.value as Shape }));

  function setModelView(view: ModelView): void {
    renderer.setModelView(view);
    el.modelSelect.value = view.shape;
    scheduleSave();
  }
  renderer.setModelView(config.modelView);
  el.modelSelect.value = config.modelView.shape;

  /** 画面变成了模型，或者变回了平面 */
  function syncModel(model: boolean): void {
    if (el.modelControl.hidden === !model) return;
    el.modelControl.hidden = !model;
    el.canvasWrap.classList.toggle("model", model);
  }

  // ------------------------------------------------------------ 画布比例

  const ASPECT_PRESETS = ["1:1", "2:1", "4:1"];

  /** 按比例在预览区里放下最大的画布；渲染器每帧按 clientWidth/Height 调整分辨率。 */
  function layoutCanvas(): void {
    el.canvasWrap.classList.toggle("fixed-aspect", canvasAspect !== null);
    if (!canvasAspect) {
      el.canvas.style.width = el.canvas.style.height = "";
      return;
    }
    const ratio = canvasAspect[0] / canvasAspect[1];
    const availW = el.canvasWrap.clientWidth;
    const availH = el.canvasWrap.clientHeight;
    const width = Math.min(availW, availH * ratio);
    el.canvas.style.width = `${Math.floor(width)}px`;
    el.canvas.style.height = `${Math.floor(width / ratio)}px`;
  }

  function syncAspectControl(): void {
    const key = canvasAspect ? `${canvasAspect[0]}:${canvasAspect[1]}` : "fill";
    const preset = key === "fill" || ASPECT_PRESETS.includes(key);
    el.aspectSelect.value = preset ? key : "custom";
    el.aspectCustom.hidden = preset;
    if (canvasAspect && !preset) {
      el.aspectW.value = String(canvasAspect[0]);
      el.aspectH.value = String(canvasAspect[1]);
    }
  }

  function setCanvasAspect(aspect: [number, number] | null): void {
    canvasAspect = aspect;
    layoutCanvas();
    scheduleSave();
  }

  el.aspectSelect.addEventListener("change", () => {
    const value = el.aspectSelect.value;
    if (value === "custom") {
      // 以当前比例为起点，没有就给个 3:1
      const [w, h] = canvasAspect ?? [3, 1];
      el.aspectW.value = String(w);
      el.aspectH.value = String(h);
      el.aspectCustom.hidden = false;
      setCanvasAspect([w, h]);
      el.aspectW.select();
      return;
    }
    el.aspectCustom.hidden = true;
    setCanvasAspect(value === "fill" ? null : (value.split(":").map(Number) as [number, number]));
  });

  const onCustomInput = () => {
    const w = Number(el.aspectW.value);
    const h = Number(el.aspectH.value);
    // 输入到一半（空、0、比例过于极端）时先不应用
    if (w > 0 && h > 0 && w / h >= 0.05 && w / h <= 20) setCanvasAspect([w, h]);
  };
  el.aspectW.addEventListener("input", onCustomInput);
  el.aspectH.addEventListener("input", onCustomInput);

  new ResizeObserver(layoutCanvas).observe(el.canvasWrap);
  syncAspectControl();
  layoutCanvas();

  // ------------------------------------------------------------ 分隔条

  /** 只写侧边栏宽度、展开没有和编辑区比例；各列怎么算（包括卡片之间的缝）在 styles.css 的 .workspace 里 */
  function applyLayout(): void {
    el.workspace.classList.toggle("explorer-open", explorerOpen);
    el.workspace.style.setProperty("--explorer-w", `${explorerWidth}px`);
    el.workspace.style.setProperty("--editor-ratio", String(editorRatio));
  }

  function applyRatio(ratio: number): void {
    editorRatio = Math.min(Math.max(ratio, 0.15), 0.85);
    applyLayout();
  }

  function setExplorerOpen(open: boolean): void {
    explorerOpen = open;
    el.explorer.hidden = !open;
    el.explorerResizer.hidden = !open;
    el.btnExplorer.classList.toggle("active", open);
    el.btnExplorer.setAttribute("aria-pressed", String(open));
    applyLayout();
    explorer?.setVisible(open);
    // 收起时焦点在侧边栏里的话还给编辑器，不然键盘输入落空
    if (!open && document.activeElement && el.explorer.contains(document.activeElement)) editor.focus();
    scheduleSave();
  }

  explorer = new ExplorerPanel(
    el.explorer,
    {
      listDir: explorerDemo ? explorerDemo.demoListDir : listDir,
      openFile: (path) => void openFiles([path]),
      activePath: () => active.path,
      chooseDir: async () => {
        try {
          const dir = await open({ directory: true, multiple: false, defaultPath: explorer?.currentDir ?? undefined });
          return typeof dir === "string" ? dir : null;
        } catch (err) {
          console.warn("选择文件夹失败", err);
          return null;
        }
      },
      dirChanged: () => scheduleSave(),
      collapse: () => setExplorerOpen(false),
      focusEditor: () => editor.focus(),
      movePath,
      askMoveConflict,
      reveal,
      deletePath,
      thumb: (path, name) => fileThumb(thumbs, path, name),
      showing: (paths) => {
        thumbs.want(paths);
        // 列表刷新过（换了文件夹、改名、删除、窗口切回来）：文件名的 Git 颜色也跟着重新查
        scheduleGitRefresh();
      },
      gitStatus: (path) => gitStatuses.get(path),
    },
    active.path ? null : (config.explorerDir ?? explorerDemo?.DEMO_ROOT ?? null),
  );
  el.btnExplorer.addEventListener("click", () => setExplorerOpen(!explorerOpen));

  function searchFiles(): void {
    if (!explorerOpen) setExplorerOpen(true);
    explorer?.focusSearch();
  }
  // 在别的程序里新建、删了文件，切回来时列表跟着变
  window.addEventListener("focus", () => {
    explorer?.refresh();
    // 在别的工具里改了文件、提交了：改动标记和文件名颜色跟着变（文件树收起时 refresh 不会回调 showing）
    scheduleGitRefresh();
  });

  el.explorerResizer.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    el.explorerResizer.setPointerCapture(event.pointerId);
    el.explorerResizer.classList.add("dragging");
    // 手柄在缝里：按住的位置离侧边栏右边缘有一点距离，拖的时候保持住，不然一按就跳一下
    const left = el.explorer.getBoundingClientRect().left;
    const grab = event.clientX - el.explorer.getBoundingClientRect().right;
    const onMove = (move: PointerEvent) => {
      explorerWidth = clampWidth(move.clientX - grab - left);
      applyLayout();
    };
    const onUp = () => {
      el.explorerResizer.classList.remove("dragging");
      el.explorerResizer.removeEventListener("pointermove", onMove);
      el.explorerResizer.removeEventListener("pointerup", onUp);
      scheduleSave();
    };
    el.explorerResizer.addEventListener("pointermove", onMove);
    el.explorerResizer.addEventListener("pointerup", onUp);
  });
  el.explorerResizer.addEventListener("dblclick", () => {
    explorerWidth = EXPLORER_WIDTH.default;
    applyLayout();
    scheduleSave();
  });

  applyRatio(editorRatio);
  setExplorerOpen(explorerOpen);

  el.splitter.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    el.splitter.setPointerCapture(event.pointerId);
    el.splitter.classList.add("dragging");

    // 侧边栏右边才是编辑区和预览区分的那段宽度（去掉中间那条缝）；按住的位置离编辑区右边缘的距离拖的时候保持住
    const grab = event.clientX - el.paneEditor.getBoundingClientRect().right;
    const onMove = (move: PointerEvent) => {
      const left = el.paneEditor.getBoundingClientRect().left;
      const right = el.panePreview.getBoundingClientRect().right;
      applyRatio((move.clientX - grab - left) / Math.max(right - left - el.splitter.offsetWidth, 1));
    };
    const onUp = () => {
      el.splitter.classList.remove("dragging");
      el.splitter.removeEventListener("pointermove", onMove);
      el.splitter.removeEventListener("pointerup", onUp);
      scheduleSave();
    };
    el.splitter.addEventListener("pointermove", onMove);
    el.splitter.addEventListener("pointerup", onUp);
  });
  el.splitter.addEventListener("dblclick", () => {
    applyRatio(0.5);
    scheduleSave();
  });

  // ------------------------------------------------------------ 拖放

  // Tauri 接管了 OS 的文件拖放，所以走 onDragDropEvent；事件里的坐标是物理像素，
  // 除以 devicePixelRatio 后就能和 DOM 的 getBoundingClientRect 对上。
  function registerDragDrop(): Promise<unknown> {
    return getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;

      // 课程模式里不接收拖进来的文件
      if (courseActive || payload.type === "leave") {
        channels.setDragTarget(null);
        return;
      }

      const dpr = window.devicePixelRatio || 1;
      const position = "position" in payload ? payload.position : null;
      const clientX = position ? position.x / dpr : -1;
      const clientY = position ? position.y / dpr : -1;

      if (payload.type === "enter" || payload.type === "over") {
        channels.setDragTarget(channels.slotIndexAt(clientX, clientY));
        return;
      }

      if (payload.type !== "drop") return;

      const slot = channels.slotIndexAt(clientX, clientY);
      channels.setDragTarget(null);

      const images = payload.paths.filter((path) => ChannelPanel.isImagePath(path));
      const others = payload.paths.filter((path) => !ChannelPanel.isImagePath(path));

      // 图片拖到 AI 助手面板上：当参考图
      if (assistant && images.length > 0 && assistant.containsPoint(clientX, clientY)) {
        const target = assistant;
        void readReferenceImages(images).then((read) => target.addReferenceImages(read));
        return;
      }

      if (slot !== null && images.length > 0) {
        // 一次拖多张图：从命中的通道开始依次填充（落在空通道上时只填空着的，见 dropImages）
        channels.dropImages(slot, images);
      } else if (others.length > 0) {
        // 拖进来的不是图片，就当作着色器源码打开，一个文件一个标签
        void openFiles(others);
      } else if (images.length > 0) {
        // 图片没落在槽位上，填进第一个空槽
        const free = channels.toConfig().findIndex((entry) => entry === null);
        if (free >= 0) void channels.loadInto(free, images[0]);
      }
    });
  }

  // ------------------------------------------------------------ 启动

  renderer.onStats = (stats) => {
    head.setStats(stats);
    syncModel(stats.model);
  };

  // 显卡上下文丢了（显卡重置）：预览上盖一层提示，「编译失败」的角标先收起来。
  // 恢复后渲染器照丢之前的代码接着画，这里按编辑器里现在的代码再编一遍，报错、角标、公式视图跟着更新
  const previewLost = gpuLostHint();
  el.canvasWrap.append(previewLost);
  renderer.onContextChange = (lost) => {
    previewLost.hidden = !lost;
    checked = null;
    if (lost) el.previewBadge.hidden = true;
    else compileEdited();
  };

  renderer.setPaused(config.paused);
  head.setPaused(config.paused);
  renderTabs();
  updateFileLabel();
  renderSettingsStatus();
  syncAssistant();
  syncFormula();
  syncCourseButton();
  compileOpened();
  renderer.start();
  editor.focus();

  // 下面这些都不该挡住首帧，失败了也只记日志
  texturesRestored = channels.restore(config.channels);
  syncMcp();
  updates?.setAuto(settings.autoCheckUpdates);
  try {
    registerDragDrop().catch((err) => console.warn("拖放事件注册失败", err));
  } catch (err) {
    console.warn("拖放事件注册失败", err);
  }
  // 双击 .glsl 等文件打开（冷启动带的、加载期间收到的、应用开着时又双击的）：按标签打开，开着的换过去。
  // 课程模式里先退回自由模式，否则新标签开在背后看不见
  if (inTauri) {
    connectFileOpens(tauriFileOpenBridge, async (paths) => {
      exitCourse();
      await openFiles(paths);
    }).catch((err) => console.warn("文件打开请求注册失败", err));
  }
  window.addEventListener("beforeunload", () => {
    void saveConfig(snapshot());
    void course?.flush();
  });

  // 关窗时先拦下来把状态写完再真正销毁，否则 IPC 可能来不及跑完
  try {
    const appWindow = getCurrentWindow();
    if (IS_MAC) document.documentElement.classList.add("platform-mac");
    else setupWindowControls(appWindow);
    appWindow
      .onCloseRequested(async (event) => {
        event.preventDefault();
        await Promise.all([saveConfig(snapshot()), course?.flush()]);
        await appWindow.destroy();
      })
      .catch((err) => console.warn("关窗回调注册失败", err));
  } catch (err) {
    console.warn("不在 Tauri 环境中", err);
  }
}

/** macOS 用系统红绿灯（tauri.macos.conf.json 里开了 Overlay 标题栏），不画自己的窗口按钮 */
const IS_MAC = /Mac/.test(navigator.platform || navigator.userAgent);

/** 自绘标题栏的最小化 / 最大化 / 关闭按钮；最大化按钮随窗口状态切换图标。 */
function setupWindowControls(appWindow: ReturnType<typeof getCurrentWindow>): void {
  el.winMin.addEventListener("click", () => void appWindow.minimize());
  el.winMax.addEventListener("click", () => void appWindow.toggleMaximize());
  // close() 会走 onCloseRequested，先保存配置再销毁
  el.winClose.addEventListener("click", () => void appWindow.close());

  const syncMaximized = async () => {
    const maximized = await appWindow.isMaximized();
    el.winMax.dataset.icon = maximized ? "winRestore" : "winMax";
    el.winMax.title = maximized ? "还原" : "最大化";
    hydrateIcons(el.winMax.parentElement!);
  };
  void syncMaximized();
  appWindow.onResized(() => void syncMaximized()).catch((err) => console.warn("窗口尺寸监听注册失败", err));
}

/** 窗口在配置里默认隐藏，主题和界面就绪后才显示，启动时就不会闪。 */
async function showWindow(): Promise<void> {
  try {
    await getCurrentWindow().show();
  } catch (err) {
    console.warn("显示窗口失败", err);
  }
}

// main 中途失败也要显示窗口，否则要等 Rust 侧的兜底定时器
void main().finally(showWindow);

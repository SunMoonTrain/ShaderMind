import "katex/dist/katex.min.css";

import katex from "katex";
import type { EditorView } from "@codemirror/view";
import { ask } from "../dialogs";

import { errorText } from "../ai/api";
import { formatCompileErrors } from "../ai/prompt";
import { translateToUnity } from "../ai/translate";
import type { UnityTarget } from "../ai/unity";
import { copyFile, createDir, pathExists, writeTextFile } from "../config";
import { createEditor, type CursorInfo, type EditorHandle } from "../editor";
import { lockedEditing } from "../editor/locks";
import type { FormulaTarget } from "../formula/view";
import { peekWith } from "../peek";
import { type AlphaMode, type ShaderDiagnostic } from "../glsl";
import { shapeName } from "../model/mesh";
import { DEFAULT_VIEW, describeView, type ModelView } from "../model/orbit";
import { turnWithPointer } from "../model/turning";
import { CHANNEL_COUNT, Clock, Renderer } from "../renderer";
import type { EditorSettings } from "../settings";
import { gpuLostHint } from "../ui/gpu-lost";
import { icon } from "../ui/icons";
import { LatestJob } from "../latest-job";
import { compileDot } from "../ui/compile-dot";
import { previewHead, type PreviewHead } from "../ui/preview-head";
import { statusStrip } from "../ui/status-strip";
import { courseTranslation, exportedCode, joinPath, libraryHeader, safeName, uniqueName, usedTextures } from "./export";
import { devSource, inTauri, loadProgress, saveProgress, tauriSource, type CourseSource } from "./fs";
import {
  CONTEXT_LOST,
  JUDGE_TIMES,
  OffscreenShader,
  bindTextures,
  heatmapCanvas,
  judgeFrames,
  judgeViews,
  pixelsToCanvas,
  type Verdict,
} from "./judge";
import { loadCourseMap, loadLesson, type CourseMap, type ExerciseFiles, type LessonContent, type LessonEntry } from "./loader";
import { renderLessonMarkdown, type LessonFigure, type RenderedLesson } from "./markdown";
import {
  EXERCISE_LABELS,
  TARGET_LABELS,
  TEXTURE_ROLE_LABELS,
  USE_LABELS,
  exerciseConfig,
  tagsLabel,
  templateFile,
  toleranceFor,
  type ExerciseKey,
  type LessonTags,
} from "./model";
import {
  emptyProgress,
  exerciseProgress,
  fillUnlocked,
  hashText,
  lessonCompleted,
  lessonUnlocked,
  updateExercise,
  type CourseProgress,
} from "./progress";
import { editableSpans, fillRegions, regionContents } from "./regions";
import { TranslateDialog } from "./translate-dialog";

/** 课程模式需要从 ShaderMind 拿到 / 交还的东西 */
export interface CourseHost {
  /** 课程的界面挂在这里（#app，占工作区和纹理栏那两行） */
  parent: HTMLElement;
  settings(): EditorSettings;
  /** 弹出选文件夹的对话框，选了就写进设置；返回选中的路径，取消时为 null */
  chooseDir(): Promise<string | null>;
  /** 同上，选的是 shader 库文件夹（第一次「存进 shader 库」时） */
  chooseLibraryDir(): Promise<string | null>;
  /** 翻译成 Unity 的结果：弹出保存对话框写进去；返回保存到的路径，取消时为 null（和自由模式的助手共用） */
  saveUnityShader(defaultPath: string, contents: string): Promise<string | null>;
  /** 回到自由模式 */
  exit(): void;
  /** 状态栏上的光标位置（光标动了，公式视图也跟着高亮） */
  onCursor(info: CursorInfo): void;
  /** 课页的代码改了，正要编译或者刚编完：公式视图跟着重新解析 */
  onSourceChange(): void;
  /** 进了课页或回了地图：公式视图跟着出现或藏起来（见 formulaTarget） */
  onLessonPageChange(): void;
  /** 换了题、进了课页或回了地图：顶栏的文件小部件跟着换（见 fileLabel） */
  onFileChange(): void;
}

type Tab = "example" | ExerciseKey;

const SAVE_DEBOUNCE_MS = 600;
const LOCKED_HINT = "这里是锁定区：只能改 TODO 区里的行";
/** 判定用的离屏画布丢了显卡上下文：这次不判 */
const CHECK_LOST = "显卡重置了，现在检查不了：等它恢复以后再点「检查」";

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** target 在课文的颜色（.lesson-color）上：把代码复制到剪贴板，色块旁闪一下「已复制」。复制了返回 true */
function copyColor(target: EventTarget | null): boolean {
  const chip = (target as HTMLElement | null)?.closest?.<HTMLElement>(".lesson-color");
  const code = chip?.dataset.copy;
  if (!chip || !code) return false;
  navigator.clipboard.writeText(code).then(
    () => {
      chip.classList.add("copied");
      chip.title = "已复制";
      setTimeout(() => {
        chip.classList.remove("copied");
        chip.title = "点击复制";
      }, 1200);
    },
    (err) => console.warn("复制颜色失败", err),
  );
  return true;
}

const math = (tex: string, display: boolean) =>
  katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html", strict: "ignore" });

const firstError = (errors: ShaderDiagnostic[]) => {
  const e = errors[0];
  return e ? `${e.line === null ? "" : `第 ${e.line} 行：`}${e.message}` : "";
};

/**
 * 课程模式：课程地图 + 课页。课页自己建一套编辑器和渲染器（用 ShaderMind 现有的编辑器组件和渲染器），
 * 不碰自由模式的代码、纹理槽、画布比例和配置。方案见 docs/course-plan.md。
 */
export class CourseView {
  private readonly root: HTMLElement;
  private readonly mapPage: HTMLElement;
  private readonly lessonPage: HTMLElement;

  // 课页里固定的几块
  private readonly side: HTMLElement;
  private readonly where: HTMLElement;
  private readonly title: HTMLElement;
  private readonly body: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly task: HTMLElement;
  private readonly toolbar: HTMLElement;
  private readonly result: HTMLElement;
  private readonly hints: HTMLElement;
  /** 编辑区卡片底部的编译状态条 */
  private readonly status = statusStrip();
  /** 题目页签右边的编译状态小圆点 */
  private readonly dot = compileDot();
  /** 上一次编译有没有报错：从报错变成通过时一定提示「编译通过」 */
  private compileFailed = false;
  private readonly toast: HTMLElement;
  private readonly targetView: HTMLElement;
  /** 预览卡片的标题栏：分辨率、fps、iTime，暂停和归零（管的是课页的时钟，预览和目标一起） */
  private readonly previewHead: PreviewHead;
  private readonly canvasBoxes: HTMLElement[];
  private readonly canvasWraps: HTMLElement[];
  /** 这道题判定尺寸的宽高比：预览和目标窗口按它显示 */
  private aspect: [number, number] = [1, 1];

  private readonly editor: EditorHandle;
  private readonly clock = new Clock();
  private readonly preview: Renderer;
  private readonly target: Renderer;
  private offscreen: OffscreenShader | null = null;
  private readonly observer: ResizeObserver;
  /** 公式视图在课页上看的：编辑器里的代码和预览（不看目标窗口的参考答案） */
  private readonly formula: FormulaTarget;

  private source: CourseSource | null = null;
  private sourceKey = "";
  private map: CourseMap | null = null;
  private progress: CourseProgress = emptyProgress();
  /** 第一次显示时读一次进度；读不了或版本认不出时 progressWritable 为 false，这次不写盘，免得覆盖原文件 */
  private progressReady: Promise<void> | null = null;
  private progressWritable = true;
  /** 确认对话框开着时为真，防止重复弹 */
  private confirming = false;
  private progressNotice: string | null = null;
  /** 写盘一次接一次排队：后发的不会先落盘，关窗时等它们都写完 */
  private saving: Promise<void> = Promise.resolve();
  /** 换课、换题、回地图各算一次；等读文件或弹窗回来，发现又换过了，这次的结果就不用了 */
  private navSeq = 0;
  /** 正开着的「保留 / 重置」弹窗：离开课页时关掉，算没选 */
  private cancelDialog: (() => void) | null = null;
  /** 正开着的三联图 */
  private resultOverlay: HTMLElement | null = null;
  private lesson:{ entry: LessonEntry; content: LessonContent; rendered: RenderedLesson } | null = null;
  private tab: Tab = "example";
  private hintsShown = 0;
  private verdict: Verdict | null = null;
  /** 结果区写的是「显卡重置了，检查不了」：离屏画布恢复后改成可以接着检查 */
  private resultLost = false;
  /** 参考答案的四帧，按「节 id、题名、尺寸、答案内容」缓存 */
  private readonly targetFrames = new Map<string, Uint8Array[]>();
  private visible = false;
  private onLessonPage = false;
  private compileTimer = 0;
  private compileFrame = 0;
  /** 改了代码：在后台编译，界面不卡，编得久时小圆点闪。换题、翻译前的预检要马上有结果，走 compilePreview */
  private readonly compileJob = new LatestJob((wanted) => this.compileEdited(wanted));
  private saveTimer = 0;
  private toastTimer = 0;
  /** 正在加载课或题时不响应编辑器的改动（load 不触发 onChange，这里是保险） */
  private loading = false;
  /** 课程地图上第 7 级起的筛选，只在这次打开期间记着 */
  private filterUse: "all" | LessonTags["use"][number] = "all";
  private filterTarget: "all" | LessonTags["target"] = "all";
  /** 「翻译成 Unity」的浮层：一节一个，换了节再打开时换新的 */
  private translateDialog: TranslateDialog | null = null;
  /** 有一次翻译正在进行（浮层关了、换了节也算）：同时只跑一次 */
  private translateBusy = false;
  /** 正在存进 shader 库：连点只存一份 */
  private librarySaving = false;
  /** 课程模式的开关关掉了：还在进行的翻译不再发后面的请求 */
  private destroyed = false;

  constructor(private readonly host: CourseHost) {
    this.root = h("main", "course");
    this.root.hidden = true;
    this.mapPage = h("div", "course-map card");
    this.lessonPage = h("div", "lesson");
    this.lessonPage.hidden = true;
    this.root.append(this.mapPage, this.lessonPage);
    host.parent.append(this.root);
    // 讲解、题目、提示里的颜色（markdown.ts 给加了色块）：点一下或回车复制代码
    this.root.addEventListener("click", (event) => copyColor(event.target));
    this.root.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        if (copyColor(event.target)) event.preventDefault();
      }
    });

    // ---------------------------------------------------------------- 左边：讲解
    this.side = h("aside", "lesson-side card");
    const sideHead = h("div", "lesson-side-head");
    // 面包屑：返回图标 +「课程地图」/ 第几级 · 第几节
    const crumbs = h("nav", "lesson-crumbs");
    crumbs.setAttribute("aria-label", "位置");
    const back = h("button", "lesson-back");
    back.title = "回到课程地图";
    back.innerHTML = icon("back", 15);
    back.append(h("span", "", "课程地图"));
    back.addEventListener("click", () => this.showMap());
    this.where = h("span", "lesson-where");
    crumbs.append(back, h("span", "lesson-crumb-sep", "/"), this.where);
    const collapse = h("button", "icon-btn lesson-collapse");
    const syncCollapse = () => {
      const collapsed = this.lessonPage.classList.contains("side-collapsed");
      collapse.title = collapsed ? "展开讲解" : "收起讲解";
      collapse.innerHTML = icon(collapsed ? "panelOpen" : "panelClose");
    };
    collapse.addEventListener("click", () => {
      this.lessonPage.classList.toggle("side-collapsed");
      syncCollapse();
    });
    syncCollapse();
    sideHead.append(crumbs, collapse);
    this.title = h("h2", "lesson-title");
    this.body = h("div", "lesson-body");
    this.summary = h("div", "lesson-summary");
    const sideScroll = h("div", "lesson-side-scroll");
    sideScroll.append(this.title, this.body, this.summary);
    this.side.append(sideHead, sideScroll);

    // ---------------------------------------------------------------- 右边：编辑区卡片（题目、编辑器），再右边是预览和目标两张卡片
    const work = h("section", "lesson-work");
    this.tabs = h("div", "lesson-tabs");
    this.task = h("div", "lesson-task");
    this.toolbar = h("div", "lesson-toolbar");
    this.result = h("div", "lesson-result");
    this.hints = h("div", "lesson-hints");
    // 编辑区卡片：题目页签、说明、按钮、提示和编辑器
    const editorCard = h("div", "lesson-editor-card card");
    const editorBox = h("div", "lesson-editor");
    const editorHost = h("div", "lesson-editor-host");
    this.toast = h("div", "lesson-toast");
    this.toast.hidden = true;
    editorBox.append(editorHost, this.status.el, this.toast);

    const views = h("div", "lesson-views");
    // 预览和目标各一张卡片：顶上一行标题栏，下面画面居中。
    // lostDetail：显卡上下文丢了时的提示带不带「一直不恢复就重启」那几句（预览带，目标窗口只写第一句）
    const makeView = (head: HTMLElement, lostDetail: boolean) => {
      const fig = h("figure", "lesson-view card");
      const box = h("div", "lesson-canvas-box");
      const wrap = h("div", "lesson-canvas-wrap");
      const canvas = h("canvas");
      const lost = gpuLostHint(lostDetail);
      wrap.append(canvas);
      box.append(wrap, lost);
      fig.append(head, box);
      views.append(fig);
      return { fig, box, wrap, canvas, lost };
    };
    this.previewHead = previewHead({ title: "预览", onTogglePause: () => this.togglePause(), onReset: () => this.resetTime() });
    const targetHead = h("figcaption", "card-head");
    targetHead.append(h("span", "card-title", "目标"));
    const previewView = makeView(this.previewHead.el, true);
    const targetView = makeView(targetHead, false);
    this.targetView = targetView.fig;
    this.canvasBoxes = [previewView.box, targetView.box];
    this.canvasWraps = [previewView.wrap, targetView.wrap];
    this.observer = new ResizeObserver(() => this.fitViews());
    for (const box of this.canvasBoxes) this.observer.observe(box);
    editorCard.append(this.tabs, this.task, this.toolbar, this.hints, editorBox);
    work.append(editorCard, views);
    this.lessonPage.append(this.side, work);

    // 预览和目标窗口共用一个时钟：暂停、归零一起动
    this.preview = new Renderer(previewView.canvas, this.clock, false);
    this.target = new Renderer(targetView.canvas, this.clock, false);
    this.preview.onStats = (stats) => this.previewHead.setStats(stats);
    // 画模型的节：转哪一边，两边都跟着转
    turnWithPointer(previewView.canvas, this.preview, (view) => this.setModelView(view));
    turnWithPointer(targetView.canvas, this.target, (view) => this.setModelView(view));
    // 显卡上下文丢了：盖一层提示。恢复后渲染器照丢之前的代码接着画，这里按现在的代码和这道题的答案再编一遍
    this.preview.onContextChange = (lost) => {
      previewView.lost.hidden = !lost;
      if (!lost && this.lesson) this.compilePreview(true);
    };
    this.target.onContextChange = (lost) => {
      targetView.lost.hidden = !lost;
      if (!lost) this.compileTarget();
    };

    this.editor = createEditor({
      parent: editorHost,
      doc: "",
      settings: host.settings(),
      onChange: (source, live) => this.onEdit(source, live !== null),
      onCursor: (info) => host.onCursor(info),
      peek: peekWith(this.preview, () => this.togglePause()),
      peekStays: (target) => this.preview.showsModel && [previewView, targetView].some(({ canvas }) => canvas.contains(target)),
      models: () => this.preview.models,
    });

    // 公式视图只看编辑器里的代码，探针画在预览上；「检查」判的还是编辑器里的代码，不受探针影响
    this.formula = {
      getSource: () => this.editor.getSource(),
      cursor: () => this.editor.view.state.selection.main.head,
      renderer: this.preview,
      canvasWrap: previewView.box,
    };
  }

  /** 命令面板里的编辑命令（查找、跳转到行）要作用在课页的编辑器上 */
  get editorView(): EditorView {
    return this.editor.view;
  }

  /** 公式视图现在该看的：在课页上是课页的编辑器和预览；在课程地图上、课程模式藏着时为 null，浮窗跟着藏起来 */
  get formulaTarget(): FormulaTarget | null {
    return this.visible && this.onLessonPage ? this.formula : null;
  }

  /**
   * 顶栏文件小部件在课页上显示的：name 是「这一节 / 这道题的文件」，key 决定彩色方块的字母和颜色（一节一个，换题不变），
   * title 是悬停提示。在课程地图上为 null。
   */
  get fileLabel(): { name: string; key: string; title: string } | null {
    if (!this.onLessonPage || !this.lesson) return null;
    const { entry } = this.lesson;
    const file = this.tab === "example" ? "example.glsl" : templateFile(this.tab);
    return {
      name: `${entry.id}/${file}`,
      key: entry.id,
      title: `第 ${entry.level} 级 · 第 ${entry.index} 节「${entry.meta.title}」\n课程模式里代码自动存进进度，不用保存`,
    };
  }

  goToLine(line: number): void {
    this.editor.goToLine(line);
  }

  // ------------------------------------------------------------ 显示 / 隐藏

  show(): void {
    this.visible = true;
    this.root.hidden = false;
    if (this.onLessonPage) this.startRenderers();
    void this.reload();
  }

  hide(): void {
    this.flushSave();
    this.visible = false;
    this.root.hidden = true;
    this.stopRenderers();
    // 浮层挂在 body 上，离开课页时一起关掉；没选的「保留 / 重置」算没选，存档不动，下次打开再问。
    // 翻译的浮层只是关上，进行中的翻译接着跑，回到同一节再打开时结果还在
    this.cancelDialog?.();
    this.resultOverlay?.remove();
    this.resultOverlay = null;
    this.translateDialog?.close();
  }

  /** 课程模式的开关关掉：拆干净。编辑器挂在 window 上的监听不摘，整个课页连同三个 WebGL 上下文都回收不掉 */
  destroy(): void {
    this.hide();
    this.destroyed = true;
    this.translateDialog = null;
    this.observer.disconnect();
    clearTimeout(this.compileTimer);
    clearTimeout(this.toastTimer);
    cancelAnimationFrame(this.compileFrame);
    this.compileJob.cancel();
    this.editor.destroy();
    this.preview.dispose();
    this.target.dispose();
    this.offscreen?.dispose();
    this.offscreen = null;
    this.root.remove();
  }

  /** 关窗前把还没写盘的进度写掉，并等排着队的写盘都落盘 */
  async flush(): Promise<void> {
    this.flushSave();
    await this.saving;
  }

  applySettings(settings: EditorSettings): void {
    this.editor.applySettings(settings);
    // AI 助手关掉了：翻译的浮层一起拆掉，进行中的翻译不再发后面的请求；「翻译成 Unity」按钮跟着开关显示
    if (!settings.aiEnabled) {
      this.translateDialog?.close();
      this.translateDialog = null;
    }
    if (this.lesson && this.tab === "challenge") this.renderToolbar();
    if (this.visible && this.currentSourceKey() !== this.sourceKey) void this.reload();
  }

  private setModelView(view: ModelView): void {
    this.preview.setModelView(view);
    this.target.setModelView(view);
  }

  // ------------------------------------------------------------ 时间

  isPaused(): boolean {
    return this.clock.paused;
  }

  togglePause(): void {
    this.clock.paused = !this.clock.paused;
    this.previewHead.setPaused(this.clock.paused);
  }

  resetTime(): void {
    this.clock.reset();
  }

  private startRenderers(): void {
    this.preview.start();
    this.target.start();
  }

  private stopRenderers(): void {
    this.preview.stop();
    this.target.stop();
  }

  // ------------------------------------------------------------ 课程地图

  private currentSourceKey(): string {
    return inTauri() ? this.host.settings().courseDir : "dev";
  }

  /** 换了课程文件夹或第一次打开：重新扫描，回到地图 */
  private async reload(): Promise<void> {
    const key = this.currentSourceKey();
    await this.ensureProgress();
    if (key === this.sourceKey && this.map) {
      if (!this.onLessonPage) this.renderMap();
      return;
    }
    this.sourceKey = key;
    const source = inTauri() ? (key ? tauriSource(key) : null) : devSource();
    this.source = source;
    this.lesson = null;
    this.map = null;
    this.targetFrames.clear();
    this.showMap();
    if (!source) return;
    const map = await loadCourseMap(source);
    // 扫描期间又换了文件夹：旧文件夹的结果不要
    if (this.sourceKey !== key) return;
    this.map = map;
    this.renderMap();
  }

  /** 第一次显示时读进度；几处同时要时只读一次 */
  private ensureProgress(): Promise<void> {
    return (this.progressReady ??= loadProgress().then((loaded) => {
      this.progress = loaded.progress;
      this.progressWritable = loaded.writable;
      this.progressNotice = loaded.notice;
    }));
  }

  private showMap(): void {
    this.flushSave();
    // 回地图也算一次换页：还在读的课读完不再打开
    this.navSeq++;
    this.onLessonPage = false;
    this.stopRenderers();
    this.lessonPage.hidden = true;
    this.mapPage.hidden = false;
    this.renderMap();
    // 地图上没有编辑器：公式浮窗藏起来，探针退出
    this.host.onLessonPageChange();
    this.host.onFileChange();
  }

  /** keepScroll：只是换了筛选，地图停在原来滚到的地方 */
  private renderMap(keepScroll = false): void {
    const page = this.mapPage;
    const scrollTop = keepScroll ? (page.querySelector(".course-map-scroll")?.scrollTop ?? 0) : 0;
    page.innerHTML = "";

    const head = h("div", "course-map-head");
    head.append(h("h2", "course-map-title", "课程"));
    const place = h("span", "course-map-source", this.source?.label ?? "还没有选课程文件夹");
    place.title = this.source?.label ?? "";
    head.append(place);
    if (inTauri()) {
      const choose = h("button", "btn", this.source ? "换文件夹…" : "选择课程文件夹…");
      choose.addEventListener("click", () => void this.host.chooseDir());
      head.append(choose);
    }
    if (this.source) {
      const rescan = h("button", "btn", "重新扫描");
      rescan.title = "agent 改了课程文件之后点这里";
      rescan.addEventListener("click", () => {
        this.sourceKey = "";
        void this.reload();
      });
      head.append(rescan);
    }
    const exit = h("button", "btn", "回到自由模式");
    exit.addEventListener("click", () => this.host.exit());
    head.append(exit);
    page.append(head);

    const scroll = h("div", "course-map-scroll");
    page.append(scroll);
    if (this.progressNotice) {
      const box = h("div", "course-problems");
      box.append(h("div", "course-problem", this.progressNotice));
      scroll.append(box);
    }
    if (!this.source) {
      scroll.append(h("p", "course-empty", "课程文件夹是里面有 course.json 的那个文件夹（仓库里的 course/）。点上面的按钮选一个。"));
      return;
    }
    if (!this.map) {
      scroll.append(h("p", "course-empty", "正在读课程文件夹…"));
      return;
    }
    if (this.map.problems.length) {
      const box = h("div", "course-problems");
      box.append(h("div", "course-problems-title", `课程文件里有 ${this.map.problems.length} 处问题（跑一下 npm run check-course 看全部）：`));
      for (const p of this.map.problems.slice(0, 12)) box.append(h("div", "course-problem", p));
      scroll.append(box);
    }

    let filterShown = false;
    this.map.levels.forEach((level, li) => {
      // 筛选只作用于有标签的节（第 7 级起），放在第一个有标签的级前面
      if (!filterShown && level.lessons.some((entry) => entry.meta.tags)) {
        scroll.append(this.mapFilter());
        filterShown = true;
      }
      const lessons = level.lessons.filter((entry) => this.matchesFilter(entry.meta.tags));
      const section = h("section", "course-level");
      section.append(h("h3", "course-level-title", `第 ${li + 1} 级 · ${level.title}`));
      const cards = h("div", "course-cards");
      if (!level.lessons.length) cards.append(h("div", "course-level-empty", "还没有内容"));
      else if (!lessons.length) cards.append(h("div", "course-level-empty", "这一级没有符合筛选的节"));
      for (const entry of lessons) cards.append(this.lessonCard(entry));
      section.append(cards);
      scroll.append(section);
    });
    scroll.scrollTop = scrollTop;
  }

  /** 没有标签的节（第 1 到 6 级）不受筛选影响 */
  private matchesFilter(tags: LessonTags | null): boolean {
    if (!tags) return true;
    return (this.filterUse === "all" || tags.use.includes(this.filterUse)) && (this.filterTarget === "all" || tags.target === this.filterTarget);
  }

  /** 第 7 级起的筛选：用途（游戏 / 界面）和类型（贴物体 / 全屏）各选一个，「全部」是不筛 */
  private mapFilter(): HTMLElement {
    const bar = h("div", "course-filter");
    bar.append(h("span", "course-filter-label", "筛选第 7 级起"));
    const group = <T extends string>(name: string, options: [T, string][], current: T, choose: (value: T) => void) => {
      const segmented = h("div", "segmented course-filter-options");
      for (const [value, label] of options) {
        const button = h("button", value === current ? "on" : "", label);
        button.addEventListener("click", () => {
          choose(value);
          this.renderMap(true);
        });
        segmented.append(button);
      }
      bar.append(h("span", "course-filter-name", name), segmented);
    };
    group("用途", [["all", "全部"], ["game", USE_LABELS.game], ["ui", USE_LABELS.ui]], this.filterUse, (v) => (this.filterUse = v));
    group(
      "类型",
      [["all", "全部"], ["object", TARGET_LABELS.object], ["fullscreen", TARGET_LABELS.fullscreen]],
      this.filterTarget,
      (v) => (this.filterTarget = v),
    );
    return bar;
  }

  private lessonCard(entry: LessonEntry): HTMLElement {
    const done = lessonCompleted(this.progress, entry.id);
    const open = lessonUnlocked(this.progress, entry.meta);
    const card = h("button", `course-card ${done ? "done" : open ? "open" : "locked"}`);
    card.append(h("div", "course-card-index", `第 ${entry.index} 节`), h("div", "course-card-title", entry.meta.title));
    const tags = tagsLabel(entry.meta.tags);
    if (tags) card.append(h("div", "course-card-tags", tags));
    card.append(h("div", "course-card-summary", entry.meta.summary));
    let status = done ? "已完成" : "可学";
    if (!open) {
      const missing = entry.meta.prerequisites.filter((id) => !lessonCompleted(this.progress, id)).map((id) => this.titleOf(id));
      status = `未解锁：先完成「${missing.join("」「")}」`;
      card.disabled = true;
    }
    card.append(h("div", "course-card-status", status));
    card.addEventListener("click", () => void this.openLesson(entry));
    return card;
  }

  private titleOf(id: string): string {
    for (const level of this.map?.levels ?? []) for (const l of level.lessons) if (l.id === id) return l.meta.title;
    return id;
  }

  // ------------------------------------------------------------ 课页

  private async openLesson(entry: LessonEntry): Promise<void> {
    if (!this.source) return;
    const seq = ++this.navSeq;
    let content: LessonContent;
    try {
      content = await loadLesson(this.source, entry);
    } catch (err) {
      if (seq !== this.navSeq) return;
      this.map?.problems.unshift(`打不开 ${entry.folder}/：${String(err)}`);
      this.renderMap();
      return;
    }
    // 读的时候又点了别的课、回了地图或换了文件夹：这次不打开
    if (seq !== this.navSeq) return;
    const rendered = renderLessonMarkdown(content.lesson, math);
    this.lesson = { entry, content, rendered };
    this.onLessonPage = true;
    this.mapPage.hidden = true;
    this.lessonPage.hidden = false;
    const tags = tagsLabel(entry.meta.tags);
    this.where.textContent = `第 ${entry.level} 级 · 第 ${entry.index} 节${tags ? ` · ${tags}` : ""}`;
    this.title.textContent = entry.meta.title;
    this.body.innerHTML = rendered.html;
    this.body.scrollTop = 0;
    this.summary.innerHTML = "";
    this.summary.append(h("span", "lesson-summary-label", "一句话总结"), h("span", "", entry.meta.summary));
    if (this.visible) this.startRenderers();
    // 这一节的图进纹理槽：预览、目标、判定和示意图用同一套。目标帧的缓存跟着清掉，图改过了重新打开这一节就按新图判
    // （离屏画布还没建的话，建的时候带上，见 shader）
    bindTextures(this.preview, content.textures);
    bindTextures(this.target, content.textures);
    this.offscreen?.setTextures(content.textures);
    // 保留透明度的节：预览和目标铺在棋盘格上，判定读原样的 alpha；其余的节和以前一样固定成 1
    const alphaMode: AlphaMode = entry.meta.alpha ? "checker" : "opaque";
    this.preview.setAlphaMode(alphaMode);
    this.target.setAlphaMode(alphaMode);
    this.offscreen?.setAlpha(entry.meta.alpha);
    // 写了 model 的节画在那个模型上；别的节照旧不认 mainSurface
    const { model } = entry.meta;
    this.preview.models = this.target.models = model !== null;
    this.offscreen?.setModel(model);
    this.setModelView({ ...DEFAULT_VIEW, shape: model ?? DEFAULT_VIEW.shape });
    for (const wrap of this.canvasWraps) wrap.classList.toggle("model", model !== null);
    this.targetFrames.clear();
    this.renderFigures(rendered.figures);
    await this.selectTab("example");
    // 编辑器里已经是这一节的示例了：公式浮窗（开着的话）这时出来，不会先闪一下上一节的公式
    this.host.onLessonPageChange();
  }

  /** 讲解里的示意图：在离屏画布上画成静态图。显卡上下文丢了画不出来的先写明，恢复后 redrawLostFigures 补画 */
  private renderFigures(figures: readonly LessonFigure[]): void {
    for (const figure of figures) {
      const holder = this.body.querySelector<HTMLElement>(`[data-figure="${figure.index}"]`);
      const img = holder?.querySelector("img");
      if (!holder || !img) continue;
      const outcome = this.shader()?.figure(figure.source, figure.width, figure.height, figure.time) ?? CONTEXT_LOST;
      if (outcome.ok) img.src = outcome.url;
      else if (outcome.lost) holder.append(h("figcaption", "lesson-figure-error lesson-figure-lost", `示意图 ${figure.index + 1}：显卡重置了，等它恢复以后再画`));
      else holder.append(h("figcaption", "lesson-figure-error", `示意图 ${figure.index + 1} 编译不过：${firstError(outcome.errors)}`));
    }
  }

  /** 离屏画布的显卡上下文恢复了：补画丢的时候没画出来的示意图 */
  private redrawLostFigures(): void {
    const lost = (this.lesson?.rendered.figures ?? []).filter((figure) => {
      const caption = this.body.querySelector(`[data-figure="${figure.index}"] .lesson-figure-lost`);
      caption?.remove();
      return caption !== null;
    });
    this.renderFigures(lost);
  }

  /**
   * 判定和示意图用的离屏画布：第一次用到时建，建的时候带上这一节的图和透明度。
   * 建不了（显卡重置以后浏览器可能不让这一页再建 WebGL 上下文）时返回 null，下次用到时再试
   */
  private shader(): OffscreenShader | null {
    if (this.offscreen) return this.offscreen;
    try {
      this.offscreen = new OffscreenShader((lost) => this.offscreenContextChanged(lost));
    } catch (err) {
      console.warn("建判定用的离屏画布失败", err);
      return null;
    }
    if (this.lesson) {
      this.offscreen.setTextures(this.lesson.content.textures);
      this.offscreen.setAlpha(this.lesson.entry.meta.alpha);
      this.offscreen.setModel(this.lesson.entry.meta.model);
    }
    return this.offscreen;
  }

  /** 离屏画布的显卡上下文丢了 / 恢复了：结果区写明能不能检查，恢复后补画示意图 */
  private offscreenContextChanged(lost: boolean): void {
    if (lost) {
      // 正在做题时写明检查不了。结果区原来的话一起盖掉：刚好在丢的时候点的检查，编译报错可能是假的
      if (this.lesson && this.tab !== "example") this.showLostResult();
      return;
    }
    if (this.resultLost) this.setResult("显卡恢复了，可以接着检查", "info");
    this.redrawLostFigures();
  }

  private exercise(key: ExerciseKey): ExerciseFiles | undefined {
    return this.lesson?.content.exercises.find((e) => e.key === key);
  }

  private tabUnlocked(tab: Tab): boolean {
    if (!this.lesson || tab === "example" || tab === "challenge") return true;
    return fillUnlocked(this.progress, this.lesson.entry.id, tab);
  }

  private async selectTab(tab: Tab): Promise<void> {
    const lesson = this.lesson;
    if (!lesson || !this.tabUnlocked(tab)) return;
    const seq = ++this.navSeq;
    this.flushSave();
    // 先定下要放进编辑器的代码（可能要等「保留 / 重置」），再改页面上的状态
    const files = tab === "example" ? null : this.exercise(tab)!;
    let code = lesson.content.example;
    if (files && tab !== "example") {
      const saved = await this.savedCode(lesson.entry.id, tab, files);
      // 弹窗没选就关了，或者等的时候又换了题、换了课：这次作废
      if (saved === null || seq !== this.navSeq || this.lesson !== lesson) return;
      code = saved;
    }
    this.tab = tab;
    this.host.onFileChange();
    this.hintsShown = 0;
    this.verdict = null;
    this.result.textContent = "";
    this.result.className = "lesson-result";
    this.resultLost = false;
    // 判定用的离屏画布丢着显卡上下文：先写明检查不了
    if (files && this.offscreen?.isContextLost()) this.showLostResult();

    this.loading = true;
    if (!files) {
      this.editor.load(code);
      this.targetView.hidden = true;
    } else {
      this.editor.load(code, [lockedEditing(editableSpans, () => this.flash(LOCKED_HINT))]);
      this.targetView.hidden = false;
      this.compileTarget();
    }
    this.loading = false;

    this.layoutViews();
    this.renderTabs();
    this.renderTask();
    this.renderToolbar();
    // 换了一道题：上一道题的报错不算数
    this.compileFailed = false;
    this.compilePreview(true);
    this.editor.focus();
  }

  /**
   * 这道题要放进编辑器的代码：没存过就是题目；存过且题目没改就接着写；题目改过了让你选保留还是重置。
   * 弹窗没选就被关掉（离开了课页）时返回 null，存档不动，下次打开再问。
   */
  private async savedCode(id: string, key: ExerciseKey, files: ExerciseFiles): Promise<string | null> {
    const record = exerciseProgress(this.progress, id, key);
    const hash = hashText(files.template);
    if (record.code === null) return files.template;
    if (record.hash === hash) return record.code;

    const old = regionContents(record.code);
    const merged = old && fillRegions(files.template, old);
    const keep = await this.askKeepOrReset(merged !== null);
    if (keep === null) return null;
    const code = keep && merged !== null ? merged : files.template;
    updateExercise(this.progress, id, key, { code: keep ? code : null, hash });
    this.scheduleSave();
    return code;
  }

  /** 选了保留是 true、重置是 false；没选就被 hide 关掉是 null */
  private askKeepOrReset(canKeep: boolean): Promise<boolean | null> {
    return new Promise((resolve) => {
      const overlay = h("div", "overlay course-dialog-overlay");
      const dialog = h("div", "course-dialog");
      dialog.append(h("h3", "", "这道题改过了"));
      dialog.append(
        h(
          "p",
          "",
          canKeep
            ? "课程文件更新了这道题。「保留」把你在 TODO 区里写的内容搬进新题目，锁定的部分换成新的；「重置」从新题目重新开始。两种都不改通过状态。"
            : "课程文件更新了这道题，TODO 区的个数变了，你写的内容搬不过去，只能从新题目重新开始。通过状态不变。",
        ),
      );
      const buttons = h("div", "course-dialog-buttons");
      const done = (keep: boolean | null) => {
        overlay.remove();
        this.root.inert = false;
        this.cancelDialog = null;
        resolve(keep);
      };
      if (canKeep) {
        const keep = h("button", "btn primary", "保留");
        keep.addEventListener("click", () => done(true));
        buttons.append(keep);
      }
      const reset = h("button", `btn${canKeep ? "" : " primary"}`, "重置");
      reset.addEventListener("click", () => done(false));
      buttons.append(reset);
      dialog.append(buttons);
      overlay.append(dialog);
      document.body.append(overlay);
      // 弹窗开着时课页点不了，Tab 键也挪不到后面的题目页签上
      this.root.inert = true;
      this.cancelDialog = () => done(null);
      buttons.querySelector<HTMLButtonElement>("button")?.focus();
    });
  }

  /** 预览和目标窗口按这道题判定尺寸的比例显示 */
  private layoutViews(): void {
    this.aspect = this.tab === "example" || !this.lesson ? [1, 1] : exerciseConfig(this.lesson.entry.meta, this.tab).size;
    this.fitViews();
  }

  /** 在各自的格子里按比例放下最大的画布；渲染器每帧按画布的显示尺寸调分辨率 */
  private fitViews(): void {
    const ratio = this.aspect[0] / this.aspect[1];
    this.canvasBoxes.forEach((box, i) => {
      const width = Math.max(0, Math.min(box.clientWidth, box.clientHeight * ratio));
      this.canvasWraps[i].style.width = `${Math.floor(width)}px`;
      this.canvasWraps[i].style.height = `${Math.floor(width / ratio)}px`;
    });
  }

  private renderTabs(): void {
    this.tabs.innerHTML = "";
    if (!this.lesson) return;
    const { entry, content } = this.lesson;
    const make = (tab: Tab, label: string) => {
      const button = h("button", `lesson-tab${tab === this.tab ? " on" : ""}`);
      const name = h("span", "", label);
      const mark = (kind: string, iconName?: string) => {
        const node = h("span", `lesson-tab-mark ${kind}`);
        if (iconName) node.innerHTML = icon(iconName, 14);
        return node;
      };
      button.append(name);
      if (tab !== "example") {
        const record = exerciseProgress(this.progress, entry.id, tab);
        if (!this.tabUnlocked(tab)) {
          // 没解锁：锁图标 + 弱文字色
          button.disabled = true;
          button.classList.add("locked");
          button.title = "先过了上一道填空";
          name.before(mark("locked", "lock"));
        } else if (record.status === "passed") {
          // 已完成：文字前面加绿色对勾；手动标的通过在后面注明
          name.before(mark("passed", "check"));
          if (record.passMode === "manual") button.append(h("span", "lesson-tab-note", "手动"));
        } else if (record.status === "doing") {
          const dot = mark("doing");
          dot.title = "做到一半";
          button.append(dot);
        }
      }
      button.addEventListener("click", () => void this.selectTab(tab));
      this.tabs.append(button);
    };
    make("example", "示例");
    for (const e of content.exercises) make(e.key, EXERCISE_LABELS[e.key]);
    this.tabs.append(this.dot.el);
  }

  private renderTask(): void {
    this.task.innerHTML = "";
    if (!this.lesson) return;
    if (this.tab === "example") {
      this.task.append(h("p", "", "示例：随便改、随便拧滑条，不会保存，下次打开还是原样。"));
    } else if (this.tab === "challenge") {
      const statement = h("div", "lesson-statement");
      statement.innerHTML = renderLessonMarkdown(this.lesson.content.challengeText, math).html;
      this.task.append(statement);
      this.task.append(h("p", "lesson-task-note", "从零写：库函数以外的代码都可以改。写好了点「检查」；自己觉得和目标一样了，也可以点「我觉得一样了」。"));
    } else {
      this.task.append(h("p", "", "改 TODO 区里的代码（其余是锁定的），让左边的预览和右边的目标一样，然后点「检查」。"));
    }
    // 课页不显示纹理槽，图是这一节定好的，在这里写明每个槽放了什么
    const { textures } = this.lesson.content;
    if (textures.length) {
      const list = textures
        .map((t) => `iChannel${t.channel} 是 ${t.file}（${t.role ? `${TEXTURE_ROLE_LABELS[t.role]}，` : ""}${t.data ? "存数据，" : ""}${t.wrap}、${t.filter}）`)
        .join("；");
      this.task.append(h("p", "lesson-task-note", `纹理：${list}`));
    }
    const { model } = this.lesson.entry.meta;
    if (model) {
      this.task.append(
        h("p", "lesson-task-note", `画在${shapeName(model)}上。左键拖动旋转，右键拖动移光，滚轮缩放，双击复位。${this.tab === "example" ? "" : "预览和目标一起动。「检查」从四个固定的角度看，和现在转到哪没关系。"}`),
      );
    }
    if (this.lesson.entry.meta.alpha) {
      this.task.append(
        h("p", "lesson-task-note", "这一节保留透明度：写出的 alpha 照算，预览和目标铺在棋盘格上；判定按预乘后的颜色比，完全透明的地方颜色写什么都行。"),
      );
    }
  }

  private renderToolbar(): void {
    this.toolbar.innerHTML = "";
    this.hints.innerHTML = "";
    if (!this.lesson) return;
    const tab = this.tab;
    if (tab === "example") {
      const restore = h("button", "btn", "还原示例");
      restore.addEventListener("click", () => void this.selectTab("example"));
      this.toolbar.append(restore, this.result);
      return;
    }
    const check = h("button", "btn primary", "检查");
    check.addEventListener("click", () => this.check());
    this.toolbar.append(check);

    const hints = exerciseConfig(this.lesson.entry.meta, tab).hints;
    if (hints.length) {
      const hint = h("button", "btn", this.hintsShown ? `再给一条提示（${this.hintsShown}/${hints.length}）` : `提示（${hints.length} 条）`);
      hint.disabled = this.hintsShown >= hints.length;
      hint.addEventListener("click", () => {
        this.hintsShown++;
        this.renderToolbar();
      });
      this.toolbar.append(hint);
      for (const text of hints.slice(0, this.hintsShown)) {
        const item = h("div", "lesson-hint");
        item.innerHTML = renderLessonMarkdown(text, math).html;
        this.hints.append(item);
      }
    }
    const reset = h("button", "btn", "重置本题");
    reset.addEventListener("click", () => void this.resetExercise());
    this.toolbar.append(reset);
    if (tab === "challenge") {
      const manual = h("button", "btn", "我觉得一样了");
      manual.title = "自动判定过不了、但你觉得和目标一样时点这里，进度里记成手动通过";
      manual.addEventListener("click", () => void this.manualPass());
      this.toolbar.append(manual);
      // 挑战过了（自动或手动）才有：浏览器预览里没有文件读写和密钥，不显示；翻译是 AI 功能，跟着 AI 助手的开关
      if (inTauri() && exerciseProgress(this.progress, this.lesson.entry.id, "challenge").status === "passed") {
        const save = h("button", "btn", "存进 shader 库");
        save.title = "把编辑器里现在的代码存进设置里的 shader 库文件夹（第一次会让你选），用到的图复制到旁边；重名时加序号，不覆盖";
        save.addEventListener("click", () => void this.saveToLibrary());
        this.toolbar.append(save);
        if (this.host.settings().aiEnabled) {
          const translate = h("button", "btn btn-translate");
          translate.innerHTML = icon("translate");
          translate.append(h("span", "", "翻译成 Unity"));
          translate.title = "用 AI 助手把编辑器里现在的代码翻译成 Unity URP 的 .shader，可以复制或保存";
          translate.addEventListener("click", () => this.openTranslate());
          this.toolbar.append(translate);
        }
      }
    }
    this.toolbar.append(this.result);
  }

  // ------------------------------------------------------------ 编辑、编译、保存

  private onEdit(source: string, live: boolean): void {
    if (this.loading || !this.lesson) return;
    if (live) {
      if (!this.compileFrame) {
        this.compileFrame = requestAnimationFrame(() => {
          this.compileFrame = 0;
          this.compileJob.request();
        });
      }
    } else {
      clearTimeout(this.compileTimer);
      this.compileTimer = window.setTimeout(() => this.compileJob.request(), this.host.settings().compileDelay);
    }
    if (this.tab === "example") return;
    const files = this.exercise(this.tab)!;
    const record = exerciseProgress(this.progress, this.lesson.entry.id, this.tab);
    const status = record.status === "passed" || source === files.template ? record.status : "doing";
    updateExercise(this.progress, this.lesson.entry.id, this.tab, { code: source, hash: hashText(files.template), status });
    if (status !== record.status) this.renderTabs();
    this.scheduleSave();
  }

  /** 目标窗口画这道题的参考答案（示例页没有目标） */
  private compileTarget(): void {
    const files = this.tab === "example" ? undefined : this.exercise(this.tab);
    if (!files) return;
    const errors = this.target.compile(files.answer).filter((d) => d.severity === "error");
    if (errors.length) this.flash(`参考答案编译不过（课程文件的问题）：${firstError(errors)}`, 6000);
  }

  /**
   * 编译编辑器里的代码，更新预览和编辑区底部的状态条，返回诊断（翻译前的编译预检用）；公式视图跟着重新解析。
   * quiet：不是改代码触发的（刚换到这道题、显卡恢复后重编），通过了不用特地说；刚从报错变成通过的照样说。
   */
  private compilePreview(quiet = false): ShaderDiagnostic[] {
    this.compileJob.cancel();
    this.dot.setBusy(false);
    // 显卡上下文丢了编译不了：报错和公式视图先不动，恢复后再编
    if (this.preview.isContextLost()) return [];
    const diagnostics = this.preview.compile(this.editor.getSource());
    this.reportCompiled(diagnostics, quiet);
    return diagnostics;
  }

  private async compileEdited(wanted: () => boolean): Promise<void> {
    if (this.preview.isContextLost()) return;
    this.dot.setBusy(true);
    const source = this.editor.getSource();
    // 公式不用等编译
    this.host.onSourceChange();
    const diagnostics = await this.preview.compileAsync(source);
    if (!wanted()) return;
    this.dot.setBusy(false);
    // 编的时候代码又改了：画面先跟上，报错等下一份编完再说
    if (diagnostics && source === this.editor.getSource()) this.reportCompiled(diagnostics, false);
  }

  private reportCompiled(diagnostics: ShaderDiagnostic[], quiet: boolean): void {
    this.editor.setProblems(diagnostics);
    const errors = diagnostics.filter((d) => d.severity === "error");
    if (errors.length) {
      const text = `编译不过${errors.length > 1 ? `（${errors.length} 个错误）` : ""}：${firstError(errors)}；预览停在上一次能编译的画面`;
      // 点一下跳到第一个带行号的错误
      const line = errors.find((d) => d.line !== null)?.line ?? null;
      this.status.showError(text, line === null ? undefined : () => this.editor.goToLine(line));
    } else if (quiet && !this.compileFailed) {
      this.status.clear();
    } else {
      this.status.showPass();
    }
    this.compileFailed = errors.length > 0;
    this.dot.set(errors.length);
    this.host.onSourceChange();
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      this.persist();
    }, SAVE_DEBOUNCE_MS);
  }

  private flushSave(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    this.persist();
  }

  /** 写盘排在上一次后面，写的是轮到它时的进度；读进度失败时这次一律不写 */
  private persist(): void {
    if (!this.progressWritable) return;
    this.saving = this.saving.then(() => saveProgress(this.progress));
  }

  /** 编辑器角上的轻提示，过一会儿自己消失 */
  private flash(text: string, ms = 1800): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.hidden = true), ms);
  }

  private setResult(text: string, kind: "pass" | "fail" | "info"): void {
    this.result.className = `lesson-result ${kind}`;
    this.result.textContent = text;
    this.resultLost = false;
  }

  private showLostResult(): void {
    this.setResult(CHECK_LOST, "info");
    this.resultLost = true;
  }

  // ------------------------------------------------------------ 检查、重置、手动通过

  private check(): void {
    if (!this.lesson || this.tab === "example") return;
    // 显卡上下文丢了：画不出来，不判，也不算检查过一次
    const shader = this.shader();
    if (!shader || shader.isContextLost()) return this.showLostResult();
    const key = this.tab;
    const { entry } = this.lesson;
    const files = this.exercise(key)!;
    const [width, height] = exerciseConfig(entry.meta, key).size;
    const tolerance = toleranceFor(entry.meta, key);
    const record = updateExercise(this.progress, entry.id, key, {
      attempts: exerciseProgress(this.progress, entry.id, key).attempts + 1,
    });
    if (record.status === "todo") updateExercise(this.progress, entry.id, key, { status: "doing" });
    this.scheduleSave();

    // 下面画到一半显卡上下文丢了（lost）：这次已经记了次数，只是不判
    const cacheKey = `${entry.id}/${key}/${width}x${height}/${hashText(files.answer)}`;
    let target = this.targetFrames.get(cacheKey);
    if (!target) {
      const outcome = shader.render(files.answer, width, height, JUDGE_TIMES);
      if (!outcome.ok) {
        if (outcome.lost) {
          this.renderTabs();
          return this.showLostResult();
        }
        return this.setResult(`参考答案编译不过（课程文件的问题）：${firstError(outcome.errors)}`, "fail");
      }
      target = outcome.frames;
      this.targetFrames.set(cacheKey, target);
    }
    const student = shader.render(this.editor.getSource(), width, height, JUDGE_TIMES);
    if (!student.ok) {
      this.renderTabs();
      if (student.lost) return this.showLostResult();
      return this.setResult(`编译不过，先修好再检查。${firstError(student.errors)}`, "fail");
    }

    const verdict = judgeFrames(student.frames, target, width, height, tolerance);
    this.verdict = verdict;
    if (verdict.pass) {
      const now = new Date().toISOString();
      const before = exerciseProgress(this.progress, entry.id, key);
      updateExercise(this.progress, entry.id, key, { status: "passed", passMode: "auto", passedAt: before.passedAt ?? now });
      this.flushSave();
      this.setResult(key === "challenge" ? "通过了！本节完成 ✓" : "通过了 ✓", "pass");
      // 挑战过了：工具栏多出「存进 shader 库」和「翻译成 Unity」
      if (key === "challenge") this.renderToolbar();
    } else {
      const failed = verdict.frames.filter((f) => !f.comparison.pass);
      const blocks = failed[0].comparison.blocks.filter((b) => !b.pass).length;
      this.setResult(`还不一样：${failed.length} 个时间点没过，第 ${failed[0].time} 秒有 ${blocks} 块差得多`, "fail");
      const look = h("button", "lesson-link", "看对比");
      look.addEventListener("click", () => this.showVerdict());
      this.result.append(look);
      this.showVerdict();
    }
    this.renderTabs();
  }

  /**
   * 确认框：Tauri 里用 dialog 插件的原生对话框（实测 window.confirm 在 Tauri 的 WebView 里不弹框就放行了）；
   * 浏览器预览没有插件，用 window.confirm。对话框开着时再点按钮不重复弹。
   */
  private async confirmAction(text: string, title: string, okLabel: string): Promise<boolean> {
    if (this.confirming) return false;
    if (!inTauri()) return window.confirm(text);
    this.confirming = true;
    try {
      return await ask(text, { title, kind: "warning", okLabel, cancelLabel: "取消" });
    } catch (err) {
      console.warn("确认对话框打不开", err);
      return false;
    } finally {
      this.confirming = false;
    }
  }

  private async resetExercise(): Promise<void> {
    if (!this.lesson || this.tab === "example") return;
    const lesson = this.lesson;
    const key = this.tab;
    const yes = await this.confirmAction("把这道题换回题目文件的原样？TODO 区里写的会丢掉，通过状态不变。", "重置本题", "重置");
    // 等对话框期间可能换了课或换了标签
    if (!yes || this.lesson !== lesson || this.tab !== key) return;
    const files = this.exercise(key)!;
    updateExercise(this.progress, lesson.entry.id, key, { code: null, hash: hashText(files.template) });
    this.flushSave();
    void this.selectTab(key);
  }

  private async manualPass(): Promise<void> {
    if (!this.lesson || this.tab !== "challenge") return;
    const lesson = this.lesson;
    const record = exerciseProgress(this.progress, lesson.entry.id, "challenge");
    if (record.status === "passed") return this.setResult(record.passMode === "manual" ? "已经手动通过了" : "已经自动通过了", "info");
    const yes = await this.confirmAction(
      "标记成手动通过？本节算完成，进度里记成「手动通过」，和自动判定通过的分开记。",
      "手动通过",
      "标记通过",
    );
    if (!yes || this.lesson !== lesson || this.tab !== "challenge") return;
    // 等对话框期间自动判定可能已经通过了
    const now = exerciseProgress(this.progress, lesson.entry.id, "challenge");
    if (now.status === "passed") return;
    updateExercise(this.progress, lesson.entry.id, "challenge", {
      status: "passed",
      passMode: "manual",
      passedAt: now.passedAt ?? new Date().toISOString(),
    });
    this.flushSave();
    this.setResult("已标记为手动通过，本节完成 ✓", "pass");
    this.renderTabs();
    this.renderToolbar();
  }

  // ------------------------------------------------------------ 存进 shader 库、翻译成 Unity

  private levelTitle(entry: LessonEntry): string {
    return this.map?.levels[entry.level - 1]?.title ?? "";
  }

  /**
   * 存进 shader 库：一键存到设置里的文件夹（第一次用时让你选），不弹保存对话框。存的是编辑器里现在的挑战代码，
   * 去掉写给课页的说明、开头加出处注释；用到的图复制进旁边同名的文件夹。重名时加序号，不覆盖已有的文件
   */
  private async saveToLibrary(): Promise<void> {
    const lesson = this.lesson;
    const source = this.source;
    if (!lesson || !source || this.tab !== "challenge" || this.librarySaving) return;
    const { entry } = lesson;
    const code = exportedCode(this.editor.getSource(), this.exercise("challenge")!.template);
    const seq = this.navSeq;
    // 存的时候换了题、回了地图：结果不写到别的页上
    const report = (text: string, kind: "pass" | "fail") => {
      if (seq === this.navSeq) this.setResult(text, kind);
    };
    this.librarySaving = true;
    try {
      const dir = this.host.settings().shaderLibraryDir || (await this.host.chooseLibraryDir());
      if (!dir) return;
      if (!(await pathExists(dir))) return report(`shader 库文件夹不在了：${dir}。到设置里重新选一个`, "fail");
      const name = await uniqueName(
        safeName(entry.meta.title),
        async (n) => (await pathExists(joinPath(dir, `${n}.glsl`))) || (await pathExists(joinPath(dir, n))),
      );
      const textures = usedTextures(entry.meta.textures, code);
      if (textures.length) {
        const folder = joinPath(dir, name);
        await createDir(folder);
        for (const texture of textures) {
          const from = source.filePath(`${entry.folder}/assets/${texture.file}`);
          if (!from) throw new Error("开发服务器上的课程拿不到图片的路径");
          await copyFile(from, joinPath(folder, texture.file));
        }
      }
      const path = joinPath(dir, `${name}.glsl`);
      await writeTextFile(path, `${[...libraryHeader(entry, this.levelTitle(entry), name, code), "", code].join("\n")}\n`);
      report(`已存进 shader 库：${path}${textures.length ? `，图在旁边的「${name}」文件夹里` : ""}`, "pass");
    } catch (err) {
      report(`存进 shader 库失败：${errorText(err)}`, "fail");
    } finally {
      this.librarySaving = false;
    }
  }

  /** 「翻译成 Unity」：打开这一节的翻译浮层；换了节就换一个新的（上一节的结果不留） */
  private openTranslate(): void {
    const lesson = this.lesson;
    if (!lesson || this.tab !== "challenge") return;
    if (this.translateDialog?.lessonId !== lesson.entry.id) {
      this.translateDialog?.close();
      this.translateDialog = new TranslateDialog({
        lessonId: lesson.entry.id,
        fixedTarget: lesson.entry.meta.tags?.target ?? null,
        alpha: lesson.entry.meta.alpha,
        onStart: (target) => this.translate(target),
      });
      this.translateDialog.setBusy(this.translateBusy);
    }
    this.translateDialog.open();
  }

  /**
   * 把编辑器里现在的挑战代码翻译成 Unity：和自由模式同一套流程（ai/translate.ts），多给课程的约定。
   * 贴物体的 _Resolution 默认值是这道挑战的判定尺寸。upgrade：点了「用大模型再试」
   */
  private translate(target: UnityTarget, upgrade = false): void {
    const lesson = this.lesson;
    const dialog = this.translateDialog;
    if (!lesson || !dialog || dialog.lessonId !== lesson.entry.id || this.translateBusy) return;
    const { entry, content } = lesson;
    const editorCode = this.editor.getSource();
    const source = exportedCode(editorCode, this.exercise("challenge")!.template);
    const [width, height] = exerciseConfig(entry.meta, "challenge").size;
    void translateToUnity(
      {
        source,
        target,
        shaderPath: null,
        canvas: { width, height },
        channels: () =>
          Array.from({ length: CHANNEL_COUNT }, (_, i) => {
            const texture = content.textures.find((t) => t.channel === i);
            return texture ? { wrap: texture.wrap, filter: texture.filter } : null;
          }),
        course: courseTranslation(entry, this.levelTitle(entry), source),
        settings: this.host.settings(),
        upgrade,
        gpuLost: () => this.preview.isContextLost(),
        // 按编辑器里的代码编译，报错的行号和编辑器一致（去掉的只是整行的注释，能不能编译不受影响）
        compileErrors: () => formatCompileErrors(this.compilePreview(), editorCode),
        stopped: () =>
          this.destroyed ? "课程模式已关闭，后面的请求没有发" : this.host.settings().aiEnabled ? null : "AI 助手已关闭，后面的请求没有发",
        onBusy: (busy) => {
          this.translateBusy = busy;
          this.translateDialog?.setBusy(busy);
        },
        // 保存对话框默认打开 shader 库文件夹（设过的话）
        save: (defaultPath, contents) => {
          const dir = this.host.settings().shaderLibraryDir;
          return this.host.saveUnityShader(dir ? joinPath(dir, defaultPath) : defaultPath, contents);
        },
        retry: () => this.translate(target, true),
      },
      dialog.begin(target),
    );
  }

  /** 三联图：学员结果 · 目标 · 差异热力图；默认显示第一个没过的时间点，可以切 */
  private showVerdict(): void {
    const verdict = this.verdict;
    if (!verdict || !this.lesson || this.tab === "example") return;
    const tolerance = toleranceFor(this.lesson.entry.meta, this.tab);
    const overlay = h("div", "overlay course-dialog-overlay");
    const dialog = h("div", "course-result");
    const head = h("div", "course-result-head");
    head.append(h("h3", "", "学员结果 · 目标 · 差异热力图"));
    const times = h("div", "segmented course-result-times");
    const close = h("button", "icon-btn");
    close.title = "关闭 (Esc)";
    close.innerHTML = icon("close");
    head.append(times, close);
    const images = h("div", "course-result-images");
    const note = h("div", "course-result-note");
    dialog.append(head, images, note);
    overlay.append(dialog);

    const show = (i: number) => {
      const frame = verdict.frames[i];
      times.querySelectorAll("button").forEach((b, j) => b.classList.toggle("on", j === i));
      images.innerHTML = "";
      const figure = (label: string, canvas: HTMLCanvasElement, pixelated = false) => {
        const fig = h("figure", "course-result-image");
        canvas.style.aspectRatio = `${verdict.width} / ${verdict.height}`;
        if (pixelated) canvas.classList.add("pixelated");
        fig.append(canvas, h("figcaption", "", label));
        images.append(fig);
      };
      const checker = this.lesson?.entry.meta.alpha ?? false;
      figure("学员结果", pixelsToCanvas(frame.student, verdict.width, verdict.height, checker));
      figure("目标", pixelsToCanvas(frame.target, verdict.width, verdict.height, checker));
      figure("差异热力图", heatmapCanvas(frame.comparison, tolerance), true);
      const { model } = this.lesson!.entry.meta;
      const from = model ? `（${describeView(judgeViews(model)[i]).split("，").slice(1, 2)}）` : "";
      const bad = frame.comparison.blocks.filter((b) => !b.pass);
      const scale = this.tab === "challenge" ? `（挑战先缩小到 1/${tolerance.downscale} 再模糊后比，热力图是缩小后的）` : "";
      note.textContent = bad.length
        ? `第 ${frame.time} 秒${from}：${bad.length} 块没过（黄框，每块 16×16 像素）${scale}。越红差得越多，满红是差超过 ${tolerance.threshold}/255 的像素；一块里这样的像素超过 ${tolerance.maxOver} 个，或者平均差超过 ${tolerance.mean}，这块就不过。`
        : `第 ${frame.time} 秒${from}这一帧过了${scale}。`;
    };
    verdict.frames.forEach((frame, i) => {
      const b = h("button", "", `${frame.time} 秒 ${frame.comparison.pass ? "✓" : "✗"}`);
      b.addEventListener("click", () => show(i));
      times.append(b);
    });
    const done = () => {
      overlay.remove();
      if (this.resultOverlay === overlay) this.resultOverlay = null;
    };
    close.addEventListener("click", done);
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) done();
    });
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done();
      }
    });
    document.body.append(overlay);
    this.resultOverlay = overlay;
    show(Math.max(0, verdict.frames.findIndex((f) => !f.comparison.pass)));
    dialog.tabIndex = -1;
    dialog.focus();
  }
}

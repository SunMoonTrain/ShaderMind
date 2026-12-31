import { MODEL_UNSUPPORTED } from "../glsl";
import { rowProbe, type AssignRow, type Graph, type GraphNode, type ProbeTarget, type Row } from "../formula/model";
import type { PreviewFrame, PreviewRequest } from "../formula/previews";
import type { Vec3 } from "../model/orbit";
import { FORMULA_WINDOW, type FormulaDetail, type FormulaRect, type FormulaTab } from "../settings";
import { FormulaGraph, type ShownProbe } from "./formula-graph";
import { icon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const HINT_MS = 2500;
const GRIPS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export interface FormulaPanelOptions {
  /** 浮窗挂在这里 */
  parent: HTMLElement;
  /** 工具栏：浮窗不盖住它，否则窗口按钮和命令面板就点不到了 */
  toolbar: HTMLElement;
  /** 上次的位置和大小；没有拖过时是 null */
  rect: FormulaRect | null;
  /** 上次把内容面板拖成了多大 */
  detail: FormulaDetail;
  tab: FormulaTab;
  renderTex(target: HTMLElement, tex: string): void;
  onRect(rect: FormulaRect): void;
  onDetail(detail: FormulaDetail): void;
  onClose(): void;
  onTab(tab: FormulaTab): void;
  onProbe(target: ProbeTarget): void;
  /** 在依赖图上点了一个盒子或灰标签 */
  onPick(node: GraphNode): void;
  /** 大预览现在多大（像素） */
  previewSize(): { width: number; height: number };
}

/**
 * 公式浮窗：盖在界面上面，不占布局，编辑器和预览的大小都不变。可以拖动、改大小，工具栏的按钮或右上角的叉关掉。
 * 两个页签：依赖图是主视图；逐行是调试视图，每行一条公式，旁边是探针按钮。
 */
export class FormulaPanel {
  private readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly graph: FormulaGraph;
  private readonly tabButtons = new Map<FormulaTab, HTMLElement>();
  private readonly status: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly count: HTMLElement;
  private readonly rowEls = new Map<number, HTMLElement>();
  private readonly onWindowResize = () => this.applyRect(this.fitted(this.dragged ? this.rect : this.defaultRect()));
  private rect: FormulaRect;
  /** 用户拖过、改过大小：位置归他管。没有的话主窗口变了大小，浮窗跟着贴回底边 */
  private dragged: boolean;
  private tab: FormulaTab;
  private assignCount = 0;
  private activeId: number | null = null;
  private probe: ShownProbe | null = null;
  private hintTimer = 0;
  private parseStatus = { text: "", detail: "", warn: false };
  private previewProblem: string | null = null;

  constructor(private readonly options: FormulaPanelOptions) {
    this.tab = options.tab;
    this.dragged = options.rect !== null;
    this.rect = options.rect ?? this.defaultRect();

    const root = el("aside", "formula-panel");
    this.root = root;

    const header = el("div", "formula-header");
    this.count = el("span", "formula-count");
    const close = el("button", "icon-btn formula-close");
    close.title = "关闭公式视图";
    close.innerHTML = icon("close", 14);
    close.addEventListener("mousedown", (event) => event.preventDefault());
    close.addEventListener("click", () => options.onClose());
    header.append(el("span", "formula-title", "公式视图"), this.count, el("span", "ai-fill"), close);
    this.track(header, (dx, dy, start) => ({ ...start, x: start.x + dx, y: start.y + dy }));

    const tabs = el("div", "formula-tabs");
    tabs.setAttribute("role", "tablist");
    for (const [tab, label] of [["graph", "依赖图"], ["rows", "逐行"]] as const) {
      const button = el("button", "formula-tab", label);
      button.setAttribute("role", "tab");
      // 不抢焦点：切完页签还能接着在编辑器里打字
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => this.setTab(tab));
      this.tabButtons.set(tab, button);
      tabs.append(button);
    }

    this.status = el("div", "formula-status");
    this.status.hidden = true;
    this.graph = new FormulaGraph({
      renderTex: options.renderTex,
      probeButton: (target, hint) => this.probeButton(target, hint),
      onPick: options.onPick,
      previewSize: options.previewSize,
      detail: options.detail,
      onDetail: options.onDetail,
    });
    tabs.append(el("span", "ai-fill"), this.graph.fitButton);
    this.list = el("div", "formula-list");
    this.hintEl = el("div", "formula-hint");
    this.hintEl.hidden = true;

    root.append(header, tabs, this.status, this.graph.root, this.list, this.hintEl);
    for (const direction of GRIPS) {
      const grip = el("div", `formula-grip ${direction}`);
      this.track(grip, (dx, dy, start) => this.resized(direction, dx, dy, start));
      root.append(grip);
    }
    options.parent.append(root);
    window.addEventListener("resize", this.onWindowResize);
    this.applyRect(this.fitted(this.rect));
    this.applyTab();
  }

  // ------------------------------------------------------------ 位置和大小

  /** 浮窗能到的最上面：工具栏下面 */
  private get top(): number {
    return this.options.toolbar.getBoundingClientRect().bottom;
  }

  /** 贴着主窗口底边的一条：图是从左到右的，要宽 */
  private defaultRect(): FormulaRect {
    const { margin, heightRatio, defaultMinHeight } = FORMULA_WINDOW;
    const height = Math.max(window.innerHeight * heightRatio, defaultMinHeight);
    return { x: margin, y: window.innerHeight - margin - height, width: window.innerWidth - 2 * margin, height };
  }

  /** 整个窗口都留在界面里：主窗口缩小之后、上次的位置放不下时都靠这里 */
  private fitted(rect: FormulaRect): FormulaRect {
    const { minWidth, minHeight } = FORMULA_WINDOW;
    const width = clamp(rect.width, minWidth, Math.max(minWidth, window.innerWidth));
    const height = clamp(rect.height, minHeight, Math.max(minHeight, window.innerHeight - this.top));
    return {
      x: clamp(rect.x, 0, Math.max(0, window.innerWidth - width)),
      y: clamp(rect.y, this.top, Math.max(this.top, window.innerHeight - height)),
      width,
      height,
    };
  }

  /** 从 start 开始拖一个边或角：对面的边不动 */
  private resized(direction: string, dx: number, dy: number, start: FormulaRect): FormulaRect {
    const { minWidth, minHeight } = FORMULA_WINDOW;
    const next = { ...start };
    if (direction.includes("e")) next.width = clamp(start.width + dx, minWidth, window.innerWidth - start.x);
    if (direction.includes("s")) next.height = clamp(start.height + dy, minHeight, window.innerHeight - start.y);
    if (direction.includes("w")) {
      const right = start.x + start.width;
      next.x = clamp(start.x + dx, 0, right - minWidth);
      next.width = right - next.x;
    }
    if (direction.includes("n")) {
      const bottom = start.y + start.height;
      next.y = clamp(start.y + dy, this.top, bottom - minHeight);
      next.height = bottom - next.y;
    }
    return next;
  }

  private applyRect(rect: FormulaRect): void {
    this.rect = rect;
    this.root.style.left = `${rect.x}px`;
    this.root.style.top = `${rect.y}px`;
    this.root.style.width = `${rect.width}px`;
    this.root.style.height = `${rect.height}px`;
    this.root.classList.toggle("narrow", rect.width < FORMULA_WINDOW.sideBySide);
  }

  /** 按住 handle 拖动。松手才存配置：拖动过程中每一帧都存没有意义 */
  private track(handle: HTMLElement, moved: (dx: number, dy: number, start: FormulaRect) => FormulaRect): void {
    // 不抢焦点：拖完还能接着在编辑器里打字
    handle.addEventListener("mousedown", (event) => event.preventDefault());
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || (event.target as Element).closest("button")) return;
      handle.setPointerCapture(event.pointerId);
      const start = { ...this.rect };
      const onMove = (move: PointerEvent) => this.applyRect(this.fitted(moved(move.clientX - event.clientX, move.clientY - event.clientY, start)));
      const onUp = () => {
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);
        const moved = (["x", "y", "width", "height"] as const).some((key) => this.rect[key] !== start[key]);
        if (!moved) return;
        this.dragged = true;
        this.options.onRect(this.rect);
      };
      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
    });
  }

  /** 关掉只是藏起来：再打开时选中的盒子、拖到的位置都还在 */
  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
    // 藏着的时候算不出位置：打开时把光标对应的行滚到可见
    if (visible && this.tab === "rows") this.syncActive(true);
  }

  // ------------------------------------------------------------ 页签

  private setTab(tab: FormulaTab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.applyTab();
    this.options.onTab(tab);
    // 逐行页签藏着的时候算不出位置：切回来时把光标对应的行滚到可见
    if (tab === "rows") this.syncActive(true);
  }

  private applyTab(): void {
    for (const [tab, button] of this.tabButtons) {
      button.classList.toggle("on", tab === this.tab);
      button.setAttribute("aria-selected", String(tab === this.tab));
    }
    this.list.hidden = this.tab !== "rows";
    this.graph.root.hidden = this.tab !== "graph";
    this.graph.fitButton.hidden = this.tab !== "graph";
    this.syncCount();
  }

  private syncCount(): void {
    if (this.tab === "rows") this.count.textContent = this.assignCount ? `${this.assignCount} 条赋值` : "";
    else this.count.textContent = this.graph.boxCount ? `${this.graph.boxCount} 个盒子` : "";
  }

  /** 解析失败时整体变灰并说明原因；text 为空表示恢复正常 */
  setStale(stale: boolean, text: string, detail = ""): void {
    this.root.classList.toggle("stale", stale);
    this.parseStatus = { text, detail, warn: stale };
    this.syncStatus();
  }

  /** 节点里的图对不对得上现在的代码；problem 是预览版编译失败的原因，图和公式照常能用 */
  setPreviewState(fresh: boolean, problem: string | null): void {
    this.graph.setPreviewsFresh(fresh);
    this.previewProblem = problem;
    this.syncStatus();
  }

  private syncStatus(): void {
    const { text, detail, warn } = this.parseStatus.text ? this.parseStatus : { text: this.previewProblem ?? "", detail: "", warn: true };
    this.status.hidden = !text;
    this.status.textContent = text;
    this.status.title = detail;
    this.status.classList.toggle("warn", warn);
  }

  /** 现在看得见、要画预览的节点；逐行页签没有 */
  previewRequests(): PreviewRequest[] {
    return this.tab === "graph" ? this.graph.previewRequests() : [];
  }

  showPreview(frame: PreviewFrame): void {
    this.graph.showPreview(frame);
  }

  setClock(time: number, width: number, height: number): void {
    if (this.tab === "graph") this.graph.setClock(time, width, height);
  }

  /** 相机的位置、光的方向：模型模式的灰标签显示它们 */
  setView(camera: Vec3, light: Vec3): void {
    if (this.tab === "graph") this.graph.setView(camera, light);
  }

  /** 一闪而过的提示：点了灰色按钮、探针目标没了 */
  hint(text: string): void {
    clearTimeout(this.hintTimer);
    this.hintEl.textContent = text;
    this.hintEl.hidden = false;
    this.hintTimer = window.setTimeout(() => (this.hintEl.hidden = true), HINT_MS);
  }

  /** 模型模式的探针还没放开 */
  private model = false;

  setRows(rows: Row[], model = false): void {
    this.model = model;
    this.rowEls.clear();
    this.assignCount = rows.filter((row) => row.kind === "assign").length;
    this.list.replaceChildren(...rows.map((row) => (row.kind === "assign" ? this.assignRow(row) : this.blockRow(row))));
    this.syncActive(false);
    this.syncProbe();
    this.syncCount();
  }

  setGraph(graph: Graph | null, error?: string, empty?: string): void {
    this.graph.setGraph(graph, error, empty);
    this.syncCount();
  }

  private blockRow(row: Extract<Row, { kind: "block" }>): HTMLElement {
    const line = el("div", "formula-block");
    line.style.setProperty("--depth", String(row.depth));
    line.append(el("code", "", row.text));
    if (row.unfolded) line.append(el("span", "formula-tag", "未折叠"));
    return line;
  }

  private assignRow(row: AssignRow): HTMLElement {
    const line = el("div", "formula-row");
    line.dataset.var = String(row.id);
    line.style.setProperty("--depth", String(row.depth));
    const tex = el("div", "formula-tex");
    this.options.renderTex(tex, row.tex);
    line.append(tex);
    if (row.probeable) line.append(this.probeButton(rowProbe(row)));
    this.rowEls.set(row.id, line);
    return line;
  }

  /** 探针按钮：逐行页签和依赖图的内容面板是同一个 */
  private probeButton(of: ProbeTarget, hint = "在预览里画出这个量（再点一次或按 Esc 退出）"): HTMLElement {
    const target = this.model ? { ...of, blocked: MODEL_UNSUPPORTED } : of;
    const button = el("button", "formula-probe", "探针");
    button.dataset.key = target.key;
    button.classList.toggle("on", target.key === this.probe?.key);
    if (target.blocked) {
      // 不用 disabled：禁用的按钮点了没有任何反应，也就看不到提示
      button.classList.add("blocked");
      button.setAttribute("aria-disabled", "true");
      button.title = target.blocked;
    } else {
      button.title = hint;
    }
    // 不抢焦点：点完探针还能接着在编辑器里打字
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      if (target.blocked) this.hint(target.blocked);
      else if (!this.root.classList.contains("stale")) this.options.onProbe(target);
    });
    return button;
  }

  /** 高亮光标对应的公式行并滚动到可见 */
  setActive(id: number | null): void {
    if (id === this.activeId) return;
    this.activeId = id;
    this.syncActive(true);
  }

  private syncActive(scroll: boolean): void {
    this.list.querySelector(".formula-row.active")?.classList.remove("active");
    const line = this.activeId === null ? undefined : this.rowEls.get(this.activeId);
    if (!line) return;
    line.classList.add("active");
    if (!scroll) return;
    // 不用 scrollIntoView：它会连带滚动 overflow: hidden 的外层
    const box = this.list.getBoundingClientRect();
    const rect = line.getBoundingClientRect();
    if (rect.top < box.top) this.list.scrollTop += rect.top - box.top;
    else if (rect.bottom > box.bottom) this.list.scrollTop += rect.bottom - box.bottom;
  }

  /** 正在看哪一个版本：对应的按钮点亮 */
  setProbe(probe: ShownProbe | null, failed = false): void {
    this.probe = probe;
    this.root.classList.toggle("probe-failed", failed);
    this.syncProbe();
  }

  private syncProbe(): void {
    this.root.querySelectorAll<HTMLElement>(".formula-probe").forEach((button) => {
      button.classList.toggle("on", button.dataset.key === this.probe?.key);
    });
    this.graph.setProbe(this.probe);
  }

  destroy(): void {
    clearTimeout(this.hintTimer);
    window.removeEventListener("resize", this.onWindowResize);
    this.graph.destroy();
    this.root.remove();
  }
}

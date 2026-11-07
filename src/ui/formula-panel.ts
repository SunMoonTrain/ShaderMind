import { probeKey, type AssignRow, type Graph, type Row } from "../formula/model";
import { FORMULA_PANEL_WIDTH, type FormulaTab } from "../settings";
import { FormulaGraph } from "./formula-graph";
import { icon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const HINT_MS = 2500;

export interface FormulaPanelOptions {
  /** .workspace：面板占它的一列 */
  parent: HTMLElement;
  /** 分隔条：面板插在它前面 */
  before: HTMLElement;
  width: number;
  collapsed: boolean;
  tab: FormulaTab;
  renderTex(target: HTMLElement, tex: string): void;
  onResize(width: number): void;
  onCollapse(collapsed: boolean): void;
  onTab(tab: FormulaTab): void;
  onProbe(row: AssignRow): void;
}

/**
 * 编辑器右侧的公式面板，两个页签：依赖图是主视图；逐行是调试视图，每行一条公式，旁边是探针按钮。
 * 只在公式视图开启时创建，关闭时整个移除。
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
  private width: number;
  private collapsed: boolean;
  private tab: FormulaTab;
  private assignCount = 0;
  private activeId: number | null = null;
  private probeKey: string | null = null;
  private hintTimer = 0;

  constructor(private readonly options: FormulaPanelOptions) {
    this.width = options.width;
    this.collapsed = options.collapsed;
    this.tab = options.tab;

    const root = el("aside", "formula-panel");
    this.root = root;

    const resizer = el("div", "formula-resizer");
    resizer.title = "拖动调整宽度，双击恢复默认";
    resizer.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      resizer.classList.add("dragging");
      const onMove = (move: PointerEvent) => {
        this.setWidth(options.before.getBoundingClientRect().left - move.clientX);
      };
      const onUp = () => {
        resizer.classList.remove("dragging");
        resizer.removeEventListener("pointermove", onMove);
        resizer.removeEventListener("pointerup", onUp);
        options.onResize(this.width);
      };
      resizer.addEventListener("pointermove", onMove);
      resizer.addEventListener("pointerup", onUp);
    });
    resizer.addEventListener("dblclick", () => {
      this.setWidth(FORMULA_PANEL_WIDTH.default);
      options.onResize(this.width);
    });

    const header = el("div", "formula-header");
    this.count = el("span", "formula-count");
    const collapse = el("button", "icon-btn formula-collapse");
    collapse.addEventListener("click", () => this.setCollapsed(!this.collapsed));
    header.append(el("span", "formula-title", "公式视图"), this.count, el("span", "ai-fill"), collapse);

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
    this.graph = new FormulaGraph({ renderTex: options.renderTex });
    tabs.append(el("span", "ai-fill"), this.graph.fitButton);
    this.list = el("div", "formula-list");
    this.hintEl = el("div", "formula-hint");
    this.hintEl.hidden = true;

    root.append(resizer, header, tabs, this.status, this.graph.root, this.list, this.hintEl);
    options.parent.insertBefore(root, options.before);
    options.parent.classList.add("formula-on");
    this.applyLayout();
    this.applyTab();
  }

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

  private applyLayout(): void {
    const { parent } = this.options;
    this.root.classList.toggle("collapsed", this.collapsed);
    parent.style.setProperty("--formula-w", `${this.collapsed ? FORMULA_PANEL_WIDTH.collapsed : this.width}px`);
    const collapse = this.root.querySelector<HTMLElement>(".formula-collapse")!;
    collapse.title = this.collapsed ? "展开公式面板" : "收起公式面板";
    collapse.innerHTML = icon("chevronDown", 14);
  }

  private setWidth(width: number): void {
    this.width = Math.round(Math.min(Math.max(width, FORMULA_PANEL_WIDTH.min), FORMULA_PANEL_WIDTH.max));
    this.applyLayout();
  }

  private setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.applyLayout();
    this.options.onCollapse(collapsed);
  }

  /** 解析失败时整体变灰并说明原因；text 为空表示恢复正常 */
  setStale(stale: boolean, text: string, detail = ""): void {
    this.root.classList.toggle("stale", stale);
    this.status.hidden = !text;
    this.status.textContent = text;
    this.status.title = detail;
    this.status.classList.toggle("warn", stale);
  }

  /** 一闪而过的提示：点了灰色按钮、探针目标没了 */
  hint(text: string): void {
    clearTimeout(this.hintTimer);
    this.hintEl.textContent = text;
    this.hintEl.hidden = false;
    this.hintTimer = window.setTimeout(() => (this.hintEl.hidden = true), HINT_MS);
  }

  setRows(rows: Row[]): void {
    this.rowEls.clear();
    this.assignCount = rows.filter((row) => row.kind === "assign").length;
    this.list.replaceChildren(...rows.map((row) => (row.kind === "assign" ? this.assignRow(row) : this.blockRow(row))));
    this.syncActive(false);
    this.syncProbe();
    this.syncCount();
  }

  setGraph(graph: Graph | null, error?: string): void {
    this.graph.setGraph(graph, error);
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
    if (row.probeable) line.append(this.probeButton(row));
    this.rowEls.set(row.id, line);
    return line;
  }

  private probeButton(row: AssignRow): HTMLElement {
    const button = el("button", "formula-probe", "探针");
    button.dataset.key = probeKey(row);
    if (row.blocked) {
      // 不用 disabled：禁用的按钮点了没有任何反应，也就看不到提示
      button.classList.add("blocked");
      button.setAttribute("aria-disabled", "true");
      button.title = row.blocked;
    } else {
      button.title = "在预览里画出这个量（再点一次或按 Esc 退出）";
    }
    // 不抢焦点：点完探针还能接着在编辑器里打字
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      if (row.blocked) this.hint(row.blocked);
      else if (!this.root.classList.contains("stale")) this.options.onProbe(row);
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
  setProbe(key: string | null, failed = false): void {
    this.probeKey = key;
    this.root.classList.toggle("probe-failed", failed);
    this.syncProbe();
  }

  private syncProbe(): void {
    this.list.querySelectorAll<HTMLElement>(".formula-probe").forEach((button) => {
      button.classList.toggle("on", button.dataset.key === this.probeKey);
    });
  }

  destroy(): void {
    clearTimeout(this.hintTimer);
    this.graph.destroy();
    this.root.remove();
    const { parent } = this.options;
    parent.classList.remove("formula-on");
    parent.style.removeProperty("--formula-w");
  }
}

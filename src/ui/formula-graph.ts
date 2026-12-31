import { APP_SYMBOLS, modelInput } from "../editor/glsl-data";
import { themeValue } from "../editor/themes";
import { BOX_HEIGHT, layoutGraph, LABEL_HEIGHT, type GraphLayout, type Size } from "../formula/layout";
import { nodeProbes, OUTPUT_KEY, previewOf, rowProbe, type Graph, type GraphNode, type GraphNodeKind, type GraphRow, type ProbeTarget } from "../formula/model";
import { formatValue, longestValue, NOT_EXECUTED, overlayText } from "../formula/paint";
import { fitInside, type PreviewFrame, type PreviewRequest } from "../formula/previews";
import { cellSize, fitTitle, pictureSize, titleFont } from "../formula/sizing";
import { createScale, linesBelow } from "../formula/value-scale";
import type { Vec3 } from "../model/orbit";
import type { FormulaDetail } from "../settings";

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, cls?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  if (cls) e.setAttribute("class", cls);
  return e;
}

const KIND_NAMES: Record<GraphNodeKind, string> = {
  output: "输出",
  variable: "变量",
  coordinate: "坐标",
  function: "辅助函数",
  block: "代码块",
  builtin: "内建输入",
  inputVar: "输入类变量",
};

/**
 * 量文字宽度用的字号：和 styles.css 里 .graph-box（--fs-secondary）/ .graph-label（--fs-min）是同一组设计变量。
 * 那些变量是「默认 14 时的像素数 × 界面字号 / 14」的 calc（theme.css），读出来是算式不是数，所以这里用同样的基数乘界面字号的比例；
 * 每次画图时现读，界面字号改了也对得上。
 */
const uiScale = () => (parseFloat(themeValue("--fs-ui")) || 14) / 14;
const BOX_FONT = () => 13 * uiScale();
const LABEL_FONT = () => 12 * uiScale();
/** 名字后面跟着的数据类型：颜色淡，和名字隔开一点（已经是全界面最小字号，不再小一号） */
const BOX_TYPE_FONT = LABEL_FONT;
const LABEL_TYPE_FONT = LABEL_FONT;
const TYPE_GAP = 5;
/** 打开时的缩放：图比面板大时不缩得太小，否则字看不清，宁可拖着看 */
const MIN_AUTO_SCALE = 0.6;
const MIN_SCALE = 0.25;
const MAX_SCALE = 2.5;
const ZOOM_SPEED = 0.0015;
const CLICK_SLOP = 4;
const REVEAL_MARGIN = 16;
const NEW_SHADER_OVERLAP = 0.5;

/** 盒子里的图离盒子的边多远 */
const PICTURE_PAD = 6;
/** 盒子的名字离盒子的边至少多远 */
const TITLE_PAD = 5;
/** 大预览的比例停下这么久才重新排版；缩放停下这么久才按新的尺寸画小图（毫秒） */
const ASPECT_DELAY = 300;
const CELL_DELAY = 150;
/** 缩放停下这么久才换名字的字号（毫秒）：盒子多的时候，边缩放边重新排字会掉帧 */
const TITLE_DELAY = 100;
/** 图的宽高差不到这么多就当没变：拖分隔条拖出一两个像素时不重新排版 */
const SAME_ASPECT = 0.01;
/** 内容面板的大图最高占面板多少、最多画多少像素 */
const DETAIL_HEIGHT = 0.4;
const DETAIL_PIXELS = 160_000;
const NOT_REACHED = "没走到";
/** 模型模式：模型一直没有可见的像素，还不知道是多少 */
const NO_VALUE = "—";

/** 灰标签名字后面显示的不是类型而是当前的值。返回最长写成什么样，按它留宽度；显示类型的返回 null */
function valueRoom(node: GraphNode, model: boolean): string | null {
  if (node.layer >= 0) return null;
  if (model && (node.label === "iCameraPos" || node.label === "iLightDir")) return "(−0.123, −0.123, −0.123)";
  if (node.kind === "builtin") return node.label === "iTime" ? "1.23e5" : node.label === "iResolution" ? "(99900, 99900, 1)" : null;
  const type = previewOf(node)?.type;
  return type ? longestValue(type === "float" ? 1 : Number(type.slice(-1))) : null;
}

/** 盒子里的图，或者内容面板里的大图：画布上面叠着字（整个画面同一个数时的数字、「没走到」） */
interface Picture {
  canvas: HTMLCanvasElement;
  /** 画过了没有；没画过就只有底色 */
  drawn: boolean;
  /** 叠在上面的字 */
  text: string;
}

const newPicture = (): Picture => ({ canvas: el("canvas"), drawn: false, text: "" });

const PROBE_HINT = "在上面的大图和预览里画出这个量（再点一次或按 Esc 退出）。开着时点别的盒子，探针跟过去";
const SUM_PROBE_HINT = "在上面的大图和预览里画出加到这一项为止的结果（再点一次或按 Esc 退出）";

/** 正在看的探针 */
export interface ShownProbe {
  key: string;
  /** 大图角标上的名字 */
  label: string;
  /** 大图画不出这个量的原因；画得出来是 null */
  problem: string | null;
}

export interface FormulaGraphOptions {
  renderTex(target: HTMLElement, tex: string): void;
  probeButton(target: ProbeTarget, hint: string): HTMLElement;
  /** 用户点了一个盒子或灰标签（包括内容面板里的名字），选中的东西变了 */
  onPick(node: GraphNode): void;
  /** 大预览现在多大：图的比例跟着它 */
  previewSize(): Size;
  /** 上次把内容面板拖成了多大 */
  detail: FormulaDetail;
  onDetail(detail: FormulaDetail): void;
}

/** 盒子上的名字：缩小时要换字号、去掉类型、截断 */
interface Title {
  node: GraphNode;
  text: SVGTextElement;
  name: SVGTSpanElement;
  type: SVGTSpanElement | null;
  /** 停在盒子上显示的全名，写全了的时候是空的 */
  full: SVGTitleElement;
  room: number;
}

/** 没变就不写：写一次就要重新排一次字 */
function setText(target: Element, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

function drawInto(picture: Picture, image: ImageData, text: string): void {
  const { canvas } = picture;
  if (canvas.width !== image.width) canvas.width = image.width;
  if (canvas.height !== image.height) canvas.height = image.height;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  picture.drawn = true;
  picture.text = text;
}

/**
 * 依赖图页签：左边是图，右边是内容面板（浮窗窄时放到图的下面）。图用 SVG 画，平移和缩放只改一个 transform。
 * 选中状态只改 class，所以点盒子不用重画；代码改了但结构没变时也只刷新内容面板。
 */
export class FormulaGraph {
  readonly root: HTMLElement;
  /** 「全图」按钮：放在页签那一行，放在图上会压住顶层盒子 */
  readonly fitButton: HTMLElement;
  private readonly canvas: HTMLElement;
  private readonly surface: SVGSVGElement;
  private readonly content: SVGGElement;
  private readonly detail: HTMLElement;
  /** 图和内容面板之间的分隔条 */
  private readonly divider: HTMLElement;
  private detailShape: FormulaDetail;
  private readonly message: HTMLElement;
  private readonly measure = document.createElement("canvas").getContext("2d")!;
  private readonly resize: ResizeObserver;

  private graph: Graph | null = null;
  private nodes = new Map<string, GraphNode>();
  private layout: GraphLayout | null = null;
  private signature = "";
  private selected: string | null = null;
  /** 鼠标指着的盒子：指着的时候只亮它的线，挪开了换回选中的 */
  private hovered: string | null = null;
  private probe: ShownProbe | null = null;
  private view = { x: 0, y: 0, scale: 1 };
  /** 用户自己拖过或缩放过：之后面板大小变了也不再自动摆放 */
  private touched = false;

  /** 盒子的图，按节点编号留着：重新布局、预览版重新编译时旧图还在 */
  private readonly pictures = new Map<string, Picture>();
  /** 预览的编号（见 previewOf）→ 画着它的节点 */
  private previewNodes = new Map<string, GraphNode[]>();
  /** 图和内容面板的大小：每一帧都要算哪些看得见，不能每次都去问浏览器 */
  private viewport = { width: 0, height: 0 };
  private detailSize = { width: 0, height: 0 };
  private readonly detailPicture = newPicture();
  /** 大图现在画着的是哪个量；null：还没画，或者是小图垫着的 */
  private detailShown: string | null = null;
  /** 大图那一整条：探针开着时停在面板顶上，下面的公式滚到哪都看得见图 */
  private readonly detailStage = el("div", "graph-detail-stage");
  private readonly detailFrame = el("div", "graph-detail-picture");
  /** 大图画的是探针时，左上角写明是哪个量。跟着那一整条靠左，图很窄时不会把图盖住 */
  private readonly detailBadge = el("div", "graph-detail-badge");
  private readonly detailBadgeLabel = el("div");
  private readonly detailBadgeRange = el("div");
  private readonly detailNumber = el("div", "graph-detail-number");
  /** 大图下面的色带：画的总是大图正在画的那个量 */
  private readonly detailScale = createScale();
  /** 走到多少、vec2 的范围 */
  private readonly detailRange = el("div", "graph-detail-range");
  /** 大图的宽高比：和大预览一样 */
  private aspect = 1;

  /** 盒子里放图的地方多大：跟着大预览的比例 */
  private picture = pictureSize(1);
  /** 大预览的比例：还在变的时候先不排版 */
  private liveAspect = 1;
  private aspectTimer = 0;
  /** 小图画多少像素：跟着图在屏幕上的实际大小，缩放停下来才换 */
  private cell = cellSize(this.picture, 1, 1, null);
  private cellScale = 0;
  private cellTimer = 0;
  private titles: Title[] = [];
  private titleSize = 0;
  private titleTimer = 0;
  private titleScale = 0;
  private readonly unitWidths = new Map<string, number>();

  constructor(private readonly options: FormulaGraphOptions) {
    this.root = el("div", "formula-graph");
    this.canvas = el("div", "graph-canvas");
    this.surface = svg("svg", "graph-surface");
    this.content = svg("g", "graph-content");
    this.surface.append(this.content);
    this.message = el("div", "graph-message");
    this.message.hidden = true;

    this.fitButton = el("button", "graph-fit", "全图");
    this.fitButton.title = "显示整张图。滚轮缩放，按住拖动平移";
    this.fitButton.addEventListener("mousedown", (event) => event.preventDefault());
    this.fitButton.addEventListener("click", () => {
      this.touched = true;
      this.fit(0);
    });

    this.canvas.append(this.surface, this.message);
    this.detail = el("div", "graph-detail");
    this.detailBadge.append(this.detailBadgeLabel, this.detailBadgeRange);
    this.detailFrame.append(this.detailPicture.canvas, this.detailNumber);
    this.detailStage.append(this.detailFrame, this.detailScale.root, this.detailBadge);
    this.divider = el("div", "graph-divider");
    this.divider.title = "拖动调整内容面板的大小，双击恢复默认";
    this.root.append(this.canvas, this.detail, this.divider);
    this.detailShape = options.detail;
    this.applyDetail();
    this.bindDivider();

    this.bindPointer();
    this.resize = new ResizeObserver(() => {
      this.viewport = { width: this.canvas.clientWidth, height: this.canvas.clientHeight };
      const style = getComputedStyle(this.detail);
      const width = this.detail.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      this.detailSize = { width: Math.max(0, width), height: this.detail.clientHeight * DETAIL_HEIGHT };
      this.placeDetail();
      // 名字的字号等停下来再换：拖着改大小时每一下都重新排字会卡
      if (!this.touched) this.fitView(MIN_AUTO_SCALE);
    });
    this.resize.observe(this.canvas);
    this.resize.observe(this.detail);
  }

  // ------------------------------------------------------------ 内容面板的大小

  /** 上下限在 styles.css 里：两边都至少留一块。没拖过时不写，用那里的默认值 */
  private applyDetail(): void {
    const { width, ratio } = this.detailShape;
    this.root.style.setProperty("--detail-w", width === null ? null : `${width}px`);
    this.root.style.setProperty("--detail-h", ratio === null ? null : `${ratio * 100}%`);
  }

  private bindDivider(): void {
    const { divider } = this;
    // 不抢焦点：拖完还能接着在编辑器里打字
    divider.addEventListener("mousedown", (event) => event.preventDefault());
    divider.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      divider.setPointerCapture(event.pointerId);
      divider.classList.add("dragging");
      const box = this.root.getBoundingClientRect();
      const start = this.detail.getBoundingClientRect();
      const below = start.top > box.top + 1;
      let moved = false;
      const onMove = (move: PointerEvent) => {
        moved = true;
        this.detailShape = below
          ? { ...this.detailShape, ratio: Math.min(0.99, Math.max(0.01, (start.height + event.clientY - move.clientY) / box.height)) }
          : { ...this.detailShape, width: Math.max(1, start.width + event.clientX - move.clientX) };
        this.applyDetail();
      };
      const onUp = () => {
        divider.classList.remove("dragging");
        divider.removeEventListener("pointermove", onMove);
        divider.removeEventListener("pointerup", onUp);
        divider.removeEventListener("pointercancel", onUp);
        if (!moved) return;
        // 拖过头时记实际的大小，不然下次要先拖回来一段才动
        const end = this.detail.getBoundingClientRect();
        this.detailShape = below ? { ...this.detailShape, ratio: end.height / box.height } : { ...this.detailShape, width: end.width };
        this.applyDetail();
        this.options.onDetail(this.detailShape);
      };
      divider.addEventListener("pointermove", onMove);
      divider.addEventListener("pointerup", onUp);
      divider.addEventListener("pointercancel", onUp);
    });
    divider.addEventListener("dblclick", () => {
      const below = this.detail.getBoundingClientRect().top > this.root.getBoundingClientRect().top + 1;
      this.detailShape = below ? { ...this.detailShape, ratio: null } : { ...this.detailShape, width: null };
      this.applyDetail();
      this.options.onDetail(this.detailShape);
    });
  }

  /** 新的解析结果。选中的东西还在就继续选中，不在了回到顶层盒子。empty：没有图时写什么 */
  setGraph(graph: Graph | null, error?: string, empty = "没有 mainImage，画不出依赖图"): void {
    const before = this.nodes;
    this.graph = graph;
    this.nodes = new Map(graph?.nodes.map((node) => [node.id, node]) ?? []);
    this.previewNodes = new Map();
    for (const node of this.nodes.values()) {
      const key = previewOf(node)?.key;
      if (key) this.previewNodes.set(key, [...(this.previewNodes.get(key) ?? []), node]);
    }
    this.message.hidden = !!graph;
    this.message.textContent = graph ? "" : error ? `依赖图生成出错：${error}` : empty;

    const signature = JSON.stringify(graph?.nodes.map((n) => [n.id, n.label, n.type, n.layer, n.deps, n.inputs, previewOf(n) && n.probe?.label]) ?? null);
    if (signature !== this.signature) {
      this.signature = signature;
      // 盒子换掉一大半：多半是打开了另一份着色器，上一份拖到的位置对它没有意义
      const kept = [...this.nodes.keys()].filter((id) => before.has(id)).length;
      if (kept < Math.max(before.size, this.nodes.size) * NEW_SHADER_OVERLAP) {
        this.touched = false;
        this.selected = null;
        this.pictures.clear();
        // 模型模式要分得清「从未取得」：上一份着色器的同名标签不算
        if (graph?.model) this.values.clear();
      }
      this.draw();
      if (!this.touched) this.fit(MIN_AUTO_SCALE);
    }
    if (!graph) {
      this.selected = null;
      this.detail.replaceChildren();
      return;
    }
    this.select(this.selected && this.nodes.has(this.selected) ? this.selected : graph.top, false);
    this.syncProbing();
  }

  /** 正在看哪个探针：盒子上标出来，是选中的盒子里的就画在大图上 */
  setProbe(probe: ShownProbe | null): void {
    const started = probe !== null && probe.key !== this.probe?.key;
    this.probe = probe;
    this.syncProbing();
    this.syncDetailProbe();
    if (started) this.uncoverProbe();
  }

  /** 大图画哪个量：正在探的是这个盒子里的就画它，不然画盒子最终的值 */
  private get detailKey(): string | null {
    const node = this.selected === null ? undefined : this.nodes.get(this.selected);
    if (!node) return null;
    const { probe } = this;
    if (probe && !probe.problem && this.owns(node, probe.key)) return probe.key;
    return previewOf(node)?.key ?? null;
  }

  private owns(node: GraphNode, key: string): boolean {
    return key === OUTPUT_KEY ? node.kind === "output" : nodeProbes(node).some((probe) => probe.site && probe.key === key);
  }

  /** 大图的角标、下面的范围跟着探针走 */
  private syncDetailProbe(): void {
    const { probe, detailKey: key } = this;
    const node = this.selected === null ? undefined : this.nodes.get(this.selected);
    const probing = key !== null && key === probe?.key;
    const failed = !!probe?.problem && !!node && this.owns(node, probe.key);
    this.detailStage.classList.toggle("probing", probing);
    this.detailBadge.hidden = !probing && !failed;
    this.detailBadge.classList.toggle("failed", failed);
    setText(this.detailBadgeLabel, probe ? `探针：${probe.label}${failed ? ` ${probe.problem}` : ""}` : "");
    // 换成了中间的量：范围写在角标上，下面盒子自己的范围藏起来但占着地方，不然按钮会在鼠标底下挪走
    const foreign = !!node && key !== (previewOf(node)?.key ?? null);
    this.detailRange.classList.toggle("covered", foreign);
    this.detailBadgeRange.hidden = !foreign || this.detailShown !== key;
    // 新的图还没画好：旧图先留着，一直等不到才变淡
    this.detailFrame.classList.toggle("waiting", this.detailShown !== null && this.detailShown !== key);
    if (key === null && this.detailPicture.drawn) {
      this.detailShown = null;
      this.detailPicture.drawn = false;
      this.placeDetail();
    }
  }

  /** 大图停到面板顶上时，不能盖住刚点的按钮 */
  private uncoverProbe(): void {
    if (!this.detailStage.classList.contains("probing")) return;
    const button = this.detail.querySelector(".formula-probe.on");
    if (!button) return;
    const covered = this.detailStage.getBoundingClientRect().bottom - button.getBoundingClientRect().top;
    if (covered > 0) this.detail.scrollTop -= covered;
  }

  private syncProbing(): void {
    const key = this.probe?.key ?? null;
    const owner =
      key === null ? undefined : this.graph?.nodes.find((node) => (key === OUTPUT_KEY ? node.kind === "output" : nodeProbes(node).some((probe) => probe.key === key)));
    this.content.querySelectorAll<SVGGElement>("[data-id]").forEach((group) => {
      group.classList.toggle("probing", group.dataset.id === owner?.id);
    });
  }

  get boxCount(): number {
    return this.graph?.nodes.filter((node) => node.layer >= 0).length ?? 0;
  }

  // ------------------------------------------------------------ 画图

  private textWidth(text: string, size: number): number {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-mono");
    this.measure.font = `${size}px ${family || "monospace"}`;
    return this.measure.measureText(text).width;
  }

  /** 节点编号 → 图上的那一组 */
  private readonly groups = new Map<string, SVGGElement>();

  private draw(): void {
    const graph = this.graph;
    this.content.replaceChildren();
    this.groups.clear();
    this.layout = null;
    this.hovered = null;
    this.titles = [];
    this.unitWidths.clear();
    const main = this.options.previewSize();
    this.liveAspect = main.width / main.height;
    const picture = (this.picture = pictureSize(this.liveAspect));
    for (const id of this.pictures.keys()) if (!this.nodes.has(id)) this.pictures.delete(id);
    if (!graph) return;
    const model = graph.model ?? false;
    const textOf = (node: GraphNode, font: number, typeFont: number) => {
      const after = valueRoom(node, model) ?? node.type;
      return this.textWidth(node.label, font) + (after ? TYPE_GAP + this.textWidth(after, typeFont) : 0);
    };
    const [labelFont, labelTypeFont, boxFont, boxTypeFont] = [LABEL_FONT(), LABEL_TYPE_FONT(), BOX_FONT(), BOX_TYPE_FONT()];
    const layout = layoutGraph(graph, (node) =>
      node.layer < 0
        ? { width: Math.ceil(textOf(node, labelFont, labelTypeFont)) + 14, height: LABEL_HEIGHT }
        : previewOf(node)
          ? { width: Math.max(Math.ceil(textOf(node, boxFont, boxTypeFont)) + 20, picture.width + 2 * PICTURE_PAD), height: BOX_HEIGHT + picture.height + PICTURE_PAD }
          : { width: Math.max(Math.ceil(textOf(node, boxFont, boxTypeFont)) + 20, 40), height: BOX_HEIGHT },
    );
    this.layout = layout;

    const edges = svg("g", "graph-edges");
    for (const trunk of layout.trunks) edges.append(this.edgeEl(trunk.path));
    const lit = svg("g", "graph-lit");
    const temp = svg("g", "graph-temp");
    const items = svg("g", "graph-nodes");
    for (const node of graph.nodes) {
      const place = layout.nodes.get(node.id)!;
      const group = svg("g", node.layer < 0 ? `graph-label kind-${node.kind}` : `graph-box kind-${node.kind}`);
      group.dataset.id = node.id;
      this.groups.set(node.id, group);
      group.setAttribute("transform", `translate(${place.x} ${place.y})`);
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `${KIND_NAMES[node.kind]} ${node.label}${node.type ? ` ${node.type}` : ""}`);
      const rect = svg("rect");
      rect.setAttribute("width", String(place.width));
      rect.setAttribute("height", String(place.height));
      rect.setAttribute("rx", node.layer < 0 ? String(LABEL_HEIGHT / 2) : "6");
      const text = svg("text", "graph-title");
      const room = valueRoom(node, model);
      // 后面跟着会变的数时靠左放：居中的话数字一变，名字跟着挪
      if (room) text.classList.add("start");
      text.setAttribute("x", String(room ? 7 : place.width / 2));
      text.setAttribute("y", String((node.layer < 0 ? place.height : BOX_HEIGHT) / 2));
      const name = svg("tspan", "graph-name");
      name.textContent = node.label;
      text.append(name);
      let type: SVGTSpanElement | null = null;
      if (room || node.type) {
        type = svg("tspan", room ? "graph-type graph-value" : "graph-type");
        type.setAttribute("dx", String(TYPE_GAP));
        type.textContent = room ? (this.values.get(node.id) ?? "") : node.type;
        text.append(type);
      }
      group.append(rect, text);
      if (node.layer >= 0) {
        const full = svg("title");
        group.append(full);
        this.titles.push({ node, text, name, type, full, room: place.width - 2 * TITLE_PAD });
      }
      if (node.layer >= 0 && previewOf(node)) group.append(this.pictureEl(node, place.width));
      items.append(group);
    }
    this.content.append(edges, lit, items, temp);
    this.titleSize = 0;
    this.syncTitles();
    this.settleCell();
  }

  /** 大预览换了比例：重新排版，选中的盒子留在屏幕上原来的位置 */
  private relayout(): void {
    const middle = () => {
      const place = this.selected === null ? undefined : this.layout?.nodes.get(this.selected);
      return place && { x: place.x + place.width / 2, y: place.y + place.height / 2 };
    };
    const before = middle();
    this.draw();
    const after = middle();
    if (before && after) {
      this.view.x += (before.x - after.x) * this.view.scale;
      this.view.y += (before.y - after.y) * this.view.scale;
      this.applyView();
    }
    const node = this.selected === null ? undefined : this.nodes.get(this.selected);
    if (node) this.syncHighlight(node);
    this.syncProbing();
  }

  /** 字号为 1 时多宽 */
  private readonly unitWidth = (text: string): number => {
    let width = this.unitWidths.get(text);
    if (width === undefined) this.unitWidths.set(text, (width = this.textWidth(text, 100) / 100));
    return width;
  };

  /** 盒子的名字按现在的缩放换字号，放不下就去掉类型、截断 */
  private syncTitles(): void {
    const normal = BOX_FONT();
    const font = titleFont(normal, this.view.scale);
    if (font === this.titleSize) return;
    this.titleSize = font;
    const typeRatio = BOX_TYPE_FONT() / normal;
    const gap = TYPE_GAP / normal;
    // 字比标题那一行还高时往上让，不伸到图里。多出盒子的只有一两个像素，不描边：描边的字缩放时重画很慢，会掉帧
    const y = String(Math.min(BOX_HEIGHT / 2, BOX_HEIGHT - font * 0.62));
    for (const { node, text, name, type, full, room } of this.titles) {
      const shown = fitTitle(node.label, node.type, room, font, { typeRatio, gap, measure: this.unitWidth });
      text.style.fontSize = `${font}px`;
      text.setAttribute("y", y);
      setText(name, shown.name);
      if (type) {
        type.style.fontSize = `${font * typeRatio}px`;
        type.setAttribute("dx", String(gap * font));
        setText(type, shown.type ? node.type! : "");
      }
      setText(full, shown.name === node.label && (shown.type || !node.type) ? "" : `${node.label}${node.type ? ` ${node.type}` : ""}`);
    }
  }

  /** 缩放停下来以后再换小图的尺寸，之前先用旧图（cellTimer 不是 0 就是还没停） */
  private settleCell(): void {
    clearTimeout(this.cellTimer);
    this.cellTimer = window.setTimeout(() => {
      this.cellTimer = 0;
      this.cell = cellSize(this.picture, this.view.scale, window.devicePixelRatio || 1, this.cell);
    }, CELL_DELAY);
  }

  private edgeEl(path: string, cls = ""): SVGPathElement {
    const edge = svg("path", `graph-edge${cls}`);
    edge.setAttribute("d", path);
    return edge;
  }

  // ------------------------------------------------------------ 预览

  /** 灰标签现在的值，按节点编号 */
  private readonly values = new Map<string, string>();

  /** 盒子里放图的地方。画布用 foreignObject 放进 SVG：直接往里写像素，不用每次生成图片地址 */
  private pictureEl(node: GraphNode, boxWidth: number): SVGGElement {
    let picture = this.pictures.get(node.id);
    if (!picture) this.pictures.set(node.id, (picture = newPicture()));
    const group = svg("g", "graph-picture");
    group.setAttribute("transform", `translate(${(boxWidth - this.picture.width) / 2} ${BOX_HEIGHT})`);
    const [back, holder, number] = [svg("rect"), svg("foreignObject"), svg("text", "graph-number")];
    for (const box of [back, holder]) {
      box.setAttribute("width", String(this.picture.width));
      box.setAttribute("height", String(this.picture.height));
    }
    holder.append(picture.canvas);
    number.setAttribute("x", String(this.picture.width / 2));
    number.setAttribute("y", String(this.picture.height / 2));
    group.append(back, holder, number);
    // 代码块画的是流出的变量，要说是哪一个
    if (node.kind === "block") {
      const name = svg("text", "graph-flow");
      name.setAttribute("x", "4");
      name.setAttribute("y", "9");
      name.textContent = node.probe!.name;
      group.append(name);
    }
    this.placePicture(picture, number);
    return group;
  }

  private placePicture(picture: Picture, number: SVGTextElement): void {
    const { canvas, text } = picture;
    const room = this.picture;
    // 像素数取整、大预览的比例微调都会差一点：差不多就铺满，不留细缝
    const ratio = room.width / room.height;
    const exact = Math.abs(canvas.width - canvas.height * ratio) <= Math.max(1, ratio) + canvas.width * SAME_ASPECT;
    const [width, height] = exact ? [room.width, room.height] : fitInside(canvas.width / canvas.height, room.width, room.height);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.margin = `${(room.height - height) / 2}px ${(room.width - width) / 2}px`;
    canvas.hidden = !picture.drawn;
    if (number.textContent === text) return;
    number.textContent = text;
    // 两个长数字也要放得下
    number.style.fontSize = `${Math.min(24, (room.width - 8) / (Math.max(text.length, 1) * 0.62))}px`;
  }

  /** 要画哪些：看得见的盒子和灰标签，加上选中的那个（内容面板里的大图） */
  previewRequests(): PreviewRequest[] {
    const { layout, graph } = this;
    if (!graph || !layout || !this.viewport.width) return [];
    const { x, y, scale } = this.view;
    // 缩放过，或者窗口挪到了像素比不一样的屏幕上
    const shown = scale * (window.devicePixelRatio || 1);
    if (shown !== this.cellScale) {
      this.cellScale = shown;
      this.settleCell();
    }
    const requests: PreviewRequest[] = [];
    const big = this.detailSize.height >= 1 ? this.detailKey : null;
    if (big !== null) {
      const { width, height } = this.detailSize;
      const pixels = Math.min(window.devicePixelRatio || 1, Math.sqrt(DETAIL_PIXELS / (width * height)));
      requests.push({ key: big, width: width * pixels, height: height * pixels, redraw: this.detailShown !== big, focus: true });
    }
    for (const node of graph.nodes) {
      const preview = previewOf(node);
      // 大图画着的量，小图用同一帧
      if (!preview || preview.key === big) continue;
      const place = layout.nodes.get(node.id)!;
      const [left, top] = [x + place.x * scale, y + place.y * scale];
      if (left > this.viewport.width || top > this.viewport.height || left + place.width * scale < 0 || top + place.height * scale < 0) continue;
      if (this.cellTimer && this.pictures.get(node.id)?.canvas.hidden === false) continue;
      requests.push(node.layer < 0 ? { key: preview.key, width: 1, height: 1, value: true } : { key: preview.key, ...this.cell });
    }
    return requests;
  }

  showPreview(frame: PreviewFrame): void {
    const text = frame.type === "output" ? "" : (overlayText(frame.stats, frame.paint, frame.model) ?? "");
    for (const node of this.previewNodes.get(frame.key) ?? []) {
      if (node.layer < 0) {
        // 选中或者正在探的时候画了整张图，值从统计里拿；vec4 的第四个分量统计里没有，留着上一次的
        const value = frame.value ?? (frame.image && frame.type !== "vec4" && frame.stats.finite ? frame.stats.max : null);
        if (value) this.setValue(node.id, formatValue(value));
        else if (!frame.model) {
          if (!frame.stats.reached) this.setValue(node.id, NOT_REACHED);
        } else if (!frame.stats.pixels) this.setValue(node.id, this.values.get(node.id) ?? NO_VALUE);
        else if (!frame.stats.reached) this.setValue(node.id, NOT_EXECUTED);
      }
      if (!frame.image) continue;
      const picture = this.pictures.get(node.id);
      if (picture) {
        drawInto(picture, frame.image, text);
        const number = this.groupOf(node.id)?.querySelector<SVGTextElement>(".graph-number");
        if (number) this.placePicture(picture, number);
      }
      if (node.id === this.selected) this.writeRange(this.detailRange, frame);
    }
    if (!frame.image || frame.key !== this.detailKey) return;
    drawInto(this.detailPicture, frame.image, text);
    this.writeRange(this.detailBadgeRange, frame);
    if (this.detailShown !== frame.key) {
      this.detailShown = frame.key;
      this.syncDetailProbe();
    }
    this.placeDetail();
    this.detailScale.update(frame);
  }

  private writeRange(target: HTMLElement, frame: PreviewFrame): void {
    target.replaceChildren(...linesBelow(frame).map((line) => el("div", "", line)));
  }

  private groupOf(id: string): SVGGElement | null {
    return this.groups.get(id) ?? null;
  }

  private setValue(id: string, value: string): void {
    if (this.values.get(id) === value) return;
    this.values.set(id, value);
    const text = this.groupOf(id)?.querySelector(".graph-value");
    if (text) text.textContent = value;
  }

  /** iTime、iResolution 不用问显卡。大预览的比例也从这里知道：停下来以后图跟着换 */
  setClock(time: number, width: number, height: number): void {
    if (width / height !== this.liveAspect) {
      this.liveAspect = width / height;
      clearTimeout(this.aspectTimer);
      this.aspectTimer = window.setTimeout(() => {
        const { width, height } = pictureSize(this.liveAspect);
        if (this.graph && (Math.abs(width / this.picture.width - 1) > SAME_ASPECT || Math.abs(height / this.picture.height - 1) > SAME_ASPECT)) this.relayout();
      }, ASPECT_DELAY);
    }
    this.setValue("i:iTime", formatValue([time]));
    this.setValue("i:iResolution", formatValue([width, height, 1]));
  }

  /** 模型模式的相机位置、光的方向，也不用问显卡。都在 1 上下，写到千分位，6e−17 这种误差不写出来 */
  setView(camera: Vec3, light: Vec3): void {
    if (!this.graph?.model) return;
    const text = (v: Vec3) => formatValue(v.map((x) => Math.round(x * 1000) / 1000));
    this.setValue("i:iCameraPos", text(camera));
    this.setValue("i:iLightDir", text(light));
  }

  /** 图是不是现在的代码画的：不是的话变淡，等新的 */
  setPreviewsFresh(fresh: boolean): void {
    this.root.classList.toggle("previews-stale", !fresh);
  }

  private placeDetail(): void {
    const { canvas, drawn, text } = this.detailPicture;
    if (drawn) this.aspect = canvas.width / canvas.height;
    const [width, height] = fitInside(this.aspect, this.detailSize.width, this.detailSize.height);
    this.detailFrame.hidden = !drawn || this.detailSize.height < 1;
    this.detailFrame.style.width = `${width}px`;
    this.detailFrame.style.height = `${height}px`;
    // 和图一样宽；图太窄时留够写两头的数的地方
    this.detailScale.root.style.width = `max(${width}px, min(100%, 15em))`;
    this.detailNumber.textContent = text;
    this.detailNumber.style.fontSize = `${Math.min(40, height * 0.6, (width - 12) / (Math.max(text.length, 1) * 0.62))}px`;
  }

  /** 换了选中的节点：大图先用小图垫着，不留着上一个节点的 */
  private resetDetail(node: GraphNode): void {
    const small = this.pictures.get(node.id);
    this.detailShown = null;
    this.detailPicture.drawn = false;
    this.detailPicture.text = "";
    this.detailRange.replaceChildren();
    this.detailScale.clear();
    if (small?.drawn) {
      const { canvas } = this.detailPicture;
      canvas.width = small.canvas.width;
      canvas.height = small.canvas.height;
      canvas.getContext("2d")!.drawImage(small.canvas, 0, 0);
      this.detailPicture.drawn = true;
      this.detailPicture.text = small.text;
    }
    this.placeDetail();
  }

  /** 摆到面板中间。minScale：放不下时最多缩到多小；放不下的部分靠拖动，先露出输出那一头（最右边） */
  private fit(minScale: number): void {
    this.fitView(minScale);
    this.syncTitles();
  }

  private fitView(minScale: number): void {
    const layout = this.layout;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!layout || !width || !height) return;
    const scale = Math.max(Math.min(1, width / layout.width, height / layout.height), minScale, MIN_SCALE);
    const top = this.graph ? layout.nodes.get(this.graph.top) : undefined;
    const contentWidth = layout.width * scale;
    const contentHeight = layout.height * scale;
    this.view = {
      scale,
      x: contentWidth <= width ? (width - contentWidth) / 2 : width - contentWidth,
      // 上下放不下时让输出在中间，但不多露出图外面的空白
      y: contentHeight <= height || !top ? (height - contentHeight) / 2 : Math.min(0, Math.max(height - contentHeight, height / 2 - (top.y + top.height / 2) * scale)),
    };
    this.applyView();
  }

  private applyView(): void {
    const { x, y, scale } = this.view;
    this.content.setAttribute("transform", `translate(${x} ${y}) scale(${scale})`);
    if (scale === this.titleScale) return;
    this.titleScale = scale;
    clearTimeout(this.titleTimer);
    this.titleTimer = window.setTimeout(() => this.syncTitles(), TITLE_DELAY);
  }

  /** 跳转到露不全的盒子时平移，刚好露出来就停：跳到正中间的话，整张图都挪了位置，看不出是从哪过来的 */
  private reveal(id: string): void {
    const place = this.layout?.nodes.get(id);
    if (!place) return;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const { x, y, scale } = this.view;
    const left = x + place.x * scale;
    const top = y + place.y * scale;
    const right = left + place.width * scale;
    const bottom = top + place.height * scale;
    if (left >= 0 && top >= 0 && right <= width && bottom <= height) return;
    this.touched = true;
    if (left < 0) this.view.x += REVEAL_MARGIN - left;
    else if (right > width) this.view.x += width - REVEAL_MARGIN - right;
    if (top < 0) this.view.y += REVEAL_MARGIN - top;
    else if (bottom > height) this.view.y += height - REVEAL_MARGIN - bottom;
    this.applyView();
  }

  private bindPointer(): void {
    let press: { x: number; y: number; viewX: number; viewY: number; target: string | null; moved: boolean; pointer: number } | null = null;
    this.surface.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const target = (event.target as Element).closest<SVGGElement>("[data-id]");
      press = { x: event.clientX, y: event.clientY, viewX: this.view.x, viewY: this.view.y, target: target?.dataset.id ?? null, moved: false, pointer: event.pointerId };
      this.surface.setPointerCapture(event.pointerId);
    });
    this.surface.addEventListener("pointermove", (event) => {
      if (!press || event.pointerId !== press.pointer) return;
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (!press.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      press.moved = true;
      this.touched = true;
      this.surface.classList.add("panning");
      this.view.x = press.viewX + dx;
      this.view.y = press.viewY + dy;
      this.applyView();
    });
    const release = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.pointer) return;
      if (!press.moved && press.target) this.pick(press.target, false);
      press = null;
      this.surface.classList.remove("panning");
    };
    // 拖着图走的时候不换
    this.surface.addEventListener("pointerover", (event) => {
      if (press) return;
      const id = (event.target as Element).closest<SVGGElement>(".graph-box")?.dataset.id ?? null;
      this.hover(id);
    });
    this.surface.addEventListener("pointerleave", () => this.hover(null));
    this.surface.addEventListener("pointerup", release);
    this.surface.addEventListener("pointercancel", release);
    this.surface.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.touched = true;
        const box = this.surface.getBoundingClientRect();
        const px = event.clientX - box.left;
        const py = event.clientY - box.top;
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.view.scale * Math.exp(-event.deltaY * ZOOM_SPEED)));
        const ratio = scale / this.view.scale;
        this.view = { scale, x: px - (px - this.view.x) * ratio, y: py - (py - this.view.y) * ratio };
        this.applyView();
      },
      { passive: false },
    );
  }

  // ------------------------------------------------------------ 选中

  /** 递归依赖的盒子和灰标签（包括函数） */
  private closure(id: string): { boxes: Set<string>; inputs: Set<string> } {
    const boxes = new Set<string>();
    const inputs = new Set<string>();
    const visit = (nodeId: string) => {
      const node = this.nodes.get(nodeId);
      if (!node) return;
      for (const dep of node.deps) {
        if (!boxes.has(dep)) {
          boxes.add(dep);
          visit(dep);
        }
      }
      for (const input of [...node.inputs, ...node.helpers]) {
        if (!inputs.has(input)) {
          inputs.add(input);
          visit(input);
        }
      }
    };
    visit(id);
    return { boxes, inputs };
  }

  /** 用户点的：盒子、灰标签、内容面板里的名字。同一个盒子再点一次不算，探针可能正在看它中间的版本 */
  private pick(id: string, reveal: boolean): void {
    const changed = id !== this.selected;
    this.select(id, reveal);
    const node = this.nodes.get(id);
    if (changed && node) this.options.onPick(node);
  }

  private select(id: string, reveal: boolean): void {
    const changed = id !== this.selected;
    this.selected = id;
    const node = this.nodes.get(id);
    if (!node) return;
    if (changed) this.resetDetail(node);
    this.syncHighlight(node);
    this.renderDetail(node);
    this.syncDetailProbe();
    if (reveal) this.reveal(id);
  }

  private syncHighlight(node: GraphNode): void {
    const isLabel = node.layer < 0;
    const { boxes, inputs } = isLabel ? { boxes: new Set(node.users), inputs: new Set(node.users) } : this.closure(node.id);
    // 选中靠上的盒子时，递归依赖差不多就是整张图：只有公式里直接写到的那几个用强调色，才看得出它由谁组成
    const direct = new Set(isLabel ? node.users : [...node.deps, ...node.inputs, ...node.helpers]);
    this.content.classList.add("has-selection");
    this.content.querySelectorAll<SVGGElement>("[data-id]").forEach((group) => {
      const groupId = group.dataset.id!;
      group.classList.toggle("selected", groupId === node.id);
      group.classList.toggle("related", this.nodes.get(groupId)!.layer < 0 ? inputs.has(groupId) : boxes.has(groupId));
      group.classList.toggle("direct", direct.has(groupId));
    });
    this.lightLines();
    this.drawLabelLines(isLabel ? node : null);
  }

  private hover(id: string | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.lightLines();
  }

  /** 平时所有线都很淡，只有一个盒子直接的进线和出线亮起来，画在别的线上面。再往上游的不亮：选中输出时那就是整张图 */
  private lightLines(): void {
    const lit = this.content.querySelector(".graph-lit");
    const { layout } = this;
    if (!lit || !layout) return;
    const id = this.hovered ?? this.selected;
    const cls = id === this.selected ? " selected" : " hovered";
    lit.replaceChildren(
      ...layout.edges.filter((edge) => edge.from === id).map((edge) => this.edgeEl(edge.path, cls)),
      ...layout.trunks.filter((trunk) => trunk.from === id).map((trunk) => this.edgeEl(trunk.path, cls)),
    );
  }

  /** 灰标签平时不画线，选中时才临时画出连到直接使用者的线 */
  private drawLabelLines(node: GraphNode | null): void {
    const temp = this.content.querySelector(".graph-temp");
    const layout = this.layout;
    if (!temp || !layout) return;
    temp.replaceChildren();
    if (!node) return;
    const from = layout.nodes.get(node.id)!;
    const x0 = from.x + from.width / 2;
    const y0 = from.y;
    for (const user of node.users) {
      const to = layout.nodes.get(user);
      if (!to) continue;
      const x1 = to.x + to.width / 2;
      const y1 = this.nodes.get(user)!.layer < 0 ? to.y : to.y + to.height;
      // 连到旁边的灰标签时往上拱一下，否则线贴着标签走，看不出来
      const bend = this.nodes.get(user)!.layer < 0 ? y0 - 18 : (y0 + y1) / 2;
      temp.append(this.edgeEl(`M ${x0} ${y0} C ${x0} ${bend}, ${x1} ${bend}, ${x1} ${y1}`, " selected"));
    }
  }

  // ------------------------------------------------------------ 内容面板

  private renderDetail(node: GraphNode): void {
    const head = el("div", "graph-detail-head");
    head.append(el("span", "graph-detail-name", node.label));
    if (node.type) head.append(el("code", "graph-detail-type", node.type));
    head.append(el("span", "graph-detail-kind", KIND_NAMES[node.kind]));
    // 盒子自己没有图、里面有能探的量时也放着：点了探针才显示
    const pictured = previewOf(node) || nodeProbes(node).some((probe) => probe.site);
    // 有 float 能看才留色带的地方。按整个盒子定，不按正在看的那个量：不然换探针时按钮会在鼠标底下挪走
    this.detailScale.root.hidden = previewOf(node)?.type !== "float" && !nodeProbes(node).some((probe) => probe.site && probe.type === "float");
    const parts: HTMLElement[] = pictured ? [this.detailStage, this.detailRange, head] : [head];

    if (node.kind === "builtin") parts.push(this.builtinInfo(node));
    parts.push(...node.notes.map((note) => this.noteEl(note)));
    node.tex.forEach((tex, i) => {
      parts.push(...(node.texNotes[i] ?? []).map((note) => this.noteEl(note)));
      const line = el("div", "graph-detail-line");
      const content = el("div", "graph-detail-tex");
      this.options.renderTex(content, tex);
      line.append(content);
      const probe = node.texProbes[i];
      if (probe) line.append(this.options.probeButton(probe, node.tex.length > 1 && tex.startsWith("\\quad") ? SUM_PROBE_HINT : PROBE_HINT));
      parts.push(line);
    });
    if (node.where.length) {
      parts.push(el("div", "graph-detail-title", "其中"));
      const rows = el("div", "graph-rows");
      node.where.forEach((tex, i) => rows.append(...(node.whereNotes[i] ?? []).map((note) => this.noteEl(note)), this.texRow(tex, 0, node.whereProbes[i])));
      parts.push(rows);
    }
    if (node.rows.length) {
      parts.push(el("div", "graph-detail-title", node.kind === "block" ? "块内逐行（未折叠）" : "其中"));
      const rows = el("div", "graph-rows");
      // 函数的行没有探针：函数被调用好几次，要先选调用点（第 10 级）
      for (const row of node.rows) rows.append(...(row.notes ?? []).map((note) => this.noteEl(note, row.depth)), this.rowEl(row, node.kind === "block"));
      parts.push(rows);
    }
    if (node.flows.length) parts.push(this.flowLine(node));
    // 灰标签只依赖灰标签，没有「依赖：」这一行；函数自己读 vUV 时例外
    if (node.layer >= 0 || node.deps.length) parts.push(this.linkLine("依赖：", node.deps));
    if (node.helpers.length) parts.push(this.linkLine("用到的函数：", node.helpers));
    if (node.inputs.length) parts.push(this.linkLine("输入：", node.inputs));
    parts.push(this.linkLine("被谁用：", node.users));
    this.detail.replaceChildren(...parts);
    this.detail.scrollTop = 0;
  }

  private builtinInfo(node: GraphNode): HTMLElement {
    const known = this.graph?.model ? modelInput(node.label, node.param) : APP_SYMBOLS[node.label];
    const info = el("div", "graph-detail-info");
    info.append(
      el("code", "", known?.signature ?? `in vec2 ${node.label}`),
      el("div", "", known?.doc ?? "这个像素的坐标，单位是像素。"),
    );
    return info;
  }

  /** 源码注释：是写代码的人写的，不是程序算的，字小一点、颜色淡一点，和公式分开 */
  private noteEl(note: string, depth = 0): HTMLElement {
    const line = el("div", "graph-note", note);
    line.style.setProperty("--depth", String(depth));
    line.title = "源码注释";
    return line;
  }

  private texRow(tex: string, depth = 0, probe: ProbeTarget | null = null): HTMLElement {
    const line = el("div", "graph-row");
    line.style.setProperty("--depth", String(depth));
    const content = el("div", "graph-row-tex");
    this.options.renderTex(content, tex);
    line.append(content);
    if (probe) line.append(this.options.probeButton(probe, PROBE_HINT));
    return line;
  }

  private rowEl(row: GraphRow, withProbe: boolean): HTMLElement {
    if (row.kind === "assign") return this.texRow(row.tex, row.depth, withProbe && row.probeable ? rowProbe(row) : null);
    const line = el("div", "graph-row code");
    line.style.setProperty("--depth", String(row.depth));
    line.append(el("code", "", row.text));
    if (row.unfolded) line.append(el("span", "formula-tag", "未折叠"));
    return line;
  }

  /** 代码块流出的变量：探针看的是块结束之后的值 */
  private flowLine(node: GraphNode): HTMLElement {
    const line = el("div", "graph-link-line");
    line.append(el("span", "graph-link-title", "流出："));
    node.flows.forEach((name, i) => {
      line.append(el("span", "graph-link-text", name));
      const type = node.flowTypes[i];
      if (type) line.append(el("code", "graph-link-type", type));
      const probe = node.flowProbes[i];
      if (probe) line.append(this.options.probeButton(probe, PROBE_HINT));
    });
    return line;
  }

  private linkLine(title: string, ids: string[]): HTMLElement {
    const line = el("div", "graph-link-line");
    line.append(el("span", "graph-link-title", title));
    if (!ids.length) line.append(el("span", "graph-link-none", "无"));
    for (const id of ids) {
      const target = this.nodes.get(id);
      if (!target) continue;
      const chip = el("button", target.layer < 0 ? "graph-chip input" : "graph-chip", target.label);
      chip.dataset.id = id;
      // 不抢焦点：点完还能接着在编辑器里打字
      chip.addEventListener("mousedown", (event) => event.preventDefault());
      chip.addEventListener("click", () => this.pick(id, true));
      line.append(chip);
    }
    return line;
  }

  destroy(): void {
    clearTimeout(this.aspectTimer);
    clearTimeout(this.cellTimer);
    clearTimeout(this.titleTimer);
    this.resize.disconnect();
  }
}

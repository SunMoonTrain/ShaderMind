import { APP_SYMBOLS } from "../editor/glsl-data";
import { themeValue } from "../editor/themes";
import { BOX_HEIGHT, layoutGraph, LABEL_HEIGHT, type GraphLayout } from "../formula/layout";
import { nodeProbes, rowProbe, type Graph, type GraphNode, type GraphNodeKind, type GraphRow, type ProbeTarget } from "../formula/model";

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

const PROBE_HINT = "在预览里画出这个量（再点一次或按 Esc 退出）。开着时点别的盒子，探针跟过去";
const SUM_PROBE_HINT = "在预览里画出加到这一项为止的结果（再点一次或按 Esc 退出）";

export interface FormulaGraphOptions {
  renderTex(target: HTMLElement, tex: string): void;
  probeButton(target: ProbeTarget, hint: string): HTMLElement;
  /** 用户点了一个盒子或灰标签（包括内容面板里的名字），选中的东西变了 */
  onPick(node: GraphNode): void;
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
  private readonly message: HTMLElement;
  private readonly measure = document.createElement("canvas").getContext("2d")!;
  private readonly resize: ResizeObserver;

  private graph: Graph | null = null;
  private nodes = new Map<string, GraphNode>();
  private layout: GraphLayout | null = null;
  private signature = "";
  private selected: string | null = null;
  private probeKey: string | null = null;
  private view = { x: 0, y: 0, scale: 1 };
  /** 用户自己拖过或缩放过：之后面板大小变了也不再自动摆放 */
  private touched = false;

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
    this.root.append(this.canvas, this.detail);

    this.bindPointer();
    this.resize = new ResizeObserver(() => {
      if (!this.touched) this.fit(MIN_AUTO_SCALE);
    });
    this.resize.observe(this.canvas);
  }

  /** 新的解析结果。选中的东西还在就继续选中，不在了回到顶层盒子 */
  setGraph(graph: Graph | null, error?: string): void {
    const before = this.nodes;
    this.graph = graph;
    this.nodes = new Map(graph?.nodes.map((node) => [node.id, node]) ?? []);
    this.message.hidden = !!graph;
    this.message.textContent = graph ? "" : error ? `依赖图生成出错：${error}` : "没有 mainImage，画不出依赖图";

    const signature = JSON.stringify(graph?.nodes.map((n) => [n.id, n.label, n.type, n.layer, n.deps, n.inputs]) ?? null);
    if (signature !== this.signature) {
      this.signature = signature;
      // 盒子换掉一大半：多半是打开了另一份着色器，上一份拖到的位置对它没有意义
      const kept = [...this.nodes.keys()].filter((id) => before.has(id)).length;
      if (kept < Math.max(before.size, this.nodes.size) * NEW_SHADER_OVERLAP) {
        this.touched = false;
        this.selected = null;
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

  /** 正在看哪个探针：盒子上标出来 */
  setProbe(key: string | null): void {
    this.probeKey = key;
    this.syncProbing();
  }

  private syncProbing(): void {
    const owner = this.probeKey === null ? undefined : this.graph?.nodes.find((node) => nodeProbes(node).some((probe) => probe.key === this.probeKey));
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

  private draw(): void {
    const graph = this.graph;
    this.content.replaceChildren();
    this.layout = null;
    if (!graph) return;
    const textOf = (node: GraphNode, font: number, typeFont: number) =>
      this.textWidth(node.label, font) + (node.type ? TYPE_GAP + this.textWidth(node.type, typeFont) : 0);
    const [labelFont, labelTypeFont, boxFont, boxTypeFont] = [LABEL_FONT(), LABEL_TYPE_FONT(), BOX_FONT(), BOX_TYPE_FONT()];
    const layout = layoutGraph(graph, (node) =>
      node.layer < 0
        ? { width: Math.ceil(textOf(node, labelFont, labelTypeFont)) + 14, height: LABEL_HEIGHT }
        : { width: Math.max(Math.ceil(textOf(node, boxFont, boxTypeFont)) + 20, 40), height: BOX_HEIGHT },
    );
    this.layout = layout;

    const edges = svg("g", "graph-edges");
    for (const edge of layout.edges) {
      const path = svg("path", "graph-edge");
      path.setAttribute("d", edge.path);
      path.dataset.from = edge.from;
      path.dataset.to = edge.to;
      edges.append(path);
    }
    const temp = svg("g", "graph-temp");
    const items = svg("g", "graph-nodes");
    for (const node of graph.nodes) {
      const place = layout.nodes.get(node.id)!;
      const group = svg("g", node.layer < 0 ? `graph-label kind-${node.kind}` : `graph-box kind-${node.kind}`);
      group.dataset.id = node.id;
      group.setAttribute("transform", `translate(${place.x} ${place.y})`);
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `${KIND_NAMES[node.kind]} ${node.label}${node.type ? ` ${node.type}` : ""}`);
      const rect = svg("rect");
      rect.setAttribute("width", String(place.width));
      rect.setAttribute("height", String(place.height));
      rect.setAttribute("rx", node.layer < 0 ? String(LABEL_HEIGHT / 2) : "6");
      const text = svg("text");
      text.setAttribute("x", String(place.width / 2));
      text.setAttribute("y", String(place.height / 2));
      const name = svg("tspan", "graph-name");
      name.textContent = node.label;
      text.append(name);
      if (node.type) {
        const type = svg("tspan", "graph-type");
        type.setAttribute("dx", String(TYPE_GAP));
        type.textContent = node.type;
        text.append(type);
      }
      group.append(rect, text);
      items.append(group);
    }
    this.content.append(edges, items, temp);
  }

  /** 摆到面板中间。minScale：放不下时最多缩到多小；放不下的部分靠拖动，先露出输出那一头（最右边） */
  private fit(minScale: number): void {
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

  /** 递归依赖的盒子和灰标签 */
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
      for (const input of node.inputs) {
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
    this.selected = id;
    const node = this.nodes.get(id);
    if (!node) return;
    this.syncHighlight(node);
    this.renderDetail(node);
    if (reveal) this.reveal(id);
  }

  private syncHighlight(node: GraphNode): void {
    const isLabel = node.layer < 0;
    const { boxes, inputs } = isLabel ? { boxes: new Set(node.users), inputs: new Set(node.users) } : this.closure(node.id);
    // 选中靠上的盒子时，递归依赖差不多就是整张图：只有公式里直接写到的那几个用强调色，才看得出它由谁组成
    const direct = new Set(isLabel ? node.users : [...node.deps, ...node.inputs]);
    this.content.classList.add("has-selection");
    this.content.querySelectorAll<SVGGElement>("[data-id]").forEach((group) => {
      const groupId = group.dataset.id!;
      group.classList.toggle("selected", groupId === node.id);
      group.classList.toggle("related", this.nodes.get(groupId)!.layer < 0 ? inputs.has(groupId) : boxes.has(groupId));
      group.classList.toggle("direct", direct.has(groupId));
    });
    this.content.querySelectorAll<SVGPathElement>(".graph-edge").forEach((path) => {
      // 依赖的盒子之间的线：两头都在依赖里（或者就是选中的盒子）
      path.classList.toggle("related", !isLabel && (path.dataset.from === node.id || boxes.has(path.dataset.from!)) && boxes.has(path.dataset.to!));
      const isDirect = !isLabel && path.dataset.from === node.id;
      path.classList.toggle("direct", isDirect);
      // 画在别的线上面
      if (isDirect) path.parentNode?.append(path);
    });
    this.drawLabelLines(isLabel ? node : null);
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
      const path = svg("path", "graph-edge related temp");
      const x1 = to.x + to.width / 2;
      const y1 = this.nodes.get(user)!.layer < 0 ? to.y : to.y + to.height;
      // 连到旁边的灰标签时往上拱一下，否则线贴着标签走，看不出来
      const bend = this.nodes.get(user)!.layer < 0 ? y0 - 18 : (y0 + y1) / 2;
      path.setAttribute("d", `M ${x0} ${y0} C ${x0} ${bend}, ${x1} ${bend}, ${x1} ${y1}`);
      temp.append(path);
    }
  }

  // ------------------------------------------------------------ 内容面板

  private renderDetail(node: GraphNode): void {
    const head = el("div", "graph-detail-head");
    head.append(el("span", "graph-detail-name", node.label));
    if (node.type) head.append(el("code", "graph-detail-type", node.type));
    head.append(el("span", "graph-detail-kind", KIND_NAMES[node.kind]));
    const parts: HTMLElement[] = [head];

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
    // 灰标签只依赖灰标签，没有「依赖：」这一行
    if (node.layer >= 0) parts.push(this.linkLine("依赖：", node.deps));
    if (node.inputs.length) parts.push(this.linkLine("输入：", node.inputs));
    parts.push(this.linkLine("被谁用：", node.users));
    this.detail.replaceChildren(...parts);
    this.detail.scrollTop = 0;
  }

  private builtinInfo(node: GraphNode): HTMLElement {
    const known = APP_SYMBOLS[node.label];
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
    this.resize.disconnect();
  }
}

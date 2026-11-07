import type { Graph, GraphNode } from "./model";

/**
 * 依赖图的布局：分层已经在建图时算好了（node.layer），这里只决定每层里的左右顺序和坐标。
 * 跨层的连线在中间每一层放一个看不见的占位点，排序时一起算，这样线才不会从别的盒子上穿过去。
 */

export const BOX_HEIGHT = 26;
export const LABEL_HEIGHT = 18;
const LAYER_GAP = 22;
const BOX_GAP = 10;
/** 占位点之间、占位点和盒子之间的距离：线可以挨得比盒子近，否则跨层的线多了图会很宽 */
const DUMMY_GAP = 4;
const DUMMY_BOX_GAP = 7;
const LABEL_GAP = 5;
const LABEL_TOP_GAP = 16;
const MARGIN = 10;
const MIN_LABEL_ROW = 240;
const SORT_SWEEPS = 8;
const TRANSPOSE_PASSES = 8;
const PLACE_SWEEPS = 8;

export interface PlacedNode {
  id: string;
  /** 左上角 */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedEdge {
  from: string;
  to: string;
  /** SVG 路径 */
  path: string;
}

export interface GraphLayout {
  nodes: Map<string, PlacedNode>;
  edges: PlacedEdge[];
  width: number;
  height: number;
}

interface Item {
  id: string | null;
  width: number;
  row: number;
  /** 中心的横坐标 */
  x: number;
  /** 在这一行里排第几个 */
  order: number;
  ups: Item[];
  downs: Item[];
}

/** 相邻两行之间的连线有多少对交叉 */
export function countCrossings(rows: { order: number; downs: { order: number }[] }[][]): number {
  let total = 0;
  for (const row of rows) {
    const edges = row.flatMap((item) => item.downs.map((down) => [item.order, down.order]));
    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 1; j < edges.length; j++) {
        if ((edges[i][0] - edges[j][0]) * (edges[i][1] - edges[j][1]) < 0) total++;
      }
    }
  }
  return total;
}

const mean = (items: Item[], read: (item: Item) => number) => items.reduce((sum, item) => sum + read(item), 0) / items.length;

/** 相邻两个点换一下，连线的交叉能不能变少：重心排序管大方向，这一步管细节 */
function transpose(rows: Item[][]): void {
  // a 在 b 左边时，a 的线和 b 的线有多少对交叉
  const between = (a: Item, b: Item) => {
    let total = 0;
    for (const [xs, ys] of [[a.ups, b.ups], [a.downs, b.downs]]) {
      for (const x of xs) for (const y of ys) if (x.order > y.order) total++;
    }
    return total;
  };
  let improved = true;
  for (let pass = 0; improved && pass < TRANSPOSE_PASSES; pass++) {
    improved = false;
    for (const row of rows) {
      for (let i = 0; i + 1 < row.length; i++) {
        const [a, b] = [row[i], row[i + 1]];
        if (between(a, b) <= between(b, a)) continue;
        [row[i], row[i + 1]] = [b, a];
        [a.order, b.order] = [i + 1, i];
        improved = true;
      }
    }
  }
}

/** 重心排序：每个点排到它邻居的平均位置上，上下来回扫几遍，留下交叉最少的那次 */
function sortRows(rows: Item[][]): void {
  const renumber = (row: Item[]) => row.forEach((item, i) => (item.order = i));
  rows.forEach(renumber);
  let best = rows.map((row) => [...row]);
  let bestCrossings = countCrossings(rows);
  for (let sweep = 0; sweep < SORT_SWEEPS && bestCrossings > 0; sweep++) {
    const down = sweep % 2 === 0;
    const order = rows.map((_, i) => i);
    for (const r of down ? order.slice(1) : order.slice(0, -1).reverse()) {
      const weight = new Map(rows[r].map((item) => {
        const neighbors = down ? item.ups : item.downs;
        return [item, neighbors.length ? mean(neighbors, (n) => n.order) : item.order] as const;
      }));
      rows[r].sort((a, b) => weight.get(a)! - weight.get(b)!);
      renumber(rows[r]);
    }
    transpose(rows);
    const crossings = countCrossings(rows);
    if (crossings < bestCrossings) {
      bestCrossings = crossings;
      best = rows.map((row) => [...row]);
    }
  }
  best.forEach((row, r) => {
    rows[r] = row;
    renumber(row);
  });
}

function spacing(a: Item, b: Item): number {
  if (a.id !== null && b.id !== null) return BOX_GAP;
  return a.id === null && b.id === null ? DUMMY_GAP : DUMMY_BOX_GAP;
}

/**
 * 按想要的位置摆一行，不能重叠、不能换顺序。从左往右推一遍、从右往左推一遍，取平均：
 * 两种摆法都不重叠，平均以后也不重叠，而且不偏向任何一边。
 */
function placeRow(row: Item[], desired: number[]): void {
  const gap = (a: Item, b: Item) => (a.width + b.width) / 2 + spacing(a, b);
  const fromLeft: number[] = [];
  const fromRight: number[] = [];
  row.forEach((item, i) => (fromLeft[i] = i === 0 ? desired[0] : Math.max(desired[i], fromLeft[i - 1] + gap(row[i - 1], item))));
  for (let i = row.length - 1; i >= 0; i--) {
    fromRight[i] = i === row.length - 1 ? desired[i] : Math.min(desired[i], fromRight[i + 1] - gap(row[i], row[i + 1]));
  }
  row.forEach((item, i) => (item.x = (fromLeft[i] + fromRight[i]) / 2));
}

function placeRows(rows: Item[][]): void {
  for (const row of rows) {
    row.forEach((item, i) => (item.x = i === 0 ? 0 : row[i - 1].x + (row[i - 1].width + item.width) / 2 + spacing(row[i - 1], item)));
    const middle = row.length ? (row[0].x + row[row.length - 1].x) / 2 : 0;
    for (const item of row) item.x -= middle;
  }
  for (let sweep = 0; sweep < PLACE_SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    const order = rows.map((_, i) => i);
    for (const r of down ? order.slice(1) : order.slice(0, -1).reverse()) {
      placeRow(rows[r], rows[r].map((item) => {
        const neighbors = down ? item.ups : item.downs;
        return neighbors.length ? mean(neighbors, (n) => n.x) : item.x;
      }));
    }
  }
}

/** 一个盒子底边（或顶边）上要接好几根线时错开，顺序和线的另一头一致，免得在盒子旁边就交叉 */
function ports(item: Item, others: Item[]): Map<Item, number> {
  const sorted = [...others].sort((a, b) => a.x - b.x);
  const span = Math.max(item.width - 12, 0);
  return new Map(sorted.map((other, i) => [other, item.x + ((i + 1) / (sorted.length + 1) - 0.5) * span]));
}

function curve(x0: number, y0: number, x1: number, y1: number): string {
  const middle = (y0 + y1) / 2;
  return `C ${x0} ${middle}, ${x1} ${middle}, ${x1} ${y1}`;
}

export function layoutGraph(graph: Graph, widthOf: (node: GraphNode) => number): GraphLayout {
  const boxes = graph.nodes.filter((node) => node.layer >= 0);
  const labels = graph.nodes.filter((node) => node.layer < 0);
  const topLayer = Math.max(0, ...boxes.map((node) => node.layer));
  const rows: Item[][] = Array.from({ length: topLayer + 1 }, () => []);
  const items = new Map<string, Item>();
  const add = (id: string | null, width: number, row: number): Item => {
    const item: Item = { id, width, row, x: 0, order: rows[row].length, ups: [], downs: [] };
    rows[row].push(item);
    return item;
  };
  for (const node of boxes) items.set(node.id, add(node.id, widthOf(node), topLayer - node.layer));

  // 跨层的线：中间每层一个占位点
  const chains: { from: string; to: string; items: Item[] }[] = [];
  for (const node of boxes) {
    for (const dep of node.deps) {
      const from = items.get(node.id)!;
      const to = items.get(dep)!;
      const chain = [from];
      for (let r = from.row + 1; r < to.row; r++) chain.push(add(null, 0, r));
      chain.push(to);
      for (let i = 0; i + 1 < chain.length; i++) {
        chain[i].downs.push(chain[i + 1]);
        chain[i + 1].ups.push(chain[i]);
      }
      chains.push({ from: node.id, to: dep, items: chain });
    }
  }

  sortRows(rows);
  placeRows(rows);

  const left = Math.min(0, ...rows.flat().map((item) => item.x - item.width / 2));
  const right = Math.max(0, ...rows.flat().map((item) => item.x + item.width / 2));
  const offset = MARGIN - left;
  for (const item of rows.flat()) item.x += offset;
  const rowTop = (r: number) => MARGIN + r * (BOX_HEIGHT + LAYER_GAP);
  let contentWidth = right - left;

  const placed = new Map<string, PlacedNode>();
  for (const node of boxes) {
    const item = items.get(node.id)!;
    placed.set(node.id, { id: node.id, x: item.x - item.width / 2, y: rowTop(item.row), width: item.width, height: BOX_HEIGHT });
  }

  const downPorts = new Map<Item, Map<Item, number>>();
  const upPorts = new Map<Item, Map<Item, number>>();
  for (const item of rows.flat()) {
    if (item.id === null) continue;
    downPorts.set(item, ports(item, item.downs));
    upPorts.set(item, ports(item, item.ups));
  }
  const edges: PlacedEdge[] = chains.map((chain) => {
    const first = chain.items[0];
    const last = chain.items[chain.items.length - 1];
    let x = downPorts.get(first)!.get(chain.items[1])!;
    let y = rowTop(first.row) + BOX_HEIGHT;
    let path = `M ${x} ${y}`;
    for (const dummy of chain.items.slice(1, -1)) {
      path += ` ${curve(x, y, dummy.x, rowTop(dummy.row))} L ${dummy.x} ${rowTop(dummy.row) + BOX_HEIGHT}`;
      x = dummy.x;
      y = rowTop(dummy.row) + BOX_HEIGHT;
    }
    path += ` ${curve(x, y, upPorts.get(last)!.get(chain.items[chain.items.length - 2])!, rowTop(last.row))}`;
    return { from: chain.from, to: chain.to, path };
  });

  // 灰标签：最底下，放不下就折行
  const rowLimit = Math.max(contentWidth, MIN_LABEL_ROW);
  const labelRows: { node: GraphNode; width: number }[][] = [[]];
  let used = 0;
  for (const node of labels) {
    const width = widthOf(node);
    const current = labelRows[labelRows.length - 1];
    if (current.length && used + LABEL_GAP + width > rowLimit) {
      labelRows.push([{ node, width }]);
      used = width;
    } else {
      current.push({ node, width });
      used += (current.length > 1 ? LABEL_GAP : 0) + width;
    }
  }
  contentWidth = Math.max(contentWidth, ...labelRows.map((row) => row.reduce((sum, l) => sum + l.width + LABEL_GAP, -LABEL_GAP)));
  let y = rowTop(topLayer) + BOX_HEIGHT + LABEL_TOP_GAP;
  for (const row of labelRows) {
    let x = MARGIN + (contentWidth - row.reduce((sum, l) => sum + l.width + LABEL_GAP, -LABEL_GAP)) / 2;
    for (const { node, width } of row) {
      placed.set(node.id, { id: node.id, x, y, width, height: LABEL_HEIGHT });
      x += width + LABEL_GAP;
    }
    y += LABEL_HEIGHT + LABEL_GAP;
  }

  return { nodes: placed, edges, width: contentWidth + 2 * MARGIN, height: y - LABEL_GAP + MARGIN };
}

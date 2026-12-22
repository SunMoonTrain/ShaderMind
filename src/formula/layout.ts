import type { Graph, GraphNode } from "./model";

/**
 * 依赖图的布局：从左到右，一层一列，layer 为 0 的在最左边，输出在最右边。
 * 分层已经在建图时算好了（node.layer），这里只决定每列里的上下顺序和坐标。
 * 跨层的连线在中间每一列放一个看不见的占位点，排序时一起算，这样线才不会从别的盒子上穿过去。
 */

/** 只有名字的盒子的高度 */
export const BOX_HEIGHT = 26;
export const LABEL_HEIGHT = 18;
/** 列和列之间留给连线拐弯的地方 */
const COLUMN_GAP = 40;
const BOX_GAP = 12;
/** 占位点之间、占位点和盒子之间的距离：线可以挨得比盒子近，否则跨层的线多了图会很高 */
const DUMMY_GAP = 6;
const DUMMY_BOX_GAP = 9;
const LABEL_GAP = 5;
const LABEL_TOP_GAP = 16;
const MARGIN = 10;
const MIN_LABEL_ROW = 240;
const SORT_SWEEPS = 8;
const TRANSPOSE_PASSES = 8;
const PLACE_SWEEPS = 8;

export interface Size {
  width: number;
  height: number;
}

export interface PlacedNode extends Size {
  id: string;
  /** 左上角 */
  x: number;
  y: number;
}

export interface PlacedEdge {
  /** 使用者（线的右端） */
  from: string;
  /** 依赖（线的左端） */
  to: string;
  /** SVG 路径：从依赖的右边画到使用者的左边 */
  path: string;
}

export interface GraphLayout extends Size {
  nodes: Map<string, PlacedNode>;
  edges: PlacedEdge[];
}

interface Item extends Size {
  /** 占位点是 null */
  id: string | null;
  column: number;
  /** 中心的纵坐标 */
  y: number;
  /** 在这一列里从上往下排第几个 */
  order: number;
  /** 左边一列里连着的（依赖）、右边一列里连着的（使用者） */
  lefts: Item[];
  rights: Item[];
}

/** 相邻两列之间的连线有多少对交叉 */
export function countCrossings(columns: { order: number; rights: { order: number }[] }[][]): number {
  let total = 0;
  for (const column of columns) {
    const edges = column.flatMap((item) => item.rights.map((right) => [item.order, right.order]));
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
function transpose(columns: Item[][]): void {
  // a 在 b 上面时，a 的线和 b 的线有多少对交叉
  const between = (a: Item, b: Item) => {
    let total = 0;
    for (const [xs, ys] of [[a.lefts, b.lefts], [a.rights, b.rights]]) {
      for (const x of xs) for (const y of ys) if (x.order > y.order) total++;
    }
    return total;
  };
  let improved = true;
  for (let pass = 0; improved && pass < TRANSPOSE_PASSES; pass++) {
    improved = false;
    for (const column of columns) {
      for (let i = 0; i + 1 < column.length; i++) {
        const [a, b] = [column[i], column[i + 1]];
        if (between(a, b) <= between(b, a)) continue;
        [column[i], column[i + 1]] = [b, a];
        [a.order, b.order] = [i + 1, i];
        improved = true;
      }
    }
  }
}

/** 从输出往左扫（toLeft）时看右边的邻居，往右扫时看左边的；返回这一遍要处理的列号 */
function sweepOrder(count: number, toLeft: boolean): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  return toLeft ? order.slice(0, -1).reverse() : order.slice(1);
}

/** 重心排序：每个点排到它邻居的平均位置上，左右来回扫几遍，留下交叉最少的那次 */
function sortColumns(columns: Item[][]): void {
  const renumber = (column: Item[]) => column.forEach((item, i) => (item.order = i));
  columns.forEach(renumber);
  let best = columns.map((column) => [...column]);
  let bestCrossings = countCrossings(columns);
  for (let sweep = 0; sweep < SORT_SWEEPS && bestCrossings > 0; sweep++) {
    const toLeft = sweep % 2 === 0;
    for (const c of sweepOrder(columns.length, toLeft)) {
      const weight = new Map(columns[c].map((item) => {
        const neighbors = toLeft ? item.rights : item.lefts;
        return [item, neighbors.length ? mean(neighbors, (n) => n.order) : item.order] as const;
      }));
      columns[c].sort((a, b) => weight.get(a)! - weight.get(b)!);
      renumber(columns[c]);
    }
    transpose(columns);
    const crossings = countCrossings(columns);
    if (crossings < bestCrossings) {
      bestCrossings = crossings;
      best = columns.map((column) => [...column]);
    }
  }
  best.forEach((column, c) => {
    columns[c] = column;
    renumber(column);
  });
}

function spacing(a: Item, b: Item): number {
  if (a.id !== null && b.id !== null) return BOX_GAP;
  return a.id === null && b.id === null ? DUMMY_GAP : DUMMY_BOX_GAP;
}

/** 上下相邻的两个，中心至少隔多远 */
const pitch = (a: Item, b: Item) => (a.height + b.height) / 2 + spacing(a, b);

/**
 * 按想要的位置摆一列，不能重叠、不能换顺序。从上往下推一遍、从下往上推一遍，取平均：
 * 两种摆法都不重叠，平均以后也不重叠，而且不偏向任何一边。
 */
function placeColumn(column: Item[], desired: number[]): void {
  const fromTop: number[] = [];
  const fromBottom: number[] = [];
  column.forEach((item, i) => (fromTop[i] = i === 0 ? desired[0] : Math.max(desired[i], fromTop[i - 1] + pitch(column[i - 1], item))));
  for (let i = column.length - 1; i >= 0; i--) {
    fromBottom[i] = i === column.length - 1 ? desired[i] : Math.min(desired[i], fromBottom[i + 1] - pitch(column[i], column[i + 1]));
  }
  column.forEach((item, i) => (item.y = (fromTop[i] + fromBottom[i]) / 2));
}

function placeColumns(columns: Item[][]): void {
  for (const column of columns) {
    column.forEach((item, i) => (item.y = i === 0 ? 0 : column[i - 1].y + pitch(column[i - 1], item)));
    const middle = column.length ? (column[0].y + column[column.length - 1].y) / 2 : 0;
    for (const item of column) item.y -= middle;
  }
  for (let sweep = 0; sweep < PLACE_SWEEPS; sweep++) {
    const toLeft = sweep % 2 === 0;
    for (const c of sweepOrder(columns.length, toLeft)) {
      placeColumn(columns[c], columns[c].map((item) => {
        const neighbors = toLeft ? item.rights : item.lefts;
        return neighbors.length ? mean(neighbors, (n) => n.y) : item.y;
      }));
    }
  }
}

/** 一个盒子的一条边上要接好几根线时错开，顺序和线的另一头一致，免得在盒子旁边就交叉 */
function ports(item: Item, others: Item[]): Map<Item, number> {
  const sorted = [...others].sort((a, b) => a.y - b.y);
  const span = Math.max(item.height - 12, 0);
  return new Map(sorted.map((other, i) => [other, item.y + ((i + 1) / (sorted.length + 1) - 0.5) * span]));
}

function curve(x0: number, y0: number, x1: number, y1: number): string {
  const middle = (x0 + x1) / 2;
  return `C ${middle} ${y0}, ${middle} ${y1}, ${x1} ${y1}`;
}

/** sizeOf：盒子和灰标签各多大（灰标签的高度不看，固定 LABEL_HEIGHT） */
export function layoutGraph(graph: Graph, sizeOf: (node: GraphNode) => Size): GraphLayout {
  const boxes = graph.nodes.filter((node) => node.layer >= 0);
  const labels = graph.nodes.filter((node) => node.layer < 0);
  const topLayer = Math.max(0, ...boxes.map((node) => node.layer));
  const columns: Item[][] = Array.from({ length: topLayer + 1 }, () => []);
  const items = new Map<string, Item>();
  const add = (id: string | null, size: Size, column: number): Item => {
    const item: Item = { id, ...size, column, y: 0, order: columns[column].length, lefts: [], rights: [] };
    columns[column].push(item);
    return item;
  };
  for (const node of boxes) items.set(node.id, add(node.id, sizeOf(node), node.layer));

  // 跨层的线：中间每列一个占位点。items 从依赖（左）排到使用者（右）
  const chains: { from: string; to: string; items: Item[] }[] = [];
  for (const node of boxes) {
    for (const dep of node.deps) {
      const user = items.get(node.id)!;
      const chain = [items.get(dep)!];
      for (let c = chain[0].column + 1; c < user.column; c++) chain.push(add(null, { width: 0, height: 0 }, c));
      chain.push(user);
      for (let i = 0; i + 1 < chain.length; i++) {
        chain[i].rights.push(chain[i + 1]);
        chain[i + 1].lefts.push(chain[i]);
      }
      chains.push({ from: node.id, to: dep, items: chain });
    }
  }

  sortColumns(columns);
  placeColumns(columns);

  const all = columns.flat();
  const top = Math.min(0, ...all.map((item) => item.y - item.height / 2));
  for (const item of all) item.y += MARGIN - top;
  const bottom = Math.max(MARGIN, ...all.map((item) => item.y + item.height / 2));

  // 每列的宽度是里面最宽的盒子，窄的在列里居中
  const columnLeft: number[] = [];
  const columnRight: number[] = [];
  columns.forEach((column, c) => {
    columnLeft[c] = c === 0 ? MARGIN : columnRight[c - 1] + COLUMN_GAP;
    columnRight[c] = columnLeft[c] + Math.max(0, ...column.map((item) => item.width));
  });
  const centerX = (item: Item) => (columnLeft[item.column] + columnRight[item.column]) / 2;
  let contentWidth = columnRight[topLayer] - MARGIN;

  const placed = new Map<string, PlacedNode>();
  for (const item of all) {
    if (item.id === null) continue;
    placed.set(item.id, { id: item.id, x: centerX(item) - item.width / 2, y: item.y - item.height / 2, width: item.width, height: item.height });
  }

  const leftPorts = new Map<Item, Map<Item, number>>();
  const rightPorts = new Map<Item, Map<Item, number>>();
  for (const item of all) {
    if (item.id === null) continue;
    leftPorts.set(item, ports(item, item.lefts));
    rightPorts.set(item, ports(item, item.rights));
  }
  // 只在列和列之间的空地上拐弯，在列里走水平的直线：窄盒子的线不会斜着擦过同一列的宽盒子
  const edges: PlacedEdge[] = chains.map((chain) => {
    const first = chain.items[0];
    const last = chain.items[chain.items.length - 1];
    let x = columnRight[first.column];
    let y = rightPorts.get(first)!.get(chain.items[1])!;
    let path = `M ${centerX(first) + first.width / 2} ${y} L ${x} ${y}`;
    for (const dummy of chain.items.slice(1, -1)) {
      path += ` ${curve(x, y, columnLeft[dummy.column], dummy.y)} L ${columnRight[dummy.column]} ${dummy.y}`;
      x = columnRight[dummy.column];
      y = dummy.y;
    }
    const end = leftPorts.get(last)!.get(chain.items[chain.items.length - 2])!;
    path += ` ${curve(x, y, columnLeft[last.column], end)} L ${centerX(last) - last.width / 2} ${end}`;
    return { from: chain.from, to: chain.to, path };
  });

  // 灰标签：图的下方，放不下就折行
  const rowLimit = Math.max(contentWidth, MIN_LABEL_ROW);
  const labelRows: { node: GraphNode; width: number }[][] = [[]];
  let used = 0;
  for (const node of labels) {
    const { width } = sizeOf(node);
    const current = labelRows[labelRows.length - 1];
    if (current.length && used + LABEL_GAP + width > rowLimit) {
      labelRows.push([{ node, width }]);
      used = width;
    } else {
      current.push({ node, width });
      used += (current.length > 1 ? LABEL_GAP : 0) + width;
    }
  }
  const rowWidth = (row: { width: number }[]) => row.reduce((sum, l) => sum + l.width + LABEL_GAP, -LABEL_GAP);
  contentWidth = Math.max(contentWidth, ...labelRows.map(rowWidth));
  let y = bottom + LABEL_TOP_GAP;
  for (const row of labelRows) {
    let x = MARGIN + (contentWidth - rowWidth(row)) / 2;
    for (const { node, width } of row) {
      placed.set(node.id, { id: node.id, x, y, width, height: LABEL_HEIGHT });
      x += width + LABEL_GAP;
    }
    y += LABEL_HEIGHT + LABEL_GAP;
  }

  const height = labels.length ? y - LABEL_GAP + MARGIN : bottom + MARGIN;
  return { nodes: placed, edges, width: contentWidth + 2 * MARGIN, height };
}

import type { Graph, GraphNode } from "./model";

/**
 * 依赖图的布局：从左到右，一层一列，layer 为 0 的在最左边，输出在最右边。
 * 分层已经在建图时算好了（node.layer），这里只决定每列里的上下顺序和坐标。
 * 跨层的连线在中间每一列放一个看不见的占位点，排序时一起算，这样线才不会从别的盒子上穿过去。
 * 同一个来源的线共用占位点，合成一根干线，走到要拐去使用者的地方再分叉。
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
/** 前几遍只看一边的邻居，把盒子拉到大致的位置；后几遍两边一起看，收细节 */
const PLACE_SWEEPS = 24;
const ONE_SIDED_SWEEPS = 16;
/** 图最多比最高的那一列高出多少 */
const HEIGHT_SLACK = 1.05;
/** 摆位置时占位点的分量：干线拉直比盒子对齐更要紧 */
const DUMMY_WEIGHT = 2;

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
  /** 每条依赖单独一条完整的路径：高亮用 */
  edges: PlacedEdge[];
  /** 每个来源一条路径，画它全部的线，重合的部分只画一次：平时画这个 */
  trunks: { from: string; path: string }[];
  /** 相邻两列之间一共有多少对线交叉 */
  crossings: number;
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
 * 把一列摆进 0 到 height 之间，不重叠、不换顺序，离想要的位置总偏差（按 weight 加权的平方和）最小。
 * 第 i 个的中心写成 shift + offset[i]，offset 是紧挨着摆时的位置，「不重叠」就变成 shift 不能变小：
 * 这是保序回归，从上往下把顺序反了的相邻几个并成一块、取平均就是最优解；再夹到上下界里仍然是最优的
 */
function placeColumn(column: Item[], desired: number[], height: number): void {
  if (!column.length) return;
  const offset = [column[0].height / 2];
  for (let i = 1; i < column.length; i++) offset[i] = offset[i - 1] + pitch(column[i - 1], column[i]);
  const last = column.length - 1;
  const most = Math.max(0, height - offset[last] - column[last].height / 2);

  const blocks: { shift: number; weight: number; count: number }[] = [];
  column.forEach((item, i) => {
    let block = { shift: desired[i] - offset[i], weight: item.id === null ? DUMMY_WEIGHT : 1, count: 1 };
    while (blocks.length && blocks[blocks.length - 1].shift >= block.shift) {
      const above = blocks.pop()!;
      const weight = above.weight + block.weight;
      block = { shift: (above.shift * above.weight + block.shift * block.weight) / weight, weight, count: above.count + block.count };
    }
    blocks.push(block);
  });
  let i = 0;
  for (const { shift, count } of blocks) {
    const y = Math.min(most, Math.max(0, shift));
    for (const end = i + count; i < end; i++) column[i].y = y + offset[i];
  }
}

/** 图的高度由最高的那一列定，每一列都摆在这个范围里，盒子尽量靠近它连着的盒子 */
function placeColumns(columns: Item[][]): void {
  const packed = (column: Item[]) => column.reduce((sum, item, i) => sum + item.height + (i ? spacing(column[i - 1], item) : 0), 0);
  const height = Math.max(...columns.map(packed)) * HEIGHT_SLACK;
  for (const column of columns) placeColumn(column, column.map(() => height / 2), height);
  for (let sweep = 0; sweep < PLACE_SWEEPS; sweep++) {
    const toLeft = sweep % 2 === 0;
    for (const c of sweepOrder(columns.length, toLeft)) {
      const desired = columns[c].map((item) => {
        const neighbors = sweep >= ONE_SIDED_SWEEPS ? [...item.lefts, ...item.rights] : toLeft ? item.rights : item.lefts;
        return neighbors.length ? mean(neighbors, (n) => n.y) : item.y;
      });
      placeColumn(columns[c], desired, height);
    }
  }
}

/** 一个盒子的左边要接好几根线时错开，顺序和线的另一头一致，免得在盒子旁边就交叉 */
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
  const isFunction = (node: GraphNode) => node.kind === "function";
  const grays = graph.nodes.filter((node) => node.layer < 0);
  const labels = [...grays.filter((node) => !isFunction(node)), ...grays.filter(isFunction)];
  const topLayer = Math.max(0, ...boxes.map((node) => node.layer));
  const columns: Item[][] = Array.from({ length: topLayer + 1 }, () => []);
  const items = new Map<string, Item>();
  const add = (id: string | null, size: Size, column: number): Item => {
    const item: Item = { id, ...size, column, y: 0, order: columns[column].length, lefts: [], rights: [] };
    columns[column].push(item);
    return item;
  };
  for (const node of boxes) items.set(node.id, add(node.id, sizeOf(node), node.layer));

  // 跨层的线：中间每列一个占位点，同一个来源的共用。items 从依赖（左）排到使用者（右）
  const chains: { from: string; to: string; items: Item[] }[] = [];
  const dummies = new Map<string, Item[]>();
  for (const node of boxes) {
    for (const dep of node.deps) {
      const source = items.get(dep)!;
      const user = items.get(node.id)!;
      const passed = dummies.get(dep) ?? [];
      dummies.set(dep, passed);
      const chain = [source];
      for (let c = source.column + 1; c < user.column; c++) chain.push((passed[c] ??= add(null, { width: 0, height: 0 }, c)));
      chain.push(user);
      for (let i = 0; i + 1 < chain.length; i++) {
        if (chain[i].rights.includes(chain[i + 1])) continue;
        chain[i].rights.push(chain[i + 1]);
        chain[i + 1].lefts.push(chain[i]);
      }
      chains.push({ from: node.id, to: dep, items: chain });
    }
  }

  sortColumns(columns);
  placeColumns(columns);

  const all = columns.flat();
  const top = Math.min(...all.map((item) => item.y - item.height / 2));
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
  for (const item of all) if (item.id !== null) leftPorts.set(item, ports(item, item.lefts));
  // 从一个盒子或占位点到右边一列的一个盒子或占位点。只在列和列之间的空地上拐弯，在列里走水平的直线：
  // 窄盒子的线不会斜着擦过同一列的宽盒子。一个来源的线都从盒子右边的正中间出去
  const start = (from: Item) => `M ${from.id === null ? columnRight[from.column] : centerX(from) + from.width / 2} ${from.y} L ${columnRight[from.column]} ${from.y}`;
  const step = (from: Item, to: Item) => {
    const y = to.id === null ? to.y : leftPorts.get(to)!.get(from)!;
    const end = to.id === null ? columnRight[to.column] : centerX(to) - to.width / 2;
    return `${curve(columnRight[from.column], from.y, columnLeft[to.column], y)} L ${end} ${y}`;
  };
  const edges: PlacedEdge[] = chains.map((chain) => ({
    from: chain.from,
    to: chain.to,
    path: [start(chain.items[0]), ...chain.items.slice(1).map((item, i) => step(chain.items[i], item))].join(" "),
  }));
  const trunks: GraphLayout["trunks"] = [];
  for (const [from, passed] of dummies) {
    const parts = [items.get(from)!, ...passed.filter((item) => item !== undefined)].flatMap((item) => item.rights.map((right) => `${start(item)} ${step(item, right)}`));
    trunks.push({ from, path: parts.join(" ") });
  }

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
  return { nodes: placed, edges, trunks, crossings: countCrossings(columns), width: contentWidth + 2 * MARGIN, height };
}

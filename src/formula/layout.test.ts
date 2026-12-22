import { describe, expect, it } from "vitest";
import liquidGlass from "./liquid-glass.fixture.glsl?raw";
import { buildFormula } from "./graph";
import { BOX_HEIGHT, countCrossings, layoutGraph, type GraphLayout } from "./layout";
import type { Graph, GraphNode } from "./model";

const node = (id: string, layer: number, deps: string[] = [], inputs: string[] = []): GraphNode => ({
  id,
  kind: layer < 0 ? "builtin" : "variable",
  label: id,
  type: null,
  notes: [],
  tex: [],
  texNotes: [],
  texProbes: [],
  where: [],
  whereNotes: [],
  whereProbes: [],
  probe: null,
  flowProbes: [],
  flowTypes: [],
  rows: [],
  deps,
  inputs,
  helpers: [],
  users: [],
  flows: [],
  layer,
});

/** 数组这些画不出来的只有名字，矮一些；其余的带图 */
const size = (n: GraphNode) => ({ width: n.label.length * 8 + 20, height: n.label.startsWith("arr") ? BOX_HEIGHT : 100 });

/** 一条路径上的点：直线取两头，曲线取两头和控制点之间的几个点 */
function points(path: string): [number, number][] {
  const out: [number, number][] = [];
  let [x, y] = [0, 0];
  for (const [, command, rest] of path.matchAll(/([MLC])([^MLC]*)/g)) {
    const n = rest.match(/-?[\d.]+/g)!.map(Number);
    const [u, v] = n.slice(-2);
    for (let i = 1; command !== "M" && i <= 10; i++) {
      const t = i / 10;
      const mix = (a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
      out.push(command === "C" ? [mix(x, n[0], n[2], u), mix(y, n[1], n[3], v)] : [x + (u - x) * t, y + (v - y) * t]);
    }
    [x, y] = [u, v];
  }
  return out;
}

/** 线不从别的盒子上穿过 */
function expectClear(layout: GraphLayout): void {
  for (const edge of layout.edges) {
    expect(edge.from).not.toBe(edge.to);
    for (const box of layout.nodes.values()) {
      if (box.id === edge.from || box.id === edge.to) continue;
      const inside = points(edge.path).some(([x, y]) => x > box.x + 0.01 && x < box.x + box.width - 0.01 && y > box.y + 0.01 && y < box.y + box.height - 0.01);
      expect(inside, `${edge.to} → ${edge.from} 穿过 ${box.id}`).toBe(false);
    }
  }
}

function expectNoOverlap(layout: GraphLayout): void {
  const placed = [...layout.nodes.values()];
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${a.id} 和 ${b.id} 重叠`).toBe(true);
    }
  }
}

describe("布局", () => {
  it("高的层在右边，同一层在一列，叶子在最左边，灰标签在图的下方", () => {
    const graph: Graph = { top: "a", nodes: [node("a", 2, ["b", "c"]), node("b", 1, ["d"]), node("c", 1, ["d"]), node("d", 0), node("x", -1)] };
    const { nodes } = layoutGraph(graph, size);
    const right = (id: string) => nodes.get(id)!.x + nodes.get(id)!.width;
    expect(right("d")).toBeLessThan(nodes.get("b")!.x);
    expect(nodes.get("b")!.x).toBe(nodes.get("c")!.x);
    expect(right("c")).toBeLessThan(nodes.get("a")!.x);
    for (const id of ["a", "b", "c", "d"]) expect(nodes.get(id)!.y + nodes.get(id)!.height).toBeLessThan(nodes.get("x")!.y);
  });

  it("连线从依赖的右边到使用者的左边", () => {
    const graph: Graph = { top: "a", nodes: [node("a", 1, ["b"]), node("b", 0)] };
    const { nodes, edges } = layoutGraph(graph, size);
    expect(edges).toHaveLength(1);
    const numbers = edges[0].path.match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(numbers[0]).toBe(nodes.get("b")!.x + nodes.get("b")!.width);
    expect(numbers[numbers.length - 2]).toBe(nodes.get("a")!.x);
  });

  it("重心排序：明显能理顺的交叉会被理顺", () => {
    // 输入顺序故意是反的：a1 连 b2，a2 连 b1
    const graph: Graph = {
      top: "t",
      nodes: [node("t", 2, ["a1", "a2"]), node("a1", 1, ["b2"]), node("a2", 1, ["b1"]), node("b1", 0), node("b2", 0)],
    };
    const { nodes } = layoutGraph(graph, size);
    const top = (id: string) => nodes.get(id)!.y;
    expect(Math.sign(top("a1") - top("a2"))).toBe(Math.sign(top("b2") - top("b1")));
  });

  it("交叉计数", () => {
    const b = [{ order: 0, rights: [] }, { order: 1, rights: [] }];
    const crossed = [[{ order: 0, rights: [b[1]] }, { order: 1, rights: [b[0]] }], b];
    expect(countCrossings(crossed)).toBe(1);
    const straight = [[{ order: 0, rights: [b[0]] }, { order: 1, rights: [b[1]] }], b];
    expect(countCrossings(straight)).toBe(0);
  });

  it("跨层的线给中间每一层留位置，不从盒子上穿过", () => {
    const graph: Graph = {
      top: "a",
      nodes: [node("a", 2, ["b", "c", "d"]), node("b", 1, ["e"]), node("c", 1, ["e"]), node("d", 0), node("e", 0)],
    };
    const { nodes, edges } = layoutGraph(graph, size);
    const edge = edges.find((e) => e.to === "d" && e.from === "a")!;
    // 经过 b、c 那一列时是水平的一段：L x y（第一个 L 是从 d 走到列边上），y 不能落在盒子里
    const y = Number([...edge.path.matchAll(/L (-?[\d.]+) (-?[\d.]+)/g)][1][2]);
    for (const id of ["b", "c"]) {
      const box = nodes.get(id)!;
      expect(y < box.y || y > box.y + box.height, `线穿过了 ${id}`).toBe(true);
    }
  });

  it("同一个来源的线合成一根干线：重合的部分只画一次，中间只占一个位置", () => {
    const graph: Graph = {
      top: "t",
      nodes: [node("t", 4, ["c", "s"]), node("c", 3, ["b", "s"]), node("b", 2, ["a", "s"]), node("a", 1, ["r"]), node("r", 0), node("s", 0)],
    };
    const layout = layoutGraph(graph, size);
    const trunk = layout.trunks.find((t) => t.from === "s")!;
    // s 走到第 3 列为止：每两列之间一段，中间三列各分出一个使用者，多两个弯
    const bends = trunk.path.match(/C [^L]*/g)!;
    expect(new Set(bends).size).toBe(bends.length);
    expect(bends).toHaveLength(6);
    // 三条完整路径里重复的段比干线多
    const separate = layout.edges.filter((e) => e.to === "s").flatMap((e) => e.path.match(/C [^L]*/g)!);
    expect(new Set(separate)).toEqual(new Set(bends));
    expect(separate.length).toBeGreaterThan(bends.length);
    expectClear(layout);
  });

  it("图的高度由最高的一列定，最多多出 5%，别的列都在这个范围里", () => {
    // 右边一列 6 个，都连着左边同一个：没有上限的话左边的会把图往外推
    const many = Array.from({ length: 6 }, (_, i) => node(`m${i}`, 1, ["s"]));
    const far = Array.from({ length: 5 }, (_, i) => node(`n${i}`, 2, ["m0"]));
    const { nodes } = layoutGraph({ top: "t", nodes: [node("t", 3, [...many, ...far].map((n) => n.id)), ...many, ...far, node("s", 0)] }, size);
    const placed = [...nodes.values()];
    const height = Math.max(...placed.map((n) => n.y + n.height)) - Math.min(...placed.map((n) => n.y));
    // 第 2 列：5 个盒子加 6 根从 m 直接到 t 的线，第 1 列 6 个盒子
    expect(height).toBeLessThanOrEqual((6 * 100 + 5 * 12) * 1.05 + 1e-6);
  });

  it("函数排在灰标签的最后", () => {
    const fn: GraphNode = { ...node("fn", -1), kind: "function" };
    const { nodes } = layoutGraph({ top: "a", nodes: [node("a", 0), fn, node("x", -1), node("y", -1)] }, size);
    expect(nodes.get("fn")!.x).toBeGreaterThan(nodes.get("y")!.x);
    expect(nodes.get("y")!.x).toBeGreaterThan(nodes.get("x")!.x);
  });

  it("灰标签太多时折行，不把图撑宽", () => {
    const labels = Array.from({ length: 40 }, (_, i) => node(`label${i}`, -1));
    const { nodes, width: total } = layoutGraph({ top: "a", nodes: [node("a", 0), ...labels] }, size);
    expect(new Set(labels.map((l) => nodes.get(l.id)!.y)).size).toBeGreaterThan(1);
    expect(total).toBeLessThan(400);
  });

  it("液态玻璃：盒子和灰标签都不重叠", () => {
    const outcome = buildFormula(liquidGlass);
    if (!outcome.ok || !outcome.skeleton?.graph) throw new Error("没有图");
    const layout = layoutGraph(outcome.skeleton.graph, size);
    expectNoOverlap(layout);
    expectClear(layout);
    expect(layout.nodes.size).toBe(outcome.skeleton.graph.nodes.length);
    expect(layout.edges.length).toBe(outcome.skeleton.graph.nodes.reduce((sum, n) => sum + n.deps.length, 0));
  });
});

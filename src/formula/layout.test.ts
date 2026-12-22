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
  users: [],
  flows: [],
  layer,
});

/** 函数盒子只有名字，矮一些；其余的带图 */
const size = (n: GraphNode) => ({ width: n.label.length * 8 + 20, height: n.kind === "function" ? BOX_HEIGHT : 100 });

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
    expect(layout.nodes.size).toBe(outcome.skeleton.graph.nodes.length);
    expect(layout.edges.length).toBe(outcome.skeleton.graph.nodes.reduce((sum, n) => sum + n.deps.length, 0));
  });
});

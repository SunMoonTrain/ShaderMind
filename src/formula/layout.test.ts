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

const width = (n: GraphNode) => n.label.length * 8 + 20;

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
  it("高的层在上面，同一层一样高，叶子在最下面，灰标签在叶子下面", () => {
    const graph: Graph = { top: "a", nodes: [node("a", 2, ["b", "c"]), node("b", 1, ["d"]), node("c", 1, ["d"]), node("d", 0), node("x", -1)] };
    const { nodes } = layoutGraph(graph, width);
    expect(nodes.get("a")!.y).toBeLessThan(nodes.get("b")!.y);
    expect(nodes.get("b")!.y).toBe(nodes.get("c")!.y);
    expect(nodes.get("c")!.y).toBeLessThan(nodes.get("d")!.y);
    expect(nodes.get("d")!.y + BOX_HEIGHT).toBeLessThan(nodes.get("x")!.y);
  });

  it("连线从上面盒子的底边到下面盒子的顶边", () => {
    const graph: Graph = { top: "a", nodes: [node("a", 1, ["b"]), node("b", 0)] };
    const { nodes, edges } = layoutGraph(graph, width);
    expect(edges).toHaveLength(1);
    const numbers = edges[0].path.match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(numbers[1]).toBe(nodes.get("a")!.y + BOX_HEIGHT);
    expect(numbers[numbers.length - 1]).toBe(nodes.get("b")!.y);
  });

  it("重心排序：明显能理顺的交叉会被理顺", () => {
    // 输入顺序故意是反的：a1 连 b2，a2 连 b1
    const graph: Graph = {
      top: "t",
      nodes: [node("t", 2, ["a1", "a2"]), node("a1", 1, ["b2"]), node("a2", 1, ["b1"]), node("b1", 0), node("b2", 0)],
    };
    const { nodes } = layoutGraph(graph, width);
    const left = (id: string) => nodes.get(id)!.x;
    expect(Math.sign(left("a1") - left("a2"))).toBe(Math.sign(left("b2") - left("b1")));
  });

  it("交叉计数", () => {
    const b = [{ order: 0, downs: [] }, { order: 1, downs: [] }];
    const crossed = [[{ order: 0, downs: [b[1]] }, { order: 1, downs: [b[0]] }], b];
    expect(countCrossings(crossed)).toBe(1);
    const straight = [[{ order: 0, downs: [b[0]] }, { order: 1, downs: [b[1]] }], b];
    expect(countCrossings(straight)).toBe(0);
  });

  it("跨层的线给中间每一层留位置，不从盒子上穿过", () => {
    const graph: Graph = {
      top: "a",
      nodes: [node("a", 2, ["b", "c", "d"]), node("b", 1, ["e"]), node("c", 1, ["e"]), node("d", 0), node("e", 0)],
    };
    const { nodes, edges } = layoutGraph(graph, width);
    const edge = edges.find((e) => e.to === "d" && e.from === "a")!;
    // 经过 b、c 那一层时是竖直的一段：L x y，x 不能落在盒子里
    const through = /L (-?[\d.]+) /.exec(edge.path)!;
    const x = Number(through[1]);
    for (const id of ["b", "c"]) {
      const box = nodes.get(id)!;
      expect(x < box.x || x > box.x + box.width, `线穿过了 ${id}`).toBe(true);
    }
  });

  it("灰标签太多时折行，不把图撑宽", () => {
    const labels = Array.from({ length: 40 }, (_, i) => node(`label${i}`, -1));
    const { nodes, width: total } = layoutGraph({ top: "a", nodes: [node("a", 0), ...labels] }, width);
    expect(new Set(labels.map((l) => nodes.get(l.id)!.y)).size).toBeGreaterThan(1);
    expect(total).toBeLessThan(400);
  });

  it("液态玻璃：盒子和灰标签都不重叠", () => {
    const outcome = buildFormula(liquidGlass);
    if (!outcome.ok || !outcome.skeleton?.graph) throw new Error("没有图");
    const layout = layoutGraph(outcome.skeleton.graph, width);
    expectNoOverlap(layout);
    expect(layout.nodes.size).toBe(outcome.skeleton.graph.nodes.length);
    expect(layout.edges.length).toBe(outcome.skeleton.graph.nodes.reduce((sum, n) => sum + n.deps.length, 0));
  });
});

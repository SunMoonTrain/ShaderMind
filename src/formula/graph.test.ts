import { describe, expect, it } from "vitest";
import katex from "katex";
import { FRAGMENT_HEADER } from "../glsl";
import liquidGlass from "./liquid-glass.fixture.glsl?raw";
import { CHAIN_MAX_CHARS, EXPONENT_MAX_CHARS, LONG_SUM_CHARS, MERGE_MAX_OPS, buildFormula } from "./graph";
import { findProbe, nodeProbes, probeKey, type AssignRow, type BlockRow, type Graph, type GraphNode, type ProbeTarget } from "./model";
import { buildProbeSource } from "./probe";

const wrap = (body: string, before = "") => `${before}\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;

function graphOf(source: string): Graph {
  const outcome = buildFormula(source);
  if (!outcome.ok) throw new Error(`解析失败：${outcome.message}`);
  if (!outcome.skeleton?.graph) throw new Error(`没有图：${outcome.skeleton?.graphError}`);
  return outcome.skeleton.graph;
}

const graphBody = (body: string, before = "") => graphOf(wrap(body, before));
const find = (graph: Graph, label: string): GraphNode | undefined => graph.nodes.find((n) => n.label === label);
const get = (graph: Graph, label: string): GraphNode => {
  const node = find(graph, label);
  if (!node) throw new Error(`图上没有 ${label}，只有 ${graph.nodes.map((n) => n.label).join(" ")}`);
  return node;
};
const labelsOf = (graph: Graph, ids: string[]) => ids.map((id) => graph.nodes.find((n) => n.id === id)!.label).sort();
const depsOf = (graph: Graph, label: string) => labelsOf(graph, get(graph, label).deps);
const helpersOf = (graph: Graph, label: string) => labelsOf(graph, get(graph, label).helpers);
const inputsOf = (graph: Graph, label: string) => labelsOf(graph, get(graph, label).inputs);
const usersOf = (graph: Graph, label: string) => labelsOf(graph, get(graph, label).users);
const boxes = (graph: Graph) => graph.nodes.filter((n) => n.layer >= 0).map((n) => n.label).sort();
const grays = (graph: Graph) => graph.nodes.filter((n) => n.layer < 0).map((n) => n.label).sort();
/** 去掉只为了折行加的东西，比较起来容易 */
const plain = (tex: string) => tex.replace(/\\,\\allowbreak /g, " ").replace(/,\\allowbreak /g, ", ").replace(/\{|\}/g, "");
/** 不会被判成输入的式子（依赖 iTime）。vec4 能探针，所以也不会被合并 */
const LONG = "vec4(iTime) * 2.0 * 3.0 * 4.0 * 5.0";
/** wrap 之后代码的行号：第 1 行是 before，第 2 行是函数头，函数体从第 3 行开始 */
const lineOf = (bodyLine: number) => bodyLine + 2;

/** 每条线都从高层连到低层：有环的图做不到这一点 */
function expectLayered(graph: Graph): void {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const node of graph.nodes) {
    if (node.layer < 0) continue;
    for (const dep of node.deps) expect(byId.get(dep)!.layer).toBeLessThan(node.layer);
    // 两个以上依赖的紧跟着最右边的那个依赖；别的紧挨着最早用到它的，像素坐标留在最左边
    const users = node.users.map((id) => byId.get(id)!.layer).filter((layer) => layer >= 0);
    if (node.deps.length > 1) expect(node.layer, node.label).toBe(Math.max(...node.deps.map((dep) => byId.get(dep)!.layer)) + 1);
    else if (node.kind === "builtin" && node.label !== "vUV") expect(node.layer, node.label).toBe(0);
    else if (users.length) expect(node.layer, node.label).toBe(Math.min(...users) - 1);
  }
  expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
  expect(byId.get(graph.top)!.layer).toBe(Math.max(...graph.nodes.map((n) => n.layer)));
}

function expectRenders(graph: Graph): void {
  for (const node of graph.nodes) {
    const rows = node.rows.filter((row): row is AssignRow => row.kind === "assign").map((row) => row.tex);
    for (const tex of [...node.tex, ...node.where, ...rows]) {
      expect(katex.renderToString(tex, { throwOnError: false, output: "html", strict: "ignore" }), tex).not.toContain("katex-error");
    }
  }
}

describe("液态玻璃", () => {
  const graph = graphOf(liquidGlass);
  const LOOP = "循环 · 第 71 行";

  it("顶层是输出盒子，公式是输出表达式，col 是它的子节点", () => {
    const top = graph.nodes.find((n) => n.id === graph.top)!;
    expect(top.kind).toBe("output");
    expect(top.label).toBe("fragColor");
    expect(plain(top.tex[0])).toBe("\\mathrmfragColor = (\\mathrmcol, 1)");
    expect(depsOf(graph, "fragColor")).toEqual(["col"]);
  });

  it("col 的公式能看出 mix 的结构：(1 - 遮罩) 背景 阴影 + 遮罩 玻璃，外面的 pow(clamp) 单独一行", () => {
    const { tex } = get(graph, "col");
    expect(tex.map(plain)).toEqual([
      "\\mathrmcol^\\textcolor#888888(3) = (1 - \\mathrmmask) \\mathrmbg(\\mathrmuv) (1 - 0.3 S(0.18, -0.02, \\mathrmsh)) + \\mathrmmask \\mathrmglass",
      "\\mathrmcol = \\mathrmclamp(\\mathrmcol^\\textcolor#888888(3), 0, 1)^0.95",
    ]);
  });

  it("sh、mask、band 能探针，各有自己的盒子，没有东西并在「其中」里", () => {
    expect(plain(get(graph, "sh").tex[0])).toBe("\\mathrmsh = \\mathrmsdGlass(p + (0, 0.06))");
    expect(plain(get(graph, "mask").tex[0])).toBe("\\mathrmmask = S(\\mathrmpx, -\\mathrmpx, d)");
    expect(plain(get(graph, "band").tex[0])).toContain("\\mathrmband = \\mathrme^");
    expect(depsOf(graph, "col")).toEqual(["glass", "mask", "sh", "uv"]);
    expect(helpersOf(graph, "col")).toEqual(["bg"]);
    for (const node of graph.nodes) expect(node.where, node.label).toEqual([]);
  });

  it("glass 是一串 +=：按项分行，band 留着名字", () => {
    const lines = get(graph, "glass").tex.map(plain);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe("\\mathrmglass = (1 - 0.1) \\mathrmrefr");
    for (const line of lines.slice(1)) expect(line.startsWith("\\quad  + ")).toBe(true);
    expect(lines[3]).toContain("\\mathrmband \\mathrmspec");
  });

  it("折射循环是一个代码块，用到的函数里有 bg；块内的 sp、disp、c 不在图上", () => {
    const loop = get(graph, LOOP);
    expect(loop.kind).toBe("block");
    expect(depsOf(graph, LOOP)).toEqual(["center", "k", "n", "p"]);
    expect(helpersOf(graph, LOOP)).toEqual(["bg"]);
    expect(loop.flows).toEqual(["refr"]);
    for (const local of ["sp", "disp", "c", "refr"]) expect(find(graph, local)).toBeUndefined();
    expect(usersOf(graph, LOOP)).toEqual(["glass"]);
    const rows = loop.rows;
    expect(rows[0]).toMatchObject({ kind: "block", unfolded: true, depth: 0 });
    expect(rows.filter((r) => r.kind === "assign").map((r) => (r as AssignRow).name)).toEqual(["c", "disp", "sp", "refr", "c"]);
  });

  it("sdGlass 和 bg 各只有一个灰标签", () => {
    expect(graph.nodes.filter((n) => n.label === "sdGlass")).toHaveLength(1);
    expect(graph.nodes.filter((n) => n.label === "bg")).toHaveLength(1);
    expect(usersOf(graph, "sdGlass")).toEqual(["d", "n", "sh"]);
    expect(usersOf(graph, "bg")).toEqual(["col", LOOP]);
  });

  it("只有代码块用的 k 不并：块内是逐行源码，代入不进去", () => {
    expect(get(graph, "k").kind).toBe("variable");
    expect(usersOf(graph, "k")).toEqual([LOOP]);
  });

  it("坐标是盒子：fragCoord 在最左边一列，uv 紧跟着；整个画面都一样的 px、scale 还是灰标签", () => {
    expect(get(graph, "center").kind).toBe("variable");
    expect(get(graph, "p").kind).toBe("variable");
    expect(grays(graph)).toEqual(["L", "bg", "e", "iMouse", "iResolution", "iTime", "palette", "px", "scale", "sdGlass"]);
    expect(get(graph, "px").kind).toBe("inputVar");
    expect(get(graph, "iTime").kind).toBe("builtin");
    expect(get(graph, "uv").kind).toBe("coordinate");
    expect(get(graph, "fragCoord")).toMatchObject({ kind: "builtin", layer: 0, deps: [] });
    expect(get(graph, "uv").layer).toBe(1);
    expect(inputsOf(graph, "center")).toEqual(["iMouse", "iResolution", "iTime", "scale"]);
    expect(depsOf(graph, "uv")).toEqual(["fragCoord"]);
    expect(inputsOf(graph, "uv")).toEqual(["iResolution", "scale"]);
    expect(depsOf(graph, "p")).toEqual(["center", "uv"]);
  });

  it("center 的 if 展开成分段函数", () => {
    const tex = get(graph, "center").tex[0];
    expect(tex).toContain("\\begin{cases}");
    expect(tex).toContain("\\text{若 }");
    expect(tex).toContain("\\text{否则}");
  });

  it("n 自己读了两次上一个版本：不代入，写成两行", () => {
    const { tex } = get(graph, "n");
    expect(tex).toHaveLength(2);
    expect(plain(tex[0])).toContain("n^\\textcolor#888888(1) = ");
    expect(plain(tex[1]).startsWith("n = ")).toBe(true);
    expect(plain(tex[1])).toContain("n^\\textcolor#888888(1)");
  });

  it("辅助函数：f(参数) = 返回表达式，局部变量列在其中；不分层，调用的函数另列", () => {
    const sd = get(graph, "sdGlass");
    expect(sd.kind).toBe("function");
    expect(plain(sd.tex[0]).startsWith("\\mathrmsdGlass(p) = ")).toBe(true);
    expect(sd.rows.map((r) => (r as AssignRow).name)).toEqual(["q"]);
    expect(sd.layer).toBe(-1);
    expect(depsOf(graph, "bg")).toEqual([]);
    expect(helpersOf(graph, "bg")).toEqual(["palette"]);
    expect(inputsOf(graph, "bg")).toEqual(["iTime"]);
    const loopRow = get(graph, "bg").rows.find((r): r is BlockRow => r.kind === "block")!;
    expect(loopRow.unfolded).toBe(true);
  });

  it("每条线都从高层连到低层，公式都能渲染", () => {
    expectLayered(graph);
    expectRenders(graph);
  });

});

describe("源码注释", () => {
  const graph = graphOf(liquidGlass);

  it("公式上面显示写代码的人写的说明：整行的、行尾的都算", () => {
    expect(get(graph, "col").texNotes[0]).toEqual(["投影（略向下偏移）"]);
    expect(get(graph, "k").texNotes[0]).toEqual(["越靠近边缘折射越强"]);
    expect(get(graph, "uv").texNotes[0]).toEqual(["居中并按短边归一化，保证不同窗口比例下图形不变形"]);
    expect(get(graph, "fragColor").texNotes).toEqual([[]]);
  });

  it("每一行公式都对得上一组注释；没有注释的是空的", () => {
    for (const node of graph.nodes) {
      expect(node.texNotes).toHaveLength(node.tex.length);
      expect(node.whereNotes).toHaveLength(node.where.length);
    }
  });

  it("按项分行时，注释放在那一项上面：glass += a 的说明对着 a", () => {
    const { texNotes } = get(graph, "glass");
    expect(texNotes).toEqual([["轻微磨砂 + 提亮"], [], [], ["高光：对角光源照亮的边缘 + 内侧柔光"], [], ["顶部整体的柔和反光"]]);
  });

  it("同一段注释在一个盒子里只出现一次：n 的两行", () => {
    expect(get(graph, "n").texNotes).toEqual([["SDF 梯度 = 向外的法线方向"], []]);
  });

  it("换一个盒子还会出现：spec、band 和 glass 都在「高光」这一段", () => {
    for (const label of ["spec", "band"]) expect(get(graph, label).texNotes[0]).toEqual(["高光：对角光源照亮的边缘 + 内侧柔光"]);
  });

  it("代码块：循环上面的注释显示在开头，块内的行不再重复", () => {
    const loop = get(graph, "循环 · 第 71 行");
    expect(loop.notes).toEqual(["折射采样：整体轻微放大 + 边缘强烈弯折，RGB 分别偏移形成色散"]);
    expect(loop.rows.every((row) => !row.notes?.length)).toBe(true);
  });

  it("函数：定义上面的注释显示在开头，函数里的注释显示在那一行上面", () => {
    const bg = get(graph, "bg");
    expect(bg.notes).toEqual(["被玻璃折射的背景：渐变 + 彩色光斑 + 网格线"]);
    const annotated = bg.rows.filter((row) => row.notes?.length);
    expect(annotated).toHaveLength(1);
    expect(annotated[0].notes).toEqual(["几个实心圆点，便于看出折射形变"]);
    expect((annotated[0] as AssignRow).name).toBe("q");
  });

  it("其中：并进来的变量带自己的注释", () => {
    const merged = graphBody(`// 外面\nvec4 a = ${LONG};\n\nint m = iFrame * 2; // 系数\nfragColor = a * float(m);`);
    expect(get(merged, "fragColor").where.map(plain)).toEqual(["m = 2 \\mathrmiFrame"]);
    expect(get(merged, "fragColor").whereNotes).toEqual([["系数"]]);
  });

  it("代入进来的版本：注释都放在这一行上面，代码顺序", () => {
    const chain = graphBody("// 第一步\nvec4 a = vec4(iTime) * 2.0 * 3.0;\n\n// 第二步\na = a * 5.0 * 7.0;\nfragColor = a;");
    expect(get(chain, "a").tex).toHaveLength(1);
    expect(get(chain, "a").texNotes).toEqual([["第一步", "第二步"]]);
  });

  it("if：汇合那一行带 if 上面的注释，也带分支里写的", () => {
    const branch = graphBody(`vec4 a = ${LONG};\n\n// 命中时\nif (iTime > 1.0) {\n  // 换成别的\n  a = ${LONG} * iTime;\n}\nfragColor = a;`);
    expect(get(branch, "a").texNotes.flat()).toEqual(["命中时", "换成别的"]);
  });

  it("函数写的变量：调用那一段的注释", () => {
    const effect = graphBody("// 光线步进\nfloat t = trace(iTime);\nfragColor = vec4(accum * 2.0 * 3.0 * 4.0 * 5.0, t * 2.0, t * 3.0, t * 4.0);", "float accum;\nfloat trace(float x) { accum = x; return x; }");
    expect(get(effect, "accum").texNotes[0]).toEqual(["光线步进"]);
  });

  it("结果能跨线程传", () => {
    expect(structuredClone(graph)).toEqual(graph);
  });
});

describe("数据类型", () => {
  const graph = graphOf(liquidGlass);
  const typeOf = (label: string) => get(graph, label).type;

  it("变量是它的类型，输出是 vec4", () => {
    expect(["col", "glass", "fragColor", "p", "center", "n", "d", "k", "depth", "spec"].map(typeOf)).toEqual(["vec3", "vec3", "vec4", "vec2", "vec2", "vec2", "float", "float", "float", "float"]);
  });

  it("函数是返回值的类型", () => {
    expect(["sdGlass", "bg", "palette"].map(typeOf)).toEqual(["float", "vec3", "vec3"]);
  });

  it("灰标签：输入类变量和内建输入，mainImage 的参数也有", () => {
    expect(["uv", "scale", "px", "e", "L"].map(typeOf)).toEqual(["vec2", "float", "float", "vec2", "vec2"]);
    expect(["iTime", "iResolution", "iMouse", "fragCoord"].map(typeOf)).toEqual(["float", "vec3", "vec4", "vec2"]);
  });

  it("代码块不是一个值，没有类型；流出的变量各自有", () => {
    const loop = get(graph, "循环 · 第 71 行");
    expect(loop.type).toBeNull();
    expect(loop.flowTypes).toEqual(["vec3"]);
  });

  it("重载的返回值不一样时都列出来，一样时只写一个", () => {
    const different = graphBody("fragColor = vec4(f(1.0), f(vec2(1.0)), 0.0);", "float f(float a) { return a; }\nvec2 f(vec2 a) { return a; }");
    expect(get(different, "f").type).toBe("float | vec2");
    const same = graphBody("fragColor = vec4(f(1.0), f(1.0, 2.0), 0.0, 1.0);", "float f(float a) { return a; }\nfloat f(float a, float b) { return a + b; }");
    expect(get(same, "f").type).toBe("float");
  });

  it("#define 起的类型别名、纹理、数组", () => {
    // w 被两个盒子用，不会并进去
    const graph2 = graphBody(`V a = V(iTime) * 2.0 * 3.0 * 4.0 * 5.0;\nfloat w[2] = float[2](iTime, iTime);\nvec4 t = texture(iChannel0, a) * w[0] * w[1] * 2.0 * 3.0;\nvec2 u = a * w[0] * w[1] * 2.0 * 3.0;\nfragColor = t + vec4(u, a);`, "#define V vec2");
    expect(get(graph2, "a").type).toBe("vec2");
    expect(get(graph2, "t").type).toBe("vec4");
    expect(get(graph2, "iChannel0").type).toBe("sampler2D");
    expect(get(graph2, "w").type).toBe("float[]");
  });

  it("结果能跨线程传", () => {
    expect(structuredClone(graph)).toEqual(graph);
  });
});

describe("探针", () => {
  const graph = graphOf(liquidGlass);
  const keys = (list: ({ key: string } | null)[]) => list.map((probe) => probe?.key ?? null);
  /** 这个探针插在源码里的什么后面 */
  const before = (source: string, probe: ProbeTarget | null) => source.slice(0, probe!.site!.at).trimEnd().slice(-1);

  it("公式的每一行都有探针，和逐行页签同一个版本时 key 也一样", () => {
    expect(keys(get(graph, "k").texProbes)).toEqual(["k#1"]);
    expect(keys(get(graph, "col").texProbes)).toEqual(["col#3", "col#4"]);
    expect(get(graph, "col").texProbes.map((probe) => probe?.label)).toEqual(["col⁽³⁾", "col⁽⁴⁾"]);
    const outcome = buildFormula(liquidGlass);
    const rows = outcome.ok ? outcome.skeleton!.rows : [];
    expect(rows.some((row) => row.kind === "assign" && probeKey(row) === "col#3")).toBe(true);
  });

  it("盒子最终的值：最后一行的版本", () => {
    expect(get(graph, "col").probe?.key).toBe("col#4");
    expect(get(graph, "glass").probe?.key).toBe("glass#5");
    expect(get(graph, "scale").probe?.key).toBe("scale#1");
  });

  it("原来并在「其中」里的短变量，自己的盒子能探", () => {
    for (const label of ["sh", "mask", "band"]) expect(get(graph, label).probe?.site).toBeTruthy();
  });

  it("按项分行：每一项看加到这一项为止的结果，没写完一个版本的项没有按钮", () => {
    expect(keys(get(graph, "glass").texProbes)).toEqual([null, "glass#1", "glass#2", "glass#3", "glass#4", "glass#5"]);
  });

  it("探不了的：函数、内建输入。输出就是原画面，也不当成 vec4 变量探", () => {
    for (const label of ["fragColor", "sdGlass", "bg", "iTime"]) expect(get(graph, label).probe).toBeNull();
    expect(keys(get(graph, "fragColor").texProbes)).toEqual([null]);
    expect(keys(get(graph, "sdGlass").texProbes)).toEqual([null]);
  });

  it("vec2 也能探：坐标、法线，if 汇合之后的 center 也一样", () => {
    expect(get(graph, "p").probe?.key).toBe("p#1");
    expect(get(graph, "uv").probe?.key).toBe("uv#1");
    expect(keys(get(graph, "n").texProbes)).toEqual(["n#1", "n#2"]);
    expect(get(graph, "center").probe?.key).toBe("center#2'");
    expect(get(graph, "center").probe?.site).not.toBeNull();
  });

  it("循环：看循环结束之后流出的变量，插在循环的花括号后面；块内的行照逐行页签置灰", () => {
    const loop = get(graph, "循环 · 第 71 行");
    expect(keys(loop.flowProbes)).toEqual(["refr#flow1"]);
    expect(loop.probe?.key).toBe("refr#flow1");
    expect(loop.flowProbes[0]!.site).toMatchObject({ wrapFrom: null });
    expect(before(liquidGlass, loop.flowProbes[0])).toBe("}");
    expect(liquidGlass.slice(loop.flowProbes[0]!.site!.at).trimStart().startsWith("// 轻微磨砂")).toBe(true);
    const rows = nodeProbes(loop).filter((probe) => probe.key !== "refr#flow1");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.blocked).toBe("循环内的变量，请双击代码查看");
  });

  it("if 汇合之后：插在 if 的花括号后面，key 带撇", () => {
    const source = wrap(`float a = ${"iTime * 2.0 * 3.0 * 4.0 * 5.0"};\nif (iTime > 1.0) {\n  a = iTime * 7.0 * 7.0 * 7.0 * 7.0;\n  a += 2.0;\n}\nfragColor = vec4(a);`);
    const node = get(graphOf(source), "a");
    expect(node.probe?.key).toBe("a#3'");
    expect(node.probe?.label).toBe("a⁽³′⁾");
    expect(before(source, node.probe)).toBe("}");
    expect(source.slice(node.probe!.site!.at).trimStart().startsWith("fragColor")).toBe(true);
  });

  it("简单 if 写成的分段函数也一样，else 的花括号后面", () => {
    const source = wrap(`float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nif (iTime > 1.0) { a = a * a * a * a * a; } else { a = a + a + a + a + a; }\nfragColor = vec4(a);`);
    const probe = get(graphOf(source), "a").probe!;
    expect(before(source, probe)).toBe("}");
    expect(source.slice(probe.site!.at).trimStart().startsWith("fragColor")).toBe(true);
  });

  it("不带花括号的分支：要先包一层", () => {
    const source = wrap("vec3 p = vec3(iTime) * 2.0 * 3.0 * 4.0 * 5.0;\nvec3 ro = vec3(iTime) * 6.0 * 7.0 * 8.0 * 9.0;\nif (iTime > 1.0) f(ro, p);\nfragColor = vec4(p, 1.0);", "float f(vec3 ro, out vec3 hit) { hit = ro; return 1.0; }");
    const outcome = buildFormula(source);
    const skeleton = outcome.ok ? outcome.skeleton! : null;
    const effect = findProbe(skeleton!, "p#call1")!;
    expect(effect.site!.wrapFrom).toBe(source.indexOf("f(ro, p);"));
    const { code } = buildProbeSource(source, skeleton!, effect);
    expect(code).toContain("if (iTime > 1.0) { f(ro, p); _fvR(0, p); }");
  });

  it("else if：里层汇合的探针也要包一层", () => {
    const source = wrap(`vec4 c = ${LONG};\nfloat a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nif (iTime > 1.0) { a = 1.0; a += 2.0; } else if (iTime > 2.0) { a = 3.0; a += c.x * c.y * c.z * c.w; }\nfragColor = vec4(a) * c;`);
    const outcome = buildFormula(source);
    const skeleton = outcome.ok ? outcome.skeleton! : null;
    const inner = findProbe(skeleton!, "a#5'");
    // 里层的版本可能代入了外层，这时候它不在图上
    if (inner) expect(inner.site!.wrapFrom).toBe(source.indexOf("if (iTime > 2.0)"));
    const outer = get(skeleton!.graph!, "a").probe!;
    expect(outer.site!.wrapFrom).toBeNull();
    expect(source.slice(outer.site!.at).trimStart().startsWith("fragColor")).toBe(true);
  });

  it("嵌套的 if 只有里层写：内外两层的版本号一样，外层多一撇", () => {
    const source = wrap("float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nif (iTime > 1.0) {\n  float b = iTime * iTime * iTime * iTime * iTime;\n  if (b > 2.0) a = b * b * b * b * b;\n}\nfragColor = vec4(a);");
    const node = get(graphOf(source), "a");
    expect(node.probe?.key).toBe("a#2''");
    expect(node.probe?.label).toBe("a⁽²′′⁾");
    expectRenders(graphOf(source));
  });

  it("函数写的变量：插在调用那条语句后面", () => {
    const source = wrap("float t = trace(iTime);\nfragColor = vec4(accum * 2.0 * 3.0 * 4.0 * 5.0, t * 2.0, t * 3.0, t * 4.0);", "float accum;\nfloat trace(float x) { accum = x; return x; }");
    const node = get(graphOf(source), "accum");
    expect(node.probe?.key).toBe("accum#call1");
    expect(before(source, node.probe)).toBe(";");
    expect(source.slice(node.probe!.site!.at).trimStart().startsWith("fragColor")).toBe(true);
  });

  it("函数写的变量写在 if 的条件里：后面没有地方插，没有探针", () => {
    const source = wrap("vec3 p;\nif (f(vec3(iTime), p) > 0.0) { fragColor = vec4(1.0); fragColor *= 2.0; }\nfragColor = vec4(p * 2.0 * 3.0 * 4.0 * 5.0, 1.0);", "float f(vec3 ro, out vec3 hit) { hit = ro; return 1.0; }");
    const outcome = buildFormula(source);
    expect(outcome.ok && findProbe(outcome.skeleton!, "p#call1")).toBeFalsy();
  });

  it("写在 #if 块里的汇合：能探，这个盒子里前面的每次赋值后面也插；归别的盒子（b）的版本不插", () => {
    const source = wrap(`float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\n#ifdef X\nif (iTime > 1.0) { a = 1.0; a += 2.0; float b = a; a = b; }\n#endif\nfragColor = vec4(a);`, "#define X");
    const probe = get(graphOf(source), "a").probe!;
    expect(probe.blocked).toBeNull();
    const before = (site: { at: number }) => source.slice(0, site.at).split("\n").at(-1)!.trim();
    expect(before(probe.site!)).toBe("if (iTime > 1.0) { a = 1.0; a += 2.0; float b = a; a = b; }");
    expect(probe.also.map(before)).toEqual(["float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;", "if (iTime > 1.0) { a = 1.0; a += 2.0; float b = a; a = b;"]);
  });

  it("#if 和 #else 各声明一份同名变量：两份都插，不管编译的是哪一份", () => {
    const source = wrap("#if 1\nfloat d = iTime;\n#else\nfloat d = 2.0;\n#endif\nfragColor = vec4(d);");
    const probe = get(graphOf(source), "d").probe!;
    expect([...probe.also, probe.site!].map((site) => source.slice(0, site.at).split("\n").at(-1))).toEqual(["float d = iTime;", "float d = 2.0;"]);
  });

  it("不在 #if 里的盒子只插一处；进了别的盒子的旧版本不插", () => {
    expect(get(graph, "col").probe?.also).toEqual([]);
    const split = get(graphBody(`vec4 col = ${LONG};\nvec4 l = col * ${LONG};\n#if 1\ncol = mix(col, vec4(1.0), l);\n#endif\nfragColor = col;`), "col");
    expect(split.probe?.also).toEqual([]);
  });

  it("fragCoord、vUV 没有赋值语句：插在 mainImage 开头", () => {
    const source = wrap("fragColor = vec4(fragCoord, vUV);");
    const g = graphOf(source);
    for (const label of ["fragCoord", "vUV"]) {
      expect(get(g, label).probe).toMatchObject({ key: `${label}#in`, name: label, type: "vec2" });
      expect(source.slice(0, get(g, label).probe!.site!.at).endsWith("in vec2 fragCoord) {")).toBe(true);
    }
  });

  it("全局数组不能探：插进去编译不过", () => {
    const g = graphBody("fill();\nfloat s = A[0].x + B[1];\nfragColor = vec4(s);", "vec4 A[2];\nfloat B[2];\nvoid fill() { A[0] = vec4(iTime); B[1] = 1.0; }");
    expect(get(g, "A")).toMatchObject({ type: "vec4[]", probe: null });
    expect(get(g, "B")).toMatchObject({ type: "float[]", probe: null });
  });

  it("findProbe：逐行的行、依赖图多出来的都找得到，已经没有的是空的", () => {
    const outcome = buildFormula(liquidGlass);
    const skeleton = outcome.ok ? outcome.skeleton! : null;
    expect(findProbe(skeleton!, "k#1")?.name).toBe("k");
    expect(findProbe(skeleton!, "refr#flow1")?.name).toBe("refr");
    expect(findProbe(skeleton!, "center#2'")?.name).toBe("center");
    expect(findProbe(skeleton!, "nothing#1")).toBeUndefined();
  });

  it("结果能跨线程传", () => {
    expect(structuredClone(graph)).toEqual(graph);
  });
});

describe("公式的写法", () => {
  const LONG_CLAMP = "clamp(iTime * 2.0 + iTime * 3.0 + iTime * 4.0 + iTime * 5.0 + iTime * 6.0 + iTime * 7.0 + iTime * 8.0, 0.0, 1.0)";
  /** 这段代码在逐行页签的第一行公式 */
  const firstRow = (body: string): string => {
    const outcome = buildFormula(wrap(body));
    return ((outcome.ok ? outcome.skeleton!.rows[0] : null) as AssignRow).tex;
  };
  /** 式子放进一个不会被合并的盒子，返回它的第一行公式 */
  const boxTex = (expression: string, before = ""): string => {
    const graph = graphBody(`${before}\nvec4 x = ${LONG} * ${expression};\nfragColor = x;`);
    return plain(get(graph, "x").tex[0]);
  };

  it("整段在 clamp(...) 里的长公式：里面能折行，clamp 的第一个参数不包花括号；逐行页签还是整段包起来", () => {
    const graph = graphBody(`float a = ${LONG_CLAMP};\nfragColor = vec4(a);`);
    expect(get(graph, "a").tex[0]).toContain("\\mathrm{clamp}(2\\,\\allowbreak ");
    const row = firstRow(`float a = ${LONG_CLAMP};\nfragColor = vec4(a);`);
    expect(row).toContain("\\mathrm{clamp}({2\\,\\allowbreak ");
    expect(row).toMatch(/\\mathrm\{clamp\}\(\{.*\},\\allowbreak \{0\},\\allowbreak \{1\}\)$/);
  });

  it("mix 的 t 是名字或数字才展开，否则保留 mix：展开要把 t 写两遍", () => {
    expect(boxTex("mix(vec4(1.0), vec4(2.0), m)", "float m = iTime * iTime * iTime * iTime * iTime;")).toContain("(1 - m) \\mathrmvec4(1) + m \\mathrmvec4(2)");
    expect(boxTex("mix(vec4(1.0), vec4(2.0), 0.5)")).toContain("(1 - 0.5) \\mathrmvec4(1) + 0.5 \\mathrmvec4(2)");
    expect(boxTex("mix(vec4(1.0), vec4(2.0), fragCoord.x)")).toContain("(1 - \\mathrmfragCoord_x)");
    expect(boxTex("mix(vec4(1.0), vec4(2.0), iTime * 2.0)")).toContain("\\mathrmmix(\\mathrmvec4(1), \\mathrmvec4(2), 2 \\mathrmiTime)");
    expect(boxTex("mix(vec4(1.0), vec4(2.0), smoothstep(0.0, 1.0, iTime))")).toContain("\\mathrmmix(\\mathrmvec4(1), \\mathrmvec4(2), S(0, 1, \\mathrmiTime))");
  });

  it("normalize 的参数是名字才写成分式", () => {
    expect(boxTex("normalize(fragCoord).x")).toContain("\\mathrmfragCoord");
    expect(boxTex("normalize(fragCoord).x")).toContain("\\lVert");
    expect(boxTex("normalize(fragCoord + 1.0).x")).toContain("\\mathrmnormalize(\\mathrmfragCoord + 1)");
    expect(boxTex("normalize(fragCoord + 1.0).x")).not.toContain("\\lVert");
  });

  it("pow 的指数是各分量相同的向量时只写那个数", () => {
    expect(boxTex("pow(vec4(iTime), vec4(0.95))")).toContain("^0.95");
    expect(boxTex("pow(vec4(iTime), vec4(0.95))")).not.toContain("^\\mathrmvec4");
    expect(boxTex("pow(vec2(iTime).xxyy, vec4(1.0, 2.0, 3.0, 4.0))")).toContain("^(1, 2, 3, 4)");
  });

  it("逐行页签的 mix、normalize、pow 写法不变", () => {
    const row = plain(firstRow("vec4 a = mix(vec4(1.0), vec4(2.0), iTime * 2.0);\nfragColor = a;"));
    expect(row).toContain("(1 - 2 \\mathrmiTime) \\mathrmvec4(1) + 2 \\mathrmiTime \\mathrmvec4(2)");
    expect(firstRow("vec2 a = normalize(fragCoord + 1.0);\nfragColor = vec4(a, a);")).toContain("\\lVert");
    expect(plain(firstRow("vec3 a = pow(vec3(iTime), vec3(0.95));\nfragColor = vec4(a, 1.0);"))).toContain("^\\mathrmvec3(0.95)");
  });

  it("并进来的变量读几次都只列一遍，公式里写名字", () => {
    const graph = graphBody("int a = iFrame * 2;\nfragColor = vec4(a, a, a, 1.0);");
    expect(plain(get(graph, "fragColor").tex[0])).toBe("\\mathrmfragColor = (a, a, a, 1)");
    expect(get(graph, "fragColor").where.map(plain)).toEqual(["a = 2 \\mathrmiFrame"]);
    expectRenders(graph);
  });

  it(`求和超过 ${LONG_SUM_CHARS} 个字才按项分行，括号里的求和不拆`, () => {
    const term = "iTime * iTime * 2.0";
    const sum = (count: number) => Array(count).fill(term).join(" + ");
    const graph = graphBody(`float a = ${sum(6)};\nfloat b = ${term} + ${term} + 1.0;\nfloat c = (${sum(6)}) * 2.0;\nfragColor = vec4(a, b, c, 1.0);`);
    const lines = get(graph, "a").tex.map(plain);
    expect(lines).toHaveLength(6);
    expect(lines[0].startsWith("a = 2 ")).toBe(true);
    expect(lines[5].startsWith("\\quad  + 2 ")).toBe(true);
    expect(get(graph, "b").tex).toHaveLength(1);
    expect(get(graph, "c").tex).toHaveLength(1);
    expectRenders(graph);
  });

  it("减号也算一项，a - (b + c) 的括号留着", () => {
    const long = "iTime * iTime * iTime * iTime";
    const graph = graphBody(`float a = ${long} + ${long} - (${long} + ${long}) - ${long};\nfragColor = vec4(a);`);
    const lines = get(graph, "a").tex.map(plain);
    expect(lines).toHaveLength(4);
    expect(lines[2].startsWith("\\quad  - (")).toBe(true);
    expect(lines[3].startsWith("\\quad  - ")).toBe(true);
  });

  it(`中间版本代入之后超过 ${CHAIN_MAX_CHARS} 个字就单独一行，读它的地方带版本号`, () => {
    const graph = graphBody("float a = iTime * 1.25 + iTime * 2.25 + iTime * 3.25 + iTime * 4.25;\na = pow(clamp(a, 0.0, 1.0), 0.5);\nfragColor = vec4(a);");
    const { tex } = get(graph, "a");
    expect(tex).toHaveLength(2);
    expect(plain(tex[0]).startsWith("a^\\textcolor#888888(1) = 1.25 ")).toBe(true);
    expect(plain(tex[1])).toBe("a = \\mathrmclamp(a^\\textcolor#888888(1), 0, 1)^0.5");
  });

  it(`代入到指数里的中间版本不能超过 ${EXPONENT_MAX_CHARS} 个字：色调映射看得见里面的颜色`, () => {
    const graph = graphBody(`vec4 a = mix(vec4(iTime), vec4(iFrame), iTimeDelta * 2.0);\na = 1.0 - exp(-a * 1.2);\na = pow(a, vec4(0.85));\nfragColor = a;`);
    const { tex } = get(graph, "a");
    expect(tex).toHaveLength(2);
    expect(plain(tex[0]).startsWith("a^\\textcolor#888888(1) = \\mathrmmix(")).toBe(true);
    expect(plain(tex[1])).toBe("a = (1 - \\mathrme^-1.2 a^\\textcolor#888888(1))^0.85");
    const short = graphBody(`float b = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nfloat a = fragCoord.x;\na = exp(a) * b;\nfragColor = vec4(a * a, b * b, a, b);`);
    expect(plain(get(short, "a").tex[0])).toContain("\\mathrme^\\mathrmfragCoord_x");
  });

  it("短的中间版本照样代入", () => {
    const graph = graphBody("vec4 a = vec4(iTime);\na = a * 2.0;\na = a + 1.0;\nfragColor = vec4(a.xy, a.zw);");
    expect(get(graph, "a").tex.map(plain)).toEqual(["a = 2 \\mathrmvec4(\\mathrmiTime) + 1"]);
  });

  it("分段函数每一段自己占一行：没写的那段代入之前的值，不算总长", () => {
    const graph = graphBody(`vec4 a = ${LONG};\nif (iTime > 1.0) a = ${LONG} * iTime;\nfragColor = a;`);
    expect(get(graph, "a").tex).toHaveLength(1);
    expect(get(graph, "a").tex[0]).toContain("\\begin{cases}");
  });

  it("求和接着加：多长都代入，交给按项分行", () => {
    const long = "iTime * 1.25 + iTime * 2.25 + iTime * 3.25 + iTime * 4.25 + iTime * 5.25";
    const graph = graphBody(`float a = ${long};\na += iTime * 6.25;\na -= iTime * 7.25;\nfragColor = vec4(a);`);
    const lines = get(graph, "a").tex.map(plain);
    expect(lines).toHaveLength(7);
    expect(lines[0].startsWith("a = 1.25 ")).toBe(true);
    expect(lines[6].startsWith("\\quad  - 7.25 ")).toBe(true);
  });
});

describe("起点：fragColor 走自己的赋值链", () => {
  it("多次写入代入成一个式子", () => {
    const graph = graphBody(`vec4 c = ${LONG};\nfragColor = c;\nfragColor *= 2.0;`);
    expect(get(graph, "fragColor").tex).toHaveLength(1);
    expect(plain(get(graph, "fragColor").tex[0])).toBe("\\mathrmfragColor = 2 c");
  });

  it("按分量写入：每次写入一行，引用的变量是子节点", () => {
    const graph = graphBody(`vec4 c = ${LONG};\nfragColor.rgb = c.rgb;\nfragColor.a = 1.0;`);
    const { tex } = get(graph, "fragColor");
    expect(tex.map(plain)).toEqual(["\\mathrmfragColor^\\textcolor#888888(1)_rgb = c_rgb", "\\mathrmfragColor_a = 1"]);
    expect(depsOf(graph, "fragColor")).toEqual(["c"]);
  });

  it("外壳留在顶层盒子，col 是子节点", () => {
    const graph = graphBody(`vec4 col = ${LONG};\nfragColor = vec4(sqrt(clamp(col.rgb * BRIGHT, 0., 1.)), 1);`, "#define BRIGHT 1.0");
    const tex = plain(get(graph, "fragColor").tex[0]);
    expect(tex).toContain("\\sqrt");
    expect(tex).toContain("\\mathrmclamp(\\mathrmcol_rgb \\mathrmBRIGHT, 0, 1)");
    expect(depsOf(graph, "fragColor")).toEqual(["col"]);
  });

  it("参数不叫 fragColor、fragCoord 也一样", () => {
    const graph = graphOf("void mainImage(out vec4 result, in vec2 at) { vec2 uv = at / iResolution.xy; result = vec4(uv, 0.0, 1.0); }");
    expect(get(graph, "result").kind).toBe("output");
    expect(get(graph, "at")).toMatchObject({ kind: "builtin", layer: 0 });
    expect(get(graph, "uv").kind).toBe("coordinate");
  });

  it("没写 fragColor：顶层盒子还在，没有公式", () => {
    const graph = graphBody("float x = 1.0;");
    expect(boxes(graph)).toEqual(["fragColor"]);
    expect(get(graph, "fragColor").tex).toEqual([]);
  });

  it("被覆盖的版本和没人用的变量不进图", () => {
    const graph = graphBody("float dead = iTime;\nfragColor = vec4(iTime);\nfragColor = vec4(1.0);");
    expect(find(graph, "dead")).toBeUndefined();
    expect(find(graph, "iTime")).toBeUndefined();
  });
});

describe("第几列", () => {
  it("没有依赖、只有一个依赖的，挨着最早用到它的那一列；两个依赖以上的、像素坐标不挪", () => {
    const graph = graphBody(
      "float late = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nvec2 a = fragCoord * iTime;\nvec2 b = a * a + a;\nvec2 c = b * b + b;\nvec2 one = fragCoord + iTime;\nvec2 two = a + fragCoord * iTime;\nvec2 d = c * late + one * two;\nfragColor = vec4(d, d);",
    );
    const layers = Object.fromEntries(graph.nodes.filter((n) => n.layer >= 0).map((n) => [n.label, n.layer]));
    expect(layers).toEqual({ fragCoord: 0, a: 1, b: 2, two: 2, c: 3, late: 3, one: 3, d: 4, fragColor: 5 });
  });
});

describe("内建输入和输入类", () => {
  it("内建输入来自着色器头部，清单外的名字不算", () => {
    for (const [, name] of FRAGMENT_HEADER.matchAll(/^uniform\s+\w+\s+(\w+)/gm)) {
      const graph = graphBody(`fragColor = vec4(float(${name.startsWith("iChannel") ? `textureSize(${name}, 0).x` : name === "iChannelTime" || name === "iChannelResolution" ? `${name}[0].x` : `${name}${/iResolution|iMouse|iDate/.test(name) ? ".x" : ""}`}));`);
      expect(get(graph, name).kind).toBe("builtin");
    }
    const unknown = graphBody("fragColor = vec4(notDeclared);");
    expect(grays(unknown)).toEqual([]);
  });

  it("归纳定义：只依赖 fragCoord、iResolution、常量和其他输入类的才算", () => {
    const graph = graphBody(
      "float a = 2.0;\nvec2 b = fragCoord * a;\nvec2 c = b / iResolution.xy;\nfloat t = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nvec2 d = c * t + c * t + c * t;\nfragColor = vec4(d, t, 1.0);",
    );
    expect(grays(graph)).toEqual(["a", "iResolution", "iTime"]);
    // 直接用到坐标的 b、隔着 b 用到的 c，都是坐标
    for (const label of ["b", "c"]) expect(get(graph, label).kind).toBe("coordinate");
    expectLayered(graph);
    expect(get(graph, "t").kind).toBe("variable");
    expect(get(graph, "d").kind).toBe("variable");
  });

  it("含辅助函数调用、纹理采样的不算", () => {
    const graph = graphBody(
      "float a = f(fragCoord.x);\nvec4 b = texture(iChannel0, fragCoord);\nvec4 c = b * a * a * a * a * a;\nvec4 d = b * a * b * a * b * a;\nfragColor = c + d;",
      "float f(float x) { return x; }",
    );
    expect(get(graph, "a").kind).toBe("variable");
    expect(get(graph, "b").kind).toBe("variable");
    expect(get(graph, "iChannel0").kind).toBe("builtin");
  });

  it("依赖藏在宏里也算", () => {
    const graph = graphBody("float a = T * 2.0 * 3.0 * 4.0 * 5.0;\nfloat b = K * 2.0;\nfragColor = vec4(a, a, b, b);", "#define T iTime\n#define K 0.5");
    expect(get(graph, "a").kind).toBe("variable");
    expect(get(graph, "b").kind).toBe("inputVar");
    expect(usersOf(graph, "iTime")).toEqual(["a"]);
  });

  it("vUV 和 fragCoord 是一回事；代码里没用到的不出现", () => {
    const graph = graphBody("vec2 a = vUV * 2.0;\nfragColor = vec4(a, 0.0, 1.0);");
    expect(get(graph, "a").kind).toBe("coordinate");
    expect(get(graph, "vUV")).toMatchObject({ kind: "builtin", layer: 0 });
    expect(find(graph, "fragCoord")).toBeUndefined();
  });

  it("画不出图的坐标变量（ivec2）也是盒子，不并进别的盒子", () => {
    const graph = graphBody("ivec2 cell = ivec2(fragCoord);\nfragColor = vec4(cell, 0, 1);");
    expect(get(graph, "cell").kind).toBe("coordinate");
    expect(depsOf(graph, "fragColor")).toEqual(["cell"]);
  });
});

describe("模型模式", () => {
  const surface = (body: string, params = "out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv") => `void mainSurface(${params}) {\n${body}\n}\n`;

  it("从 mainSurface 开始；三个参数、vUV、gl_FragCoord 是坐标，图按各自的类型画", () => {
    const graph = graphOf(surface("vec3 a = pos * 2.0;\nvec2 b = uv + vUV + gl_FragCoord.xy;\nfragColor = vec4(a * normal, b.x);"));
    expect(graph.model).toBe(true);
    expect(boxes(graph)).toEqual(["a", "b", "fragColor", "gl_FragCoord", "normal", "pos", "uv", "vUV"]);
    for (const label of ["a", "b"]) expect(get(graph, label).kind).toBe("coordinate");
    expect(["pos", "normal", "uv", "vUV", "gl_FragCoord"].map((label) => [get(graph, label).probe!.type, get(graph, label).param])).toEqual([["vec3", 1], ["vec3", 2], ["vec2", 3], ["vec2", undefined], ["vec2", undefined]]);
    expectLayered(graph);
  });

  it("参数改了名字：按位置认", () => {
    const graph = graphOf(surface("c = vec4(p + n, t.x);", "out vec4 c, in vec3 p, in vec3 n, in vec2 t"));
    expect(["p", "n", "t"].map((label) => [get(graph, label).type, get(graph, label).param])).toEqual([["vec3", 1], ["vec3", 2], ["vec2", 3]]);
  });

  it("iCameraPos、iLightDir、gl_FrontFacing 是灰标签；用到它们的是盒子，有图", () => {
    const graph = graphOf(surface("vec3 l = iLightDir;\nvec3 e = iCameraPos;\nfloat side = gl_FrontFacing ? 1.0 : 0.4;\nfragColor = vec4(l + e, side);"));
    expect(grays(graph)).toEqual(["gl_FrontFacing", "iCameraPos", "iLightDir"]);
    expect(get(graph, "gl_FrontFacing")).toMatchObject({ kind: "builtin", type: "bool", probe: null });
    for (const label of ["l", "e", "side"]) expect(get(graph, label).probe?.site).toBeTruthy();
    expect(inputsOf(graph, "side")).toEqual(["gl_FrontFacing"]);
  });

  it("另有 mainImage：照旧看 mainImage，iCameraPos、gl_FrontFacing 不算输入，结果里没有模型的标记", () => {
    const graph = graphOf(`${surface("fragColor = vec4(1.0);")}${wrap("vec3 a = iCameraPos + fragCoord.x + float(gl_FrontFacing);\nfragColor = vec4(a, 1.0);")}`);
    expect(grays(graph)).toEqual([]);
    expect(boxes(graph)).toEqual(["a", "fragCoord", "fragColor"].sort());
    expect(graph).not.toHaveProperty("model");
    expect(get(graph, "fragCoord")).not.toHaveProperty("param");
  });

  it("用到的函数和 mainImage 里一样显示", () => {
    const graph = graphOf(`vec3 f(vec3 p) { return p * iLightDir; }\n${surface("fragColor = vec4(f(pos), 1.0);")}`);
    expect(helpersOf(graph, "fragColor")).toEqual(["f"]);
    expect(inputsOf(graph, "f")).toEqual(["iLightDir"]);
    expectRenders(graph);
  });
});

describe("合并只被用一次的短变量（画不出图的才并）", () => {
  const expression = (ops: number) => `iFrame${" + 1".repeat(ops)}`;

  it("能探针的再短也不并：并掉就没有地方放它的图了", () => {
    for (const type of ["float", "vec2", "vec3", "vec4"]) {
      expect(get(graphBody(`${type} a = ${type}(iTime);\nfragColor = vec4(a.x);`.replace("a.x", type === "float" ? "a" : "a.x")), "a").kind).toBe("variable");
    }
  });

  it("类型合格、但插不进探针的，照样并", () => {
    // 第一个参数不是 vec4 时全都插不进
    const graph = graphOf("void mainImage(out vec3 c, in vec2 p) { float a = iTime; c = vec3(a); }");
    expect(find(graph, "a")).toBeUndefined();
    expect(get(graph, "c").where).toHaveLength(1);
  });

  it(`二元运算和函数调用之和不超过 ${MERGE_MAX_OPS} 才算短`, () => {
    const merged = graphBody(`int a = ${expression(MERGE_MAX_OPS)};\nfragColor = vec4(a);`);
    expect(find(merged, "a")).toBeUndefined();
    const kept = graphBody(`int a = ${expression(MERGE_MAX_OPS + 1)};\nfragColor = vec4(a);`);
    expect(get(kept, "a").kind).toBe("variable");
  });

  it("函数调用也算：int(sin(cos(x))) 是 3 个，再加一个就不并", () => {
    expect(find(graphBody("int a = int(sin(cos(iTime)));\nfragColor = vec4(a);"), "a")).toBeUndefined();
    expect(get(graphBody("int a = int(sin(cos(tan(iTime))));\nfragColor = vec4(a);"), "a").kind).toBe("variable");
  });

  it("「用一次」按盒子数算：一个盒子读两次也并，两个盒子各读一次不并", () => {
    const once = graphBody("int a = iFrame * 2;\nfragColor = vec4(a, a, a, 1.0);");
    expect(find(once, "a")).toBeUndefined();
    const twice = graphBody(`int a = iFrame * 2;\nint b = a + ${expression(4)};\nint c = a + ${expression(4)};\nfragColor = vec4(b, c, 0.0, 1.0);`);
    expect(get(twice, "a").kind).toBe("variable");
  });

  it("从最底层往上反复合并：并完之后上一层变成只被用一次，接着并", () => {
    const graph = graphBody("int a = iFrame;\nint b = a;\nint c = b;\nfragColor = vec4(c);");
    expect(boxes(graph)).toEqual(["fragColor"]);
    expect(plain(get(graph, "fragColor").tex[0])).toBe("\\mathrmfragColor = \\mathrmvec4(c)");
    expect(get(graph, "fragColor").where.map(plain)).toEqual(["a = \\mathrmiFrame", "b = a", "c = b"]);
    expect(inputsOf(graph, "fragColor")).toEqual(["iFrame"]);
  });

  it("并进来的式子算进用它的盒子：并完太长就不再往上并", () => {
    const graph = graphBody(`int a = ${expression(3)};\nint b = a + 1;\nfragColor = vec4(b);`);
    expect(boxes(graph)).toEqual(["b", "fragColor"]);
    expect(plain(get(graph, "b").tex[0])).toBe("b = a + 1");
    expect(get(graph, "b").where.map(plain)).toEqual(["a = \\mathrmiFrame + 1 + 1 + 1"]);
  });

  it("顶层盒子、代码块盒子不并；函数不是盒子", () => {
    const graph = graphBody("float a = 0.0;\nfor (int i = 0; i < 2; i++) a += f(1.0);\nfragColor = vec4(a);", "float f(float x) { return x; }");
    expect(boxes(graph)).toEqual(["fragColor", `循环 · 第 ${lineOf(2)} 行`]);
    expect(grays(graph)).toContain("f");
  });
});

describe("if 和循环", () => {
  it("只含赋值的短 if 展开成分段函数，没写的那段是之前的值", () => {
    const graph = graphBody("int a = iFrame * 2;\nif (iTime > 1.0) a = 2;\nfragColor = vec4(a);");
    expect(find(graph, "a")).toBeUndefined();
    const kept = graphBody(`vec4 a = ${LONG};\nif (iTime > 1.0) a = vec4(2.0);\nfragColor = a;`);
    const tex = plain(get(kept, "a").tex[0]);
    expect(tex).toContain("\\begincases \\mathrmvec4(2) & \\text若  \\mathrmiTime > 1 \\\\ ");
    expect(tex).toContain("\\mathrmvec4(\\mathrmiTime)");
    expect(tex).toContain("\\text否则");
  });

  it("读旧值的地方不止一处：旧值单独一行，两段都指着它", () => {
    const graph = graphBody(`vec4 a = ${LONG};\nif (a.x > 1.0) a = a * a * a * a * a;\nfragColor = a;`);
    const { tex } = get(graph, "a");
    expect(tex).toHaveLength(2);
    expect(plain(tex[0])).toContain("a^\\textcolor#888888(1) = ");
    expect(plain(tex[1])).toContain("\\text若  a^\\textcolor#888888(1)_x > 1 \\\\ a^\\textcolor#888888(1) & \\text否则");
  });

  it("带 else 的两段都有；一个 if 写两个变量，各自一段", () => {
    const graph = graphBody(`vec4 a;\nvec4 b;\nif (iTime > 1.0) { a = ${LONG}; b = ${LONG}; } else { a = ${LONG}; }\nfragColor = a + b;`);
    const texA = plain(get(graph, "a").tex[0]);
    expect(texA.match(/\\text若/g)).toHaveLength(1);
    expect(texA).toContain("\\text否则");
    expect(plain(get(graph, "b").tex[0])).toContain("\\\\ b & \\text否则");
  });

  it("按分量写的 if 也能展开", () => {
    const graph = graphBody("vec2 p = fragCoord * iTime * 2.0 * 3.0;\nif (p.x > 0.0) p.x = -p.x;\nfragColor = vec4(p, p);");
    const { tex } = get(graph, "p");
    expect(tex).toHaveLength(2);
    expect(plain(tex[1])).toContain("p_x = \\begincases -p");
    expect(plain(tex[1])).toContain("p^\\textcolor#888888(1)_x & \\text否则");
  });

  for (const [what, code] of [
    ["return", "if (iTime > 1.0) { a = 1.0; return; }"],
    ["discard", "if (iTime > 1.0) { a = 1.0; discard; }"],
    ["里层的 return", "if (iTime > 1.0) { a = 1.0; if (a > 2.0) return; }"],
    ["循环里的 return", "if (iTime > 1.0) { for (int i = 0; i < 2; i++) return; }"],
  ] as const) {
    it(`提前退出（${what}）：整个块是代码块盒子，后面的代码不一定走得到`, () => {
      const graph = graphBody(`float a = iTime * 2.0;\n${code}\nfragColor = vec4(a);`);
      expect(get(graph, `条件 · 第 ${lineOf(2)} 行`).kind).toBe("block");
    });
  }

  for (const [what, code] of [
    ["超过 3 条语句", "if (iTime > 1.0) { a = 1.0; a = 2.0; a = 3.0; a = 4.0; }"],
    ["里面有声明", "if (iTime > 1.0) { float b = 1.0; a = b; }"],
    ["嵌套 if", "if (iTime > 1.0) { if (iTime > 2.0) a = 1.0; }"],
    ["else if", "if (iTime > 1.0) { a = 1.0; } else if (iTime > 2.0) { a = 2.0; }"],
    ["一个分支写同一个变量两次", "if (iTime > 1.0) { a = 1.0; a += 2.0; }"],
  ] as const) {
    it(`${what}：拆开，不是代码块`, () => {
      const graph = graphBody(`float a = iTime * 2.0;\n${code}\nfragColor = vec4(a);`);
      expect(graph.nodes.filter((n) => n.kind === "block")).toEqual([]);
      expectLayered(graph);
      expectRenders(graph);
    });
  }

  describe("复杂的 if 拆开", () => {
    const A = "vec4(iTime) * 2.0 * 3.0 * 4.0 * 5.0";
    const B = "vec4(iTime) * 6.0 * 7.0 * 8.0 * 9.0";
    const C = "iTime * 2.0 * 3.0 * 4.0 * 5.0";

    it("块内的变量正常出盒子；块外用到的变量写成分段函数；条件读到的变量是依赖", () => {
      const graph = graphBody(`float t = ${C};\nvec4 col = ${A};\nif (t > 1.0) {\n  vec4 a = ${A};\n  vec4 b = a * ${B};\n  col = col * a + b;\n}\nfragColor = col;`);
      expect(boxes(graph)).toEqual(["a", "b", "col", "fragColor", "t"]);
      expect(depsOf(graph, "col")).toEqual(["a", "b", "t"]);
      expect(depsOf(graph, "b")).toEqual(["a"]);
      const last = plain(get(graph, "col").tex.at(-1)!);
      expect(last.startsWith("\\mathrmcol = \\begincases ")).toBe(true);
      expect(last).toContain("\\text若  t > 1");
      expect(last).toContain("\\mathrmcol^\\textcolor#888888(1) & \\text否则");
      expectLayered(graph);
      expectRenders(graph);
    });

    it("块内的短变量一样合并，名字留在公式里", () => {
      const graph = graphBody(`vec4 col = ${A};\nif (iTime > 1.0) {\n  int m = iFrame * 2;\n  vec4 a = ${A};\n  col = a * float(m);\n}\nfragColor = col;`);
      expect(find(graph, "m")).toBeUndefined();
      expect(get(graph, "col").where.map(plain)).toEqual(["m = 2 \\mathrmiFrame"]);
    });

    it("块里写、块外没人读的变量，和块内没人用的局部变量，都不进图", () => {
      const graph = graphBody(`vec4 col = ${A};\nvec4 unused = ${B};\nif (iTime > 1.0) {\n  vec4 dead = ${A};\n  unused = ${A};\n  vec4 a = ${A};\n  col = a * a;\n}\nfragColor = col;`);
      expect(find(graph, "dead")).toBeUndefined();
      expect(find(graph, "unused")).toBeUndefined();
      expect(get(graph, "a").kind).toBe("variable");
    });

    it("if / else 两个分支都走，汇合时两段各是自己的值", () => {
      const graph = graphBody(`vec4 col;\nif (iTime > 1.0) {\n  vec4 a = ${A};\n  col = a * a * a * a * a;\n} else {\n  vec4 b = ${B};\n  col = b * b * b * b * b;\n}\nfragColor = col;`);
      expect(boxes(graph)).toEqual(["a", "b", "col", "fragColor"]);
      expect(depsOf(graph, "col")).toEqual(["a", "b"]);
      expect(get(graph, "col").tex).toHaveLength(1);
      expect(plain(get(graph, "col").tex[0])).toContain("a \\odot a \\odot a \\odot a \\odot a & \\text若");
      expect(plain(get(graph, "col").tex[0])).toContain("b \\odot b \\odot b \\odot b \\odot b & \\text否则");
    });

    it("else if 写成一个分段函数，不套两层", () => {
      const graph = graphBody(`vec4 a = ${A};\nvec4 col;\nif (iTime > 1.0) {\n  col = a * a;\n  col += a;\n} else if (iTime > 2.0) {\n  col = a * 2.0;\n  col += a;\n} else {\n  col = a * 3.0;\n  col += a;\n}\nfragColor = col;`);
      const tex = get(graph, "col").tex.join(" ");
      expect(tex.match(/\\begin\{cases\}/g)).toHaveLength(1);
      expect(tex.match(/\\text\{若 \}/g)).toHaveLength(2);
      expect(tex.match(/\\text\{否则\}/g)).toHaveLength(1);
      expectRenders(graph);
    });

    it("嵌套的 if：then 那段是里层的分段函数", () => {
      const graph = graphBody(`vec4 a = ${A};\nif (iTime > 1.0) {\n  if (iTime > 2.0) a = vec4(1.0);\n}\nfragColor = a;`);
      const last = get(graph, "a").tex.at(-1)!;
      expect(last.match(/\\begin\{cases\}/g)).toHaveLength(2);
      expectLayered(graph);
      expectRenders(graph);
    });

    it("汇合之后还有赋值：汇合的版本上标带一撇，和分支里的版本分开", () => {
      const long = "iTime * 1.25 + iTime * 2.25 + iTime * 3.25 + iTime * 4.25 + iTime * 5.25";
      const graph = graphBody(`float a = ${C};\nif (iTime > 1.0) {\n  a = ${long};\n  a += iTime * 6.25;\n}\na = a * a * a * a * a * a;\nfragColor = vec4(a);`);
      const lines = get(graph, "a").tex.map(plain);
      const name = (row: string) => `a^\\textcolor#888888(${row})`;
      expect(lines.some((line) => line.startsWith(`${name("3")} = `))).toBe(true);
      expect(lines.some((line) => line.startsWith(`${name("3'")} = \\begincases `))).toBe(true);
      expect(lines.at(-1)!.startsWith("a = ")).toBe(true);
      expect(lines.at(-1)).toContain(name("3'"));
      expectRenders(graph);
    });

    it("汇合的版本要单独成盒子时，盒子名字也带一撇", () => {
      const graph = graphBody(`vec4 a = ${A};\nif (iTime > 1.0) {\n  a = ${B};\n  a *= 2.0;\n}\nfloat l = dot(a, a) * dot(a, a) * dot(a, a);\na = a * a * a * a * a * l;\nfragColor = a;`);
      expect(boxes(graph)).toContain("a⁽³′⁾");
      expectLayered(graph);
    });

    it("分支里的循环还是代码块，写的变量从块里流出，再汇合", () => {
      const graph = graphBody(`vec4 a = ${A};\nif (iTime > 1.0) {\n  float k = ${C};\n  for (int i = 0; i < 3; i++) a += k;\n}\nfragColor = a;`);
      const LOOP = `循环 · 第 ${lineOf(4)} 行`;
      expect(get(graph, LOOP).kind).toBe("block");
      expect(depsOf(graph, LOOP)).toContain("k");
      expect(find(graph, `条件 · 第 ${lineOf(2)} 行`)).toBeUndefined();
      expect(depsOf(graph, "fragColor")).toEqual(["a"]);
      expect(depsOf(graph, "a")).toContain(LOOP);
      expectLayered(graph);
      expectRenders(graph);
    });

    it("分支里调用写 out 参数的函数：写的变量也汇合", () => {
      const graph = graphBody(
        `vec3 p = vec3(iTime) * 2.0 * 3.0 * 4.0 * 5.0;\nif (iTime > 1.0) {\n  float k = ${C};\n  f(p * k, p);\n}\nfragColor = vec4(p, p.x);`,
        "float f(vec3 ro, out vec3 hit) { hit = ro; return 1.0; }",
      );
      expect(helpersOf(graph, "p")).toEqual(["f"]);
      expect(get(graph, "p").tex.at(-1)).toContain("\\begin{cases}");
      expectLayered(graph);
    });

    it("fragColor 写在大 if 里：顶层盒子就是分段函数", () => {
      const graph = graphBody(`fragColor = vec4(0.0);\nif (iTime > 1.0) {\n  vec4 a = ${A};\n  fragColor = a * a;\n  fragColor += a;\n}`);
      const top = get(graph, "fragColor");
      expect(top.kind).toBe("output");
      expect(top.tex.at(-1)).toContain("\\begin{cases}");
      expect(depsOf(graph, "fragColor")).toEqual(["a"]);
    });

    it("初始值只有汇合的地方读：代入分段函数，不留在分支里的版本那边", () => {
      const graph = graphBody(`vec4 col = vec4(0.0);\nif (iTime > 1.0) {\n  col = ${A};\n  float l = dot(col, col) * dot(col, col) * dot(col, col);\n  col = col * col * col * col * col * l;\n}\nfragColor = col * ${B};`);
      expect(boxes(graph)).toContain("col⁽²⁾");
      expect(get(graph, "col⁽²⁾").tex.join(" ")).not.toContain("(1)");
      expect(get(graph, "col").tex.at(-1)).toContain("\\mathrm{vec4}({0}) & \\text{否则}");
      expectLayered(graph);
    });

    it("同名的局部变量：块里的和块外的分开", () => {
      const graph = graphBody(`vec4 a = ${A};\nvec4 col = a * a;\nif (iTime > 1.0) {\n  vec4 a = ${B};\n  col = col + a * a;\n}\nfragColor = col * a;`);
      expect(graph.nodes.filter((n) => n.label.startsWith("a"))).toHaveLength(2);
      expectLayered(graph);
      expectRenders(graph);
    });
  });

  it("块里赋值、块外用到的变量从盒子流出，块内局部变量不出盒子，块外的旧值是依赖", () => {
    const graph = graphBody(
      `vec4 col = ${LONG};\nfloat unused = 1.0;\nfor (int i = 0; i < 3; i++) {\n  float w = float(i);\n  col += w;\n  unused = w;\n}\nfragColor = col;`,
    );
    const LOOP = `循环 · 第 ${lineOf(3)} 行`;
    const loop = get(graph, LOOP);
    expect(loop.flows).toEqual(["col"]);
    expect(find(graph, "w")).toBeUndefined();
    expect(find(graph, "i")).toBeUndefined();
    expect(depsOf(graph, LOOP)).toEqual(["col⁽¹⁾"]);
    expect(depsOf(graph, "fragColor")).toEqual([LOOP]);
    expect(plain(get(graph, "fragColor").tex[0])).toBe("\\mathrmfragColor = \\mathrmcol");
    expectLayered(graph);
  });

  it("块后面还有赋值：流出的值带版本号，块前面的是另一个盒子", () => {
    const graph = graphBody(`vec4 a = ${LONG};\nfor (int i = 0; i < 3; i++) a += 1.0;\na = a * a * a * a * a;\nfragColor = a;`);
    const LOOP = `循环 · 第 ${lineOf(2)} 行`;
    expect(boxes(graph)).toEqual(["a", "a⁽¹⁾", "fragColor", LOOP].sort());
    expect(depsOf(graph, "a")).toEqual([LOOP]);
    expect(depsOf(graph, LOOP)).toEqual(["a⁽¹⁾"]);
    // 第 2 版是循环里的 a += 1.0
    expect(plain(get(graph, "a").tex[0])).toContain("a^\\textcolor#888888(2)");
    expectLayered(graph);
  });

  it("while、do 是循环，switch 是条件，行号是语句开头那一行", () => {
    for (const [code, kind] of [
      ["while (a < 1.0) a += 0.1;", "循环"],
      ["do { a += 0.1; } while (a < 1.0);", "循环"],
      ["switch (int(a)) { case 0: a = 1.0; break; default: a = 2.0; }", "条件"],
    ]) {
      expect(get(graphBody(`float a = iTime;\n${code}\nfragColor = vec4(a);`), `${kind} · 第 ${lineOf(2)} 行`).kind).toBe("block");
    }
  });

  it("提前 return 的块影响输出，就算后面又写了一遍", () => {
    const graph = graphBody("if (iTime > 1.0) { fragColor = vec4(1.0); return; }\nfragColor = vec4(0.0);");
    expect(depsOf(graph, "fragColor")).toEqual([`条件 · 第 ${lineOf(1)} 行`]);
  });

  it("写在块里的 fragColor：顶层盒子的值就是流出来的那个", () => {
    const graph = graphBody("fragColor = vec4(0.0);\nfor (int i = 0; i < 3; i++) fragColor += vec4(1.0);");
    expect(depsOf(graph, "fragColor")).toEqual([`循环 · 第 ${lineOf(2)} 行`]);
    expectLayered(graph);
    expectRenders(graph);
  });
});

describe("同一个变量只出一个盒子，除非这样会有环", () => {
  it("中间版本被别的盒子读到：还是一个盒子，公式多一行，读的地方带版本号", () => {
    const graph = graphBody(
      "float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\nfloat b = a * a * a * a * a;\na = iTime * 7.0 * 7.0 * 7.0 * 7.0;\nfragColor = vec4(a, b, a, b);",
    );
    expect(graph.nodes.filter((n) => n.label.startsWith("a"))).toHaveLength(1);
    expect(get(graph, "a").tex).toHaveLength(2);
    expect(plain(get(graph, "b").tex[0])).toContain("a^\\textcolor#888888(1)");
  });

  it("col → l → 旧的 col：旧的单独一个盒子，图里没有环", () => {
    const graph = graphBody(
      `vec4 col = ${LONG};\nfloat l = dot(col, col) * dot(col, col) * dot(col, col);\ncol = col * col * col * col * col * l;\nfragColor = col;`,
    );
    expect(boxes(graph)).toEqual(["col", "col⁽¹⁾", "fragColor", "l"]);
    expect(depsOf(graph, "col")).toEqual(["col⁽¹⁾", "l"]);
    expect(depsOf(graph, "l")).toEqual(["col⁽¹⁾"]);
    expectLayered(graph);
  });

  it("里层的同名变量是另一个盒子", () => {
    const graph = graphBody(
      "float a = iTime * 2.0 * 3.0 * 4.0 * 5.0;\n{\n  float a2 = a * a * a * a * a;\n  float b = a2;\n  a = a2 * a2 * a2 * a2 * a2;\n}\nfragColor = vec4(a);",
    );
    expectLayered(graph);
    expect(find(graph, "b")).toBeUndefined();
  });
});

describe("函数调用写的变量", () => {
  const OUT = "float f(vec3 ro, out vec3 hit) { hit = ro; return 1.0; }";

  it("out 参数算一次赋值：只在依赖图里算，逐行页签不变", () => {
    const source = wrap("vec3 ro = vec3(iTime) * 2.0 * 3.0 * 4.0 * 5.0;\nvec3 p;\nf(ro, p);\nvec3 d = p * 2.0 * 3.0 * 4.0 * 5.0;\nfragColor = vec4(d, 1.0);", OUT);
    const graph = graphOf(source);
    expect(get(graph, "p").kind).toBe("variable");
    expect(depsOf(graph, "p")).toEqual(["ro"]);
    expect(helpersOf(graph, "p")).toEqual(["f"]);
    expect(plain(get(graph, "p").tex[0])).toBe("p \\leftarrow \\mathrmf(\\mathrmro, p)");
    const outcome = buildFormula(source);
    const names = outcome.ok ? outcome.skeleton!.rows.filter((r): r is AssignRow => r.kind === "assign").map((r) => r.name) : [];
    expect(names).toEqual(["ro", "d", "fragColor"]);
  });

  it("没有 out 参数这条规则时会被判成输入的 p，现在是盒子", () => {
    const graph = graphBody("vec3 p;\nf(vec3(1.0), p);\nfragColor = vec4(p, 1.0);", OUT);
    expect(find(graph, "p")?.layer).toBeGreaterThanOrEqual(0);
    expect(usersOf(graph, "f")).toEqual(["p"]);
  });

  it("inout 参数：写，也读", () => {
    const graph = graphBody("vec2 p = fragCoord * iTime * 2.0 * 3.0;\nswap(p);\nfragColor = vec4(p, p);", "void swap(inout vec2 a) { a = a.yx; }");
    expect(plain(get(graph, "p").tex[0])).toContain("p \\leftarrow \\mathrmswap(");
    expect(plain(get(graph, "p").tex[0])).toContain("\\mathrmiTime");
    expect(depsOf(graph, "p")).toEqual(["fragCoord"]);
    expect(helpersOf(graph, "p")).toEqual(["swap"]);
  });

  it("函数连着写同一个变量、又没法收成一个盒子：名字带行号分开，不会并成一个自己连自己", () => {
    const graph = graphBody(
      "vec3 col = vec3(fragCoord, iTime);\nfloat H = iTime * 2.0 * 3.0 * 4.0;\nstep3(col, H);\nstep3(col, H);\nstep3(col, H);\nfragColor = vec4(col, H);",
      "void step3(inout vec3 c, inout float h) { c *= h; h += c.x; }",
    );
    for (const node of graph.nodes) expect(node.deps, node.label).not.toContain(node.id);
    expect(new Set(graph.nodes.map((n) => n.label)).size).toBe(graph.nodes.length);
    expect(graph.nodes.filter((n) => /· 第 [45] 行$/.test(n.label)).length).toBeGreaterThan(0);
    expectLayered(graph);
  });

  it("函数写的全局变量：写它的盒子用到那个函数，函数调用的函数写的也算", () => {
    const graph = graphBody(
      "float t = trace(iTime);\nvec3 glow = vec3(accum) * 2.0 * 3.0 * 4.0;\nfragColor = vec4(glow, t);",
      "float accum;\nfloat inner(float x) { accum += x; return x; }\nfloat trace(float x) { accum = 0.0; return inner(x); }",
    );
    expect(helpersOf(graph, "accum")).toEqual(["trace"]);
    expect(plain(get(graph, "accum").tex[0])).toBe("\\mathrmaccum \\leftarrow \\mathrmtrace(\\mathrmiTime)");
    expect(depsOf(graph, "glow")).toEqual(["accum"]);
    expect(helpersOf(graph, "trace")).toEqual(["inner"]);
  });

  it("函数自己读 vUV：不是盒子，线连到用它的盒子上", () => {
    const graph = graphBody("float a = f(iTime) * 2.0;\nfragColor = vec4(a, a * a, a, 1.0);", "float g() { return vUV.x; }\nfloat f(float x) { return x * g(); }");
    expect(depsOf(graph, "a")).toEqual(["vUV"]);
    expect(depsOf(graph, "g")).toEqual(["vUV"]);
    expectLayered(graph);
  });

  it("没人写的全局变量和全局常量是常量", () => {
    const graph = graphBody("vec2 a = fragCoord * G * K;\nfragColor = vec4(a, a);", "float G = 2.0;\nconst float K = 3.0;");
    expect(get(graph, "a").kind).toBe("coordinate");
    expect(find(graph, "G")).toBeUndefined();
    expect(find(graph, "K")).toBeUndefined();
  });
});

describe("辅助函数", () => {
  it("循环和复杂 if 逐行显示，标注未折叠，不出独立盒子", () => {
    const graph = graphBody(
      "fragColor = vec4(f(iTime));",
      "float f(float x) {\n  float s = 0.0;\n  for (int i = 0; i < 3; i++) { s += x; if (s > 1.0) break; }\n  if (s > 2.0) { s = 1.0; return s; }\n  return s * 2.0;\n}",
    );
    const fn = get(graph, "f");
    expect(boxes(graph)).toEqual(["fragColor"]);
    expect(plain(fn.tex[0])).toBe("\\mathrmf(x) = 2 s");
    const code = fn.rows.filter((r): r is BlockRow => r.kind === "block");
    expect(code.map((r) => r.text)).toEqual(["for (int i = 0; i < 3; i++)", "if (s > 1.0)", "break;", "if (s > 2.0)", "return s;"]);
    expect(code.filter((r) => r.unfolded).map((r) => r.text)).toEqual(["for (int i = 0; i < 3; i++)", "if (s > 2.0)"]);
  });

  it("函数顶层的简单 if 写成分段函数", () => {
    const graph = graphBody("fragColor = vec4(f(iTime));", "float f(float x) {\n  float s = x;\n  if (s > 1.0) s = 1.0;\n  return s;\n}");
    const rows = get(graph, "f").rows as AssignRow[];
    expect(rows.map((r) => r.name)).toEqual(["s", "s"]);
    expect(plain(rows[1].tex)).toContain("1 & \\text若  s > 1 \\\\ s & \\text否则");
    expectRenders(graph);
  });

  it("没有返回值的函数只写调用的样子，out 参数标出来", () => {
    const graph = graphBody("vec2 p = fragCoord;\nswap(p);\nfragColor = vec4(p, p);", "void swap(inout vec2 a) { a = a.yx; }");
    expect(plain(get(graph, "swap").tex[0])).toBe("\\mathrmswap(\\mathrminout\\,a)");
  });

  it("重载共用一个盒子", () => {
    const graph = graphBody("fragColor = vec4(f(1.0), f(1.0, 2.0), 0.0, 1.0);", "float f(float a) { return a; }\nfloat f(float a, float b) { return a + b; }");
    expect(graph.nodes.filter((n) => n.label === "f")).toHaveLength(1);
    expect(get(graph, "f").tex).toHaveLength(2);
  });

  it("函数读的 uniform 是它的输入", () => {
    const graph = graphBody("fragColor = vec4(f());", "float f() { return iTime * T; }\n#define T iFrameRate");
    expect(inputsOf(graph, "f")).toEqual(["iFrameRate", "iTime"]);
  });
});

describe("出错和边界", () => {
  it("没有 mainImage：骨架和图都没有", () => {
    const outcome = buildFormula("void main() { fragColor = vec4(1.0); }");
    expect(outcome).toEqual({ ok: true, skeleton: null });
  });

  it("写到一半解析失败：和骨架一样报错", () => {
    expect(buildFormula(wrap("float a = ;")).ok).toBe(false);
  });

  it("只有注释：不算错", () => {
    expect(buildFormula("// 只有注释\n")).toEqual({ ok: true, skeleton: null });
  });

  it("结果能跨线程传：只有普通数据", () => {
    const graph = graphOf(liquidGlass);
    expect(structuredClone(graph)).toEqual(graph);
  });
});

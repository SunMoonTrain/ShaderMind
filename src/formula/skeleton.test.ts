import { describe, expect, it } from "vitest";
import katex from "katex";
import liquidGlass from "./liquid-glass.fixture.glsl?raw";
import { findRowAt, rowLabel, type AssignRow, type BlockRow, type Skeleton } from "./model";
import { buildSkeleton } from "./skeleton";

const wrap = (body: string, before = "") => `${before}\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;

function skeletonOf(source: string): Skeleton {
  const outcome = buildSkeleton(source);
  if (!outcome.ok) throw new Error(`解析失败：${outcome.message}`);
  if (!outcome.skeleton) throw new Error("没有 mainImage");
  return outcome.skeleton;
}

const assigns = (s: Skeleton) => s.rows.filter((r): r is AssignRow => r.kind === "assign");
const blocks = (s: Skeleton) => s.rows.filter((r): r is BlockRow => r.kind === "block");
/**
 * 去掉只为了不在括号中间折行加的花括号和 \allowbreak：这些测试看的是公式本身，折行另有测试。
 * 留下有意义的花括号：命令的参数、上下标、分式的分母（前一个字符是 ^ _ } 或者命令名）。
 */
function plain(tex: string): string {
  const text = tex.replace(/\\,\\allowbreak /g, "\\,").replace(/\\allowbreak /g, " ");
  let out = "";
  const closers: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      const next = text.slice(i + 1);
      const argument = out.endsWith("(") || out.endsWith(", ");
      const fence = /^(\(|\\lVert|\\lvert)/.test(next) && !/([\^_}]|\\[a-zA-Z]+)$/.test(out);
      const drop = argument || fence;
      closers.push(drop);
      if (!drop) out += c;
    } else if (c === "}") {
      if (!closers.pop()) out += c;
    } else out += c;
  }
  return out;
}

const texOf = (body: string, before = "") => assigns(skeletonOf(wrap(body, before))).map((r) => plain(r.tex));
const SUP = (n: number) => `^{\\textcolor{#888888}{(${n})}}`;

describe("液态玻璃的骨架", () => {
  const skeleton = skeletonOf(liquidGlass);
  const rows = assigns(skeleton);
  const byLabel = new Map(rows.map((r) => [rowLabel(r), r]));

  it("mainImage 里每个带初值的声明、每次赋值都有一行，顺序和代码一样；不带初值的 vec3 refr 没有行", () => {
    expect(rows.map(rowLabel)).toEqual([
      "scale",
      "uv",
      "center⁽¹⁾",
      "center⁽²⁾",
      "p",
      "d",
      "px",
      "col⁽¹⁾",
      "sh",
      "col⁽²⁾",
      "e",
      "n⁽¹⁾",
      "n⁽²⁾",
      "depth",
      "k",
      "c⁽¹⁾",
      "disp",
      "sp",
      "refr",
      "c⁽²⁾",
      "glass⁽¹⁾",
      "glass⁽²⁾",
      "L",
      "spec",
      "band",
      "glass⁽³⁾",
      "glass⁽⁴⁾",
      "glass⁽⁵⁾",
      "mask",
      "col⁽³⁾",
      "col⁽⁴⁾",
      "fragColor",
    ]);
  });

  it("编号从 1 连续发，每行都带源码范围，范围正好是这条语句（含分号）", () => {
    expect(rows.map((r) => r.id)).toEqual(rows.map((_, i) => i + 1));
    const d = byLabel.get("d")!;
    expect(liquidGlass.slice(d.from, d.to)).toBe("float d = sdGlass(p);");
    const col2 = byLabel.get("col⁽²⁾")!;
    expect(liquidGlass.slice(col2.from, col2.to)).toBe("col *= 1.0 - 0.30 * smoothstep(0.18, -0.02, sh);");
    const n1 = byLabel.get("n⁽¹⁾")!;
    expect(liquidGlass.slice(n1.from, n1.to)).toMatch(/^vec2 n = vec2\(sdGlass[\s\S]*sdGlass\(p - e\.yx\)\);$/);
  });

  it("翻译规则", () => {
    const tex = (label: string) => plain(byLabel.get(label)!.tex);
    expect(tex("d")).toBe("d = \\mathrm{sdGlass}(p)");
    expect(tex("uv")).toBe("\\mathrm{uv} = \\dfrac{2\\,\\mathrm{fragCoord} - \\mathrm{iResolution}_{xy}}{\\mathrm{scale}}");
    expect(tex("center⁽¹⁾")).toBe(`\\mathrm{center}${SUP(1)} = (0.35\\,\\sin(0.6\\,\\mathrm{iTime}), 0.22\\,\\cos(0.45\\,\\mathrm{iTime}))`);
    // #define 不展开，公式里显示名字
    expect(tex("depth")).toBe("\\mathrm{depth} = \\mathrm{clamp}\\left(\\dfrac{-d}{\\mathrm{EDGE\\_WIDTH}}, 0, 1\\right)");
    expect(tex("k")).toBe("k = (1 - \\mathrm{depth})^{2.5}");
    expect(tex("sp")).toBe("\\mathrm{sp} = \\mathrm{center} + 0.88\\,p - n\\,k\\,\\mathrm{REFRACT}\\,\\mathrm{disp}");
    expect(tex("refr")).toBe("\\mathrm{refr}_{c} = \\mathrm{bg}(\\mathrm{sp})_{c}");
    expect(tex("spec")).toBe("\\mathrm{spec} = \\max(n \\cdot L, 0)^{2} + 0.6\\,\\max(n \\cdot (-L), 0)^{2}");
    expect(tex("band")).toBe("\\mathrm{band} = \\mathrm{e}^{\\tfrac{-\\max(-d, 0)}{0.012}}");
    expect(tex("n⁽²⁾")).toBe(`n${SUP(2)} = \\dfrac{n}{\\lVert n \\rVert + 10^{-5}}`);
    expect(tex("L")).toBe("L = \\dfrac{(-0.6, 0.8)}{\\lVert (-0.6, 0.8) \\rVert}");
    expect(tex("fragColor")).toBe("\\mathrm{fragColor} = (\\mathrm{col}, 1)");
  });

  it("col 的四个版本：复合赋值写成 ←，mix 展开成线性插值", () => {
    expect(plain(byLabel.get("col⁽¹⁾")!.tex)).toBe(`\\mathrm{col}${SUP(1)} = \\mathrm{bg}(\\mathrm{uv})`);
    expect(plain(byLabel.get("col⁽²⁾")!.tex)).toBe(`\\mathrm{col}${SUP(2)} \\leftarrow \\mathrm{col}\\,(1 - 0.3\\,S(0.18, -0.02, \\mathrm{sh}))`);
    expect(plain(byLabel.get("col⁽³⁾")!.tex)).toBe(`\\mathrm{col}${SUP(3)} = (1 - \\mathrm{mask})\\,\\mathrm{col} + \\mathrm{mask}\\,\\mathrm{glass}`);
    expect(plain(byLabel.get("col⁽⁴⁾")!.tex)).toBe(`\\mathrm{col}${SUP(4)} = \\mathrm{clamp}(\\mathrm{col}, 0, 1)^{\\mathrm{vec3}(0.95)}`);
  });

  it("smoothstep 的参数顺序和代码一样，e0 > e1 也不交换", () => {
    expect(plain(byLabel.get("col⁽²⁾")!.tex)).toContain("S(0.18, -0.02, \\mathrm{sh})");
    expect(plain(byLabel.get("mask")!.tex)).toBe("\\mathrm{mask} = S(\\mathrm{px}, -\\mathrm{px}, d)");
  });

  it("循环原样显示并标注未折叠；if 只给出条件", () => {
    const structure = blocks(skeleton);
    expect(structure.map((b) => [b.text, b.unfolded, b.depth])).toEqual([
      ["if (iMouse.z > 0.0 || iMouse.xy != vec2(0.0))", false, 0],
      ["for (int c = 0; c < 3; c++)", true, 0],
    ]);
    expect(byLabel.get("center⁽²⁾")!.depth).toBe(1);
    expect(byLabel.get("disp")!.depth).toBe(1);
  });

  it("每一行 KaTeX 都能排版", () => {
    for (const row of rows) {
      expect(() => katex.renderToString(row.tex, { throwOnError: true, strict: "ignore" })).not.toThrow();
    }
  });

  it("探针：float、vec2、vec3 有按钮，vec4 和 int 没有；循环里的置灰", () => {
    const probeable = (label: string) => byLabel.get(label)!.probeable;
    expect(["d", "k", "depth", "col⁽¹⁾", "col⁽⁴⁾", "glass⁽²⁾", "uv", "p", "n⁽¹⁾", "n⁽²⁾"].every(probeable)).toBe(true);
    expect(["fragColor", "c⁽¹⁾"].some(probeable)).toBe(false);
    const disp = byLabel.get("disp")!;
    expect(disp.probeable).toBe(true);
    expect(disp.site).toBeNull();
    expect(disp.blocked).toContain("下一版支持");
    expect(byLabel.get("refr")!.blocked).toContain("下一版支持");
    expect(byLabel.get("d")!.site).not.toBeNull();
    expect(byLabel.get("d")!.blocked).toBeNull();
  });
});

describe("翻译规则：其余情况", () => {
  it("向量 × 向量写 ⊙，标量 × 向量并列，矩阵 × 向量并列", () => {
    expect(texOf("vec3 a = vec3(1.0); vec3 b = a * a;")[1]).toBe("b = a \\odot a");
    expect(texOf("vec3 a = vec3(1.0); float s = 2.0; vec3 b = s * a;")[2]).toBe("b = s\\,a");
    expect(texOf("vec2 v = vec2(1.0); mat2 m = mat2(1.0); v = m * v;")[2]).toBe(`v${SUP(2)} = m\\,v`);
    // 标量夹在中间：a * s * b 先算 a * s（向量），再和 b 逐分量乘
    expect(texOf("vec3 a = vec3(1.0); float s = 2.0; vec3 b = a * s * a;")[2]).toBe("b = a\\,s \\odot a");
  });

  it("函数返回值和 #define 的类型也算数", () => {
    const before = "#define TINT vec3(1.0, 0.5, 0.2)\n#define GAIN 0.5\nvec3 f(vec2 p) { return vec3(p, 1.0); }";
    const rows = texOf("vec3 a = TINT * f(fragCoord); vec3 b = a * GAIN; vec3 c = a * sin(a);", before);
    expect(rows[0]).toBe("a = \\mathrm{TINT} \\odot \\mathrm{f}(\\mathrm{fragCoord})");
    expect(rows[1]).toBe("b = a\\,\\mathrm{GAIN}");
    expect(rows[2]).toBe("c = a \\odot \\sin(a)");
  });

  it("结构体字段、函数原型、数组元素的类型也算数", () => {
    const before = "struct P { vec2 a; float b; vec3 c[2]; };\nvec3 f(vec2 p);\nuniform vec2 extra[3];";
    const rows = texOf("P q; vec2 u = q.a * q.a; vec2 v = q.a * q.b; vec3 w = f(q.a) * f(q.a); vec3 x = q.c[1] * q.c[0]; vec2 y = extra[0] * extra[1]; float z = extra[0].x * extra[1].y;", before);
    expect(rows[0]).toBe("u = q_{a} \\odot q_{a}");
    expect(rows[1]).toBe("v = q_{a}\\,q_{b}");
    expect(rows[2]).toBe("w = \\mathrm{f}(q_{a}) \\odot \\mathrm{f}(q_{a})");
    expect(rows[3]).toBe("x = {q_{\\mathrm{c}}}_{1} \\odot {q_{\\mathrm{c}}}_{0}");
    expect(rows[4]).toBe("y = \\mathrm{extra}_{0} \\odot \\mathrm{extra}_{1}");
    expect(rows[5]).toBe("z = {\\mathrm{extra}_{0}}_{x}\\,{\\mathrm{extra}_{1}}_{y}");
  });

  it("重载：按参数选返回类型", () => {
    const before = "float g(float a) { return a; }\nvec2 g(vec2 a) { return a; }";
    const rows = texOf("vec2 v = vec2(1.0); vec2 u = g(v) * v; vec2 w = g(1.0) * v;", before);
    expect(rows[1]).toBe("u = \\mathrm{g}(v) \\odot v");
    expect(rows[2]).toBe("w = \\mathrm{g}(1)\\,v");
  });

  it("#define V vec2 这样的类型别名：按 vec2 算，公式里不展开名字以外的东西", () => {
    const rows = texOf("V a = V(1.0, 2.0); V b = a * a; R c = 2.0;", "#define V vec2\n#define R float");
    expect(rows[0]).toBe("a = (1, 2)");
    expect(rows[1]).toBe("b = a \\odot a");
    expect(assigns(skeletonOf(wrap("R c = 2.0;", "#define R float")))[0].probeable).toBe(true);
  });

  it("括号只在需要时才加", () => {
    expect(texOf("float a = 1.0; float b = (a + 1.0) * 2.0;")[1]).toBe("b = 2\\,(a + 1)");
    expect(texOf("float a = 1.0; float b = (a * 2.0) + 1.0;")[1]).toBe("b = 2\\,a + 1");
    expect(texOf("float a = 1.0; float b = a - (a + 1.0);")[1]).toBe("b = a - (a + 1)");
    expect(texOf("float a = 1.0; float b = a + (a + 1.0);")[1]).toBe("b = a + a + 1");
    expect(texOf("float a = 1.0; float b = (a + 1.0) / (a - 1.0);")[1]).toBe("b = \\dfrac{a + 1}{a - 1}");
    expect(texOf("float a = 1.0; float b = -(a + 1.0);")[1]).toBe("b = -(a + 1)");
    expect(texOf("float a = 1.0; float b = a * -a;")[1]).toBe("b = -a\\,a");
    expect(texOf("float a = 1.0; float b = pow(a * 2.0, 3.0);")[1]).toBe("b = (2\\,a)^{3}");
    expect(texOf("float a = 1.0; float b = pow(a / 2.0, 3.0);")[1]).toBe("b = \\left(\\dfrac{a}{2}\\right)^{3}");
    expect(texOf("vec2 v = vec2(1.0); vec2 u = v * (v - 1.0);")[1]).toBe("u = v \\odot (v - 1)");
  });

  it("点乘的结果再乘别的要加括号，长度、绝对值、分量下标", () => {
    expect(texOf("vec3 a = vec3(1.0); vec3 b = dot(a, a) * a;")[1]).toBe("b = (a \\cdot a)\\,a");
    expect(texOf("vec3 a = vec3(1.0); float b = length(a + 1.0);")[1]).toBe("b = \\lVert a + 1 \\rVert");
    expect(texOf("float a = 1.0; float b = abs(a - 1.0);")[1]).toBe("b = \\lvert a - 1 \\rvert");
    expect(texOf("vec3 a = vec3(1.0); float b = a.x + a.yz.x;")[1]).toBe("b = a_{x} + {a_{yz}}_{x}");
    expect(texOf("vec2 s = iChannelResolution[0].xy;")[0]).toBe("s = {\\mathrm{iChannelResolution}_{0}}_{xy}");
  });

  it("连续的下标和后缀：赋值左边、a.x++", () => {
    expect(texOf("vec3 a[2]; a[1].x = 1.0;")[0]).toBe("{a_{1}}_{x} = 1");
    expect(texOf("vec3 a = vec3(1.0); a.x++;")[1]).toBe(`a${SUP(2)}_{x} \\leftarrow a_{x} + 1`);
    expect(assigns(skeletonOf(wrap("vec3 a = vec3(1.0); a.x++;")))[1].name).toBe("a");
    // 类型跟着后缀走：a.xy 是向量，a.xy.x 是标量
    expect(texOf("vec3 a = vec3(1.0); vec2 b = a.xy * a.yz;")[1]).toBe("b = a_{xy} \\odot a_{yz}");
    expect(texOf("vec3 a = vec3(1.0); vec3 b = a.xy.x * a;")[1]).toBe("b = {a_{xy}}_{x}\\,a");
  });

  it("mix 的 t 是向量时用 ⊙，选择型的 mix 不展开", () => {
    expect(texOf("vec2 a = vec2(1.0); vec2 b = mix(a, a, a);")[1]).toBe("b = (1 - a) \\odot a + a \\odot a");
    expect(texOf("vec2 a = vec2(1.0); bvec2 s = bvec2(true); vec2 b = mix(a, a, s);")[2]).toBe("b = \\mathrm{mix}(a, a, s)");
  });

  it("复合赋值", () => {
    const rows = texOf("float g = 1.0; g += 2.0; g -= g + 1.0; g *= g + 1.0; g /= 2.0; g++; --g;");
    expect(rows.slice(1)).toEqual([
      `g${SUP(2)} \\leftarrow g + 2`,
      `g${SUP(3)} \\leftarrow g - (g + 1)`,
      `g${SUP(4)} \\leftarrow g\\,(g + 1)`,
      `g${SUP(5)} \\leftarrow \\dfrac{g}{2}`,
      `g${SUP(6)} \\leftarrow g + 1`,
      `g${SUP(7)} \\leftarrow g - 1`,
    ]);
    expect(texOf("vec3 c = vec3(1.0); c.xy *= c.xy;")[1]).toBe(`c${SUP(2)}_{xy} \\leftarrow c_{xy} \\odot c_{xy}`);
  });

  it("数字：去掉多余的零，科学计数法", () => {
    expect(texOf("float a = 0.30 + .5 + 1. + 2.50 + 10.0 + 0.0;")[0]).toBe("a = 0.3 + 0.5 + 1 + 2.5 + 10 + 0");
    expect(texOf("float a = 2.0e-3; float b = 1e3;")).toEqual(["a = 2 \\times 10^{-3}", "b = 10^{3}"]);
  });

  it("不认识的写法照抄，不会让 KaTeX 报错", () => {
    const rows = texOf("float a[2] = float[2](1.0, 2.0); int n = a.length();");
    expect(rows).toHaveLength(2);
    for (const tex of rows) expect(() => katex.renderToString(tex, { throwOnError: true, strict: "ignore" })).not.toThrow();
  });
});

describe("折行", () => {
  /** KaTeX 排版后能在哪里断开：每一段是一个 katex-base（文字里去掉空白和零宽字符） */
  const segments = (tex: string) =>
    katex
      .renderToString(tex, { output: "html", strict: "ignore", throwOnError: true })
      .split('<span class="katex-base">')
      .slice(1)
      .map((html) => html.replace(/<[^>]*>/g, "").replace(/[\s\u200b]/g, ""));
  const rows = assigns(skeletonOf(liquidGlass));
  const row = (label: string) => rows.find((r) => rowLabel(r) === label)!.tex;

  it("括号和函数参数中间不断开，只在最外层的运算符、乘积的因子、参数之间断开", () => {
    expect(segments(row("disp"))).toEqual(["disp=", "1+", "3", "float(c−1)", "ABERRATION"]);
    expect(segments(row("col⁽²⁾"))).toEqual(["col(2)←", "col", "(1−0.3S(0.18,−0.02,sh))"]);
    expect(segments(row("n⁽¹⁾"))).toEqual(["n(1)=", "(sdGlass(p+exy)−sdGlass(p−exy),", "sdGlass(p+eyx)−sdGlass(p−eyx))"]);
  });
});

describe("结构", () => {
  it("一条声明里的多个变量各占一行；x = y = 0 是 y 在前", () => {
    expect(texOf("float a = 1.0, b = 2.0;")).toEqual(["a = 1", "b = 2"]);
    expect(texOf("float x; float y; x = y = 0.0;")).toEqual(["y = 0", "x = y"]);
    expect(texOf("float x; float y; x = 1.0, y = 2.0;")).toEqual(["x = 1", "y = 2"]);
  });

  it("没有赋值的结构行不显示；有 else 时 if 留着", () => {
    expect(blocks(skeletonOf(wrap("if (fragCoord.x > 0.0) discard;")))).toEqual([]);
    const s = skeletonOf(wrap("float a; if (fragCoord.x > 0.0) discard; else a = 1.0;"));
    expect(blocks(s).map((b) => b.text)).toEqual(["if (fragCoord.x > 0.0)", "else"]);
  });

  it("while、do、switch", () => {
    const s = skeletonOf(
      wrap("float x = 0.0; int k = 1; while (x < 1.0) x += 0.1; do { x -= 0.1; } while (x > 0.0); switch (k) { case 1: x = 1.0; break; default: x = 2.0; }"),
    );
    expect(blocks(s).map((b) => [b.text, b.unfolded])).toEqual([
      ["while (x < 1.0)", true],
      ["do … while (x > 0.0)", true],
      ["switch (k)", false],
      ["case 1:", false],
      ["default:", false],
    ]);
  });

  it("写在函数里的预处理指令也能解析，位置不变；#if 块里的探针置灰", () => {
    const source = wrap("float a = 1.0;\n#ifdef HQ\n    float b = 2.0;\n#endif\n    float c = 3.0;");
    const rows = assigns(skeletonOf(source));
    expect(rows.map((r) => r.name)).toEqual(["a", "b", "c"]);
    expect(source.slice(rows[2].from, rows[2].to)).toBe("float c = 3.0;");
    expect(rows[0].blocked).toBeNull();
    expect(rows[1].blocked).toContain("#if");
    expect(rows[1].site).toBeNull();
    expect(rows[2].blocked).toBeNull();
  });

  it("参数名不叫 fragColor 时用实际的名字", () => {
    const s = skeletonOf("void mainImage(out vec4 O, in vec2 U) { float a = U.x; O = vec4(a); }");
    expect(s.outParam).toBe("O");
  });

  it("第一个参数不是 vec4 时探针置灰", () => {
    const rows = assigns(skeletonOf("void mainImage(in vec2 U, out vec4 O) { float a = U.x; O = vec4(a); }"));
    expect(rows[0].blocked).toContain("vec4");
  });

  it("写在条件里的赋值有一行，但探针没有插入点", () => {
    const rows = assigns(skeletonOf(wrap("float t; if ((t = fragCoord.x) > 0.0) { t = 1.0; }")));
    expect(plain(rows[0].tex)).toBe(`t${SUP(1)} = \\mathrm{fragCoord}_{x}`);
    expect(rows[0].blocked).toContain("条件");
    expect(rows[1].blocked).toBeNull();
  });

  it("作用域：里层同名变量是另一个类型时按里层算；版本按名字数，标签不会重复", () => {
    const rows = assigns(skeletonOf(wrap("float d = 1.0; { vec3 d = vec3(1.0); d = d * d; } d += 1.0;")));
    expect(rows.map(rowLabel)).toEqual(["d⁽¹⁾", "d⁽²⁾", "d⁽³⁾", "d⁽⁴⁾"]);
    expect(plain(rows[2].tex)).toBe(`d${SUP(3)} = d \\odot d`);
    expect(plain(rows[3].tex)).toBe(`d${SUP(4)} \\leftarrow d + 1`);
  });

  it("数组不能探针", () => {
    const rows = assigns(skeletonOf(wrap("float a[2]; a[0] = 1.0;")));
    expect(rows[0].probeable).toBe(false);
  });
});

describe("解析结果", () => {
  it("写到一半：返回失败和位置，不抛异常", () => {
    const broken = liquidGlass.replace("float d = sdGlass(p);", "float d = sdGlass(p)");
    const outcome = buildSkeleton(broken);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.line).toBeGreaterThan(0);
    expect(buildSkeleton("void mainImage(out vec4 f, in vec2 c) { float d = ").ok).toBe(false);
  });

  it("没有 mainImage、只有注释、空文档：不算失败，骨架为空", () => {
    expect(buildSkeleton("void main() { fragColor = vec4(1.0); }")).toEqual({ ok: true, skeleton: null });
    expect(buildSkeleton("// 只有注释\n/* 还有这个 */\n")).toEqual({ ok: true, skeleton: null });
    expect(buildSkeleton("")).toEqual({ ok: true, skeleton: null });
  });

  it("换行是 CRLF 时位置也对", () => {
    const source = wrap("float a = 1.0;\n    float b = 2.0;").replace(/\n/g, "\r\n");
    const rows = assigns(skeletonOf(source));
    expect(source.slice(rows[1].from, rows[1].to)).toBe("float b = 2.0;");
  });
});

describe("光标 → 公式行", () => {
  const skeleton = skeletonOf(liquidGlass);
  const at = (needle: string, offset = 0) => {
    const i = liquidGlass.indexOf(needle);
    expect(i).toBeGreaterThanOrEqual(0);
    return i + offset;
  };
  const labelAt = (pos: number) => {
    const row = findRowAt(skeleton.rows, liquidGlass, pos);
    return row ? rowLabel(row) : null;
  };

  it("光标在语句里的任何位置，包括分号后面", () => {
    const pos = at("float d = sdGlass(p);");
    expect(labelAt(pos)).toBe("d");
    expect(labelAt(pos + 12)).toBe("d");
    expect(labelAt(pos + "float d = sdGlass(p);".length)).toBe("d");
  });

  it("光标停在这行的行首缩进或行尾注释上也算这一行", () => {
    const lineStart = liquidGlass.lastIndexOf("\n", at("float d = sdGlass(p);")) + 1;
    expect(labelAt(lineStart)).toBe("d");
    expect(labelAt(at("// 越靠近边缘折射越强", 3))).toBe("k");
  });

  it("换行的语句：光标在第二行也算", () => {
    expect(labelAt(at("sdGlass(p + e.yx) - sdGlass(p - e.yx)", 5))).toBe("n⁽¹⁾");
  });

  it("循环里的语句、循环头里的声明", () => {
    expect(labelAt(at("float disp ="))).toBe("disp");
    expect(labelAt(at("int c = 0", 4))).toBe("c⁽¹⁾");
    expect(labelAt(at("c++", 1))).toBe("c⁽²⁾");
  });

  it("空行、注释行、辅助函数里：没有对应的行", () => {
    expect(labelAt(at("// 投影（略向下偏移）", 2))).toBeNull();
    expect(labelAt(at("float t = iTime;", 3))).toBeNull();
    expect(labelAt(at("float sdGlass(vec2 p)", 3))).toBeNull();
  });

  it("x = y = 0：最内层是 y，外面是 x", () => {
    const source = wrap("float x; float y; x = y = 0.0;");
    const s = skeletonOf(source);
    const find = (pos: number) => (findRowAt(s.rows, source, pos) as AssignRow).name;
    const start = source.indexOf("x = y");
    expect(find(start)).toBe("x");
    expect(find(start + 4)).toBe("y");
  });
});

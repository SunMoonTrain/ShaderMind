import { describe, expect, it } from "vitest";
import liquidGlass from "./liquid-glass.fixture.glsl?raw";
import { rowLabel, type AssignRow, type Skeleton } from "./model";
import { buildProbeSource } from "./probe";
import { buildSkeleton } from "./skeleton";

function setup(source: string) {
  const outcome = buildSkeleton(source);
  if (!outcome.ok || !outcome.skeleton) throw new Error("解析失败");
  const skeleton: Skeleton = outcome.skeleton;
  const rows = skeleton.rows.filter((r): r is AssignRow => r.kind === "assign");
  const row = (label: string) => rows.find((r) => rowLabel(r) === label)!;
  const probe = (label: string) => buildProbeSource(source, skeleton, row(label));
  return { row, probe };
}

const wrap = (body: string) => `void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;

describe("探针版代码", () => {
  const glass = setup(liquidGlass);

  it("插在用户点的那个版本后面，不是最后一次赋值", () => {
    expect(glass.probe("d")).toContain("float d = sdGlass(p); fragColor = _viz(d); return;");
    expect(glass.probe("col⁽²⁾")).toContain("smoothstep(0.18, -0.02, sh); fragColor = _viz(col); return;");
    expect(glass.probe("col⁽²⁾")).not.toContain("mix(col, glass, mask); fragColor");
    expect(glass.probe("col⁽³⁾")).toContain("col = mix(col, glass, mask); fragColor = _viz(col); return;");
    expect(glass.probe("col⁽¹⁾")).toContain("vec3 col = bg(uv); fragColor = _viz(col); return;");
  });

  it("行数不变：探针版的编译错误行号和编辑器一致", () => {
    for (const label of ["d", "col⁽¹⁾", "col⁽⁴⁾", "k"]) {
      expect(glass.probe(label).split("\n").length).toBe(liquidGlass.split("\n").length);
    }
  });

  it("vec2 也能探：插入点一样，_viz 有 vec2 的重载，长度为 0 时先画黑色", () => {
    const code = glass.probe("n⁽²⁾");
    expect(code).toContain("n = n / (length(n) + 1e-5); fragColor = _viz(n); return;");
    expect(code).toContain("vec4 _viz(vec2 v) {");
    expect(code).toContain("if (l < 1e-8) return vec4(0.0, 0.0, 0.0, 1.0);");
    expect(code.split("\n").length).toBe(liquidGlass.split("\n").length);
  });

  it("_viz 定义在 mainImage 前面，用户代码其余部分一个字不动", () => {
    const code = glass.probe("d");
    const viz = code.indexOf("vec4 _viz(float v)");
    expect(viz).toBeGreaterThan(0);
    expect(viz).toBeLessThan(code.indexOf("void mainImage"));
    const restored = code
      .replace(/vec4 _viz\(float v\).*vec4 _viz\(vec4 v\) \{ return vec4\(v\.rgb, 1\.0\); \} /, "")
      .replace(" fragColor = _viz(d); return;", "");
    expect(restored).toBe(liquidGlass);
  });

  it("名字里不能有连续两个下划线：WebGL 不让编译", () => {
    expect(glass.probe("d")).not.toContain("__");
  });

  it("if 块里的语句：插入语句在同一个块里", () => {
    const source = wrap("float a = 0.0;\nif (fragCoord.x > 0.0) {\n  a = 1.0;\n  a *= 2.0;\n}\nfragColor = vec4(a);");
    const code = setup(source).probe("a⁽²⁾");
    expect(code).toContain("{\n  a = 1.0; fragColor = _viz(a); return;\n  a *= 2.0;\n}");
  });

  it("不带花括号的 if / else 分支：包一层花括号，否则 return 会跑到 if 外面", () => {
    const source = wrap("float a = 0.0;\nif (fragCoord.x > 0.0) a = 1.0; else a = 2.0;\nfragColor = vec4(a);");
    const { probe } = setup(source);
    expect(probe("a⁽²⁾")).toContain("if (fragCoord.x > 0.0) { a = 1.0; fragColor = _viz(a); return; } else a = 2.0;");
    expect(probe("a⁽³⁾")).toContain("else { a = 2.0; fragColor = _viz(a); return; }");
    expect(probe("a⁽¹⁾")).toContain("float a = 0.0; fragColor = _viz(a); return;\nif");
  });

  it("switch 分支里的语句", () => {
    const source = wrap("float a = 0.0; int k = 1;\nswitch (k) { case 1: a = 1.0; break; default: a = 2.0; }\nfragColor = vec4(a);");
    expect(setup(source).probe("a⁽²⁾")).toContain("case 1: a = 1.0; fragColor = _viz(a); return; break;");
  });

  it("参数名不叫 fragColor：写到实际的参数上（写到全局的 fragColor 会被入口函数覆盖）", () => {
    const source = "void mainImage(out vec4 O, in vec2 U) { float a = U.x; O = vec4(a); }";
    expect(setup(source).probe("a")).toContain("float a = U.x; O = _viz(a); return;");
  });

  it("用户代码里已经有 _viz：换一个名字", () => {
    const source = `float _viz = 1.0;\n${wrap("float a = _viz; fragColor = vec4(a);")}`;
    const code = setup(source).probe("a");
    expect(code).toContain("float a = _viz; fragColor = _viz1(a); return;");
    expect(code).toContain("vec4 _viz1(float v)");
  });

  it("多个变量的声明：插在整条声明后面", () => {
    const source = wrap("float a = 1.0, b = 2.0;\nfragColor = vec4(a + b);");
    expect(setup(source).probe("a")).toContain("float a = 1.0, b = 2.0; fragColor = _viz(a); return;");
  });
});

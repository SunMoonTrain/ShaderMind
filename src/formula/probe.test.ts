import { describe, expect, it } from "vitest";
import { buildFormula } from "./graph";
import liquidGlass from "./liquid-glass.fixture.glsl?raw";
import { findProbe, probeTargets, rowLabel, rowProbe, type AssignRow, type ProbeTarget } from "./model";
import { findPeek } from "./peek";
import { buildPreviewSource, buildProbeSource, takePasses, targetLines } from "./probe";

function setup(source: string) {
  const outcome = buildFormula(source);
  if (!outcome.ok || !outcome.skeleton) throw new Error("解析失败");
  const { skeleton } = outcome;
  const rows = skeleton.rows.filter((r): r is AssignRow => r.kind === "assign");
  const target = (label: string) => rowProbe(rows.find((r) => rowLabel(r) === label)!);
  const probe = (label: string) => buildProbeSource(source, skeleton, target(label)).code;
  const preview = (targets: ProbeTarget[] = probeTargets(skeleton)) => buildPreviewSource(source, skeleton, targets, "opaque").code;
  return { skeleton, target, probe, preview };
}

const wrap = (body: string) => `void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;
/** 去掉插进去的东西 */
const restore = (code: string) =>
  code
    .slice(0, code.lastIndexOf("\nvoid main() {"))
    .replace(/uniform (vec3|int) _fv.*?(?=void mainImage)/, "")
    .replace(/ _fvR\(\d+, [\w.]+\);/g, "");

describe("大预览的探针", () => {
  const glass = setup(liquidGlass);

  it("插在用户点的那个版本后面，不是最后一次赋值；只记录，不提前返回", () => {
    expect(glass.probe("d")).toContain("float d = sdGlass(p); _fvR(0, d);");
    expect(glass.probe("col⁽²⁾")).toContain("smoothstep(0.18, -0.02, sh); _fvR(0, col);");
    expect(glass.probe("col⁽³⁾")).toContain("col = mix(col, glass, mask); _fvR(0, col);");
    expect(glass.probe("col⁽¹⁾").match(/ _fvR\(0, /g)).toHaveLength(1);
    expect(glass.probe("d").match(/return;/g)).toBeNull();
  });

  it("用户的代码一个字不动，行号不变；加的东西在 mainImage 前面和最后", () => {
    for (const label of ["d", "col⁽¹⁾", "col⁽⁴⁾", "k", "n⁽²⁾"]) {
      const code = glass.probe(label);
      expect(restore(code)).toBe(liquidGlass);
      const lineOf = (text: string, part: string) => text.slice(0, text.indexOf(part)).split("\n").length;
      expect(lineOf(code, "fragColor = vec4(col, 1.0)")).toBe(lineOf(liquidGlass, "fragColor = vec4(col, 1.0)"));
    }
  });

  it("没走到的像素画斜条纹，不是原画面；NaN 画品红", () => {
    const code = glass.probe("d");
    expect(code).toContain("if (_fvp_v.a == 0.0) _fvp_c = vec3(mod(");
    expect(code).toContain("floatBitsToUint(_fvp_v.x)");
    expect(code).toContain("_fvp_c = vec3(1.0, 0.0, 1.0);");
  });

  it("名字里没有连续两个下划线：WebGL 不让编译", () => {
    expect(glass.probe("d") + glass.preview()).not.toContain("__");
  });

  it("用户代码里已经有这个前缀：换一个", () => {
    const code = setup(`float _fvR = 1.0;\n${wrap("float a = _fvR; fragColor = vec4(a);")}`).probe("a");
    expect(code).toContain("float a = _fvR; _fv1xR(0, a);");
    expect(code).toContain("void _fv1xR(int _fv1xi, float _fv1xv)");
  });

  it("用户自己写了 main()：改个名字照样调用，不会有两个入口", () => {
    const code = setup(`${wrap("float a = gl_FragCoord.x; fragColor = vec4(a);")}void main() { mainImage(fragColor, gl_FragCoord.xy); }\n`).probe("a");
    expect(code).toContain("void _fvMain() { mainImage(fragColor, gl_FragCoord.xy); }");
    expect(code.match(/void main\(/g)).toHaveLength(1);
    expect(code).toContain("_fvMain(); color = fragColor;");
  });
});

describe("插入点", () => {
  it("if 块里的语句：插在同一个块里", () => {
    const source = wrap("float a = 0.0;\nif (fragCoord.x > 0.0) {\n  a = 1.0;\n  a *= 2.0;\n}\nfragColor = vec4(a);");
    expect(setup(source).probe("a⁽²⁾")).toContain("{\n  a = 1.0; _fvR(0, a);\n  a *= 2.0;\n}");
  });

  it("不带花括号的分支：包一层花括号，否则记录会跑到 if 外面", () => {
    const source = wrap("float a = 0.0;\nif (fragCoord.x > 0.0) a = 1.0; else a = 2.0;\nfragColor = vec4(a);");
    const { probe, preview, target } = setup(source);
    expect(probe("a⁽²⁾")).toContain("if (fragCoord.x > 0.0) { a = 1.0; _fvR(0, a); } else a = 2.0;");
    expect(probe("a⁽³⁾")).toContain("else { a = 2.0; _fvR(0, a); }");
    expect(preview([target("a⁽²⁾"), target("a⁽³⁾")])).toContain("if (fragCoord.x > 0.0) { a = 1.0; _fvR(0, a); } else { a = 2.0; _fvR(1, a); }");
  });

  it("一句话同时是里外两层分支的结尾：先收里面的花括号，再写外面的", () => {
    const source = wrap("float a = 0.0;\nif (fragCoord.x > 0.0) if (fragCoord.y > 0.0) a = 1.0;\nfragColor = vec4(a);");
    const inner = setup(source).target("a⁽²⁾");
    const at = inner.site!.at;
    const outer = { ...inner, site: { at, wrapFrom: source.indexOf("if (fragCoord.y") } };
    const after = { ...inner, site: { at, wrapFrom: null } };
    expect(setup(source).preview([after, outer, inner])).toContain(
      "if (fragCoord.x > 0.0) { if (fragCoord.y > 0.0) { a = 1.0; _fvR(2, a); } _fvR(1, a); } _fvR(0, a);",
    );
  });

  it("switch 分支里的语句", () => {
    const source = wrap("float a = 0.0; int k = 1;\nswitch (k) { case 1: a = 1.0; break; default: a = 2.0; }\nfragColor = vec4(a);");
    expect(setup(source).probe("a⁽²⁾")).toContain("case 1: a = 1.0; _fvR(0, a); break;");
  });

  it("一条声明里有几个变量：都插在整条声明后面", () => {
    expect(setup(wrap("float a = 1.0, b = 2.0;\nfragColor = vec4(a + b);")).preview()).toMatch(/float a = 1\.0, b = 2\.0; _fvR\(\d, a\); _fvR\(\d, b\);/);
  });

  it("#if 和 #else 各写一份：都插，用同一个编号", () => {
    const { skeleton, preview } = setup(wrap("#if 1\nfloat d = iTime;\n#else\nfloat d = 2.0;\n#endif\nfragColor = vec4(d);"));
    const d = skeleton.graph!.nodes.find((node) => node.label === "d")!.probe!;
    const code = preview([d]);
    expect(code).toContain("float d = iTime; _fvR(0, d);");
    expect(code).toContain("float d = 2.0; _fvR(0, d);");
  });

  it("报错时按行号找得到是哪个量", () => {
    const { skeleton } = setup(wrap("#if 1\nfloat d = iTime;\n#else\nfloat d = 2.0;\n#endif\nfragColor = vec4(d);"));
    const d = skeleton.graph!.nodes.find((node) => node.label === "d")!.probe!;
    expect(targetLines(wrap("#if 1\nfloat d = iTime;\n#else\nfloat d = 2.0;\n#endif\nfragColor = vec4(d);"), d)).toEqual([3, 5]);
  });
});

describe("节点预览：一份代码装下所有的量", () => {
  const glass = setup(liquidGlass);

  it("每个量一个编号，只记编号对得上的", () => {
    const targets = probeTargets(glass.skeleton);
    const code = glass.preview();
    expect(new Set(targets.map((t) => t.key)).size).toBe(targets.length);
    const index = targets.findIndex((t) => t.key === "d#1");
    expect(code).toContain(`float d = sdGlass(p); _fvR(${index}, d);`);
    expect(code).toContain("uniform int _fvI;");
    expect(code).toContain("if (_fvi == _fvI) _fvV = vec4(_fvv, 0.0, 0.0, 1.0);");
    expect(restore(code)).toBe(liquidGlass);
  });

  it("坐标按大预览算：mainImage 收到的、代码里直接写的 gl_FragCoord 都换算", () => {
    const code = setup(wrap("vec2 a = gl_FragCoord.xy;\nfragColor = vec4(a, fragCoord);")).preview();
    expect(code).toContain("mainImage(color, (floor(vUV * iResolution.xy) + 0.5));");
    expect(code).toContain("vec2 a = vec4((floor(vUV * iResolution.xy) + 0.5), gl_FragCoord.zw).xy;");
  });

  it("透明的课：棋盘格也按大预览的坐标画", () => {
    const { code } = buildPreviewSource(liquidGlass, glass.skeleton, [], "checker");
    expect(code).toContain("vec2 cell = floor((floor(vUV * iResolution.xy) + 0.5) / 8.0);");
  });

  it("fragCoord 插在 mainImage 开头", () => {
    const { skeleton, preview } = setup(wrap("fragColor = vec4(fragCoord, 0.0, 1.0);"));
    const target = findProbe(skeleton, "fragCoord#in")!;
    expect(preview([target])).toContain("in vec2 fragCoord) { _fvR(0, fragCoord);\n");
  });
});

it("takePasses：总圈数取绝对值最大的，a 还原成 1 和 0", () => {
  const values = new Float32Array([5, 0, 0, 3, 6, 0, 0, -7, 7, 0, 0, 0]);
  expect(takePasses(values)).toBe(7);
  expect([...values]).toEqual([5, 0, 0, 1, 6, 0, 0, 0, 7, 0, 0, 0]);
});

it("takePasses：模型模式里背景不是圈数，留着", () => {
  const values = new Float32Array([0, 0, 0, -1e6, 1, 0, 0, 7, 0, 0, 0, -3]);
  expect(takePasses(values, true)).toBe(7);
  expect([values[3], values[7], values[11]]).toEqual([-1e6, 1, 0]);
});

describe("模型模式的预览版", () => {
  const source = "vec2 at() { return gl_FragCoord.xy; }\nvoid mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {\nfloat a = at().x;\nfor (int i = 0; i < 3; i++) { a += pos.x; }\nfragColor = vec4(a);\n}\n";
  const target = (word: string): ProbeTarget => {
    const out = findPeek(source, "a", source.indexOf(word));
    if (out.kind !== "value") throw new Error(JSON.stringify(out));
    return out.target;
  };
  const build = (word: string) => {
    const out = findPeek(source, "a", source.indexOf(word));
    if (out.kind !== "value") throw new Error("找不到");
    return buildPreviewSource(source, out.skeleton, [target(word)], "opaque");
  };

  it("从 mainSurface 进去，写明是模型；屏幕坐标按小图的位置换算，行号不变", () => {
    const { code, model } = build("a = at");
    expect(model).toBe(true);
    expect(code).toContain("mainSurface(color, sm_position, normalize(sm_normal), vUV);");
    expect(code).toContain("return vec4((floor((gl_FragCoord.xy - sm_cell.xy) / sm_cell.zw * iResolution.xy) + 0.5), gl_FragCoord.zw).xy;");
    expect(code.split("\n")[2]).toBe("float a = at().x; _fvR(0, a);");
    expect(code).toContain("fragColor = clamp(color, 0.0, 1.0);");
    expect(build("a += pos").code).toContain("-min(float(_fvN), 99999.0)");
  });

  it("大预览的探针：也从 mainSurface 进去，屏幕坐标用原来的；vec3 能换成中灰为 0 的画法", () => {
    const code = "void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {\nvec3 a = pos + gl_FragCoord.x;\nfragColor = vec4(a, 1.0);\n}\n";
    const outcome = buildFormula(code);
    if (!outcome.ok || !outcome.skeleton) throw new Error("解析失败");
    const probe = buildProbeSource(code, outcome.skeleton, findProbe(outcome.skeleton, "a#1")!);
    expect(probe.model).toBe(true);
    expect(probe.code).toContain("mainSurface(color, sm_position, normalize(sm_normal), vUV);");
    expect(probe.code).toContain("vec3 a = pos + gl_FragCoord.x; _fvR(0, a);");
    expect(probe.code).toContain("clamp(_fvp_m > 5.5 ? 0.5 + 0.5 * _fvp_v.xyz / _fvp_a : _fvp_v.xyz, 0.0, 1.0)");
  });

  it("平面的不带 model", () => {
    expect(glassPreview()).not.toHaveProperty("model");
  });
  const glassPreview = () => {
    const outcome = buildFormula(liquidGlass);
    if (!outcome.ok) throw new Error("解析失败");
    return buildPreviewSource(liquidGlass, outcome.skeleton!, [], "opaque");
  };
});

describe("循环外的变量：生成的代码逐字锁定", () => {
  const source = wrap("float a = fragCoord.x;\nif (a > 1.0) a = 2.0;\nfragColor = vec4(a);");
  const { skeleton, target } = setup(source);
  const targets = [target("a⁽¹⁾"), target("a⁽²⁾")];
  it("节点预览", () => {
    expect(buildPreviewSource(source, skeleton, targets, "opaque")).toEqual({
      uniform: "_fvI",
      code: [
        "uniform int _fvI; vec4 _fvV = vec4(0.0); void _fvR(int _fvi, float _fvv) { if (_fvi == _fvI) _fvV = vec4(_fvv, 0.0, 0.0, 1.0); } void _fvR(int _fvi, vec2 _fvv) { if (_fvi == _fvI) _fvV = vec4(_fvv, 0.0, 1.0); } void _fvR(int _fvi, vec3 _fvv) { if (_fvi == _fvI) _fvV = vec4(_fvv, 1.0); } void _fvR(int _fvi, vec4 _fvv) { if (_fvi == _fvI) _fvV = vec4(_fvv.rgb, 1.0); if (-2 - _fvi == _fvI) _fvV = vec4(_fvv.a, 0.0, 0.0, 1.0); } void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
        "float a = fragCoord.x; _fvR(0, a);",
        "if (a > 1.0) { a = 2.0; _fvR(1, a); }",
        "fragColor = vec4(a);",
        "}",
        "",
        "void main() {",
        "  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);",
        "  mainImage(color, (floor(vUV * iResolution.xy) + 0.5));",
        "  if (_fvI != -1) { fragColor = _fvV; return; }",
        "  fragColor = vec4(color.rgb, 1.0);",
        "}",
        "",
      ].join("\n"),
    });
  });
  it("大预览的探针", () => {
    expect(buildProbeSource(source, skeleton, targets[1])).toEqual({
      uniform: "_fvP",
      code: [
        "uniform vec3 _fvP; vec4 _fvV = vec4(0.0); void _fvR(int _fvi, float _fvv) { _fvV = vec4(_fvv, 0.0, 0.0, 1.0); } void _fvR(int _fvi, vec2 _fvv) { _fvV = vec4(_fvv, 0.0, 1.0); } void _fvR(int _fvi, vec3 _fvv) { _fvV = vec4(_fvv, 1.0); } void _fvR(int _fvi, vec4 _fvv) { _fvV = vec4(_fvv.rgb, 1.0); } void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
        "float a = fragCoord.x;",
        "if (a > 1.0) { a = 2.0; _fvR(0, a); }",
        "fragColor = vec4(a);",
        "}",
        "",
        "void main() {",
        "  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);",
        "  mainImage(color, gl_FragCoord.xy);",
        "  vec4 _fvp_v = _fvV;",
        "  float _fvp_m = _fvP.x; float _fvp_a = _fvP.y; float _fvp_b = _fvP.z;",
        "  vec3 _fvp_c;",
        "  if (_fvp_v.a == 0.0) _fvp_c = vec3(mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 12.0) < 6.0 ? 0.36 : 0.25);",
        "  else if ((floatBitsToUint(_fvp_v.x) & 0x7f800000u) == 0x7f800000u) _fvp_c = vec3(1.0, 0.0, 1.0);",
        "  else { if (_fvp_m < 0.5) _fvp_c = vec3(0.15, 0.157, 0.176); else if (_fvp_m < 1.5) _fvp_c = vec3(_fvp_b > _fvp_a ? clamp((_fvp_v.x - _fvp_a) / (_fvp_b - _fvp_a), 0.0, 1.0) : 0.5); else _fvp_c = (_fvp_v.x < 0.0 ? vec3(0.15, 0.5, 1.0) : vec3(1.0, 0.55, 0.1)) * (_fvp_a > 0.0 ? min(abs(_fvp_v.x) / _fvp_a, 1.0) : 0.0); }",
        "  fragColor = vec4(_fvp_c, 1.0);",
        "}",
        "",
      ].join("\n"),
    });
  });
});

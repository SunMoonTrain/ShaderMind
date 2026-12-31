import { describe, expect, it } from "vitest";
import { findPeek, type PeekOutcome } from "./peek";
import { buildPreviewSource } from "./probe";

/** 代码里用 ‸ 标出双击的词的开头 */
function peek(marked: string): { out: PeekOutcome; source: string } {
  const pos = marked.indexOf("‸");
  const source = marked.replace("‸", "");
  const name = /^\w+/.exec(source.slice(pos))![0];
  return { out: findPeek(source, name, pos), source };
}
const main = (body: string, before = "") => `${before}\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;

/** 插进去记录的那句前后的代码 */
function around(marked: string): string {
  const { out, source } = peek(marked);
  if (out.kind !== "value") throw new Error(JSON.stringify(out));
  const code = buildPreviewSource(source, out.skeleton, [out.target], "opaque").code;
  return code.split("\n").find((line) => /_fvR\(0,/.test(line))!.trim().replace(/\s+/g, " ");
}
const reason = (marked: string) => {
  const { out } = peek(marked);
  return out.kind === "blocked" ? out.reason : out.kind;
};
const info = (marked: string) => {
  const { out } = peek(marked);
  return out.kind === "none" ? null : out.info;
};

describe("看什么时候的值", () => {
  it("被赋值的看算完的，用到的看这条语句之前的", () => {
    const body = (line: string) => main(`vec3 col = vec3(1.0);\n${line}\nfragColor = vec4(col, 1.0);`);
    expect(around(body("‸col = mix(col, vec3(0.0), 0.5);"))).toBe("col = mix(col, vec3(0.0), 0.5); _fvR(0, col);");
    expect(around(body("col = mix(‸col, vec3(0.0), 0.5);"))).toBe("_fvR(0, col);col = mix(col, vec3(0.0), 0.5);");
    expect(info(body("‸col = col * 2.0;"))).toEqual({ type: "vec3", declared: 3, when: "col⁽²⁾，第 4 行算完的值" });
    expect(info(body("col = ‸col * 2.0;"))).toEqual({ type: "vec3", declared: 3, when: "第 4 行用到的值" });
  });
  it("声明、分量、+=、++、out 参数都算赋值", () => {
    expect(around(main("float ‸a = 1.0;"))).toBe("float a = 1.0; _fvR(0, a);");
    expect(around(main("vec2 a = vec2(0.0);\n‸a.x = 1.0;"))).toBe("a.x = 1.0; _fvR(0, a);");
    expect(around(main("float a = 1.0;\n‸a += 1.0;"))).toBe("a += 1.0; _fvR(0, a);");
    expect(around(main("float a = 1.0;\n‸a++;"))).toBe("a++; _fvR(0, a);");
    expect(around(main("vec3 a = vec3(1.0);\nf(fragCoord, ‸a);", "void f(vec2 p, inout vec3 c) { c *= p.x; }"))).toBe("f(fragCoord, a); _fvR(0, a);");
    expect(around(main("vec3 a = vec3(1.0);\nf(‸fragCoord, a);", "void f(vec2 p, inout vec3 c) { c *= p.x; }"))).toBe("_fvR(0, fragCoord);f(fragCoord, a);");
  });
  it("一条声明里好几个：后面用到前面刚声明的", () => {
    expect(around(main("float a = 1.0, b = ‸a;"))).toBe("float a = 1.0, b = a; _fvR(0, a);");
  });
  it("初值里的同名变量是外面那个", () => {
    expect(around(main("float x = 1.0;\n{\nfloat x = ‸x + 1.0;\n}"))).toBe("_fvR(0, x);float x = x + 1.0;");
  });
  it("if：条件里的插在 if 前面；不带花括号的分支包一层，读的提到整个 if 前面", () => {
    const at = (line: string) => main(`float a = 1.0;\n${line}`);
    expect(around(at("if (‸a > 0.0) a = 2.0;"))).toBe("_fvR(0, a);if (a > 0.0) a = 2.0;");
    expect(around(at("if (a > 0.0) ‸a = 2.0;"))).toBe("if (a > 0.0) { a = 2.0; _fvR(0, a); }");
    expect(around(at("if (a > 0.0) a = 2.0; else if (‸a < 0.0) a = 3.0;"))).toMatch(/^_fvR\(0, a\);if/);
    expect(around(at("if (a > 0.0) { a = 2.0; } else { a = ‸a + 3.0; }"))).toContain("else { _fvR(0, a);a = a + 3.0; }");
  });
  it("switch 里", () => {
    expect(around(main("float a = 1.0;\nswitch (1) { case 0: a = 2.0; break; default: ‸a = 3.0; }"))).toContain("a = 3.0; _fvR(0, a);");
  });
  it("return 里读的", () => {
    expect(around(main("float a = 1.0;\nif (a > 0.0) { fragColor = vec4(‸a); return; }"))).toContain("{ _fvR(0, a);fragColor");
  });
});

describe("全局的", () => {
  it("常量在哪里双击都看得到，包括函数和循环里", () => {
    const C = "const float R = 0.5;\nfloat f(float p) { return p * R; }";
    for (const source of [main("float a = R;", C.replace("float R", "float ‸R")), main("float a = R;", C.replace("* R", "* ‸R")), main("for (int i = 0; i < 3; i++) { float a = ‸R; }", C)]) {
      expect(around(source)).toContain("_fvR(0, R);");
      expect(info(source)).toMatchObject({ type: "float", when: "常量，到处都是这个值" });
    }
  });
  it("内建输入、传进来的坐标", () => {
    expect(info(main("float a = ‸iTime;"))).toEqual({ type: "float", declared: null, when: "内建输入现在的值" });
    expect(around(main("float a = 1.0;").replace("vec2 fragCoord", "vec2 ‸fragCoord"))).toContain("{ _fvR(0, fragCoord);");
  });
});

const aroundOutside = around;

describe("循环里的", () => {
  const loop = (body: string, head = "for (int i = 0; i < 8; i++)") => main(`float a = 0.0;\n${head} {\n${body}\n}`);
  const CHOSEN = "if (_fvK == 0 || _fvN == _fvK) ";
  /** 每处记录都带着选圈的条件；去掉它，剩下的和循环外的一样比 */
  const around = (marked: string) => {
    const line = aroundOutside(marked);
    expect(line).toContain(`${CHOSEN}_fvR(0,`);
    return line.replace(CHOSEN, "");
  };
  const codeOf = (marked: string) => {
    const { out, source } = peek(marked);
    if (out.kind !== "value") throw new Error(JSON.stringify(out));
    return buildPreviewSource(source, out.skeleton, [out.target], "opaque");
  };
  it("在循环体开头计数，同一个位置先计数再记录；a 带着圈数回来", () => {
    const { code, pass } = codeOf(main("float a = 0.0;\nfor (int i = 0; i < 8; i++) {a = ‸a + 1.0;}"));
    expect(pass).toBe("_fvK");
    expect(code).toContain("uniform int _fvK; int _fvN = 0;");
    expect(code).toContain(`{ _fvN++; ${CHOSEN}_fvR(0, a);a = a + 1.0;}`);
    expect(code).toContain("fragColor = vec4(_fvV.rgb, _fvV.a > 0.0 ? float(_fvN) : -float(_fvN));");
  });
  it("嵌套：计数放在最内层，只有目标所在的那一层", () => {
    const { code } = codeOf(main("float a = 0.0;\nfor (int j = 0; j < 2; j++) {\nfor (int i = 0; i < 8; i++) {\n‸a += 1.0;\n}\n}"));
    expect(code).toContain("j++) {\nfor (int i = 0; i < 8; i++) { _fvN++;\n");
    expect(code.match(/_fvN\+\+/g)).toHaveLength(1);
    expect(codeOf(main("float a = 0.0;\nfor (int j = 0; j < 2; j++) {\nfor (int i = 0; i < 8; i++) { a += 1.0; }\n‸a *= 2.0;\n}")).code).toContain("j++) { _fvN++;\nfor (int i = 0; i < 8; i++) { a += 1.0; }\n");
  });
  it("省略花括号：补一对，计数在最前面，记录在里面", () => {
    const at = (line: string) => main(`float a = 0.0;\n${line}`);
    const HEAD = "for (int i = 0; i < 3; i++) ";
    expect(around(at(`${HEAD}‸a += 1.0;`))).toBe(`${HEAD}{ _fvN++; a += 1.0; _fvR(0, a); }`);
    expect(around(at(`${HEAD}a = ‸a + 1.0;`))).toBe(`${HEAD}{ _fvN++; _fvR(0, a);a = a + 1.0; }`);
    expect(around(at(`${HEAD}if (i == 0) ‸a += 1.0;`))).toBe(`${HEAD}{ _fvN++; if (i == 0) { a += 1.0; _fvR(0, a); } }`);
    expect(around(at(`${HEAD}if (i == 0) a = ‸a + 1.0; else a = 2.0;`))).toBe(`${HEAD}{ _fvN++; _fvR(0, a);if (i == 0) a = a + 1.0; else a = 2.0; }`);
    expect(around(at(`for (int j = 0; j < 2; j++) ${HEAD}{ ‸a += 1.0; }`))).toBe(`for (int j = 0; j < 2; j++) ${HEAD}{ _fvN++; a += 1.0; _fvR(0, a); }`);
    expect(around(at(`while (a < 5.0) ‸a += 1.0;`))).toBe("while (a < 5.0) { _fvN++; a += 1.0; _fvR(0, a); }");
    expect(around(at(`do ‸a += 1.0; while (a < 5.0);`))).toBe("do { _fvN++; a += 1.0; _fvR(0, a); } while (a < 5.0);");
  });
  it("do…while：循环体里能看，条件算循环头", () => {
    expect(around(main("float a = 0.0;\ndo { ‸a += 1.0; } while (a < 5.0);"))).toBe("do { _fvN++; a += 1.0; _fvR(0, a); } while (a < 5.0);");
    expect(reason(main("float a = 0.0;\ndo { a += 1.0; } while (‸a < 5.0);"))).toBe("位于循环头，请双击循环体内的变量");
  });
  it("循环里用到的常量、内建输入和循环外一样，不选圈", () => {
    for (const source of [loop("a += ‸iTime;"), main("float a = 0.0;\nfor (int i = 0; i < 3; i++) { a += ‸R; }", "const float R = 1.0;")]) {
      const { code, pass } = codeOf(source);
      expect(pass).toBeUndefined();
      expect(code).not.toMatch(/_fv[NK]/);
    }
  });
  it("被赋值的看算完的，用到的看这条语句之前的，不写是第几次赋值", () => {
    expect(around(loop("‸a += 1.0;"))).toContain("a += 1.0; _fvR(0, a);");
    expect(around(loop("a = ‸a + 1.0;"))).toContain("_fvR(0, a);a = a + 1.0;");
    expect(info(loop("‸a += 1.0;"))).toEqual({ type: "float", declared: 3, when: "第 5 行算完的值" });
    expect(info(loop("a = ‸a + 1.0;"))).toEqual({ type: "float", declared: 3, when: "第 5 行用到的值" });
  });
  it("循环里声明的、循环外声明的、传进来的坐标、会变的全局变量", () => {
    expect(around(loop("float ‸b = a;"))).toContain("float b = a; _fvR(0, b);");
    expect(around(loop("a += ‸fragCoord.x;"))).toContain("_fvR(0, fragCoord);a += fragCoord.x;");
    expect(around(main("for (int i = 0; i < 3; i++) { ‸g += 1.0; }", "float g = 0.0;"))).toContain("g += 1.0; _fvR(0, g);");
    // 和常量同名的是循环里声明的那个
    expect(around(main("for (int i = 0; i < 3; i++) { float R = 1.0; ‸R += 1.0; }", "const float R = 1.0;"))).toContain("R += 1.0; _fvR(0, R);");
  });
  it("循环里的 if：读的提到 if 前面，不会提到循环外面", () => {
    expect(around(loop("if (a > 0.0) a = ‸a + 2.0;"))).toContain("_fvR(0, a);if (a > 0.0) a = a + 2.0;");
    expect(around(loop("if (a > 0.0) ‸a = 2.0;"))).toContain("if (a > 0.0) { a = 2.0; _fvR(0, a); }");
    expect(around(main("float a = 0.0;\nif (a < 1.0) for (int i = 0; i < 3; i++) { a = ‸a + 1.0; }"))).toContain("i++) { _fvN++; _fvR(0, a);a = a + 1.0; }");
  });
  it("循环头里声明的变量，在循环体里能看", () => {
    expect(around(main("for (float t = 0.0; t < 9.0; t += 1.0) { float a = ‸t; }"))).toContain("_fvR(0, t);float a = t;");
    expect(around(loop("a = ‸a + 1.0;", "while (a < 5.0)"))).toContain("_fvR(0, a);a = a + 1.0;");
  });
  it("循环头：先看类型，再看是不是常量，都不是才说位于循环头", () => {
    const C = "const float R = 0.5;\nconst int N = 3;";
    const HEAD = "位于循环头，请双击循环体内的变量";
    expect(reason(main("for (float ‸t = 0.0; t < 9.0; t += 1.0) {}"))).toBe(HEAD);
    expect(reason(main("for (float t = 0.0; t < 9.0; ‸t += 1.0) {}"))).toBe(HEAD);
    expect(reason(loop("a += 1.0;", "while (‸a < 5.0)"))).toBe(HEAD);
    expect(reason(main("for (int ‸i = 0; i < 9; i++) {}"))).toMatch(/int 类型没有图/);
    expect(reason(main("for (int i = 0; i < ‸N; i++) {}", C))).toMatch(/int 类型没有图/);
    expect(info(main("for (float t = 0.0; t < ‸R; t += 1.0) {}", C))?.when).toBe("常量，到处都是这个值");
    expect(info(main("for (float R = ‸R; R < 1.0; R += 1.0) {}", C))?.when).toBe("常量，到处都是这个值");
    expect(reason(main("for (float R = 0.0; ‸R < 1.0; R += 1.0) {}", C))).toBe(HEAD);
  });
  it("没有图的类型先说类型", () => {
    expect(reason(loop("a += float(‸i);"))).toMatch(/int 类型没有图/);
    expect(reason(loop("int ‸n;"))).toMatch(/int 类型没有图/);
    expect(reason(loop("float ‸n;"))).toMatch(/还没有赋值/);
  });
});

describe("模型模式", () => {
  const surface = (body: string, params = "out vec4 c, in vec3 p, in vec3 n, in vec2 t", before = "") => `${before}\nvoid mainSurface(${params}) {\n${body}\n}\n`;

  it("看 mainSurface 里的变量；参数改了名字也认得", () => {
    expect(info(surface("vec3 ‸v = normalize(iCameraPos - p);\nc = vec4(v, 1.0);"))).toEqual({ type: "vec3", declared: 3, when: "第 3 行算完的值" });
    expect(info(surface("c = vec4(‸n, 1.0);"))).toEqual({ type: "vec3", declared: 2, when: "第 3 行用到的值" });
    expect(info(surface("c = vec4(t, 0.0, 1.0);", "out vec4 c, in vec3 p, in vec3 n, in vec2 ‸t"))).toEqual({ type: "vec2", declared: 2, when: "传进来的值" });
    expect(around(surface("float a = 0.0;\nfor (int i = 0; i < 3; i++) { ‸a += p.x; }\nc = vec4(a);"))).toContain("_fvN++;");
  });

  it("iCameraPos、iLightDir 是内建输入；gl_FrontFacing 是 bool，没有图", () => {
    expect(info(surface("vec3 l = ‸iLightDir;"))).toEqual({ type: "vec3", declared: null, when: "内建输入现在的值" });
    expect(reason(surface("float s = ‸gl_FrontFacing ? 1.0 : 0.0;"))).toMatch(/bool 类型没有图/);
  });

  it("提示里写的是 mainSurface", () => {
    expect(reason(surface("c = vec4(1.0);", undefined, "float f(float x) { float ‸d = x; return d; }"))).toMatch(/只能看 mainSurface 里的变量/);
    expect(info(surface("c = vec4(1.0);", undefined, "float ‸g = 1.0;"))?.when).toBe("mainSurface 开始时的值");
  });

  it("另有 mainImage：看 mainImage 的，iCameraPos 不是内建输入", () => {
    const both = (body: string) => surface("c = vec4(1.0);") + main(body);
    expect(info(both("float ‸a = fragCoord.x;"))?.when).toMatch(/算完的值/);
    expect(reason(both("vec3 a = ‸iCameraPos;"))).toBe("none");
    expect(reason(surface("float ‸a = p.x;") + main(""))).toMatch(/只能看 mainImage 里的变量/);
  });
});

describe("看不了的写明原因", () => {
  it.each([
    ["函数里", main("", "float f(float p) { float ‸d = p; return d; }"), /mainImage/],
    ["函数的参数", main("", "float f(float p) { return ‸p; }"), /mainImage/],
    ["case 后面的常量", main("const int K = 1;\nswitch (1) { case ‸K: break; }"), /int 类型没有图/],
    ["没有图的类型", main("int ‸n = 3;"), /int 类型没有图/],
    ["数组", main("float ‸n[2] = float[2](1.0, 2.0);"), /float\[\] 类型没有图/],
    ["只声明", main("vec3 ‸col;\ncol = vec3(1.0);"), /还没有赋值/],
    ["语法错", main("float ‸a = ;"), /语法错误（第 3 行）/],
    ["没有 mainImage", "float ‸a = 1.0;\n", /没有 mainImage/],
  ])("%s", (_, source, expected) => expect(reason(source)).toMatch(expected));
  it("不是变量", () => {
    expect(reason(main("float a = ‸f(1.0);", "float f(float x) { return x; }"))).toBe("none");
    expect(reason(main("float a = ‸PI;", "#define PI 3.14"))).toBe("none");
  });
});

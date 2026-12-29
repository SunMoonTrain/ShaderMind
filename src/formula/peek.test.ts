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

describe("看不了的写明原因", () => {
  it.each([
    ["函数里", main("", "float f(float p) { float ‸d = p; return d; }"), /mainImage/],
    ["函数的参数", main("", "float f(float p) { return ‸p; }"), /mainImage/],
    ["循环里", main("float a = 0.0;\nfor (int i = 0; i < 3; i++) { ‸a += 1.0; }"), /循环/],
    ["循环里声明的和常量同名", main("for (int i = 0; i < 3; i++) { float R = 1.0; ‸R += 1.0; }", "const float R = 1.0;"), /循环/],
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

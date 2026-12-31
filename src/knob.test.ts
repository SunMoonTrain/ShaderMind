import { describe, expect, it } from "vitest";
import { knobAt, knobSource, sameKnob } from "./knob";

/** 代码里用 «» 标出正在拖的数 */
function at(marked: string) {
  const from = marked.indexOf("«");
  const to = marked.indexOf("»") - 1;
  return knobAt(marked.replace(/[«»]/g, ""), from, to);
}
const build = (marked: string) => knobSource(at(marked)!);
const MAIN = "void mainImage(out vec4 c, in vec2 p) { c = vec4(X); }";

describe("认出正在拖的数", () => {
  it("一个小数、负数、几个用逗号隔开的；单独的整数和不是数字的不行", () => {
    expect(at("float a = «0.5»;")).toEqual({ before: "float a = ", after: ";", values: [0.5] });
    expect(at("a -« -0.25»;")?.values).toEqual([-0.25]);
    expect(at("vec3(«1, 0.5, .25»)")?.values).toEqual([1, 0.5, 0.25]);
    expect(at("int n = «8»;")).toBeNull();
    expect(at("f(«a»)")).toBeNull();
  });

  it("只有数值变了的是同一个", () => {
    expect(sameKnob(at("a = «0.5»;")!, at("a = «0.75»;")!)).toBe(true);
    expect(sameKnob(at("a = «0.5»;")!, at("b = «0.5»;")!)).toBe(false);
    expect(sameKnob(at("vec3(«0.5»)")!, at("vec3(«0.5, 0.1, 0.2»)")!)).toBe(false);
  });
});

describe("换成 uniform", () => {
  it("函数里直接用的：只换这个数", () => {
    const out = build("void mainImage(out vec4 c, in vec2 p) { float r = «0.5»; c = vec4(r); }")!;
    expect(out).toContain("float r = (sm_knob.x);");
    expect(out).toContain("uniform vec4 sm_knob;");
    expect(out).not.toContain("sm_init();\nfloat");
  });

  it("全局 const：变成普通变量，在 mainImage 开头赋值；用到它的跟着改，没关系的不动", () => {
    const out = build(`const float X = «0.5»; // 半径\nconst float Y = X * 2.0;\nconst float Z = 1.0;\n${MAIN}`)!;
    expect(out).toMatch(/\nfloat X;\n#define sm_init_0\n/);
    expect(out).toMatch(/\nfloat Y;\n#define sm_init_1\n/);
    expect(out).toContain("const float Z = 1.0;");
    expect(out).toContain("{ sm_init(); c = vec4(X); }");
    expect(out.indexOf("X =  (sm_knob.x);")).toBeGreaterThan(0);
    expect(out.indexOf("X =  (sm_knob.x);")).toBeLessThan(out.indexOf("Y =  X * 2.0;"));
  });

  it("隔着宏也算；宏自己不用改", () => {
    const out = build(`#define SPEED «0.5»\n#define TWICE(k) (SPEED * k)\nconst vec2 X = vec2(TWICE(2.0));\n${MAIN}`)!;
    expect(out).toContain("#define SPEED (sm_knob.x)");
    expect(out).toMatch(/\nvec2 X;\n/);
  });

  it("函数里的 const 去掉 const；参数里的 const 不动", () => {
    const out = build("const float X = «0.5»;\nfloat f(const float k) { const float y = X * k0; const float z = 1.0; return y; }\n" + MAIN)!;
    expect(out).toContain("f(const float k)");
    expect(out).toMatch(/\{\s+float y = X/);
    expect(out).toContain("const float z = 1.0;");
  });

  it("一条声明好几个、数组、不带 const 的全局变量", () => {
    const out = build(`const float A = 1.0, B = «0.5»;\nvec3 P[2] = vec3[2](vec3(B), vec3(A, A, A));\nconst float X = 1.0;\n${MAIN}`)!;
    expect(out).toContain("\nfloat A, B;\n");
    expect(out).toContain("\nvec3 P[2];\n");
    expect(out).toContain("P =  vec3[2](vec3(B), vec3(A, A, A));");
  });

  it("#if 分支里各写一份：声明了哪个才给哪个赋值", () => {
    const out = build(`#if 1\nconst float X = «0.5»;\n#else\nconst float X = 0.1;\n#endif\nconst float Y = X;\n${MAIN}`)!;
    expect(out).toContain("const float X = 0.1;");
    expect(out).toContain("#ifdef sm_init_0\nX =  (sm_knob.x);\n#endif");
  });

  it("struct、uniform、for 里的分号、注释里的声明不会弄乱", () => {
    const source = `struct S { float a; };\nuniform float u;\n// const float N = X;\nconst float X = «0.5»;\nfloat f() { for (int i = 0; i < 3; i++) { } return X; }\n${MAIN}`;
    const out = build(source)!;
    expect(out).toContain("struct S { float a; };");
    expect(out).toContain("for (int i = 0; i < 3; i++) { } return X; }");
    expect(out).not.toContain("N =");
  });

  it("改写不了：有 #undef；全局 const 要赋值但找不到入口", () => {
    expect(build(`#define K 1.0\n#undef K\nconst float X = «0.5»;\n${MAIN}`)).toBeNull();
    expect(build("const float X = «0.5»;")).toBeNull();
  });
});

it("mainVertex 也认得：顶点着色器里的全局变量另有一份，要在它开头赋值", () => {
  const out = build("const float X = «0.5»;\nvoid mainVertex(inout vec3 p, inout vec3 n, in vec2 uv) { p *= X; }\nvoid mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(X); }")!;
  expect(out.match(/\{ sm_init\(\);/g)).toHaveLength(2);
});

it("mainSurface 的入口也认得：全局 const 在它开头赋值", () => {
  const out = build("const float X = «0.5»;\nvoid mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(X); }")!;
  expect(out).toContain("in vec2 uv) { sm_init(); c = vec4(X); }");
  expect(out).toMatch(/\nX = +\(sm_knob\.x\);\n/);
});

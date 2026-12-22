import { describe, expect, it } from "vitest";
import { applyParams } from "./params";

const failure = (source: string, params: Record<string, string>): string => {
  try {
    applyParams(source, params);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error("没有报错");
};
const lines = (text: string) => text.split("\n").length;

describe("改参数", () => {
  it("换掉 const 和 #define 的值，后面的注释留着，别的不动", () => {
    const source = "#define AUTO  1   // 开关\nconst float P = 0.45;    // 进度\nconst highp vec2 O = vec2(0.5, 0.06);\nfloat x = P;";
    expect(applyParams(source, { AUTO: "0", P: "0.15", O: "vec2(1.0)" })).toBe(
      "#define AUTO  0   // 开关\nconst float P = 0.15;    // 进度\nconst highp vec2 O = vec2(1.0);\nfloat x = P;",
    );
    expect(applyParams(source, {})).toBe(source);
  });

  it("float 给整数时补小数点，别的类型和 #define 原样放", () => {
    const source = "const float P = 0.45;\nconst int N = 3;\n#define M 1";
    expect(applyParams(source, { P: "0", N: "5", M: "0" })).toBe("const float P = 0.0;\nconst int N = 5;\n#define M 0");
    expect(applyParams(source, { P: "-1" })).toContain("P = -1.0;");
    expect(applyParams(source, { P: "+2" })).toContain("P = +2.0;");
    expect(applyParams(source, { P: "1e-3" })).toContain("P = 1e-3;");
    expect(applyParams(source, { P: "1.0 / 3.0" })).toContain("P = 1.0 / 3.0;");
  });

  it("行数不变：原来占几行就补几个换行，新值里的换行改成空格", () => {
    const source = "const mat2 M = mat2(\n  1.0, 0.0, // 第一行; 不是结尾\n  0.0, 1.0\n);\nconst float P = 1.0;";
    const out = applyParams(source, { M: "mat2(2.0)", P: "1.0\n  + 2.0" });
    expect(lines(out)).toBe(lines(source));
    expect(out.split("\n")[4]).toBe("const float P = 1.0 + 2.0;");
    expect(out).not.toContain("第一行");
  });

  it("#define 用反斜杠接到下一行的，换完还是一条指令，行数不变", () => {
    const source = "#define X (1 + \\\n  2) // 注释\nint y = X;";
    expect(applyParams(source, { X: "7" })).toBe("#define X 7 \\\n // 注释\nint y = X;");
  });

  it("注释里的、函数里的、名字只是一部分的都不算", () => {
    const source = "// const float A = 1.0;\n/* #define A 1 */\nvoid f() {\n  const float A = 2.0;\n#define A 3\n}\nconst float A = 4.0;\nconst float AA = 5.0;";
    expect(applyParams(source, { A: "9.0" })).toBe(source.replace("A = 4.0", "A = 9.0"));
  });

  it("#if 的分支里括号不配对，后面的照样认得出最外层", () => {
    const source = "#if X\nvoid f() {\n#else\nvoid f(int a) {\n#endif\n}\nconst float A = 1.0;";
    expect(applyParams(source, { A: "2.0" })).toContain("A = 2.0;");
  });

  it("改不了的：找不到、出现两次、数组、带参数的宏；列出名字和现在的值", () => {
    const source = [
      "const float OK = 0.5; // 注释",
      "#if S",
      "const float SIDE = -1.0;",
      "#else",
      "const float SIDE = 1.0;",
      "#endif",
      "const vec3 LIST[2] = vec3[2](vec3(0.0), vec3(1.0));",
      "const float[2] LIST2 = float[2](0.0, 1.0);",
      "#define F(k) (k * 2.0)",
      "const float U = 1.0, V = 2.0;",
    ].join("\n");
    const message = failure(source, { NOPE: "1", SIDE: "0", LIST: "x" });
    expect(message).toContain("- NOPE：找不到这个名字");
    expect(message).toContain("- SIDE：出现了 2 次");
    expect(message).toContain("- LIST：数组");
    expect(message).toContain("能改的：\n- OK = 0.5\n改不了的：");
    expect(message).toContain("- SIDE = -1.0 / 1.0（出现了 2 次）");
    expect(message).toMatch(/- LIST = vec3\[2\].*（数组）/);
    expect(message).toMatch(/- LIST2 = .*（数组）/);
    expect(message).toContain("- F = (k * 2.0)（带参数的宏）");
    expect(message).toContain("- U = 1.0, V = 2.0（一条语句里声明了好几个）");
    expect(failure("void f() {}", { A: "1" })).toContain("没有能改的名字");
  });
});

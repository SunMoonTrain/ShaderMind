import { describe, expect, it } from "vitest";
import { callAt, parseSignature, signaturesFor } from "./signature-help";

/** 「|」标出光标位置 */
const at = (code: string) => {
  const pos = code.indexOf("|");
  const call = callAt(code.replace("|", ""), pos);
  return call && `${call.name}#${call.arg}`;
};

describe("callAt：光标在哪个调用的第几个参数", () => {
  it("刚打左括号、打了逗号", () => {
    expect(at("vec3 s = step(|")).toBe("step#0");
    expect(at("vec3 s = step(123,|")).toBe("step#1");
    expect(at("float t = mix(a, b, |c);")).toBe("mix#2");
  });

  it("嵌套调用：里面那层的逗号不算外层的", () => {
    expect(at("mix(warm, cool, smoothstep(0.4, |")).toBe("smoothstep#1");
    expect(at("mix(warm, cool, smoothstep(0.4, 0.5, uv.y), |")).toBe("mix#3");
    expect(at("mix(vec3(1.0, 0.5, 0.2), |")).toBe("mix#1");
  });

  it("分组括号、数组下标不当成调用", () => {
    expect(at("pow(x, (a + |")).toBe("pow#1");
    expect(at("col[|")).toBeNull();
    expect(at("pow(arr[i, |")).toBeNull();
  });

  it("出了语句、关键字后面的括号都不算", () => {
    expect(at("pow(x, 2.0);\nfloat y = |")).toBeNull();
    expect(at("if (x > |")).toBeNull();
    expect(at("for (int i = 0; i < |")).toBeNull();
    expect(at("return (a + |")).toBeNull();
  });

  it("函数名和括号之间有空格", () => {
    expect(at("clamp (x, |")).toBe("clamp#1");
  });
});

describe("签名", () => {
  it("拆返回类型、名字、参数", () => {
    expect(parseSignature("genType mix(genType x, genType y, genType a)")).toEqual({
      returns: "genType",
      name: "mix",
      params: ["genType x", "genType y", "genType a"],
    });
    expect(parseSignature("float f()")).toEqual({ returns: "float", name: "f", params: [] });
  });

  it("内置函数（有重载）、构造函数、自己写的函数", () => {
    expect(signaturesFor("atan", "")!.overloads.map((o) => o.params.length)).toEqual([2, 1]);
    expect(signaturesFor("step", "")!.doc).not.toBe("");
    expect(signaturesFor("vec3", "")!.overloads[0].params).toEqual(["float x", "float y", "float z"]);
    const src = "float sdBox(vec2 p, vec2 b) {\n  return 0.0;\n}\n";
    expect(signaturesFor("sdBox", src)!.overloads).toEqual([{ returns: "float", name: "sdBox", params: ["vec2 p", "vec2 b"] }]);
    expect(signaturesFor("nothing", src)).toBeNull();
  });
});

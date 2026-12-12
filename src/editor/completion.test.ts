import { describe, expect, it } from "vitest";
import { collectDeclarations, collectUserSymbols } from "./completion";

const SRC = `float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

vec3 palette (float t) { return vec3(t); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    float d = sdCircle(fragCoord, 0.5);
    vec3 col = palette(d);
}`;

describe("用户定义的符号", () => {
  it("函数名不会被截掉最后一个字母、当成变量（float sdCircle( 不产生 sdCircl）", () => {
    const names = collectUserSymbols(SRC).map((s) => `${s.kind} ${s.name}`);
    expect(names).toContain("function sdCircle");
    expect(names).toContain("function palette");
    expect(names).toContain("variable d");
    expect(names).toContain("variable col");
    expect(names.filter((n) => n.startsWith("variable"))).toEqual(
      expect.not.arrayContaining(["variable sdCircl", "variable palett", "variable mainImag"]),
    );
  });

  it("跳转定义的声明列表里也没有截掉的名字", () => {
    const decls = collectDeclarations(SRC).map((d) => d.name);
    expect(decls).not.toContain("sdCircl");
    expect(decls).not.toContain("palett");
    expect(decls.filter((n) => n === "sdCircle")).toHaveLength(1);
  });
});

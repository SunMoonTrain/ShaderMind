import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { findDefinition } from "./definition";

const SRC = `#define PI 3.14159
float d = 1.0; // 全局 d

struct Ray { vec3 o; };

float sdCircle(vec2 p, float r) {
  return length(p) - r;
}

float other(vec2 p) {
  float d = p.x;
  return d;
}

void main() {
  vec2 uv = vUV;
  float k = sdCircle(uv, PI) + d;
  for (int i = 0; i < 3; i++) { k += float(i); }
  fragColor = vec4(uv.xy, k, 1.0);
}
`;

const state = EditorState.create({ doc: SRC });
/** 第 n 次出现的 word 的起点 */
const at = (word: string, n = 1) => {
  let i = -1;
  for (let k = 0; k < n; k++) i = SRC.indexOf(word, i + 1);
  return i;
};
const target = (pos: number) => {
  const r = findDefinition(state, pos);
  return r && SRC.slice(r.from, r.to) + "@" + r.from;
};

describe("findDefinition", () => {
  it("函数调用跳到函数名", () => {
    expect(target(at("sdCircle(uv") + 2)).toBe(`sdCircle@${at("sdCircle")}`);
  });

  it("宏和变量", () => {
    expect(target(at("PI)"))).toBe(`PI@${at("PI")}`);
    expect(target(at("uv, PI"))).toBe(`uv@${at("uv =")}`);
  });

  it("光标贴在词尾也算", () => {
    expect(target(at("uv, PI") + 2)).toBe(`uv@${at("uv =")}`);
  });

  it("参数跳到本函数的参数，不串到别的函数", () => {
    expect(target(at("p) - r"))).toBe(`p@${at("p,")}`);
    expect(target(at("p.x"))).toBe(`p@${at("p)", 2)}`);
  });

  it("局部变量遮住全局；离开函数后回到全局", () => {
    expect(target(at("d;"))).toBe(`d@${at("d = p")}`);
    expect(target(at("+ d") + 2)).toBe(`d@${at("d = 1")}`);
  });

  it("for 的循环变量", () => {
    expect(target(at("i);"))).toBe(`i@${at("i = 0")}`);
  });

  it("内置符号、分量访问没有定义", () => {
    expect(findDefinition(state, at("length"))).toBeNull();
    expect(findDefinition(state, at("vUV"))).toBeNull();
    expect(findDefinition(state, at("xy, k") + 1)).toBeNull();
  });
});

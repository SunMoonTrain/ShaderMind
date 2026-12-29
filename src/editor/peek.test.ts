import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { glsl } from "./glsl-language";
import { peekWordAt } from "./peek";

const SOURCE = "#define PI 3.14\nfloat f(float x) { return x; }\nvoid mainImage(out vec4 o, in vec2 u) {\n  float a = f(u.x) * PI, b = iTime; // note\n  o = vec4(sin(a));\n}\n";
const state = EditorState.create({ doc: SOURCE, extensions: [glsl()] });
const at = (text: string, inside = 0) => peekWordAt(state, SOURCE.indexOf(text) + inside)?.name ?? null;

it("变量、参数、内建输入弹，光标在词的哪里都行", () => {
  expect(at("a = f")).toBe("a");
  expect(at("b = ")).toBe("b");
  expect(at("u.x")).toBe("u");
  expect(at("iTime", 3)).toBe("iTime");
});
it("函数、类型、关键字、宏、分量、注释、数字不弹", () => {
  expect(at("f(u")).toBeNull();
  expect(at("sin(")).toBeNull();
  expect(at("mainImage")).toBeNull();
  expect(at("vec4(")).toBeNull();
  expect(at("return")).toBeNull();
  expect(at("PI,")).toBeNull();
  expect(at("PI 3.14")).toBeNull();
  expect(at("u.x", 2)).toBeNull();
  expect(at("note")).toBeNull();
  expect(at("3.14")).toBeNull();
});

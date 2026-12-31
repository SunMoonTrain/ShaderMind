import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { shaderMode } from "../glsl";
import { glslCompletionSource } from "./completion";
import { lookupSymbol, modelInput } from "./glsl-data";
import { glsl } from "./glsl-language";
import { modelsSupported } from "./shader-mode";

const FLAT = "void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }\n";
const SURFACE = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(1.0); }\n";
const OWN = `uniform vec3 other;\nvec3 iCameraPos = vec3(1.0);\n${FLAT}`;

function completions(doc: string, supported = true) {
  const state = EditorState.create({ doc, extensions: [glsl(), modelsSupported.of(supported)] });
  return glslCompletionSource(new CompletionContext(state, doc.length, true))!.options;
}
const labels = (doc: string, supported?: boolean) => completions(doc, supported).map((o) => o.label);

describe("iCameraPos、iLightDir", () => {
  it("只在含 mainSurface 的代码里补全", () => {
    expect(labels(SURFACE)).toEqual(expect.arrayContaining(["iCameraPos", "iLightDir"]));
    expect(labels(FLAT + SURFACE)).toContain("iCameraPos");
    expect(labels(FLAT)).not.toContain("iCameraPos");
    expect(labels(`// mainSurface\n${FLAT}`)).not.toContain("iLightDir");
  });

  it("别的代码里自己定义的 iCameraPos 是普通变量", () => {
    expect(completions(OWN).filter((o) => o.label === "iCameraPos")).toMatchObject([{ boost: 2 }]);
    expect(lookupSymbol("iCameraPos", shaderMode(OWN))).toBeNull();
    expect(lookupSymbol("iCameraPos", shaderMode(SURFACE))?.kind).toBe("内置 uniform");
  });
});

it("vUV、iMouse 的说明跟着入口变；两种入口都有时画的是平面", () => {
  const doc = (word: string, source: string) => lookupSymbol(word, shaderMode(source))!.doc.doc;
  expect(doc("vUV", SURFACE)).toContain("模型的贴图坐标");
  expect(doc("iMouse", SURFACE)).toContain("恒为 0");
  for (const source of [FLAT, FLAT + SURFACE]) {
    expect(doc("vUV", source)).toContain("画布 uv");
    expect(doc("iMouse", source)).toContain("鼠标像素坐标");
  }
});

it("内建输入的说明：参数按位置，不看名字；vUV、iMouse 是模型模式的", () => {
  expect([1, 2, 3].map((i) => modelInput("x", i)!.signature)).toEqual(["in vec3 x", "in vec3 x", "in vec2 x"]);
  expect(modelInput("x", 2)!.doc).toMatch(/外法线/);
  expect(modelInput("vUV")!.doc).toMatch(/贴图坐标/);
  expect(modelInput("iMouse")!.doc).toMatch(/恒为 0/);
  expect(modelInput("gl_FrontFacing")!.signature).toBe("in bool gl_FrontFacing");
  expect(modelInput("iTime")!.signature).toBe("uniform float iTime");
});

it("课程模式的编辑器里没有 mainSurface", () => {
  expect(labels(FLAT)).toContain("mainSurface");
  expect(labels(FLAT, false)).not.toContain("mainSurface");
  expect(labels(SURFACE)).toContain("mainVertex");
  expect(labels(SURFACE, false)).not.toContain("mainVertex");
  expect(labels(SURFACE, false)).not.toContain("iCameraPos");
});

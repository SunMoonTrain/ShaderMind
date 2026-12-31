import { Facet, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { shaderMode, type ShaderMode } from "../glsl";

/** 这个编辑器支不支持 mainSurface：课程模式里没用 3D 模型的节不支持，补全、悬停、着色都当作没有 */
export const modelsSupported = Facet.define<boolean, boolean>({ combine: (values) => values[0] ?? true });

/** 编辑器里现在的代码是哪种模式 */
export const modeOf = (state: EditorState): ShaderMode => shaderMode(state.doc.toString(), state.facet(modelsSupported));

/**
 * iCameraPos、iLightDir 只在含 mainSurface 的代码里是内置的。分词器一行一行认，不知道整份代码是哪种，
 * 所以给它们单独的颜色（glsl-language.ts），平时和普通变量一样，含 mainSurface 时由这个类名换成内置 uniform 的（editor/index.ts）
 */
export const surfaceClass = EditorView.editorAttributes.compute(["doc", modelsSupported], (state): Record<string, string> =>
  modeOf(state).surface ? { class: "sm-surface" } : {},
);

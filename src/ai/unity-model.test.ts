import { describe, expect, it } from "vitest";
import dissolveGlsl from "./fixtures/model-dissolve.glsl?raw";
import dissolveShader from "./fixtures/model-dissolve.shader?raw";
import waveGlsl from "./fixtures/model-wave.glsl?raw";
import waveShader from "./fixtures/model-wave.shader?raw";
import { SURFACE_TEMPLATE, TRANSLATE_SYSTEM_PROMPT, buildTranslateMessage, checkUnityShader, unityHowTo, unityModelNotes } from "./unity";

/** 这两份翻译结果在 Unity 2021.3 + URP 12 里编译过、出过图，和预览一致 */
const wave = { source: waveGlsl, shader: waveShader };
const dissolve = { source: dissolveGlsl, shader: dissolveShader };
const check = (shader: string, source = wave.source) => checkUnityShader(shader, "object", undefined, source);

describe("模型着色器翻译成 Unity", () => {
  it("在 Unity 里跑通的结果，本地检查也通过", () => {
    expect(check(wave.shader)).toEqual([]);
    expect(check(dissolve.shader, dissolve.source)).toEqual([]);
  });

  it("漏了的都查得出：Pass、mainVertex 没调用、相机没赋值、名字没换", () => {
    expect(check(wave.shader.replace('"UniversalForward"', '"Forward"'))).toEqual([expect.stringContaining("UniversalForward")]);
    expect(check(wave.shader.replace("mainVertex(pos, normal, IN.uv);", ""))).toEqual(["vert 里没有调用 mainVertex"]);
    expect(check(wave.shader.replace(/sCameraPos = .*;/, ""))).toEqual(["sCameraPos 没有赋值"]);
    expect(check(wave.shader.replace("sLightDir), 0.0)", "iLightDir), 0.0)"))).toEqual([expect.stringContaining("iLightDir")]);
    expect(check(dissolve.shader.replace(/\bsFrontFacing \?/, "gl_FrontFacing ?"), dissolve.source)).toEqual([expect.stringContaining("gl_FragCoord")]);
  });

  it("消息写明是模型着色器，不提 _Resolution；提示词里有它的模板", () => {
    const text = JSON.stringify(buildTranslateMessage({ source: wave.source, target: "object", shaderPath: null, canvas: { width: 640, height: 480 } }));
    expect(text).toContain("目标：贴物体，模型着色器");
    expect(text).not.toContain("_Resolution");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain(SURFACE_TEMPLATE);
  });

  it("用法和提醒：写了 mainVertex 才提醒顶点要密", () => {
    expect(unityHowTo("object", undefined, true)).toContain("Use Scene Light");
    expect(unityModelNotes(wave.source)).toHaveLength(2);
    expect(unityModelNotes(dissolve.source)).toHaveLength(1);
  });
});

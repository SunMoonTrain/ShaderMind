import { describe, expect, it } from "vitest";
import { FRAGMENT_HEADER } from "../glsl";
import type { Message } from "./api";
import {
  FULLSCREEN_TEMPLATE,
  OBJECT_TEMPLATE,
  TRANSLATE_SYSTEM_PROMPT,
  WRITE_UNITY_SHADER_TOOL,
  buildTranslateMessage,
  checkUnityShader,
  interpretTranslation,
  translateSystemFor,
  unityChannelNotes,
  unityCourseNotes,
  unityFilePath,
  unityHowTo,
  unityShaderPath,
  usesChannel,
  withFileHeader,
  type CourseTranslation,
} from "./unity";

const MAIN_IMAGE = `static const float WIDTH = 0.04; // 圆环宽度

void mainImage(out float4 fragColor, float2 fragCoord)
{
    float r = length(fragCoord / _Resolution.xy);
    fragColor = float4(float3(r, r, r), 1.0);
}
`;
/** 把用户代码放进模板，去掉「代码用到才写」的注释：两个模板本身必须能过本地检查 */
const filled = (template: string) => template.replace("// 翻译后的用户代码放在这里：static const、函数、mainImage", MAIN_IMAGE);
const OBJECT = filled(OBJECT_TEMPLATE);
const FULLSCREEN = filled(FULLSCREEN_TEMPLATE).replace("_Resolution.xy", "_ScaledScreenParams.xy");

describe("模板", () => {
  it("放进用户代码后都能过本地检查", () => {
    expect(checkUnityShader(OBJECT, "object")).toEqual([]);
    expect(checkUnityShader(FULLSCREEN, "fullscreen")).toEqual([]);
  });

  it("只 include URP 12 里确实有的两个文件，Color.hlsl 排在 Core.hlsl 后面（它依赖 Core.hlsl 里的宏）", () => {
    for (const template of [OBJECT_TEMPLATE, FULLSCREEN_TEMPLATE]) {
      expect(template.match(/#include "[^"]+"/g)).toEqual([
        '#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"',
        '#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"',
      ]);
    }
  });

  it("贴物体：2D Renderer 下不写深度、不剔除背面，走透明队列，和工程里的 2D 着色器一样", () => {
    expect(OBJECT_TEMPLATE).toContain('"RenderPipeline" = "UniversalPipeline"');
    expect(OBJECT_TEMPLATE).toContain('"Queue" = "Transparent"');
    expect(OBJECT_TEMPLATE).toMatch(/Cull Off\s+ZWrite Off/);
    expect(OBJECT_TEMPLATE).toContain("TransformObjectToHClip(IN.positionOS.xyz)");
    expect(OBJECT_TEMPLATE).toContain("IN.uv * _Resolution.xy");
    expect(OBJECT_TEMPLATE).toContain("CBUFFER_START(UnityPerMaterial)");
    // 没写 LightMode：2D Renderer 按 SRPDefaultUnlit 画
    expect(OBJECT_TEMPLATE).not.toContain("LightMode");
  });

  it("全屏：配合 cmd.Blit，和 URP 12 自带的 Blit 着色器一样用顶点的位置和 uv，不用 SV_VertexID", () => {
    expect(FULLSCREEN_TEMPLATE).toContain("TransformObjectToHClip(IN.positionOS.xyz)");
    expect(FULLSCREEN_TEMPLATE).toContain("float2 uv = IN.uv;");
    expect(FULLSCREEN_TEMPLATE).toContain("uv * _ScaledScreenParams.xy");
    expect(FULLSCREEN_TEMPLATE).toMatch(/ZTest Always\s+ZWrite Off\s+Cull Off/);
    expect(FULLSCREEN_TEMPLATE).not.toContain("SV_VertexID");
  });

  it("两个模板的输出都截断到 0..1，线性工程转换后写出，alpha 固定为 1", () => {
    for (const template of [OBJECT_TEMPLATE, FULLSCREEN_TEMPLATE]) {
      expect(template).toContain("color.rgb = saturate(color.rgb);");
      expect(template).toContain("#if !defined(UNITY_COLORSPACE_GAMMA)");
      expect(template).toContain("color.rgb = SRGBToLinear(color.rgb);");
      expect(template).toContain("return float4(color.rgb, 1.0);");
    }
  });
});

describe("翻译用的系统提示词", () => {
  it("着色器约定取自程序源码，两个模板都在里面", () => {
    expect(TRANSLATE_SYSTEM_PROMPT).toContain(FRAGMENT_HEADER.trimEnd());
    expect(TRANSLATE_SYSTEM_PROMPT).toContain(OBJECT_TEMPLATE);
    expect(TRANSLATE_SYSTEM_PROMPT).toContain(FULLSCREEN_TEMPLATE);
  });

  it("写明方案里列的差异：mod 和 fmod、mul、纹理纵坐标、iTime", () => {
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`fmod` 结果的符号跟被除数");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`m * v` → `mul(v, m)`");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("v = 0 是图片的下边，和 Unity 一样");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`iTime`、`iChannelTime[n]` → `_Time.y`");
  });

  it("要求保留注释和参数名", () => {
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("保留原代码里的注释和参数名");
  });

  it("写明目标工程的版本，只能用 URP 12 里有的东西", () => {
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("Unity 2021.3 + URP 12（2D Renderer）");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("GlobalSamplers.hlsl 就没有");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`SAMPLE_TEXTURE2D(_iChannelN, sampler_iChannelN, p)`");
  });

  it("写明容易翻错的：static、单个标量的构造、atan2", () => {
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`static const float X = 1.0;`");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`float3(x, x, x)`");
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("`atan2(y, x)`");
  });

  it("开缓存时打断点，关着时还是字符串；不含当前代码和时间", () => {
    expect(translateSystemFor(true)).toEqual([{ type: "text", text: TRANSLATE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }]);
    expect(translateSystemFor(false)).toBe(TRANSLATE_SYSTEM_PROMPT);
    expect(TRANSLATE_SYSTEM_PROMPT).not.toMatch(/\b20[12]\d-\d\d-\d\d\b/);
  });
});

describe("buildTranslateMessage", () => {
  const base = {
    source: "void mainImage(out vec4 c, in vec2 p) {\n    c = vec4(1.0);\n}\n",
    shaderPath: "D:\\fx\\plasma.glsl",
    canvas: { width: 640, height: 480 },
  };
  const textOf = (target: "object" | "fullscreen") => (buildTranslateMessage({ ...base, target }).content as { text: string }[])[0].text;

  it("写明目标、Shader 路径和原样的代码（不带行号）", () => {
    const text = textOf("object");
    expect(text).toContain("目标：贴物体");
    expect(text).toContain("Shader 路径：ShaderMind/plasma");
    expect(text).toContain("```glsl\nvoid mainImage(out vec4 c, in vec2 p) {\n    c = vec4(1.0);\n}\n\n```");
  });

  it("贴物体给画布尺寸，全屏不给", () => {
    expect(textOf("object")).toContain("640×480");
    expect(textOf("fullscreen")).toContain("目标：全屏");
    expect(textOf("fullscreen")).toContain("Shader 路径：ShaderMind/plasma (Fullscreen)");
    expect(textOf("fullscreen")).not.toContain("640×480");
  });
});

describe("unityChannelNotes：代码用到的纹理槽要注意什么", () => {
  const channels = [{ wrap: "clamp" as const, filter: "nearest" as const }, { wrap: "repeat" as const, filter: "linear" as const }, null, null];

  it("用到的槽写明 Wrap 和 Filter，用的是 Unity 导入设置里的叫法", () => {
    expect(unityChannelNotes("vec4 a = texture(iChannel0, p);", channels)).toEqual([expect.stringContaining("iChannel0 在 ShaderMind 里是 Clamp、Point")]);
    expect(unityChannelNotes("vec4 a = texture(iChannel1, p);", channels)).toEqual([expect.stringContaining("iChannel1 在 ShaderMind 里是 Repeat、Bilinear")]);
  });

  it("用到的是空槽：说明是黑色", () => {
    expect(unityChannelNotes("vec4 a = texture(iChannel2, p);", channels)).toEqual([expect.stringContaining("这个槽现在是空的（黑色）")]);
  });

  it("没用到的、只在注释里的不提；iChannelResolution 算用到", () => {
    expect(unityChannelNotes("// iChannel0\nfloat a = 1.0;", channels)).toEqual([]);
    expect(unityChannelNotes("float a = iChannelResolution[1].x;", channels)).toEqual([expect.stringContaining("iChannel1")]);
  });
});

describe("文件名和文件头", () => {
  it("保存路径和 GLSL 文件放在一起，全屏版加后缀；没保存过时用 effect", () => {
    expect(unityFilePath("D:\\fx\\plasma.glsl", "object")).toBe("D:\\fx\\plasma.shader");
    expect(unityFilePath("D:\\fx\\plasma.glsl", "fullscreen")).toBe("D:\\fx\\plasma_fullscreen.shader");
    expect(unityFilePath(null, "object")).toBe("effect.shader");
    expect(unityFilePath("D:\\a.b\\noext", "object")).toBe("D:\\a.b\\noext.shader");
  });

  it("Shader 路径里不带扩展名和会打断字符串的字符", () => {
    expect(unityShaderPath("D:/fx/my.wave.glsl", "object")).toBe("ShaderMind/my.wave");
    expect(unityShaderPath('D:/fx/a"b.glsl', "object")).toBe("ShaderMind/a_b");
    expect(unityShaderPath(null, "object")).toBe("ShaderMind/Effect");
  });

  it("文件开头由程序写上「未经 Unity 编译验证」，这一行是注释，不影响 ShaderLab", () => {
    const code = withFileHeader('Shader "x" {}', "D:\\fx\\plasma.glsl", "fullscreen");
    expect(code.split("\n")[0]).toBe("// 由 ShaderMind 从 plasma.glsl 翻译（全屏，URP 12 的写法）。未经 Unity 编译验证。");
    expect(code.split("\n")[1]).toBe('Shader "x" {}');
    expect(withFileHeader("x", null, "object")).toContain("未命名的代码");
  });
});

describe("checkUnityShader：翻译结果的本地检查", () => {
  const withCode = (code: string) => OBJECT.replace("float r = length(fragCoord / _Resolution.xy);", `${code}\n    float r = 1.0;`);
  const problems = (code: string) => checkUnityShader(withCode(code), "object");

  it.each([
    ["vec3 a;", "vec2 / vec3 / vec4"],
    ["ivec2 a;", "vec2 / vec3 / vec4"],
    ["mat2 m;", "mat2 / mat3 / mat4"],
    ["float a = fract(1.5);", "fract"],
    ["float a = mix(0.0, 1.0, 0.5);", "mix"],
    ["float a = mod(5.0, 2.0);", "mod"],
    ["float a = dFdx(1.0);", "dFdx"],
    ["float a = inversesqrt(2.0);", "inversesqrt"],
    ["float4 a = texture(_iChannel0, float2(0.0, 0.0));", "GLSL 的纹理函数"],
    ["float a = iTime;", "内置名字"],
    ["float a = iResolution.x;", "内置名字"],
    ["float4 a = iMouse;", "内置名字"],
    ["float a = gl_FragCoord.x;", "gl_FragCoord"],
    ["float3 a = float3(1.0);", "只给一个标量"],
    ["float a = atan(1.0, 2.0);", "两个参数的 atan"],
    ["float a = atan(min(1.0, 2.0));", null],
    ["float a = atan2(1.0, 2.0);", null],
    ["float a = frac(1.5); float b = lerp(0.0, 1.0, a);", null],
    ["float a = fmod2(1.0);", null],
    ["float3 a = float3(a, a, a); float3 b = float3(a);", null],
  ])("%s", (code, expected) => {
    const found = problems(code);
    if (expected === null) expect(found).toEqual([]);
    else expect(found.join("\n")).toContain(expected);
  });

  it("注释和字符串里的 GLSL 名字不算（注释要保留，属性显示名可以叫 iChannel0）", () => {
    const shader = OBJECT.replace("float r =", '// iTime 和 vec3、fract(x) 都在注释里\n    /* mix(a, b) */\n    float r =').replace(
      '_Resolution ("Resolution", Vector)',
      '_iChannel0 ("iChannel0", 2D) = "black" {}\n        _Resolution ("iResolution", Vector)',
    );
    expect(checkUnityShader(shader, "object")).toEqual([]);
  });

  it("属性名 _iChannel0 不算没换掉的 iChannel0", () => {
    expect(problems("float4 a = SAMPLE_TEXTURE2D(_iChannel0, sampler_LinearRepeat, float2(0.0, 0.0));")).toEqual([]);
    expect(problems("float4 a = SAMPLE_TEXTURE2D(iChannel0, sampler_LinearRepeat, float2(0.0, 0.0));").join()).toContain("内置名字");
  });

  it("文件级没写 static 的变量：HLSL 里是 uniform，初值不生效", () => {
    const global = (line: string) => checkUnityShader(OBJECT.replace("static const float WIDTH = 0.04;", line), "object").join("\n");
    expect(global("const float WIDTH = 0.04;")).toContain("文件级的 WIDTH 没写 static");
    expect(global("float WIDTH = 0.04;")).toContain("文件级的 WIDTH 没写 static");
    expect(global("float3 WIDTH = float3(0.0, 0.0, 0.0);")).toContain("文件级的 WIDTH 没写 static");
    expect(global("float WIDTH[2] = { 0.0, 1.0 };")).toContain("文件级的 WIDTH 没写 static");
    expect(global("static float WIDTH = 0.04;")).toBe("");
    expect(global("static const float WIDTH = 0.04;")).toBe("");
  });

  it("函数里的 const 不用 static", () => {
    expect(problems("const float k = 2.0;")).toEqual([]);
  });

  it("include 了模板以外的文件：URP 12 里不一定有", () => {
    const add = (line: string) => OBJECT.replace("struct Attributes", `${line}\n            struct Attributes`);
    const globalSamplers = checkUnityShader(add('#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/GlobalSamplers.hlsl"'), "object").join();
    expect(globalSamplers).toContain("include 了 Packages/com.unity.render-pipelines.core/ShaderLibrary/GlobalSamplers.hlsl");
    expect(checkUnityShader(add('#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"'), "object").join()).toContain("Blit.hlsl");
    // 注释里的 include 不算
    expect(checkUnityShader(add('// #include "x.hlsl"'), "object")).toEqual([]);
    // 按槽位声明采样器是工程里的写法
    expect(checkUnityShader(add("TEXTURE2D(_iChannel0); SAMPLER(sampler_iChannel0);"), "object")).toEqual([]);
  });

  it("没 include Color.hlsl：SRGBToLinear 在里面，Core.hlsl 不带它", () => {
    const shader = OBJECT.replace('#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"', "");
    expect(checkUnityShader(shader, "object").join()).toContain("没有 include Color.hlsl");
  });

  it("结构缺东西、括号不配对", () => {
    expect(checkUnityShader("float4 frag() { return 0; }", "object").join()).toContain("缺少 Shader 声明");
    expect(checkUnityShader(OBJECT.replace(/ENDHLSL/g, ""), "object").join()).toContain("缺少 ENDHLSL");
    expect(checkUnityShader(`${OBJECT}}`, "object").join()).toContain("花括号不配对");
    expect(checkUnityShader(OBJECT.replace("return OUT;", "return (OUT;"), "object").join()).toContain("圆括号不配对");
    expect(checkUnityShader(OBJECT.replace(/"RenderPipeline" = "UniversalPipeline"/, ""), "object").join()).toContain("UniversalPipeline");
  });

  it("两种目标各查各的：全屏要 _ScaledScreenParams 和 ZTest Always，贴物体要 _Resolution", () => {
    expect(checkUnityShader(OBJECT, "fullscreen").join()).toContain("_ScaledScreenParams");
    expect(checkUnityShader(OBJECT, "fullscreen").join()).toContain("ZTest Always");
    expect(checkUnityShader(FULLSCREEN, "object").join()).toContain("_Resolution");
  });
});

describe("interpretTranslation", () => {
  function message(content: unknown[], stop_reason = "tool_use"): Message {
    return {
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "test",
      content,
      stop_reason,
      stop_sequence: null,
      stop_details: null,
      usage: { input_tokens: 1, output_tokens: 16000 },
    } as unknown as Message;
  }
  const tool = (input: unknown) => message([{ type: "tool_use", id: "toolu_1", name: WRITE_UNITY_SHADER_TOOL.name, input }]);

  it("通过检查：给出结果", () => {
    expect(interpretTranslation(tool({ shader: OBJECT, summary: "圆环", notes: ["注意一"] }), "object")).toEqual({
      kind: "done",
      translation: { shader: OBJECT, summary: "圆环", notes: ["注意一"], problems: [] },
    });
  });

  it("模型把代码包在 ``` 里：剥掉", () => {
    const outcome = interpretTranslation(tool({ shader: `\`\`\`hlsl\n${OBJECT}\n\`\`\``, summary: "x", notes: [] }), "object");
    expect(outcome).toMatchObject({ kind: "done", translation: { shader: OBJECT } });
  });

  it("没通过检查：回传每个问题（tool_result 标成错误），结果留着重给次数用完时显示", () => {
    const bad = OBJECT.replace("float r =", "float3 a = vec3(0.0);\n    float r =");
    const outcome = interpretTranslation(tool({ shader: bad, summary: "x", notes: [] }), "object");
    expect(outcome.kind).toBe("retry");
    if (outcome.kind !== "retry") return;
    expect(outcome.reason).toContain("本地检查没过");
    expect(JSON.stringify(outcome.reply.content)).toContain('"is_error":true');
    expect(JSON.stringify(outcome.reply.content)).toContain("vec2 / vec3 / vec4");
    expect(outcome.draft?.shader).toBe(bad);
    expect(outcome.draft?.problems.length).toBeGreaterThan(0);
  });

  it("没调用工具：回一句文字让它调用，没有可以显示的结果", () => {
    const outcome = interpretTranslation(message([{ type: "text", text: "好的" }], "end_turn"), "object");
    expect(outcome).toMatchObject({ kind: "retry", reason: "模型没有调用工具" });
    if (outcome.kind === "retry") {
      expect(outcome.draft).toBeUndefined();
      expect(outcome.reply.content).toEqual([{ type: "text", text: expect.stringContaining("write_unity_shader") }]);
    }
  });

  it("参数不完整：回传错误", () => {
    const outcome = interpretTranslation(tool({ shader: "  ", summary: "x", notes: [] }), "object");
    expect(outcome).toMatchObject({ kind: "retry", reason: "模型给的翻译结果不完整" });
  });

  it("被截断、被拒绝：不重给，直接停下", () => {
    expect(interpretTranslation(message([], "max_tokens"), "object")).toMatchObject({
      kind: "fail",
      reason: expect.stringContaining("写到 16,000 token 超过了「单次回复上限」"),
    });
    expect(interpretTranslation(message([], "refusal"), "object").kind).toBe("fail");
  });

  it("summary、notes 缺了也能用", () => {
    const outcome = interpretTranslation(tool({ shader: OBJECT, notes: "不是数组" }), "object");
    expect(outcome).toMatchObject({ kind: "done", translation: { summary: "翻译完成", notes: [] } });
  });
});

describe("自由模式不传课程参数：发出去的消息和显示的说明跟以前逐字一样", () => {
  it("消息", () => {
    const source = "void mainImage(out vec4 c, in vec2 p) {\n    c = vec4(1.0);\n}";
    const text = (target: "object" | "fullscreen") =>
      (buildTranslateMessage({ source, target, shaderPath: "D:\\fx\\plasma.glsl", canvas: { width: 640, height: 480 } }).content as { text: string }[])[0].text;
    expect(text("object")).toBe(
      `目标：贴物体\nShader 路径：ShaderMind/plasma\n预览画布现在是 640×480 像素，作为 _Resolution 的默认值。\n\n要翻译的代码（共 3 行）：\n\`\`\`glsl\n${source}\n\`\`\``,
    );
    expect(text("fullscreen")).toBe(`目标：全屏\nShader 路径：ShaderMind/plasma (Fullscreen)\n\n要翻译的代码（共 3 行）：\n\`\`\`glsl\n${source}\n\`\`\``);
  });

  it("用法说明、提醒和检查", () => {
    expect(unityHowTo("object")).toBe(
      "用法：新建材质选这个着色器，贴到 Quad、Mesh 或 Sprite 上。uv 0..1 对应整个画布，打进图集的 Sprite 的 uv 不是 0..1，画面会不对。Resolution 决定比例，默认是现在预览画布的尺寸。",
    );
    expect(unityHowTo("fullscreen")).toBe(
      "用法：新建材质选这个着色器，填到工程里用 cmd.Blit 画全屏的 Renderer Feature 的 Material 上（URP 12 没有内置的全屏 Pass）。这个特效不读屏幕颜色，会盖住整个画面。",
    );
    expect(unityCourseNotes("object")).toEqual([]);
    expect(withFileHeader("x", "D:\\fx\\plasma.glsl", "object")).toBe("// 由 ShaderMind 从 plasma.glsl 翻译（贴物体，URP 12 的写法）。未经 Unity 编译验证。\nx");
    // 保留透明度的写法在自由模式里不查
    expect(checkUnityShader(OBJECT, "object")).toEqual([]);
  });
});

describe("课页的翻译：课程的例外", () => {
  const course = (extra: Partial<CourseTranslation> = {}): CourseTranslation => ({
    name: "精灵溶解",
    origin: "第 7 级「2D 游戏常用招式」第 3 节「精灵溶解」",
    notice: [],
    alpha: false,
    role: null,
    dataChannels: [],
    ...extra,
  });
  const source = "void mainImage(out vec4 c, in vec2 p) {\n    c = texture(iChannel0, p);\n}";
  const textOf = (target: "object" | "fullscreen", c: CourseTranslation) =>
    (buildTranslateMessage({ source, target, shaderPath: null, canvas: { width: 256, height: 128 }, course: c }).content as { text: string }[])[0].text;

  it("系统提示词有「课程的例外」一节：只有消息里写明时才照做，写明了透明度、精灵、屏幕和存数据的图怎么改", () => {
    const section = TRANSLATE_SYSTEM_PROMPT.slice(TRANSLATE_SYSTEM_PROMPT.indexOf("## 课程的例外"), TRANSLATE_SYSTEM_PROMPT.indexOf("## 怎么回复"));
    expect(section).toContain("只有消息里写明时才照做");
    expect(section).toContain("return float4(color.rgb, saturate(color.a));");
    expect(section).toContain("Blend SrcAlpha OneMinusSrcAlpha");
    expect(section).toContain('_MainTex ("Sprite Texture", 2D) = "white" {}');
    expect(section).toContain("float3(_MainTex_TexelSize.zw, 1.0)");
    expect(section).toContain('_MainTex ("Source", 2D) = "black" {}');
    expect(section).toContain("不过 PreviewColor");
    // 没有例外时照模板输出 1 的说法还在，自由模式照旧
    expect(TRANSLATE_SYSTEM_PROMPT).toContain("输出的 alpha 被程序固定成 1.0");
  });

  it("消息：Shader 名用课名，贴物体的默认尺寸是这道挑战的判定尺寸", () => {
    const text = textOf("object", course());
    expect(text).toContain("Shader 路径：ShaderMind/精灵溶解");
    expect(text).toContain("这道挑战的判定尺寸是 256×128 像素，作为 _Resolution 的默认值。");
    expect(text).not.toContain("预览画布");
    // 没有例外的节不写那一段
    expect(text).not.toContain("课程的例外");
  });

  it("消息：列出这一次要照做的例外；保留透明度只在贴物体时算", () => {
    const sprite = textOf("object", course({ alpha: true, role: "sprite" }));
    expect(sprite).toContain("课程的例外（照系统提示词里「课程的例外」做）：\n- 保留透明度\n- iChannel0 代替精灵\n");
    expect(textOf("fullscreen", course({ role: "screen" }))).toContain("- iChannel0 代替屏幕");
    expect(textOf("object", course({ dataChannels: [1, 2] }))).toContain("- 存数据的图：iChannel1、iChannel2");
    expect(textOf("fullscreen", course({ alpha: true }))).not.toContain("课程的例外");
  });

  it("名字和文件头：用课名；文件头写出自哪一节，许可紧跟在第一行后面", () => {
    const c = course({ notice: ["//", "// 许可"] });
    expect(unityShaderPath(null, "fullscreen", c)).toBe("ShaderMind/精灵溶解 (Fullscreen)");
    expect(unityFilePath(null, "object", c)).toBe("精灵溶解.shader");
    expect(unityFilePath(null, "fullscreen", c)).toBe("精灵溶解_fullscreen.shader");
    expect(withFileHeader('Shader "x" {}', null, "object", c).split("\n")).toEqual([
      "// 由 ShaderMind 从 课程第 7 级「2D 游戏常用招式」第 3 节「精灵溶解」的从零挑战 翻译（贴物体，URP 12 的写法）。未经 Unity 编译验证。",
      "//",
      "// 许可",
      'Shader "x" {}',
    ]);
  });

  it("用法说明：精灵写明 Full Rect、不打进图集、留透明边；屏幕写明把相机画面传进来；存数据的图关掉 sRGB", () => {
    const sprite = unityHowTo("object", course({ alpha: true, role: "sprite" }));
    expect(sprite).toContain("SpriteRenderer");
    expect(sprite).toContain("Full Rect");
    expect(sprite).toContain("不打进图集");
    expect(sprite).toContain("透明的边");
    expect(sprite).toContain("默认是这道挑战的判定尺寸");
    expect(sprite).toContain("Blend SrcAlpha OneMinusSrcAlpha");
    const screen = unityHowTo("fullscreen", course({ role: "screen" }));
    expect(screen).toContain("把相机画面当 source 传给 cmd.Blit");
    expect(screen).not.toContain("不读屏幕颜色");
    expect(unityHowTo("fullscreen", course())).toContain("不读屏幕颜色");
    const data = unityHowTo("object", course({ dataChannels: [1] }));
    expect(data).toContain("iChannel1 存的是数不是颜色");
    expect(data).toContain("sRGB (Color Texture) 关掉");
    expect(data).toContain("Texture Type 保持 Default");
  });

  it("提醒：保留透明度的节翻成全屏时透明度没了；翻成贴物体时提醒线性工程里半透明看起来不一样", () => {
    expect(unityCourseNotes("fullscreen", course({ alpha: true }))).toEqual([expect.stringContaining("透明的地方不会透出底下的画面")]);
    expect(unityCourseNotes("object", course({ alpha: true }))).toEqual([expect.stringContaining("线性色彩空间的工程里")]);
    expect(unityCourseNotes("object", course())).toEqual([]);
  });

  it("纹理槽的提醒：精灵看精灵图的导入设置，屏幕看 Renderer Feature 传进来的贴图", () => {
    const channels = [{ wrap: "clamp" as const, filter: "linear" as const }, null, null, null];
    expect(unityChannelNotes(source, channels, course({ role: "sprite" }))).toEqual([
      expect.stringContaining("iChannel0（精灵）在 ShaderMind 里是 Clamp、Bilinear：把精灵图导入设置"),
    ]);
    expect(unityChannelNotes(source, channels, course({ role: "screen" }))).toEqual([expect.stringContaining("cmd.GetTemporaryRT 不传 filter 时是 Point")]);
  });

  describe("本地检查", () => {
    const ALPHA = OBJECT.replace("ZWrite Off", "ZWrite Off\n        Blend SrcAlpha OneMinusSrcAlpha").replace(
      "return float4(color.rgb, 1.0);",
      "return float4(color.rgb, saturate(color.a));",
    );
    const SPRITE = ALPHA.replace(
      "static const float WIDTH = 0.04; // 圆环宽度",
      "TEXTURE2D(_MainTex);\nSAMPLER(sampler_MainTex);\nstatic const float WIDTH = 0.04; // 圆环宽度",
    ).replace("float r = length(fragCoord / _Resolution.xy);", "float r = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, fragCoord / _Resolution.xy).a;");

    it("按例外写好的能过", () => {
      expect(checkUnityShader(ALPHA, "object", course({ alpha: true }))).toEqual([]);
      expect(checkUnityShader(SPRITE, "object", course({ alpha: true, role: "sprite" }))).toEqual([]);
    });

    it("保留透明度：要有 Blend 行，frag 输出的 alpha 不能固定成 1；翻成全屏时不查", () => {
      const found = checkUnityShader(OBJECT, "object", course({ alpha: true })).join("\n");
      expect(found).toContain("要加 Blend SrcAlpha OneMinusSrcAlpha");
      expect(found).toContain("frag 输出的 alpha 不能固定成 1");
      const one = OBJECT.replace("return float4(color.rgb, 1.0);", "return float4(color.rgb, 1);");
      expect(checkUnityShader(one, "object", course({ alpha: true })).join()).toContain("不能固定成 1");
      // 别的函数里返回 alpha 为 1 的颜色不算
      const helper = ALPHA.replace("static const float WIDTH", "float4 Opaque(float3 c) { return float4(c, 1.0); }\nstatic const float WIDTH");
      expect(checkUnityShader(helper, "object", course({ alpha: true }))).toEqual([]);
      expect(checkUnityShader(FULLSCREEN, "fullscreen", course({ alpha: true }))).toEqual([]);
    });

    it("精灵、屏幕：要换成 _MainTex，不该再有 _iChannel0", () => {
      const old = ALPHA.replace(
        "static const float WIDTH = 0.04; // 圆环宽度",
        "TEXTURE2D(_iChannel0);\nSAMPLER(sampler_iChannel0);\nstatic const float WIDTH = 0.04; // 圆环宽度",
      );
      const found = checkUnityShader(old, "object", course({ alpha: true, role: "sprite" })).join("\n");
      expect(found).toContain("iChannel0 代替精灵，要换成 _MainTex");
      expect(found).toContain("不该再有 _iChannel0");
      expect(checkUnityShader(FULLSCREEN, "fullscreen", course({ role: "screen" })).join()).toContain("iChannel0 代替屏幕，要换成 _MainTex");
    });

    it("存数据的图：读它的结果不过 PreviewColor", () => {
      const read = (line: string) => OBJECT.replace("float r = length(fragCoord / _Resolution.xy);", `${line}\n    float r = 1.0;`);
      const data = course({ dataChannels: [1] });
      const wrapped = read("float3 n = PreviewColor(SAMPLE_TEXTURE2D(_iChannel1, sampler_iChannel1, fragCoord)).rgb;");
      expect(checkUnityShader(wrapped, "object", data).join()).toContain("iChannel1 存的是数，读它的结果不过 PreviewColor");
      expect(checkUnityShader(read("float3 n = SAMPLE_TEXTURE2D(_iChannel1, sampler_iChannel1, fragCoord).rgb;"), "object", data)).toEqual([]);
      // 颜色图照旧过 PreviewColor
      expect(checkUnityShader(read("float3 c = PreviewColor(SAMPLE_TEXTURE2D(_iChannel0, sampler_iChannel0, fragCoord)).rgb;"), "object", data)).toEqual([]);
    });

    it("解读回复时用课程的检查", () => {
      const reply = {
        id: "m",
        type: "message",
        role: "assistant",
        model: "t",
        content: [{ type: "tool_use", id: "toolu_1", name: WRITE_UNITY_SHADER_TOOL.name, input: { shader: OBJECT, summary: "x", notes: [] } }],
        stop_reason: "tool_use",
        stop_sequence: null,
        stop_details: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      } as unknown as Message;
      expect(interpretTranslation(reply, "object").kind).toBe("done");
      expect(interpretTranslation(reply, "object", course({ alpha: true })).kind).toBe("retry");
    });
  });

  it("usesChannel：注释里的不算，iChannelResolution 算", () => {
    expect(usesChannel("// iChannel0\nfloat a;", 0)).toBe(false);
    expect(usesChannel("vec2 s = iChannelResolution[ 1 ].xy;", 1)).toBe(true);
    expect(usesChannel("texture(iChannel10, p)", 1)).toBe(false);
  });
});

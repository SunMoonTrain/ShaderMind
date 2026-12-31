/**
 * 一键翻译（第 6 级）：把 ShaderMind 的 GLSL 翻译成 Unity URP 的 .shader 文件。
 *
 * 这里只有纯函数和固定的文字：翻译用的系统提示词（着色器约定直接取自 glsl.ts）、两种目标的模板、
 * 工具定义、发给模型的消息，以及翻译结果的本地检查。ShaderMind 里没有 Unity，本地检查只能看文本：
 * 结构齐不齐、有没有没翻译干净的 GLSL。
 *
 * 模板按 URP 12（Unity 2021.3 + 2D Renderer）写，这是目标工程实际用的版本。写法核对过工程 PackageCache 里的
 * URP 12.1.15 源码，并用 D3DCompiler_47 加这些头文件实际编译过（Unity 的 D3D11 目标用的同一个编译器）。
 * 注意 URP 12 没有 GlobalSamplers.hlsl，也没有内置的 Full Screen Pass。
 *
 * 课程模式的课页也用这套翻译，多传一个 CourseTranslation（精灵、屏幕、透明度、存数据的图这几条约定）；
 * 自由模式不传，发给模型的消息、本地检查和显示的说明都和以前一样。
 */
import { FRAGMENT_HEADER, SURFACE_HEADER, shaderMode } from "../glsl";
import { DEFAULT_VIEW } from "../model/orbit";
import type { FilterMode, WrapMode } from "../renderer";
import { schemaFailed, type Message, type MessageParam, type MessageParams, type Tool } from "./api";
import { stripComments } from "./diff";
import { UNIFORM_MEANINGS } from "./prompt";

export type UnityTarget = "object" | "fullscreen";

export const UNITY_TARGET_LABELS: Record<UnityTarget, string> = { object: "贴物体", fullscreen: "全屏" };

/** 课页翻译时多给的东西（docs/course-plan.md「存进 shader 库和翻译成 Unity」） */
export interface CourseTranslation {
  /** 课名，Windows 不允许的字符已经换掉：Shader 名和保存时的默认文件名用它 */
  name: string;
  /** 文件开头说明里的出处，比如「第 7 级第 3 节「精灵溶解」」 */
  origin: string;
  /** 文件开头多加的注释行（带 //），比如哈希的许可 */
  notice: string[];
  /** 这一节保留透明度（meta.json 的 alpha）：只有翻成贴物体时照算出的 alpha 输出 */
  alpha: boolean;
  /** 代码用到了 iChannel0，而它代替精灵还是屏幕（meta.json 的 role）；没写 role 或代码没用到时为 null */
  role: "sprite" | "screen" | null;
  /** 代码用到的、存数据的图（meta.json 的 data）在哪几个槽 */
  dataChannels: number[];
}

/** 这次翻译实际要照做的课程例外：透明度只在贴物体时保留；精灵只配贴物体、屏幕只配全屏（校验脚本保证配得上） */
function courseRules(course: CourseTranslation | undefined, target: UnityTarget) {
  return {
    alpha: !!course?.alpha && target === "object",
    sprite: course?.role === "sprite" && target === "object",
    screen: course?.role === "screen" && target === "fullscreen",
    data: course?.dataChannels ?? [],
  };
}

/** 代码（注释不算）用到了 iChannelN 或 iChannelResolution[N] */
export function usesChannel(source: string, channel: number): boolean {
  return new RegExp(`\\biChannel${channel}\\b|\\biChannelResolution\\s*\\[\\s*${channel}\\s*\\]`).test(stripComments(source));
}

/** 两个模板共用的颜色输出：先截断到 0..1，再按工程的色彩空间转换 */
const OUTPUT_COLOR = `                // ShaderMind 的画布是 8 位的，超出 0..1 的部分被截断；输出的值直接就是屏幕上的颜色，线性色彩空间的工程要转一下才和预览一样
                color.rgb = saturate(color.rgb);
                #if !defined(UNITY_COLORSPACE_GAMMA)
                color.rgb = SRGBToLinear(color.rgb);
                #endif
                return float4(color.rgb, 1.0);`;

const OPTIONAL_PROPERTIES = `        // 代码用到才写：
        // _iChannel0 ("iChannel0", 2D) = "black" {}
        // _Mouse ("iMouse", Vector) = (0, 0, 0, 0)
        // _Date ("iDate", Vector) = (2000, 0, 1, 0)`;

const VERTEX_INPUTS = `            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionHCS : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            // 代码用到才写：TEXTURE2D(_iChannel0); SAMPLER(sampler_iChannel0);`;

const VERTEX_SHADER = `            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                OUT.positionHCS = TransformObjectToHClip(IN.positionOS.xyz);
                OUT.uv = IN.uv;
                return OUT;
            }`;

const INCLUDES = `            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"`;

export const OBJECT_TEMPLATE = `Shader "（消息里给的 Shader 路径）"
{
    Properties
    {
        // 决定 fragCoord 和 iResolution 的比例，默认值是消息里给的预览画布尺寸
        _Resolution ("Resolution", Vector) = (1024, 1024, 0, 0)
${OPTIONAL_PROPERTIES}
    }
    SubShader
    {
        // 2D Renderer：不写深度，才不会挡住排序在后面的精灵；不剔除背面，精灵可能被翻转
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" }
        Cull Off
        ZWrite Off

        Pass
        {
            Name "ShaderMind"

            HLSLPROGRAM
${INCLUDES}

${VERTEX_INPUTS}

            CBUFFER_START(UnityPerMaterial)
                float4 _Resolution;
                // 代码用到才写：float4 _iChannel0_TexelSize; float4 _Mouse; float4 _Date;
            CBUFFER_END

            // 翻译后的用户代码放在这里：static const、函数、mainImage

${VERTEX_SHADER}

            float4 frag(Varyings IN) : SV_Target
            {
                float4 color = float4(0.0, 0.0, 0.0, 1.0);
                mainImage(color, IN.uv * _Resolution.xy);
${OUTPUT_COLOR}
            }
            ENDHLSL
        }
    }
}`;

export const FULLSCREEN_TEMPLATE = `Shader "（消息里给的 Shader 路径）"
{
    Properties
    {
${OPTIONAL_PROPERTIES}
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }
        ZTest Always
        ZWrite Off
        Cull Off

        Pass
        {
            Name "ShaderMind"

            HLSLPROGRAM
${INCLUDES}

            // 配合用 cmd.Blit 画全屏的 Renderer Feature：画的是带顶点的四边形，uv 的原点在画面左下角（和 URP 12 自带的 Blit 着色器一样）
${VERTEX_INPUTS}

            // 代码用到才写，一个都没用到时这一段整个不要：
            // CBUFFER_START(UnityPerMaterial)
            //     float4 _iChannel0_TexelSize; float4 _Mouse; float4 _Date;
            // CBUFFER_END

            // 翻译后的用户代码放在这里：static const、函数、mainImage

${VERTEX_SHADER}

            float4 frag(Varyings IN) : SV_Target
            {
                float2 uv = IN.uv;
                // uv.y = 1.0 - uv.y;  // 如果画面上下颠倒，取消这一行的注释
                float4 color = float4(0.0, 0.0, 0.0, 1.0);
                mainImage(color, uv * _ScaledScreenParams.xy);
${OUTPUT_COLOR}
            }
            ENDHLSL
        }
    }
}`;

/** 模型着色器（mainSurface）贴物体的模板。三个 Pass 共用一段代码：先画背面再画正面；2D Renderer 不认 UniversalForward，正面多写一个 */
export const SURFACE_TEMPLATE = `Shader "（消息里给的 Shader 路径）"
{
    Properties
    {
        // 代码用到才写：
        // [ToggleUI] _UseSceneLight ("Use Scene Light", Float) = 1
        // _LightDir ("Light Dir (Object Space)", Vector) = (${DEFAULT_VIEW.light.map((v) => v.toFixed(3)).join(", ")}, 0)
        // _iChannel0 ("iChannel0", 2D) = "black" {}
        // _Date ("iDate", Vector) = (2000, 0, 1, 0)
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" }
        Blend SrcAlpha OneMinusSrcAlpha, Zero One
        ZWrite On

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            float2 uv : TEXCOORD0;
        };

        struct Varyings
        {
            float4 positionHCS : SV_POSITION;
            float2 uv : TEXCOORD0;
            float3 positionOS : TEXCOORD1;
            float3 normalOS : TEXCOORD2;
        };

        // 代码用到才写：TEXTURE2D(_iChannel0); SAMPLER(sampler_iChannel0);

        // 代码用到才写，一个都没用到时这一段整个不要：
        // CBUFFER_START(UnityPerMaterial)
        //     float _UseSceneLight; float4 _LightDir; float4 _iChannel0_TexelSize; float4 _Date;
        // CBUFFER_END

        // 代码用到才写：static float3 sCameraPos; static float3 sLightDir; static bool sFrontFacing; static float2 sFragCoord; static float2 sUV;

        // 翻译后的用户代码放在这里：static const、函数、mainVertex（有才写）、mainSurface

        // 顶点和片段着色器都先调用它：相机和光换算到模型空间
        void SetInputs(float2 uv)
        {
            // 代码用到才写：
            // sCameraPos = TransformWorldToObject(GetCameraPositionWS());
            // sLightDir = _UseSceneLight > 0.5 ? TransformWorldToObjectDir(_MainLightPosition.xyz) : normalize(_LightDir.xyz);
            // sUV = uv;
        }

        Varyings vert(Attributes IN)
        {
            Varyings OUT;
            float3 pos = IN.positionOS.xyz;
            float3 normal = normalize(IN.normalOS);
            SetInputs(IN.uv);
            // 代码里有 mainVertex 才写：mainVertex(pos, normal, IN.uv);
            OUT.positionHCS = TransformObjectToHClip(pos);
            OUT.uv = IN.uv;
            OUT.positionOS = pos;
            OUT.normalOS = normal;
            return OUT;
        }

        float4 Shade(Varyings IN, bool frontFacing)
        {
            SetInputs(IN.uv);
            // 代码用到才写：
            // sFrontFacing = frontFacing;
            // sFragCoord = GetNormalizedScreenSpaceUV(IN.positionHCS) * _ScaledScreenParams.xy;
            float4 color = float4(0.0, 0.0, 0.0, 1.0);
            mainSurface(color, IN.positionOS, normalize(IN.normalOS), IN.uv);
            // ShaderMind 的画布是 8 位的，超出 0..1 的部分被截断；输出的值直接就是屏幕上的颜色，线性色彩空间的工程要转一下才和预览一样
            color = saturate(color);
            #if !defined(UNITY_COLORSPACE_GAMMA)
            color.rgb = SRGBToLinear(color.rgb);
            #endif
            return color;
        }

        float4 fragBack(Varyings IN) : SV_Target { return Shade(IN, false); }
        float4 fragFront(Varyings IN) : SV_Target { return Shade(IN, true); }
        ENDHLSL

        // 先画背面，再画正面：半透明和 discard 的地方看得到内壁
        Pass
        {
            Name "Back"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Front

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment fragBack
            ENDHLSL
        }

        Pass
        {
            Name "Front"
            Tags { "LightMode" = "UniversalForward" }
            Cull Back

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment fragFront
            ENDHLSL
        }

        // 2D Renderer 用的正面
        Pass
        {
            Name "Front2D"
            Tags { "LightMode" = "Universal2D" }
            Cull Back

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment fragFront
            ENDHLSL
        }
    }
}`;

const header = FRAGMENT_HEADER.trimEnd();

/** 翻译用的系统提示词：三个模板都在里面，换目标不影响缓存 */
export const TRANSLATE_SYSTEM_PROMPT = `你是 ShaderMind 里的着色器翻译助手：把 ShaderMind 的 GLSL 片段着色器翻译成 Unity URP 里能直接用的 .shader 文件（HLSL），画面要和 ShaderMind 的预览一致。目标工程是 Unity 2021.3 + URP 12（2D Renderer），只能用 URP 12 里有的东西。

## 要翻译的代码是什么样的（取自程序源码）

- GLSL ES 3.00。编译前程序把下面这段头部拼在代码前面，所以代码里可以直接用这些名字：

\`\`\`glsl
${header}
\`\`\`

- 入口是 \`void mainImage(out vec4 fragColor, in vec2 fragCoord)\`：fragCoord 是像素坐标，左下角为原点，像素中心落在 .5 上。输出的 alpha 被程序固定成 1.0。也可能直接写 \`void main()\` 并写全局的 \`fragColor\`，这时改写成 mainImage 的形式，\`gl_FragCoord.xy\` 换成 fragCoord。
- 消息里写明是「模型着色器」时，入口是 \`void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)\`，画的是 3D 模型的表面，见下面「模型着色器」。
- 内置 uniform 的含义：
${UNIFORM_MEANINGS.map(([name, meaning]) => `  - \`${name}\`：${meaning}`).join("\n")}
- 纹理上传时已经上下翻转过，v = 0 是图片的下边，和 Unity 一样，纹理坐标不用再翻转。

## 模板

按消息里的目标选一个模板（模型着色器用第三个），保留模板的结构和模板里的注释，把翻译后的用户代码放到标明的位置。标着「代码用到才写」的东西，代码没用到就不要写，这几行注释也不要留下。

### 贴物体（材质贴在模型上，模型的 uv 对应 ShaderMind 的整个画布）

\`\`\`hlsl
${OBJECT_TEMPLATE}
\`\`\`

### 全屏（配合工程里用 cmd.Blit 画全屏的 Renderer Feature，URP 12 没有内置的全屏 Pass）

\`\`\`hlsl
${FULLSCREEN_TEMPLATE}
\`\`\`

### 模型着色器（目标是贴物体，消息里写明才用）

\`\`\`hlsl
${SURFACE_TEMPLATE}
\`\`\`

- 头部末尾另有这几行，代码里可以直接用：

\`\`\`glsl
${SURFACE_HEADER.trimEnd()}
\`\`\`

- 坐标系和 Unity 的模型空间一样（左手系，正面朝 −z），pos、normal、uv 不用换算。三个 Pass 都要保留。
- 可能还有 \`void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv)\`，在顶点着色器里变形，结果传给 mainSurface。它和它调用的函数里不能隐式求导：采样写 SAMPLE_TEXTURE2D_LOD(..., 0)。
- 这几个名字按下面换，其余照「内置名字的对应」：
  - \`iCameraPos\` → \`sCameraPos\`，\`iLightDir\` → \`sLightDir\`，\`gl_FrontFacing\` → \`sFrontFacing\`，\`gl_FragCoord.xy\` → \`sFragCoord\`，都是模板里的 static 变量，用到哪个写哪个，并在模板标明的位置赋值
  - \`iResolution\` → \`float3(_ScaledScreenParams.xy, 1.0)\`，不要 \`_Resolution\`
  - \`vUV\` → \`sUV\`，\`iMouse\` → \`float4(0.0, 0.0, 0.0, 0.0)\`（恒为 0，不要 \`_Mouse\`）
- 输出的 alpha 是不透明度，照算出的值输出，不固定成 1。

## 内置名字的对应

- \`iTime\`、\`iChannelTime[n]\` → \`_Time.y\`
- \`iTimeDelta\` → \`unity_DeltaTime.x\`
- \`iFrameRate\` → \`unity_DeltaTime.y\`
- \`iFrame\` → \`((int)(_Time.y * 60.0))\`（Unity 的着色器里没有帧序号，按 60 fps 算）
- \`iResolution\` → 贴物体用 \`float3(_Resolution.xy, 1.0)\`，全屏用 \`float3(_ScaledScreenParams.xy, 1.0)\`
- \`vUV\` → 在文件级声明 \`static float2 sUV;\`，在 frag 里调用 mainImage 之前赋值（贴物体是 \`IN.uv\`，全屏是上面算的 \`uv\`），代码里用 \`sUV\`
- \`iMouse\` → 材质属性 \`_Mouse\`，\`iDate\` → 材质属性 \`_Date\`（Unity 里没有这两个输入，默认值见模板）
- \`iSampleRate\` → \`44100.0\`
- \`HW_PERFORMANCE\` → 代码用到时保留 \`#define HW_PERFORMANCE 1\`
- \`iChannelN\` → 纹理 \`_iChannelN\`：属性、\`TEXTURE2D(_iChannelN);\`、\`SAMPLER(sampler_iChannelN);\` 都按模板写，采样写 \`SAMPLE_TEXTURE2D(_iChannelN, sampler_iChannelN, p)\`。\`iChannelResolution[N]\` → \`float3(_iChannelN_TexelSize.zw, 1.0)\`
- 线性色彩空间的工程里，Unity 采样颜色贴图时已经把值转成了线性，ShaderMind 里是没转换的值。代码用到纹理时，定义下面这个函数，所有采样结果都过一遍：

\`\`\`hlsl
float4 PreviewColor(float4 c)
{
    #if !defined(UNITY_COLORSPACE_GAMMA)
    c.rgb = LinearToSRGB(c.rgb);
    #endif
    return c;
}
\`\`\`

## GLSL 和 HLSL 的差异（每一条都要照做）

- 类型：\`vec2/3/4\` → \`float2/3/4\`，\`ivec\` → \`int2/3/4\`，\`uvec\` → \`uint2/3/4\`，\`bvec\` → \`bool2/3/4\`，\`mat2/3/4\` → \`float2x2/3x3/4x4\`。
- 函数：\`fract\` → \`frac\`，\`mix\` → \`lerp\`，\`dFdx/dFdy\` → \`ddx/ddy\`，\`inversesqrt(x)\` → \`1.0 / sqrt(x)\`，两个参数的 \`atan(y, x)\` → \`atan2(y, x)\`（一个参数的 \`atan(x)\` 不变）。
- \`mod\`：HLSL 的 \`fmod\` 结果的符号跟被除数，GLSL 的 \`mod\` 跟除数，负数时结果不同。不要换成 fmod，要写成 \`x - y * floor(x / y)\`，用得多时定义一个 \`glsl_mod\` 函数（float、float2、float3 的重载按需写）。
- 矩阵：GLSL 构造矩阵时按列填，HLSL 按行填。构造时参数的顺序不变（得到的是转置），相乘时把顺序反过来，两者正好抵消：\`m * v\` → \`mul(v, m)\`，\`v * m\` → \`mul(m, v)\`，\`m1 * m2\` → \`mul(m2, m1)\`，\`v *= m\` → \`v = mul(m, v)\`。
- 向量构造：HLSL 不接受单个标量的构造，\`vec3(x)\` → \`float3(x, x, x)\`（x 比较长时写 \`((float3)(x))\`）。
- 比较：两个向量 \`a == b\` → \`all(a == b)\`，\`a != b\` → \`any(a != b)\`；\`lessThan(a, b)\` → \`a < b\`，其它同理。
- 全局变量：文件级的 \`const float X = 1.0;\` 必须写成 \`static const float X = 1.0;\`，没有 const 的写成 \`static float\`。HLSL 里不带 static 的全局变量是 uniform，初值不生效，值会是 0。函数里的 const 不用改。
- 数组：\`float a[3] = float[3](1.0, 2.0, 3.0);\` → \`float a[3] = { 1.0, 2.0, 3.0 };\`。
- 结构体：HLSL 没有构造函数，\`Foo(a, b)\` 要写成先声明再逐个字段赋值。
- 纹理：\`textureLod(t, p, l)\` → \`SAMPLE_TEXTURE2D_LOD(t, s, p, l)\`，\`texelFetch(t, ip, l)\` → \`LOAD_TEXTURE2D_LOD(t, ip, l)\`，\`textureSize(t, 0)\` → \`int2(_iChannelN_TexelSize.zw)\`。循环里采样用 \`SAMPLE_TEXTURE2D_LOD(..., 0)\`，否则 HLSL 不允许在循环里隐式求导。
- 去掉 \`#version\`、\`precision\`、\`highp\` 这些；\`in\`、\`out\`、\`inout\` 不用改。
- HLSL 的关键字不能当名字（比如 \`line\`、\`point\`、\`triangle\`、\`linear\`）：原代码用了这些名字才改，加个下划线，并写进 notes。

## 其它要求

- 保留原代码里的注释和参数名：函数名、变量名、常量名、#define 都不改，注释的内容和位置都不改，也不要新加解释性的注释。
- 只翻译，不优化、不改效果，数值原样保留。
- 不要把内置名字用 #define 定义回 GLSL 的名字（比如 \`#define iTime _Time.y\`），要直接换掉。
- 除了模板里的 Core.hlsl 和 Color.hlsl，不要 include 别的文件：URP 12 里不一定有（比如 GlobalSamplers.hlsl 就没有）。

## 课程的例外（只有消息里写明时才照做）

ShaderMind 的课程模式也用这个翻译。消息里有「课程的例外」这一段时，按列出的几条改上面的做法，没列的照旧；消息里没有这一段，下面这些一条也不用。

- 保留透明度（只和贴物体一起出现）：输出算出的 alpha，不再固定成 1。模板里的 \`return float4(color.rgb, 1.0);\` 改成 \`return float4(color.rgb, saturate(color.a));\`（color.rgb 不乘 alpha），并在 \`ZWrite Off\` 下面加一行 \`Blend SrcAlpha OneMinusSrcAlpha\`。frag 里 color 的初值、截断和色彩空间的转换照旧。
- iChannel0 代替精灵（只和贴物体一起出现）：材质用在 SpriteRenderer 上，iChannel0 换成 SpriteRenderer 填进来的精灵图 \`_MainTex\`，不再有 \`_iChannel0\`。属性写 \`_MainTex ("Sprite Texture", 2D) = "white" {}\`，和 URP 12 自带的 Sprite-Unlit-Default 一样在 CBUFFER 外面写 \`TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);\`，采样写 \`SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, p)\`，采样结果照旧过 PreviewColor。\`iChannelResolution[0]\` 换成 \`float3(_MainTex_TexelSize.zw, 1.0)\`，用到时在 CBUFFER 外面声明 \`float4 _MainTex_TexelSize;\`。
- iChannel0 代替屏幕（只和全屏一起出现）：iChannel0 换成 cmd.Blit 传进来的画面 \`_MainTex\`，不再有 \`_iChannel0\`。属性写 \`_MainTex ("Source", 2D) = "black" {}\`（材质没有这个属性时 Blit 不传画面），其余写法和上一条一样。
- 存数据的图（消息里写明是哪几个 iChannel）：这几张图存的是数（比如法线），不是颜色，读它们的结果不过 PreviewColor；别的图照旧过。

这几条带来的用法（精灵怎么设、画面怎么传进来、导入时关掉 sRGB）程序会写在用法说明里，notes 里不用写。

## 怎么回复

调用一次 write_unity_shader，不要只用文字回复。shader 是完整的 .shader 文件内容，不带 Markdown 代码块标记；summary 用一句中文说明这是什么效果；notes 是用户在 Unity 里要注意的事，每条一句中文，比如哪些输入在 Unity 里没有（iMouse、iDate 成了材质属性）；贴图的 Wrap、Filter 程序会提醒，不用写；没有就给空数组。`;

export function translateSystemFor(cache: boolean): MessageParams["system"] {
  return cache ? [{ type: "text", text: TRANSLATE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }] : TRANSLATE_SYSTEM_PROMPT;
}

export const WRITE_UNITY_SHADER_TOOL: Tool = {
  name: "write_unity_shader",
  description: "提交翻译好的完整 .shader 文件。",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      shader: { type: "string", description: "完整的 .shader 文件内容，不带 Markdown 代码块标记" },
      summary: { type: "string", description: "一句中文，说明这是什么效果" },
      notes: { type: "array", items: { type: "string" }, description: "用户在 Unity 里要注意的事，每条一句中文；没有就给空数组" },
    },
    required: ["shader", "summary", "notes"],
    additionalProperties: false,
  },
};

/** 路径里的文件名，不带扩展名 */
function stem(path: string): string {
  return (path.split(/[\\/]/).pop() ?? "").replace(/\.[^.]*$/, "");
}

/** .shader 里 Shader "…" 的路径，决定它在 Unity 材质的着色器菜单里的位置；课页用课名 */
export function unityShaderPath(shaderPath: string | null, target: UnityTarget, course?: CourseTranslation): string {
  const name = course ? course.name : (shaderPath && stem(shaderPath).replace(/["\\/]/g, "_")) || "Effect";
  return `ShaderMind/${name}${target === "fullscreen" ? " (Fullscreen)" : ""}`;
}

/** 保存对话框的默认路径：和 GLSL 文件放在一起，全屏版加后缀，两种可以并存；课页只给文件名（课名） */
export function unityFilePath(shaderPath: string | null, target: UnityTarget, course?: CourseTranslation): string {
  const base = course ? course.name : shaderPath ? shaderPath.replace(/\.[^.\\/]*$/, "") : "effect";
  return `${base}${target === "fullscreen" ? "_fullscreen" : ""}.shader`;
}

/** 文件开头的说明：由程序加，不靠模型，「未经 Unity 编译验证」一定在；课页的还写上出自哪一节、哈希的许可 */
export function withFileHeader(shader: string, shaderPath: string | null, target: UnityTarget, course?: CourseTranslation): string {
  const from = course ? `课程${course.origin}的从零挑战` : shaderPath ? (shaderPath.split(/[\\/]/).pop() ?? "") : "未命名的代码";
  const head = `// 由 ShaderMind 从 ${from} 翻译（${UNITY_TARGET_LABELS[target]}，URP 12 的写法）。未经 Unity 编译验证。`;
  return [head, ...(course?.notice ?? []), shader].join("\n");
}

/** 面板上的用法说明；课页的按这一节的精灵、屏幕、透明度和存数据的图写 */
export function unityHowTo(target: UnityTarget, course?: CourseTranslation, model = false): string {
  if (model) {
    return "用法：新建材质选这个着色器，贴到 3D 物体上。大小按 Unity 自带的 Sphere、Cube、Quad 写：半径 0.5、边长 1，别的模型要改代码里和位置有关的数。Use Scene Light 打开时光的方向取场景的主光；场景没有主光或用 2D Renderer 时关掉它，用 Light Dir。没用到光的代码没有这两项。";
  }
  if (!course) {
    return target === "fullscreen"
      ? "用法：新建材质选这个着色器，填到工程里用 cmd.Blit 画全屏的 Renderer Feature 的 Material 上（URP 12 没有内置的全屏 Pass）。这个特效不读屏幕颜色，会盖住整个画面。"
      : "用法：新建材质选这个着色器，贴到 Quad、Mesh 或 Sprite 上。uv 0..1 对应整个画布，打进图集的 Sprite 的 uv 不是 0..1，画面会不对。Resolution 决定比例，默认是现在预览画布的尺寸。";
  }
  const rules = courseRules(course, target);
  const parts: string[] = [];
  if (target === "fullscreen") {
    parts.push("用法：新建材质选这个着色器，填到工程里用 cmd.Blit 画全屏的 Renderer Feature 的 Material 上（URP 12 没有内置的全屏 Pass）。");
    parts.push(
      rules.screen
        ? "这个特效读屏幕：Renderer Feature 要把相机画面当 source 传给 cmd.Blit，着色器从 _MainTex 读到它。"
        : "这个特效不读屏幕颜色，会盖住整个画面。",
    );
  } else if (rules.sprite) {
    parts.push(
      "用法：新建材质选这个着色器，填到 SpriteRenderer 的 Material 上，精灵的图由 SpriteRenderer 填进 _MainTex。精灵的 Mesh Type 要选 Full Rect、不打进图集，不然 uv 不是 0 到 1，画面会错位；描边、外发光这类画在精灵外面的效果，图的四周要留透明的边。SpriteRenderer 上的 Color 不起作用。Resolution 决定比例，默认是这道挑战的判定尺寸。",
    );
  } else {
    parts.push(
      "用法：新建材质选这个着色器，贴到 Quad、Mesh 或 Sprite 上。uv 0..1 对应整个画布，打进图集的 Sprite 的 uv 不是 0..1，画面会不对。Resolution 决定比例，默认是这道挑战的判定尺寸。",
    );
  }
  if (rules.alpha) parts.push("透明的地方按算出的 alpha 和后面的画面混合（Blend SrcAlpha OneMinusSrcAlpha）。");
  if (rules.data.length) {
    const names = rules.data.map((c) => `iChannel${c}`).join("、");
    parts.push(`${names} 存的是数不是颜色：导入这张图时 Texture Type 保持 Default（选 Normal map 的话 Unity 会换一种存法），把 sRGB (Color Texture) 关掉。`);
  }
  return parts.join("");
}

/** 课页结果区多给的提醒：保留透明度的节翻成全屏时透明度没了，翻成贴物体时半透明的地方和课页看起来不一样 */
export function unityCourseNotes(target: UnityTarget, course?: CourseTranslation): string[] {
  if (!course?.alpha) return [];
  return target === "fullscreen"
    ? ["这一节保留透明度，但翻成全屏时 alpha 和别的节一样固定成 1：透明的地方不会透出底下的画面，显示的是算出的颜色，会盖住整个画面"]
    : ["线性色彩空间的工程里，Unity 按线性值混合半透明，课页的棋盘格上是按 sRGB 的值混的：半透明的地方看起来会不一样（亮的光晕更亮更宽，暗的阴影更淡）"];
}

/** 模型着色器在 Unity 里要注意的事 */
export function unityModelNotes(source: string): string[] {
  const code = stripComments(source);
  return [
    "线性色彩空间的工程里，Unity 按线性值混合半透明，ShaderMind 按 sRGB 的值混：半透明的地方看起来会不一样，不透明的地方一样",
    ...(/\bmainVertex\s*\(/.test(code) ? ["顶点变形要模型的顶点够密：Unity 自带的 Cube、Quad 没有多少顶点，自带的 Sphere 也比 ShaderMind 的稀；变形超出原来的大小时，物体在画面边上可能提前消失，要把 Mesh 的 Bounds 改大"] : []),
  ];
}

/** 代码用到的纹理槽在 Unity 里要注意的事：Wrap、Filter 由贴图的导入设置决定；课页上代替屏幕的 iChannel0 看传进来的那张贴图 */
export function unityChannelNotes(
  source: string,
  channels: ({ wrap: WrapMode; filter: FilterMode } | null)[],
  course?: CourseTranslation,
): string[] {
  return channels.flatMap((params, i) => {
    if (!usesChannel(source, i)) return [];
    if (!params) return [`代码用到了 iChannel${i}，这个槽现在是空的（黑色）；材质上不指定贴图时也是黑色`];
    const wrap = params.wrap === "repeat" ? "Repeat" : "Clamp";
    const filter = params.filter === "linear" ? "Bilinear" : "Point";
    if (i === 0 && course?.role === "sprite") {
      return [`iChannel0（精灵）在 ShaderMind 里是 ${wrap}、${filter}：把精灵图导入设置的 Wrap Mode、Filter Mode 设成一样`];
    }
    if (i === 0 && course?.role === "screen") {
      return [
        `iChannel0（屏幕）在 ShaderMind 里是 ${wrap}、${filter}：Unity 里看 Renderer Feature 传进来的那张贴图，要一样就在建它时指定（cmd.GetTemporaryRT 不传 filter 时是 Point）`,
      ];
    }
    return [`iChannel${i} 在 ShaderMind 里是 ${wrap}、${filter}：给材质指定贴图时，把贴图导入设置的 Wrap Mode、Filter Mode 设成一样`];
  });
}

export interface TranslateContext {
  source: string;
  target: UnityTarget;
  /** 编辑器里的代码对应的文件；还没保存时为空 */
  shaderPath: string | null;
  /** _Resolution 的默认值：自由模式是预览画布现在的尺寸，课页是这道挑战的判定尺寸 */
  canvas: { width: number; height: number };
  course?: CourseTranslation;
}

/** 消息里「课程的例外」那一段列的几条；自由模式、没有例外的节都是空的 */
function courseExceptions(course: CourseTranslation | undefined, target: UnityTarget): string[] {
  const rules = courseRules(course, target);
  return [
    ...(rules.alpha ? ["保留透明度"] : []),
    ...(rules.sprite ? ["iChannel0 代替精灵"] : []),
    ...(rules.screen ? ["iChannel0 代替屏幕"] : []),
    ...(rules.data.length ? [`存数据的图：${rules.data.map((c) => `iChannel${c}`).join("、")}`] : []),
  ];
}

export function buildTranslateMessage(ctx: TranslateContext): MessageParam {
  const { width, height } = ctx.canvas;
  const exceptions = courseExceptions(ctx.course, ctx.target);
  const { model } = shaderMode(ctx.source);
  const text = [
    `目标：${UNITY_TARGET_LABELS[ctx.target]}${model ? "，模型着色器（入口是 mainSurface，用模型着色器的模板）" : ""}`,
    `Shader 路径：${unityShaderPath(ctx.shaderPath, ctx.target, ctx.course)}`,
    ...(ctx.target === "object" && !model
      ? [
          ctx.course
            ? `这道挑战的判定尺寸是 ${width}×${height} 像素，作为 _Resolution 的默认值。`
            : `预览画布现在是 ${width}×${height} 像素，作为 _Resolution 的默认值。`,
        ]
      : []),
    ...(exceptions.length ? ["", "课程的例外（照系统提示词里「课程的例外」做）：", ...exceptions.map((e) => `- ${e}`)] : []),
    "",
    `要翻译的代码（共 ${ctx.source.split("\n").length} 行）：`,
    "```glsl",
    ctx.source,
    "```",
  ].join("\n");
  return { role: "user", content: [{ type: "text", text }] };
}

/** 去掉注释和字符串：属性的显示名、include 路径里的字不算代码 */
const codeOnly = (shader: string) => stripComments(shader).replace(/"[^"\n]*"/g, '""');

/** 翻译后不该再出现的 GLSL 写法 */
const GLSL_LEFTOVERS: [RegExp, string][] = [
  [/\b[iub]?vec[234]\b/, "还有 vec2 / vec3 / vec4 这样的类型"],
  [/\bmat[234](?:x[234])?\b/, "还有 mat2 / mat3 / mat4 这样的类型"],
  [/\bfract\s*\(/, "还有 fract（要换成 frac）"],
  [/\bmix\s*\(/, "还有 mix（要换成 lerp）"],
  [/\bmod\s*\(/, "还有 mod（HLSL 没有，要写成 x - y * floor(x / y)）"],
  [/\bdFd[xy]\s*\(/, "还有 dFdx / dFdy（要换成 ddx / ddy）"],
  [/\binversesqrt\s*\(/, "还有 inversesqrt（要写成 1.0 / sqrt(x)）"],
  [/\b(?:texture|textureLod|texelFetch|textureSize)\s*\(/, "还有 GLSL 的纹理函数（要换成 SAMPLE_TEXTURE2D 这些）"],
  [/\bsampler2D\b/, "还有 sampler2D（要换成 TEXTURE2D）"],
  [/\bi(?:TimeDelta|Time|FrameRate|Frame|ChannelTime|ChannelResolution|Channel[0-3]|Mouse|Date|SampleRate|Resolution)\b/, "还有没换掉的内置名字（iTime、iResolution 这些）"],
  [/\b(?:gl_FragCoord|gl_FragColor|gl_FrontFacing|vUV)\b/, "还有 gl_FragCoord、vUV 这些 GLSL 里的名字"],
  [/#\s*version\b|\bprecision\s+\w+p\b/, "还有 #version 或 precision"],
  [/\bfloat[234]\s*\(\s*[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?[fF]?\s*\)/, "还有 float3(1.0) 这样只给一个标量的构造，HLSL 不接受"],
];

/** 模板里必须有的东西。both 是三个模板都要有的，surface 是模型着色器的 */
const REQUIRED: Record<UnityTarget | "both" | "surface", [RegExp, string][]> = {
  both: [
    [/\bShader\s+"/, "缺少 Shader 声明"],
    [/\bSubShader\b/, "缺少 SubShader"],
    [/\bHLSLPROGRAM\b/, "缺少 HLSLPROGRAM"],
    [/\bENDHLSL\b/, "缺少 ENDHLSL"],
    [/"RenderPipeline"\s*=\s*"UniversalPipeline"/, '缺少 "RenderPipeline" = "UniversalPipeline" 标签'],
    [/universal\/ShaderLibrary\/Core\.hlsl/, "没有 include URP 的 Core.hlsl"],
    [/ShaderLibrary\/Color\.hlsl/, "没有 include Color.hlsl（SRGBToLinear 在里面，Core.hlsl 不带它）"],
    [/#pragma\s+vertex\s+\w+/, "缺少 #pragma vertex"],
    [/#pragma\s+fragment\s+\w+/, "缺少 #pragma fragment"],
    [/\bTransformObjectToHClip\s*\(/, "顶点着色器要用 TransformObjectToHClip"],
  ],
  object: [
    [/\bmainImage\s*\(/, "没有 mainImage"],
    [/\b_Resolution\b/, "贴物体要用 _Resolution 决定比例"],
  ],
  surface: [
    [/\bmainSurface\s*\(/, "没有 mainSurface"],
    [/\bBlend\s+SrcAlpha\s+OneMinusSrcAlpha\b/, "模型着色器要写 Blend SrcAlpha OneMinusSrcAlpha"],
    [/\bCull\s+Front\b/, "缺少画背面的 Pass（Cull Front）"],
    [/\bCull\s+Back\b/, "缺少画正面的 Pass（Cull Back）"],
    [/"LightMode"\s*=\s*"SRPDefaultUnlit"/, '画背面的 Pass 要写 "LightMode" = "SRPDefaultUnlit"'],
    [/"LightMode"\s*=\s*"UniversalForward"/, '画正面的 Pass 要写 "LightMode" = "UniversalForward"'],
    [/"LightMode"\s*=\s*"Universal2D"/, '缺少 2D Renderer 用的 Pass（"LightMode" = "Universal2D"）'],
  ],
  fullscreen: [
    [/\bmainImage\s*\(/, "没有 mainImage"],
    [/\b_ScaledScreenParams\b/, "全屏的分辨率要用 _ScaledScreenParams"],
    [/\bZTest\s+Always\b/, "全屏要写 ZTest Always"],
  ],
};

/** 模板用到的头文件：URP 12 里确实有，翻译结果不该 include 别的（比如 GlobalSamplers.hlsl 在 URP 12 里就没有） */
const ALLOWED_INCLUDES = new Set([
  "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl",
  "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl",
]);

/** 文件级、没写 static 却带初值的变量：HLSL 里这是 uniform，初值不生效 */
function nonStaticGlobals(code: string): string[] {
  const names: string[] = [];
  for (const [, block] of code.matchAll(/\bHLSL(?:PROGRAM|INCLUDE)\b([\s\S]*?)\bENDHLSL\b/g)) {
    let depth = 0;
    let top = "";
    for (const ch of block) {
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        top += ";";
      } else if (depth === 0) top += ch;
    }
    // CBUFFER_START / CBUFFER_END 后面没有分号，不去掉的话紧跟它们的语句会读不到
    const statements = top.replace(/^[ \t]*#.*$/gm, "").replace(/\bCBUFFER_START\s*\([^)]*\)|\bCBUFFER_END\b/g, ";").split(";");
    for (const statement of statements) {
      const m = /^\s*(?:const\s+)?(?:float|int|uint|bool|half)(?:[234](?:x[234])?)?\s+(\w+)\s*(?:\[[^\]]*\]\s*)?=/.exec(statement);
      if (m) names.push(m[1]);
    }
  }
  return names;
}

/** 两个参数的 atan：HLSL 要写成 atan2 */
function hasTwoArgAtan(code: string): boolean {
  for (const m of code.matchAll(/\batan\s*\(/g)) {
    let depth = 1;
    for (let i = m.index + m[0].length; i < code.length && depth > 0; i++) {
      if (code[i] === "(") depth++;
      else if (code[i] === ")") depth--;
      else if (code[i] === "," && depth === 1) return true;
    }
  }
  return false;
}

/** 函数体（不含外面的花括号）；没找到这个函数时为 null */
function functionBody(code: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*\\([^)]*\\)\\s*(?::\\s*\\w+\\s*)?\\{`).exec(code);
  if (!m) return null;
  const start = m.index + m[0].length;
  let depth = 1;
  for (let i = start; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return code.slice(start, i);
  }
  return code.slice(start);
}

/** 课程例外的检查：保留透明度的要有 Blend 行、输出的 alpha 不是固定的 1；精灵和屏幕换成了 _MainTex；存数据的图不过 PreviewColor */
function courseProblems(code: string, withStrings: string, rules: ReturnType<typeof courseRules>): string[] {
  const problems: string[] = [];
  if (rules.alpha) {
    if (!/\bBlend\s+SrcAlpha\s+OneMinusSrcAlpha\b/.test(withStrings)) problems.push("保留透明度的节要加 Blend SrcAlpha OneMinusSrcAlpha");
    const frag = functionBody(code, "frag");
    if (frag !== null && /\breturn\s+float4\s*\([^;]*,\s*1(?:\.0*)?[fFhH]?\s*\)\s*;/.test(frag)) {
      problems.push("保留透明度的节，frag 输出的 alpha 不能固定成 1（要输出 saturate(color.a)）");
    }
  }
  if (rules.sprite || rules.screen) {
    const what = rules.sprite ? "精灵" : "屏幕";
    if (!/\b_MainTex\b/.test(code)) problems.push(`iChannel0 代替${what}，要换成 _MainTex`);
    if (/\b_iChannel0\b/.test(code)) problems.push(`iChannel0 代替${what}，不该再有 _iChannel0（要换成 _MainTex）`);
  }
  for (const c of rules.data) {
    if (new RegExp(`\\bPreviewColor\\s*\\(\\s*SAMPLE_TEXTURE2D(?:_LOD)?\\s*\\(\\s*_iChannel${c}\\b`).test(code)) {
      problems.push(`iChannel${c} 存的是数，读它的结果不过 PreviewColor`);
    }
  }
  return problems;
}

/** 模型着色器的检查：相机、光、正反面换成了模板里的变量，用到的都赋过值；有 mainVertex 的在顶点着色器里调用了 */
function modelProblems(code: string, source: string): string[] {
  const problems: string[] = [];
  if (/\bi(?:CameraPos|LightDir)\b/.test(code)) problems.push("还有 iCameraPos 或 iLightDir（要换成 sCameraPos、sLightDir）");
  for (const name of ["sCameraPos", "sLightDir", "sFrontFacing", "sFragCoord", "sUV"]) {
    if (new RegExp(`\\b${name}\\b`).test(code) && !new RegExp(`\\b${name}\\s*=(?!=)`).test(code)) problems.push(`${name} 没有赋值`);
  }
  if (/\bmainVertex\s*\(/.test(stripComments(source)) && !/\bmainVertex\s*\(/.test(functionBody(code, "vert") ?? "")) problems.push("vert 里没有调用 mainVertex");
  if (/\b_(?:Resolution|Mouse)\b/.test(code)) problems.push("模型着色器不用 _Resolution、_Mouse");
  return problems;
}

/**
 * 本地检查翻译结果，返回发现的问题；这只是文本检查，通过了也不代表能编译。课页多查课程例外的几条。
 * source：模型着色器的原代码，按模型着色器的模板查；别的不传
 */
export function checkUnityShader(shader: string, target: UnityTarget, course?: CourseTranslation, source?: string): string[] {
  const withStrings = stripComments(shader);
  const code = codeOnly(shader);
  const problems = [...REQUIRED.both, ...REQUIRED[source === undefined ? target : "surface"]].flatMap(([re, problem]) => (re.test(withStrings) ? [] : [problem]));
  for (const [, path] of withStrings.matchAll(/#\s*include\s+"([^"\n]+)"/g)) {
    if (!ALLOWED_INCLUDES.has(path)) problems.push(`include 了 ${path}（URP 12 里不一定有，模板只用 Core.hlsl 和 Color.hlsl）`);
  }
  const count = (ch: string) => code.split(ch).length - 1;
  if (count("{") !== count("}")) problems.push("花括号不配对");
  if (count("(") !== count(")")) problems.push("圆括号不配对");
  for (const [re, problem] of GLSL_LEFTOVERS) if (re.test(code)) problems.push(problem);
  if (hasTwoArgAtan(code)) problems.push("还有两个参数的 atan（要换成 atan2）");
  const globals = nonStaticGlobals(code);
  if (globals.length) problems.push(`文件级的 ${globals.join("、")} 没写 static（不带 static 是 uniform，初值不生效）`);
  problems.push(...courseProblems(code, withStrings, courseRules(course, target)));
  if (source !== undefined) problems.push(...modelProblems(code, source));
  return problems;
}

export interface Translation {
  shader: string;
  summary: string;
  notes: string[];
  /** 本地检查发现的问题；重给之后还有的话显示给用户 */
  problems: string[];
}

export type TranslationOutcome =
  | { kind: "done"; translation: Translation }
  // draft：检查没过的结果，重给的次数用完了也还能给用户看；discard：回复作废了，不能接进对话
  | { kind: "retry"; reason: string; reply: MessageParam; draft?: Translation; discard?: boolean }
  | { kind: "fail"; reason: string };

/** 解读模型的一次回复；course 是课页翻译时的约定，source 是模型着色器的原代码，本地检查用 */
export function interpretTranslation(message: Message, target: UnityTarget, course?: CourseTranslation, source?: string): TranslationOutcome {
  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category;
    return { kind: "fail", reason: `模型拒绝了这个请求${category ? `（类别：${category}）` : ""}` };
  }
  if (message.stop_reason === "max_tokens") {
    return {
      kind: "fail",
      reason: `回复写到 ${message.usage.output_tokens.toLocaleString("en-US")} token 超过了「单次回复上限」，被截断了，没有翻译结果。${message.content.some((b) => b.type === "tool_use") ? "可以在设置里调大后重发" : "模型还没开始写，思考就用完了上限：把标题栏的思考强度调低一档通常就能解决，也可以在设置里调大上限或打开「任务预算」"}`,
    };
  }
  if (schemaFailed(message)) {
    return {
      kind: "retry",
      discard: true,
      reason: "模型的回复不符合工具的参数格式，作废了",
      reply: { role: "user", content: [{ type: "text", text: "你上一次的回复不符合工具的参数格式，没有拿到翻译结果。请重新调用 write_unity_shader，参数按工具定义填写。" }] },
    };
  }
  const use = message.content.find((block) => block.type === "tool_use");
  if (!use || use.type !== "tool_use") {
    return {
      kind: "retry",
      reason: "模型没有调用工具",
      reply: { role: "user", content: [{ type: "text", text: "你没有调用工具，没有拿到翻译结果。请调用 write_unity_shader。" }] },
    };
  }
  const toolError = (content: string): MessageParam => ({
    role: "user",
    content: [{ type: "tool_result", tool_use_id: use.id, is_error: true, content }],
  });
  const input = use.input as { shader?: unknown; summary?: unknown; notes?: unknown };
  if (use.name !== WRITE_UNITY_SHADER_TOOL.name || typeof input.shader !== "string" || !input.shader.trim()) {
    return { kind: "retry", reason: "模型给的翻译结果不完整", reply: toolError("参数不完整：请调用 write_unity_shader，shader 必须是完整的 .shader 文件内容。") };
  }
  const shader = input.shader.replace(/^\s*```[\w-]*\n([\s\S]*?)\n?```\s*$/, "$1");
  const translation: Translation = {
    shader,
    summary: (typeof input.summary === "string" && input.summary.trim()) || "翻译完成",
    notes: Array.isArray(input.notes) ? input.notes.filter((note): note is string => typeof note === "string" && !!note.trim()) : [],
    problems: checkUnityShader(shader, target, course, source),
  };
  if (!translation.problems.length) return { kind: "done", translation };
  return {
    kind: "retry",
    reason: `本地检查没过（${translation.problems[0]}${translation.problems.length > 1 ? ` 等 ${translation.problems.length} 处` : ""}）`,
    reply: toolError(["翻译结果没有通过本地检查，请修正后重新调用 write_unity_shader，给出完整的文件：", ...translation.problems.map((p) => `- ${p}`)].join("\n")),
    draft: translation,
  };
}

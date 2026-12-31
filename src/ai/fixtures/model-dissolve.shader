Shader "ShaderMind/dissolve"
{
    Properties
    {
        [ToggleUI] _UseSceneLight ("Use Scene Light", Float) = 1
        _LightDir ("Light Dir (Object Space)", Vector) = (0.360, 0.744, -0.564, 0)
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

        CBUFFER_START(UnityPerMaterial)
            float _UseSceneLight; float4 _LightDir;
        CBUFFER_END

        static float3 sLightDir;
        static bool sFrontFacing;

// 溶解：噪声按位置计算，附着于表面；溶解边缘发光，缺口处可见内壁
static const float3 BASE_COLOR = float3(0.75, 0.72, 0.65);
static const float3 EDGE_COLOR = float3(1.0, 0.45, 0.1);
static const float NOISE_SCALE = 7.0;
static const float EDGE_WIDTH = 0.06;

float hash(float3 p) { return frac(sin(dot(p, float3(127.1, 311.7, 74.7))) * 43758.5453); }

float noise(float3 p)
{
    float3 i = floor(p), f = frac(p);
    f = f * f * (3.0 - 2.0 * f);
    return lerp(
        lerp(lerp(hash(i), hash(i + float3(1, 0, 0)), f.x), lerp(hash(i + float3(0, 1, 0)), hash(i + float3(1, 1, 0)), f.x), f.y),
        lerp(lerp(hash(i + float3(0, 0, 1)), hash(i + float3(1, 0, 1)), f.x), lerp(hash(i + float3(0, 1, 1)), hash(i + float3(1, 1, 1)), f.x), f.y),
        f.z);
}

void mainSurface(out float4 fragColor, in float3 pos, in float3 normal, in float2 uv)
{
    float n = 0.7 * noise(pos * NOISE_SCALE) + 0.3 * noise(pos * NOISE_SCALE * 2.3);
    float progress = 0.5 - 0.5 * cos(_Time.y * 0.8);
    float d = n - progress * (1.0 + EDGE_WIDTH);
    if (d < 0.0) discard;

    float light = max(dot(sFrontFacing ? normal : -normal, sLightDir), 0.0);
    float3 col = BASE_COLOR * (0.2 + 0.8 * light);
    if (!sFrontFacing) col *= 0.35;

    float edge = smoothstep(EDGE_WIDTH, 0.0, d);
    col = lerp(col, EDGE_COLOR * 1.4, edge);
    fragColor = float4(col, 1.0);
}

        // 顶点和片段着色器都先调用它：相机和光换算到模型空间
        void SetInputs(float2 uv)
        {
            sLightDir = _UseSceneLight > 0.5 ? TransformWorldToObjectDir(_MainLightPosition.xyz) : normalize(_LightDir.xyz);
        }

        Varyings vert(Attributes IN)
        {
            Varyings OUT;
            float3 pos = IN.positionOS.xyz;
            float3 normal = normalize(IN.normalOS);
            SetInputs(IN.uv);
            OUT.positionHCS = TransformObjectToHClip(pos);
            OUT.uv = IN.uv;
            OUT.positionOS = pos;
            OUT.normalOS = normal;
            return OUT;
        }

        float4 Shade(Varyings IN, bool frontFacing)
        {
            SetInputs(IN.uv);
            sFrontFacing = frontFacing;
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
}
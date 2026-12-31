Shader "ShaderMind/wave"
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

        static float3 sCameraPos;
        static float3 sLightDir;

// 波动：顶点沿法线起伏，法线用差分重算
static const float AMOUNT = 0.06;    // 起伏的高度
static const float WAVES  = 18.0;    // 波的疏密
static const float3  COLOR  = float3(0.15, 0.55, 0.85);

float height(float3 p) {
    return AMOUNT * sin(p.y * WAVES + _Time.y * 3.0) * cos(p.x * WAVES * 0.5);
}


void mainVertex(inout float3 pos, inout float3 normal, in float2 uv) {
    float3 side = normalize(abs(normal.y) < 0.9 ? cross(normal, float3(0, 1, 0)) : cross(normal, float3(1, 0, 0)));
    float3 up = cross(side, normal);
    const float E = 0.01;
    float h = height(pos);
    float hx = (height(pos + side * E) - h) / E;
    float hy = (height(pos + up * E) - h) / E;
    pos += normal * h;
    normal = normalize(normal - side * hx - up * hy);
}

void mainSurface(out float4 fragColor, in float3 pos, in float3 normal, in float2 uv) {
    float3 view = normalize(sCameraPos - pos);
    float light = max(dot(normal, sLightDir), 0.0);
    float spec = pow(max(dot(normal, normalize(view + sLightDir)), 0.0), 60.0);
    fragColor = float4(COLOR * (0.2 + 0.8 * light) + spec * 0.6, 1.0);
}

        // 顶点和片段着色器都先调用它：相机和光换算到模型空间
        void SetInputs(float2 uv)
        {
            sCameraPos = TransformWorldToObject(GetCameraPositionWS());
            sLightDir = _UseSceneLight > 0.5 ? TransformWorldToObjectDir(_MainLightPosition.xyz) : normalize(_LightDir.xyz);
        }

        Varyings vert(Attributes IN)
        {
            Varyings OUT;
            float3 pos = IN.positionOS.xyz;
            float3 normal = normalize(IN.normalOS);
            SetInputs(IN.uv);
            mainVertex(pos, normal, IN.uv);
            OUT.positionHCS = TransformObjectToHClip(pos);
            OUT.uv = IN.uv;
            OUT.positionOS = pos;
            OUT.normalOS = normal;
            return OUT;
        }

        float4 Shade(Varyings IN, bool frontFacing)
        {
            SetInputs(IN.uv);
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
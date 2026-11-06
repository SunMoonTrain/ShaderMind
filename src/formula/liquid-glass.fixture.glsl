// 苹果风格「液态玻璃」(Liquid Glass)：折射 + 色散 + 高光边缘 + 柔和投影
// 按住鼠标，玻璃胶囊会跟随；不按则自动漂移。

#define GLASS_SIZE   vec2(0.62, 0.30)   // 胶囊半宽、半高
#define GLASS_ROUND  0.30               // 圆角半径
#define EDGE_WIDTH   0.20               // 折射带宽度
#define REFRACT      0.20               // 折射强度
#define ABERRATION   0.06               // 色散强度

vec3 palette(float t) {
    return 0.55 + 0.45 * cos(6.28318 * (t + vec3(0.00, 0.28, 0.55)));
}

// 被玻璃折射的背景：渐变 + 彩色光斑 + 网格线
vec3 bg(vec2 p) {
    float t = iTime;
    vec3 col = mix(vec3(0.98, 0.55, 0.62), vec3(0.28, 0.48, 1.0),
                   clamp(p.y * 0.5 + 0.5 + 0.2 * sin(p.x * 2.0 + t * 0.3), 0.0, 1.0));
    for (int i = 0; i < 5; i++) {
        float fi = float(i);
        vec2 c = vec2(sin(t * 0.35 + fi * 1.7), cos(t * 0.42 + fi * 2.3)) * vec2(1.1, 0.8);
        vec2 d = p - c;
        col += palette(fi * 0.21 + 0.1) * 0.55 * exp(-dot(d, d) * 5.0);
    }
    vec2 g = abs(fract(p * 5.0) - 0.5);
    float l = 0.5 - max(g.x, g.y);
    col = mix(col, vec3(1.0), smoothstep(0.018, 0.006, l) * 0.35);
    // 几个实心圆点，便于看出折射形变
    vec2 q = fract(p * 2.5 + 0.5) - 0.5;
    col = mix(col, vec3(1.0, 0.95, 0.85), smoothstep(0.09, 0.08, length(q)) * 0.55);
    return col;
}

float sdGlass(vec2 p) {
    vec2 q = abs(p) - GLASS_SIZE + GLASS_ROUND;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - GLASS_ROUND;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 居中并按短边归一化，保证不同窗口比例下图形不变形
    float scale = min(iResolution.x, iResolution.y);
    vec2 uv = (fragCoord * 2.0 - iResolution.xy) / scale;

    // 玻璃中心：默认漂移，按住鼠标则跟随
    vec2 center = vec2(sin(iTime * 0.6) * 0.35, cos(iTime * 0.45) * 0.22);
    if (iMouse.z > 0.0 || iMouse.xy != vec2(0.0)) {
        center = (iMouse.xy * 2.0 - iResolution.xy) / scale;
    }

    vec2 p = uv - center;
    float d = sdGlass(p);
    float px = 2.0 / scale;

    vec3 col = bg(uv);

    // 投影（略向下偏移）
    float sh = sdGlass(p + vec2(0.0, 0.06));
    col *= 1.0 - 0.30 * smoothstep(0.18, -0.02, sh);

    // SDF 梯度 = 向外的法线方向
    vec2 e = vec2(0.003, 0.0);
    vec2 n = vec2(sdGlass(p + e.xy) - sdGlass(p - e.xy),
                  sdGlass(p + e.yx) - sdGlass(p - e.yx));
    n = n / (length(n) + 1e-5);

    float depth = clamp(-d / EDGE_WIDTH, 0.0, 1.0);
    float k = pow(1.0 - depth, 2.5);                 // 越靠近边缘折射越强

    // 折射采样：整体轻微放大 + 边缘强烈弯折，RGB 分别偏移形成色散
    vec3 refr;
    for (int c = 0; c < 3; c++) {
        float disp = 1.0 + float(c - 1) * ABERRATION * 3.0;
        vec2 sp = center + p * 0.88 - n * k * REFRACT * disp;
        refr[c] = bg(sp)[c];
    }

    // 轻微磨砂 + 提亮
    vec3 glass = mix(refr, vec3(1.0), 0.10);
    glass += 0.05 * (1.0 - depth);

    // 高光：对角光源照亮的边缘 + 内侧柔光
    vec2 L = normalize(vec2(-0.6, 0.8));
    float spec = pow(max(dot(n, L), 0.0), 2.0) + 0.6 * pow(max(dot(n, -L), 0.0), 2.0);
    float band = exp(-max(-d, 0.0) / 0.012);
    glass += vec3(1.0) * band * spec * 0.9;
    glass += vec3(1.0) * exp(-max(-d, 0.0) / 0.07) * spec * 0.18;
    // 顶部整体的柔和反光
    glass += 0.06 * smoothstep(0.0, GLASS_SIZE.y, p.y + GLASS_SIZE.y * 0.2) * (1.0 - depth * 0.5);

    float mask = smoothstep(px, -px, d);
    col = mix(col, glass, mask);

    col = pow(clamp(col, 0.0, 1.0), vec3(0.95));
    fragColor = vec4(col, 1.0);
}

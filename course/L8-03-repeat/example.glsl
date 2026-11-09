// 示例：铺满一屏的圆点
// 单击 6.0 拖一拖，改横竖各分几格；这里随便改，不会保存

// 公共函数库里的矩形距离场、哈希和旋转（哈希的出处和许可见 course/THIRD-PARTY.md）
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    float n = 6.0;
    float cpx = n / iResolution.y;   // 一个像素在格子里有多长

    // 每格自己的坐标（中心是 0）和格子编号
    vec2 g = uv * n;
    vec2 q = fract(g) - 0.5;
    float h = hash12(floor(g));

    // 每格的圆大小不一样，一闪一闪的节奏也错开
    float shape = smoothstep(cpx, -cpx, length(q) - (0.1 + 0.3 * h));
    float pulse = 0.5 + 0.5 * sin(iTime * 3.0 + h * 6.28318);

    vec3 col = mix(vec3(0.10, 0.11, 0.16), vec3(0.35, 0.55, 0.95), shape * pulse);
    fragColor = vec4(col, 1.0);
}

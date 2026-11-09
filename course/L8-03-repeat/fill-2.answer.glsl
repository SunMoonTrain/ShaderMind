// 填空 2：每格不一样
// 目标：格子编号是 floor(g)（第几列、第几行，都是整数）；h = hash12(格子编号) 是这一格自己的随机数；圆的半径 = 0.1 + 0.3 × h
// 现在每格的圆都一样大（半径 0.3）

// 公共函数库里的矩形距离场、哈希和旋转（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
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
    float cpx = 6.0 / iResolution.y;
    vec2 g = uv * 6.0;
    vec2 q = fract(g) - 0.5;
    // TODO 开始
    float h = hash12(floor(g));
    float radius = 0.1 + 0.3 * h;
    // TODO 结束
    float shape = smoothstep(cpx, -cpx, length(q) - radius);
    vec3 col = mix(vec3(0.10, 0.11, 0.16), vec3(0.35, 0.55, 0.95), shape);
    fragColor = vec4(col, 1.0);
}

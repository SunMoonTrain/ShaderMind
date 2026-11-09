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
    float cpx = 5.0 / iResolution.y;
    vec2 g = uv * 5.0;
    vec2 q = fract(g) - 0.5;
    float h = hash12(floor(g));
    vec2 turned = rotate(q, iTime * (1.0 + 2.0 * h));
    float d = sdBox(turned, vec2(0.22) - 0.1) - 0.1;
    float shape = smoothstep(cpx, -cpx, d);
    vec3 tile = mix(vec3(0.95, 0.45, 0.35), vec3(0.35, 0.75, 0.95), h);
    vec3 col = mix(vec3(0.08, 0.09, 0.12), tile, shape);
    fragColor = vec4(col, 1.0);
}

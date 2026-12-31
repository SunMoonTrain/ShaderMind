// 填空 3：荡开的波纹
// 目标：dist 是 pos 到 hit 的距离；它减去 since * 0.6 取绝对值，是 0 时 ring 是 1，到 0.05 时降到 0
// 现在 ring 是 0，挨打没有反应

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    vec3 n = gl_FrontFacing ? normal : -normal;
    float rim = pow(1.0 - max(dot(n, view), 0.0), 2.5);
    // 打中的地方：球面上偏右上的一点；since 是挨打以后过了几秒
    vec3 hit = normalize(vec3(0.3, 0.4, -0.8)) * 0.5;
    float since = fract(iTime / 1.7) * 1.7;
    // TODO 开始
    float dist = length(pos - hit);
    float ring = smoothstep(0.05, 0.0, abs(dist - since * 0.6));
    // TODO 结束
    vec3 col = mix(vec3(0.3, 0.6, 1.0), vec3(1.0), ring);
    fragColor = vec4(col, 0.06 + 0.6 * rim + 0.7 * ring);
}

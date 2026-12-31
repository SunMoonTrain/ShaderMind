// 填空 1：明暗切成两块
// 目标：d 在 0.1 以下 lit 是 0，0.12 以上是 1，中间一点点过渡
// 现在是慢慢变的，和石膏一样

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float d = dot(normal, iLightDir);
    // TODO 开始
    float lit = smoothstep(0.1, 0.12, d);
    // TODO 结束
    vec3 col = mix(vec3(0.2, 0.3, 0.55), vec3(0.6, 0.9, 1.0), lit);
    fragColor = vec4(col, 1.0);
}

// 填空 3：只留受光的一边
// 目标：rim 再乘上 smoothstep(-0.2, 0.6, 法线和光的点积)，背光那边的轮廓就暗下去
// 现在 lit 是 1，一整圈都亮

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 2.5);
    // TODO 开始
    float lit = smoothstep(-0.2, 0.6, dot(normal, iLightDir));
    // TODO 结束
    vec3 col = vec3(0.2, 0.15, 0.25) * (0.25 + 0.75 * diff);
    col += vec3(0.9, 0.85, 1.0) * rim * lit;
    fragColor = vec4(col, 1.0);
}

// 填空 2：加到颜色上
// 目标：在 col 上加一圈橙色的光：vec3(1.0, 0.5, 0.15) 乘 rim
// 现在只有普通的明暗

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(normal, iLightDir), 0.0);
    float rim = pow(1.0 - max(dot(normal, view), 0.0), 3.0);
    vec3 col = vec3(0.15, 0.2, 0.3) * (0.3 + 0.7 * diff);
    // TODO 开始
    col += vec3(1.0, 0.5, 0.15) * rim;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}

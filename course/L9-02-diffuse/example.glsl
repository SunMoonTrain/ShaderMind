// 示例：打上光
// 右键拖着移动光；单击 0.2 拖一拖，改暗面有多暗；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    // 越正对着光越亮，背光的地方是 0
    float diff = max(dot(normal, iLightDir), 0.0);
    // 环境光：暗面也留一点亮度
    float light = mix(0.2, 1.0, diff);

    vec3 col = vec3(0.95, 0.55, 0.3) * light;
    fragColor = vec4(col, 1.0);
}

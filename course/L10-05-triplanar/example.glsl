// 示例：贴着砖墙的圆环
// 转一圈找找接缝；单击 2.0 拖一拖，改砖块的大小；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 p = pos * 2.0;
    // 三个方向各投一次
    vec3 side = texture(iChannel0, p.zy).rgb;
    vec3 top = texture(iChannel0, p.xz).rgb;
    vec3 front = texture(iChannel0, p.xy).rgb;

    // 朝哪边，就主要用从哪边投的
    vec3 w = pow(abs(normal), vec3(4.0));
    w /= w.x + w.y + w.z;
    vec3 col = side * w.x + top * w.y + front * w.z;

    float diff = max(dot(normal, iLightDir), 0.0);
    fragColor = vec4(col * (0.35 + 0.65 * diff), 1.0);
}

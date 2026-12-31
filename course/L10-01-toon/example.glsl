// 示例：两块颜色的球
// 右键移动光，看分界线怎么走；单击 0.1 拖一拖，改亮面有多大；这里随便改，不会保存

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float d = dot(normal, iLightDir);

    // 切一刀：大于 0.1 是亮面。两个数离得近，分界线就硬
    float lit = smoothstep(0.1, 0.1 + 0.02, d);
    vec3 col = mix(vec3(0.28, 0.22, 0.45), vec3(1.0, 0.72, 0.5), lit);

    // 高光也切成硬边
    float spec = pow(max(dot(normal, normalize(iLightDir + view)), 0.0), 60.0);
    col = mix(col, vec3(1.0), smoothstep(0.5, 0.55, spec));
    fragColor = vec4(col, 1.0);
}

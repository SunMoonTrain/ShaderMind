// 填空 3：混起来
// 目标：side 乘 w.x，top 乘 w.y，front 乘 w.z，加起来
// 现在只用了从前后投的一张

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 p = pos * 2.0;
    vec3 side = texture(iChannel0, p.zy).rgb;
    vec3 top = texture(iChannel0, p.xz).rgb;
    vec3 front = texture(iChannel0, p.xy).rgb;
    vec3 w = pow(abs(normal), vec3(4.0));
    w /= w.x + w.y + w.z;
    // TODO 开始
    vec3 col = side * w.x + top * w.y + front * w.z;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}

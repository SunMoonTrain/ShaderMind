// 填空 2：一圈圈的波
// 目标：走多远换成 0.04 * sin(pos.y * 30.0 - iTime * 4.0)，不同高度走得不一样
// 现在处处走得一样多，只是胖了一圈

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    // TODO 开始
    float push = 0.04 * sin(pos.y * 30.0 - iTime * 4.0);
    // TODO 结束
    pos += normal * push;
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.5, 0.85, 0.5) * (0.25 + 0.75 * diff);
    fragColor = vec4(col, 1.0);
}

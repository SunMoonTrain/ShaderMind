// 填空 2：竖向的坡度
// 目标：dy 是往上挪 e 以后的高度减去这里的高度 h，再除以 e
// 现在 dy 是 0，竖着的波没有明暗

float height(vec2 p) {
    return 0.03 * sin(p.x * 18.0 + iTime * 2.0) + 0.02 * sin(p.y * 25.0 - iTime * 3.0);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    float e = 0.01;
    float h = height(pos.xy);
    float dx = (height(pos.xy + vec2(e, 0.0)) - h) / e;
    // TODO 开始
    float dy = (height(pos.xy + vec2(0.0, e)) - h) / e;
    // TODO 结束
    pos += normal * h;
    normal = normalize(normal - vec3(1.0, 0.0, 0.0) * dx - vec3(0.0, 1.0, 0.0) * dy);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 n = gl_FrontFacing ? normal : -normal;
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(n, iLightDir), 0.0);
    float spec = pow(max(dot(n, normalize(iLightDir + view)), 0.0), 50.0);
    fragColor = vec4(vec3(0.5, 0.35, 0.65) * (0.25 + 0.75 * diff) + spec * 0.6, 1.0);
}

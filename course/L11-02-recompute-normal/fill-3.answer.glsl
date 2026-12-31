// 填空 3：把法线倒过去
// 目标：normal 减去右方向乘 dx，再减去上方向乘 dy，最后 normalize
// 现在法线没变，波只看得出轮廓

float height(vec2 p) {
    return 0.03 * sin(p.x * 18.0 + iTime * 2.0) + 0.02 * sin(p.y * 25.0 - iTime * 3.0);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    vec3 right = vec3(1.0, 0.0, 0.0);
    vec3 up = vec3(0.0, 1.0, 0.0);
    float e = 0.01;
    float h = height(pos.xy);
    float dx = (height(pos.xy + right.xy * e) - h) / e;
    float dy = (height(pos.xy + up.xy * e) - h) / e;
    pos += normal * h;
    // TODO 开始
    normal = normalize(normal - right * dx - up * dy);
    // TODO 结束
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 n = gl_FrontFacing ? normal : -normal;
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(n, iLightDir), 0.0);
    float spec = pow(max(dot(n, normalize(iLightDir + view)), 0.0), 50.0);
    fragColor = vec4(vec3(0.65, 0.4, 0.2) * (0.25 + 0.75 * diff) + spec * 0.6, 1.0);
}

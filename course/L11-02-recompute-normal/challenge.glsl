float height(vec2 p) {
    return 0.03 * sin(p.x * 14.0 + p.y * 9.0 + iTime * 2.0) + 0.02 * sin(p.x * -11.0 + p.y * 20.0 + iTime * 2.7);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    float e = 0.01;
    float h = height(pos.xy);
    float dx = (height(pos.xy + vec2(e, 0.0)) - h) / e;
    float dy = (height(pos.xy + vec2(0.0, e)) - h) / e;
    pos += normal * h;
    normal = normalize(normal - vec3(1.0, 0.0, 0.0) * dx - vec3(0.0, 1.0, 0.0) * dy);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 n = gl_FrontFacing ? normal : -normal;
    vec3 view = normalize(iCameraPos - pos);
    float diff = max(dot(n, iLightDir), 0.0);
    float spec = pow(max(dot(n, normalize(iLightDir + view)), 0.0), 60.0);
    fragColor = vec4(vec3(0.08, 0.35, 0.55) * (0.25 + 0.75 * diff) + spec * 0.7, 1.0);
}

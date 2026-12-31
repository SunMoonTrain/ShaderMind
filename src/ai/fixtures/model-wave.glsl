// 波动：顶点沿法线起伏，法线用差分重算
const float AMOUNT = 0.06;    // 起伏的高度
const float WAVES  = 18.0;    // 波的疏密
const vec3  COLOR  = vec3(0.15, 0.55, 0.85);

float height(vec3 p) {
    return AMOUNT * sin(p.y * WAVES + iTime * 3.0) * cos(p.x * WAVES * 0.5);
}


void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    vec3 side = normalize(abs(normal.y) < 0.9 ? cross(normal, vec3(0, 1, 0)) : cross(normal, vec3(1, 0, 0)));
    vec3 up = cross(side, normal);
    const float E = 0.01;
    float h = height(pos);
    float hx = (height(pos + side * E) - h) / E;
    float hy = (height(pos + up * E) - h) / E;
    pos += normal * h;
    normal = normalize(normal - side * hx - up * hy);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    vec3 view = normalize(iCameraPos - pos);
    float light = max(dot(normal, iLightDir), 0.0);
    float spec = pow(max(dot(normal, normalize(view + iLightDir)), 0.0), 60.0);
    fragColor = vec4(COLOR * (0.2 + 0.8 * light) + spec * 0.6, 1.0);
}

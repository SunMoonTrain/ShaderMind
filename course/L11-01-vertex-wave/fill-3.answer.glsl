// 填空 3：拧起来
// 目标：角度 a 是 pos.y * 2.5 * sin(iTime)，越高拧得越多，来回拧
// 现在 a 是 0，没有拧

// 公共函数库里的旋转：锁定不能改，下面直接调用
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    // TODO 开始
    float a = pos.y * 2.5 * sin(iTime);
    // TODO 结束
    pos.xz = rotate(pos.xz, a);
    normal.xz = rotate(normal.xz, a);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {
    float diff = max(dot(normal, iLightDir), 0.0);
    vec3 col = vec3(0.8, 0.6, 0.95) * (0.25 + 0.75 * diff);
    fragColor = vec4(col, 1.0);
}

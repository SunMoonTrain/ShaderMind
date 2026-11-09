// 公共函数库里的旋转（哈希的出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
vec2 rotate(vec2 p, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// TODO 开始
// 从零挑战：题面在上面。写好了点「检查」
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
}
// TODO 结束

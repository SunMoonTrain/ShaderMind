// 公共函数库里的矩形距离场：锁定不能改，下面直接调用
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// TODO 开始
// 从零挑战：题面在上面。写好了点「检查」
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
}
// TODO 结束

// 公共函数库里的圆距离场：锁定不能改，下面直接调用
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

// TODO 开始
// 从零挑战：题面在上面。写好了点「检查」
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
}
// TODO 结束

// 填空 1：把精灵原样画出来
// 目标：iChannel0 是精灵图（四周透明）；按 uv 读出这一点的颜色和透明度，原样输出
// 现在 s 是不透明的灰色，整块都是灰的

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec4 s = vec4(0.5, 0.5, 0.5, 1.0);
    // TODO 结束
    fragColor = s;
}

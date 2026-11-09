// 填空 1：实心圆的 alpha
// 目标：半径 0.5 的实心圆，颜色是 col；圆里不透明（a = 1），圆外全透明（a = 0），边上两个像素平滑过渡（抗锯齿照 smoothstep(px, -px, d) 写）
// 现在 a 处处是 1，整张画面都不透明

// 公共函数库里的圆距离场：锁定不能改，直接调用
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    float px = 2.0 / min(iResolution.x, iResolution.y);
    float d = sdCircle(p, 0.5);
    vec3 col = vec3(1.0, 0.8, 0.3);
    // TODO 开始
    float a = smoothstep(px, -px, d);
    // TODO 结束
    fragColor = vec4(col, a);
}

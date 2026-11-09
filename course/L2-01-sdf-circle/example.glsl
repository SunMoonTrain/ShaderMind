// 示例：用距离画一个圆
// 单击 0.5 拖一拖改半径；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 居中并按短边归一化：画面中心是 (0, 0)，短边方向从 -1 到 1
    vec2 p = (fragCoord * 2.0 - iResolution.xy) / min(iResolution.x, iResolution.y);
    // 一个像素在 p 里有多长，抗锯齿用
    float px = 2.0 / min(iResolution.x, iResolution.y);

    // 到圆边的距离：圆里面是负的
    float d = length(p) - 0.5;

    // 里面 1、外面 0，边上两个像素平滑过渡
    float shape = smoothstep(px, -px, d);

    vec3 col = mix(vec3(0.08, 0.10, 0.15), vec3(0.95, 0.75, 0.30), shape);
    fragColor = vec4(col, 1.0);
}

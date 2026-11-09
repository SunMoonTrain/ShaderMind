// 填空 1：算出 uv
// 目标：左下角黑、往右越来越红、往上越来越绿、右上角黄
// 现在 uv 是一个固定的数，整张图是一种颜色

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // TODO 开始
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 结束
    fragColor = vec4(uv, 0.0, 1.0);
}

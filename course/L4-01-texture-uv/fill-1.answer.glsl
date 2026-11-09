// 填空 1：把图铺满画面
// 目标：iChannel0 里的砖墙原样铺满画面：画面左下角取图的左下角，右上角取图的右上角
// 现在是一片灰

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    vec3 col = texture(iChannel0, uv).rgb;
    // TODO 结束
    fragColor = vec4(col, 1.0);
}

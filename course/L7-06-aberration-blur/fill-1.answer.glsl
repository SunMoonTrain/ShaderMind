// 填空 1：色差
// 目标：红在 uv + dir × 0.03 读、绿在 uv 读、蓝在 uv − dir × 0.03 读，三个分量拼成 col
// 现在三个颜色都在 uv 读，没有彩边

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 dir = uv - 0.5;
    // TODO 开始
    vec3 col = vec3(texture(iChannel0, uv + dir * 0.03).r, texture(iChannel0, uv).g, texture(iChannel0, uv - dir * 0.03).b);
    // TODO 结束
    fragColor = vec4(col, 1.0);
}

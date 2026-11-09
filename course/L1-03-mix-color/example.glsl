// 示例：mix 在两种颜色之间过渡
// 单击颜色前面的小色块可以取色，单击数字可以拖滑条；这里随便改，不会保存

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;

    vec3 warm = vec3(0.95, 0.45, 0.20);
    vec3 cool = vec3(0.20, 0.45, 0.95);

    // t = uv.x：最左边全是 warm，最右边全是 cool
    vec3 col = mix(warm, cool, uv.x);

    fragColor = vec4(col, 1.0);
}

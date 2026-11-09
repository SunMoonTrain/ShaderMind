// 填空 2：挨一下，慢慢停
// 目标：每 1.5 秒挨一下；这一轮的进度是 fract(iTime / 1.5)，晃的强度 = 1 − 进度（刚挨时最猛，到下一下之前停住）
// 现在 strength 是 1，一直晃得一样猛

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 st = (uv - 0.5) * 0.9 + 0.5;
    // TODO 开始
    float strength = 1.0 - fract(iTime / 1.5);
    // TODO 结束
    vec2 shake = vec2(sin(iTime * 47.0), sin(iTime * 61.0 + 1.3)) * 0.02 * strength;
    vec3 col = texture(iChannel0, st + shake).rgb;
    fragColor = vec4(col, 1.0);
}

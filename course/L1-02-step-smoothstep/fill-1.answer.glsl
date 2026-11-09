// 填空 1：用 step 一刀切
// 目标：画面左半边黑、右半边白，分界在正中间（uv.x = 0.5），边是硬的

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    // TODO 开始
    float v = step(0.5, uv.x);
    // TODO 结束
    fragColor = vec4(vec3(v), 1.0);
}

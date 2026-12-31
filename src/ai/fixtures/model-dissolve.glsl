// 溶解：噪声按位置计算，附着于表面；溶解边缘发光，缺口处可见内壁
const vec3 BASE_COLOR = vec3(0.75, 0.72, 0.65);
const vec3 EDGE_COLOR = vec3(1.0, 0.45, 0.1);
const float NOISE_SCALE = 7.0;
const float EDGE_WIDTH = 0.06;

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

float noise(vec3 p)
{
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
}

void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)
{
    float n = 0.7 * noise(pos * NOISE_SCALE) + 0.3 * noise(pos * NOISE_SCALE * 2.3);
    float progress = 0.5 - 0.5 * cos(iTime * 0.8);
    float d = n - progress * (1.0 + EDGE_WIDTH);
    if (d < 0.0) discard;

    float light = max(dot(gl_FrontFacing ? normal : -normal, iLightDir), 0.0);
    vec3 col = BASE_COLOR * (0.2 + 0.8 * light);
    if (!gl_FrontFacing) col *= 0.35;

    float edge = smoothstep(EDGE_WIDTH, 0.0, d);
    col = mix(col, EDGE_COLOR * 1.4, edge);
    fragColor = vec4(col, 1.0);
}

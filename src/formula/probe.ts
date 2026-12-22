import type { ProbeTarget, Skeleton } from "./model";

/**
 * 探针的显示函数。float：固定范围 -1..1 的发散色图（负蓝、零白、正红），零线是一条约两像素宽的黑线；
 * vec2：方向对应色相（+x 红、+y 黄绿、-x 青、-y 紫），长度对应亮度，长度 1 以上满亮度；vec3：直接当颜色；vec4 只看 rgb。
 *
 * 名字不能叫 __viz：WebGL 不允许标识符里有连续两个下划线（实测报 reserved as possible future keywords）。
 *
 * 零线：梯度长度 g 是 v 每个像素变化多少，|v| / g 就是这个像素离零线几个像素。g = 0 的地方不画：
 * 整片都是 0 的区域（比如 clamp 到 0 的部分）不是零线，要显示成白色；g 太小时算出来的只是浮点噪声。
 *
 * vec2 长度为 0 时 atan(0, 0) 没有定义，有的驱动给 NaN，乘上 0 还是 NaN：先单独画成黑色。
 */
function vizSource(name: string): string {
  return [
    `vec4 ${name}(float v) {`,
    "vec3 c = mix(vec3(1.0), v < 0.0 ? vec3(0.13, 0.33, 0.92) : vec3(0.92, 0.13, 0.11), min(abs(v), 1.0));",
    "float g = length(vec2(dFdx(v), dFdy(v)));",
    "if (g > 1e-6) c *= smoothstep(0.75, 1.5, abs(v) / g);",
    "return vec4(c, 1.0);",
    "}",
    `vec4 ${name}(vec2 v) {`,
    "float l = length(v);",
    "if (l < 1e-8) return vec4(0.0, 0.0, 0.0, 1.0);",
    "float h = fract(atan(v.y, v.x) / 6.28318530718);",
    "vec3 c = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);",
    "return vec4(c * min(l, 1.0), 1.0);",
    "}",
    `vec4 ${name}(vec3 v) { return vec4(v, 1.0); }`,
    `vec4 ${name}(vec4 v) { return vec4(v.rgb, 1.0); }`,
  ].join(" ");
}

/** 用户代码里已经有同名标识符时换一个，免得探针版莫名其妙编译不过 */
function freeName(source: string): string {
  let name = "_viz";
  for (let i = 1; new RegExp(`\\b${name}\\b`).test(source); i++) name = `_viz${i}`;
  return name;
}

/**
 * 探针版代码：在这一行赋值的语句后面插一句输出并返回。插入的内容都不换行，
 * 所以探针版编译错误的行号和编辑器里的行号一致。target.site 为空时不能调用。
 */
export function buildProbeSource(source: string, skeleton: Skeleton, target: Pick<ProbeTarget, "name" | "site">): string {
  const { at, wrapFrom } = target.site!;
  const viz = freeName(source);
  const output = ` ${skeleton.outParam} = ${viz}(${target.name}); return;${wrapFrom === null ? "" : " }"}`;
  let code = source.slice(0, at) + output + source.slice(at);
  // 从后往前插，前面的位置才不会变
  if (wrapFrom !== null) code = `${code.slice(0, wrapFrom)}{ ${code.slice(wrapFrom)}`;
  return `${code.slice(0, skeleton.mainFrom)}${vizSource(viz)} ${code.slice(skeleton.mainFrom)}`;
}

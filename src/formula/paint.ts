/**
 * 一个量画成什么样：自动范围和配色。节点小图在 CPU 上画（反正要读回真实的数值来算范围），
 * 大预览的探针在着色器里画，两边用同一个 Paint。规则见技术方案「节点预览」。
 */

import { BACKDROP_LIMIT, BACKGROUND } from "../model/painter";

/** 能画的类型。output 是原画面，不上色 */
export type PreviewType = "float" | "vec2" | "vec3" | "vec4" | "output";

/** 一格斜条纹多宽（像素）、两种灰：走不到的像素。不用棋盘格，课程里棋盘格表示「透明」 */
export const STRIPE = 6;
export const STRIPE_COLORS: [number, number] = [0.36, 0.25];
/** 整个画面同一个数时的底色 */
export const NUMBER_COLOR: [number, number, number] = [0.15, 0.157, 0.176];
/** NaN、无穷大 */
export const BAD_COLOR: [number, number, number] = [1, 0, 1];
/** float 有正有负：零黑，负蓝、正橙 */
export const NEGATIVE_COLOR: [number, number, number] = [0.15, 0.5, 1];
export const POSITIVE_COLOR: [number, number, number] = [1, 0.55, 0.1];

/** 尺度用的分位数，免得被个别极端值带偏 */
const LOW_QUANTILE = 0.02;
const HIGH_QUANTILE = 0.98;
/** 模型模式的 vec3：有分量比「最大绝对值的这么多倍」还负，就换成中灰为 0 的画法 */
const SIGNED_SHARE = 0.05;
/** 相差不到这么多（相对值）算同一个数、算没有负数：normalize 之类的结果在最后几位上会抖 */
const SAME = 2e-6;
/** 范围变小时慢慢收：每过这么多秒，剩下的差距变成 1/e。大约 1 秒收完 */
const SHRINK_SECONDS = 0.35;

/** 一帧数值的统计。只看走到了、而且不是 NaN 和无穷大的像素 */
export interface FrameStats {
  /** 一共多少像素；模型模式只算模型盖住的，一个也没有时是 0 */
  pixels: number;
  /** 走到了的像素（NaN 也算走到了） */
  reached: number;
  finite: number;
  /** 每个分量真正的最小值、最大值 */
  min: number[];
  max: number[];
  /** float 的 2%、98% 分位数 */
  low: number;
  high: number;
  /** vec2 最长的长度 */
  longest: number;
}

/** 怎么上色。a、b：gray 是黑和白对应的值；diverging 的 a 是满色的绝对值；positive 是两个分量的满值；direction 的 a 是满亮度的长度；signed 的 a 是黑、白对应的绝对值，中灰为 0 */
export interface Paint {
  mode: "number" | "gray" | "diverging" | "positive" | "direction" | "color" | "signed";
  a: number;
  b: number;
}

/** 第 k 小的数（会打乱 values 的前 count 个） */
function quickSelect(values: Float32Array, count: number, k: number): number {
  let left = 0;
  let right = count - 1;
  while (left < right) {
    const pivot = values[(left + right) >> 1];
    let i = left;
    let j = right;
    while (i <= j) {
      while (values[i] < pivot) i++;
      while (values[j] > pivot) j--;
      if (i <= j) {
        const t = values[i];
        values[i++] = values[j];
        values[j--] = t;
      }
    }
    if (k <= j) right = j;
    else if (k >= i) left = i;
    else break;
  }
  return values[k];
}

/** Math.hypot 慢好几倍，只有平方以后溢出了才用它 */
function lengthOf(x: number, y: number): number {
  const length = Math.sqrt(x * x + y * y);
  return length < Infinity ? length : Math.hypot(x, y);
}

let scratch = new Float32Array(0);

/** 模型模式里模型没盖住的像素。别的地方 a 是 1（走到了）或 0（没走到） */
export const isBackdrop = (alpha: number): boolean => alpha < BACKDROP_LIMIT;

/** values：RGBA 浮点像素，a 不为 0 表示走到了；背景（见 isBackdrop）不算 */
export function measure(values: Float32Array, type: PreviewType): FrameStats {
  let pixels = values.length / 4;
  // 原画面不写范围，也不按范围上色：右侧的大图常常就是它，不白数一遍
  if (type === "output") return { pixels, reached: pixels, finite: 0, min: [], max: [], low: 0, high: 0, longest: 0 };
  const size = type === "float" ? 1 : type === "vec2" ? 2 : 3;
  const min = Array<number>(size).fill(Infinity);
  const max = Array<number>(size).fill(-Infinity);
  if (type === "float" && scratch.length < pixels) scratch = new Float32Array(pixels);
  let reached = 0;
  let finite = 0;
  let longest = 0;
  for (let p = 0; p < values.length; p += 4) {
    if (values[p + 3] === 0) continue;
    if (isBackdrop(values[p + 3])) {
      pixels--;
      continue;
    }
    reached++;
    let ok = true;
    for (let c = 0; c < size; c++) if (!Number.isFinite(values[p + c])) ok = false;
    if (!ok) continue;
    for (let c = 0; c < size; c++) {
      const v = values[p + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
    if (type === "float") scratch[finite] = values[p];
    else if (type === "vec2") longest = Math.max(longest, lengthOf(values[p], values[p + 1]));
    finite++;
  }
  const quantile = (q: number) => (type === "float" && finite ? quickSelect(scratch, finite, Math.min(finite - 1, Math.floor(finite * q))) : 0);
  return { pixels, reached, finite, min, max, low: quantile(LOW_QUANTILE), high: quantile(HIGH_QUANTILE), longest };
}

const magnitude = (stats: FrameStats) => Math.max(...stats.min.map(Math.abs), ...stats.max.map(Math.abs));

/** 走到的地方是不是全是同一个数 */
export function isSame(stats: FrameStats): boolean {
  const slack = magnitude(stats) * SAME;
  return stats.finite > 0 && stats.min.every((low, c) => stats.max[c] - low <= slack);
}

/**
 * 一个量的画法和范围，随着一帧帧的数值更新。画法只往一个方向换（数字 → 图，没有负数 → 有负数），改了代码才重来：
 * 不然动画里会一会儿红绿一会儿彩虹。范围变大立刻跟上，变小慢慢收。
 * model：模型模式。这时 vec3 有负数的话换成中灰为 0 的画法，不然 pos、normal 大半是黑的。
 */
export class RangeTracker {
  paint: Paint;
  private drawn = false;
  private lowest = Infinity;
  private highest = -Infinity;
  private lastTime: number | null = null;

  constructor(
    private readonly type: PreviewType,
    private readonly model = false,
  ) {
    this.paint = { mode: type === "float" || type === "vec2" ? "number" : "color", a: 0, b: 1 };
  }

  /** seconds：现在的时刻（秒），只用来算离上次多久 */
  update(stats: FrameStats, seconds: number): void {
    if (!stats.finite) return;
    const same = isSame(stats);
    if (this.paint.mode === "color") {
      const scale = magnitude(stats);
      if (!this.model || this.type !== "vec3" || Math.min(...stats.min) >= -SIGNED_SHARE * scale) return;
      this.paint = { mode: "signed", a: scale, b: 0 };
      this.drawn = true;
      this.lastTime = seconds;
      return;
    }
    // 按大多数像素的大小算：被个别极端值带大的话，真的负数会被当成误差
    const typical = Math.max(Math.abs(stats.low), Math.abs(stats.high));
    const slack = (typical || magnitude(stats)) * SAME;
    this.lowest = Math.min(this.lowest, ...stats.min.map((v) => (v < -slack ? v : Math.max(v, 0))));
    this.highest = Math.max(this.highest, ...stats.max.map((v) => (v > slack ? v : Math.min(v, 0))));
    if (same && !this.drawn) return;

    const elapsed = this.lastTime === null ? Infinity : Math.max(0, seconds - this.lastTime);
    this.lastTime = seconds;
    const first = !this.drawn;
    this.drawn = true;
    const target = this.targetOf(stats);
    if (first || target.mode !== this.paint.mode) {
      this.paint = target;
      return;
    }
    // 画过图以后又变成同一个数：范围不往里收，收成一个点就没有深浅可言了
    const keep = same ? 1 : Math.exp(-elapsed / SHRINK_SECONDS);
    const grow = (now: number, next: number) => (next >= now ? next : next + (now - next) * keep);
    const { mode } = target;
    this.paint = { mode, a: mode === "gray" ? -grow(-this.paint.a, -target.a) : grow(this.paint.a, target.a), b: grow(this.paint.b, target.b) };
  }

  /** 只看这一帧的话该怎么画 */
  private targetOf(stats: FrameStats): Paint {
    if (this.type === "vec3") return { mode: "signed", a: magnitude(stats), b: 0 };
    if (this.type === "vec2") {
      if (this.lowest < 0) return { mode: "direction", a: stats.longest, b: 0 };
      return { mode: "positive", a: Math.max(stats.max[0], 1), b: Math.max(stats.max[1], 1) };
    }
    // 两个分位数一样、画面又不是同一个数：大片背景里的小图形，用真正的两头
    const flat = stats.high - stats.low <= Math.max(Math.abs(stats.low), Math.abs(stats.high)) * SAME;
    const [low, high] = flat ? [stats.min[0], stats.max[0]] : [stats.low, stats.high];
    if (this.lowest < 0 && this.highest > 0) return { mode: "diverging", a: Math.max(Math.abs(low), Math.abs(high)), b: 0 };
    return { mode: "gray", a: low, b: high };
  }
}

/** 斜条纹：x、y 是像素坐标，y 从下往上数（和 gl_FragCoord 一样） */
const stripe = (x: number, y: number) => STRIPE_COLORS[(x + y) % (2 * STRIPE) < STRIPE ? 0 : 1];

const unit = (v: number) => (v > 0 ? Math.min(v, 1) : 0);

/** 原画面：和画到屏幕上一样截断，NaN 是黑的 */
function colorizeOutput(values: Float32Array, width: number, height: number, pixels: Uint8ClampedArray): void {
  let out = 0;
  for (let y = height - 1; y >= 0; y--) {
    for (let p = y * width * 4, end = p + width * 4; p < end; p += 4, out += 4) {
      // Uint8ClampedArray 自己会截断到 0 到 255，NaN 变成 0
      pixels[out] = values[p] * 255;
      pixels[out + 1] = values[p + 1] * 255;
      pixels[out + 2] = values[p + 2] * 255;
      pixels[out + 3] = 255;
    }
  }
}

/** 把一帧数值画成 8 位图。values 第一行是画面最下面一行，pixels 第一行是最上面一行 */
export function colorize(values: Float32Array, width: number, height: number, type: PreviewType, paint: Paint, pixels: Uint8ClampedArray): void {
  if (type === "output") return colorizeOutput(values, width, height, pixels);
  const { mode, a, b } = paint;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const out = ((height - 1 - y) * width + x) * 4;
      let red: number;
      let green: number;
      let blue: number;
      const v = values[p];
      const w = values[p + 1];
      if (values[p + 3] === 0) {
        red = green = blue = stripe(x, y);
      } else if (isBackdrop(values[p + 3])) {
        [red, green, blue] = BACKGROUND;
      } else if (!Number.isFinite(v) || (type !== "float" && !Number.isFinite(w)) || ((mode === "color" || mode === "signed") && !Number.isFinite(values[p + 2]))) {
        [red, green, blue] = BAD_COLOR;
      } else if (mode === "color") {
        [red, green, blue] = [unit(v), unit(w), unit(values[p + 2])];
      } else if (mode === "signed") {
        [red, green, blue] = [unit(0.5 + (0.5 * v) / a), unit(0.5 + (0.5 * w) / a), unit(0.5 + (0.5 * values[p + 2]) / a)];
      } else if (mode === "number") {
        [red, green, blue] = NUMBER_COLOR;
      } else if (mode === "gray") {
        red = green = blue = b > a ? unit((v - a) / (b - a)) : 0.5;
      } else if (mode === "positive") {
        [red, green, blue] = [unit(v / a), unit(w / b), 0];
      } else if (mode === "direction") {
        const length = lengthOf(v, w);
        const bright = a > 0 ? Math.min(length / a, 1) : 0;
        const hue = ((Math.atan2(w, v) / (2 * Math.PI) + 1) % 1) * 6;
        red = unit(Math.abs(hue - 3) - 1) * bright;
        green = unit(Math.abs(((hue + 4) % 6) - 3) - 1) * bright;
        blue = unit(Math.abs(((hue + 2) % 6) - 3) - 1) * bright;
      } else {
        const color = v < 0 ? NEGATIVE_COLOR : POSITIVE_COLOR;
        const t = a > 0 ? Math.min(Math.abs(v) / a, 1) : 0;
        [red, green, blue] = [color[0] * t, color[1] * t, color[2] * t];
      }
      pixels[out] = red * 255;
      pixels[out + 1] = green * 255;
      pixels[out + 2] = blue * 255;
      pixels[out + 3] = 255;
    }
  }
}

/** 悬浮窗图下面的色带：从 min 到 max 均匀排开，每个数是图里的什么颜色。一行 width 个像素 */
export function colorScale(min: number, max: number, paint: Paint, width: number): Uint8ClampedArray<ArrayBuffer> {
  const values = new Float32Array(width * 4);
  for (let x = 0; x < width; x++) values.set([min + (max - min) * (x / (width - 1)), 0, 0, 1], x * 4);
  const pixels = new Uint8ClampedArray(width * 4);
  colorize(values, width, 1, "float", paint, pixels);
  return pixels;
}

/** 0 在色带的什么位置（0 到 1）；这一帧没有跨过 0 时是 null */
export function zeroPosition(stats: FrameStats, paint: Paint): number | null {
  const [min, max] = [stats.min[0], stats.max[0]];
  return paint.mode === "diverging" && min < 0 && max > 0 ? -min / (max - min) : null;
}

// ---------------------------------------------------------------- 大预览（着色器）

const PAINT_CODES: Record<Paint["mode"], number> = { number: 0, gray: 1, diverging: 2, positive: 3, direction: 4, color: 5, signed: 6 };

/** 传给 paintSource 里那个 uniform 的三个数 */
export const paintUniform = (paint: Paint): [number, number, number] => [PAINT_CODES[paint.mode], paint.a, paint.b];

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const rgb = (color: number[]) => `vec3(${color.map(glsl).join(", ")})`;

/**
 * 大预览的探针：和 colorize 同一套画法。value 是记下的值（a 为 0 表示没走到），uniform 是 paintUniform，结果写进 out。
 * 局部变量都带 prefix，免得撞上用户代码里的宏。
 *
 * vec2 长度为 0 时 atan(0, 0) 没有定义，先单独画成黑色。model：模型模式，vec3 可能换成 signed 的画法。
 */
export function paintSource(type: PreviewType, prefix: string, value: string, uniform: string, out: string, model = false): string {
  const [v, m, a, b, c] = ["v", "m", "a", "b", "c"].map((name) => `${prefix}_${name}`);
  const parts = type === "float" ? "x" : type === "vec2" ? "xy" : "xyz";
  const bad = [...parts].map((part) => `(floatBitsToUint(${v}.${part}) & 0x7f800000u) == 0x7f800000u`).join(" || ");
  const byMode = [`if (${m} < 0.5) ${c} = ${rgb(NUMBER_COLOR)};`];
  if (type === "float") {
    byMode.push(
      `else if (${m} < 1.5) ${c} = vec3(${b} > ${a} ? clamp((${v}.x - ${a}) / (${b} - ${a}), 0.0, 1.0) : 0.5);`,
      `else ${c} = (${v}.x < 0.0 ? ${rgb(NEGATIVE_COLOR)} : ${rgb(POSITIVE_COLOR)}) * (${a} > 0.0 ? min(abs(${v}.x) / ${a}, 1.0) : 0.0);`,
    );
  } else if (type === "vec2") {
    byMode.push(
      `else if (${m} < 3.5) ${c} = vec3(clamp(${v}.x / ${a}, 0.0, 1.0), clamp(${v}.y / ${b}, 0.0, 1.0), 0.0);`,
      `else if (length(${v}.xy) == 0.0 || ${a} <= 0.0) ${c} = vec3(0.0);`,
      `else ${c} = clamp(abs(mod(fract(atan(${v}.y, ${v}.x) / 6.28318530718) * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0) * min(length(${v}.xy) / ${a}, 1.0);`,
    );
  } else {
    byMode[0] = `${c} = clamp(${v}.xyz, 0.0, 1.0);`;
    if (model && type === "vec3") byMode[0] = `${c} = clamp(${m} > 5.5 ? 0.5 + 0.5 * ${v}.xyz / ${a} : ${v}.xyz, 0.0, 1.0);`;
  }
  return [
    `vec4 ${v} = ${value};`,
    `float ${m} = ${uniform}.x; float ${a} = ${uniform}.y; float ${b} = ${uniform}.z;`,
    `vec3 ${c};`,
    `if (${v}.a == 0.0) ${c} = vec3(mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), ${glsl(2 * STRIPE)}) < ${glsl(STRIPE)} ? ${STRIPE_COLORS.map(glsl).join(" : ")});`,
    `else if (${bad}) ${c} = ${rgb(BAD_COLOR)};`,
    `else { ${byMode.join(" ")} }`,
    `${out} = vec4(${c}, 1.0);`,
  ].join("\n  ");
}

// ---------------------------------------------------------------- 文字

/** 最多 3 位有效数字，太大太小用科学计数法；负号用 − */
export function formatNumber(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value < 0 ? "−∞" : "∞";
  const rounded = Number(value.toPrecision(3));
  const size = Math.abs(rounded);
  const text = rounded !== 0 && (size >= 1e5 || size < 1e-3) ? rounded.toExponential().replace("e+", "e") : String(rounded);
  return text.replace(/-/g, "−");
}

/** 一个量的值：float 是一个数，向量写成 (a, b) */
export const formatValue = (parts: number[]): string => (parts.length === 1 ? formatNumber(parts[0]) : `(${parts.map(formatNumber).join(", ")})`);

/** 最长能写成什么样：灰标签按它留宽度，数值变了不用重新布局 */
export const longestValue = (parts: number): string => (parts === 1 ? "−1.23e−10" : `(${Array(parts).fill("−1.23e−10").join(", ")})`);

/** 走到的地方全是同一个数时，这个数写成的字；不是的话是 null */
export function sameText(stats: FrameStats, paint: Paint): string | null {
  return paint.mode === "number" && stats.finite > 0 ? formatValue(stats.max) : null;
}

/** 图上面叠的字：没走到，或者整幅同一个数时的数字；没有是 null。model：模型模式 */
export function overlayText(stats: FrameStats, paint: Paint, model: boolean): string | null {
  if (stats.reached) return sameText(stats, paint);
  if (!model) return "没走到";
  return stats.pixels ? NOT_EXECUTED : null;
}

/** 模型模式的灰标签、图上面写的：模型看得见，但没有像素走到 */
export const NOT_EXECUTED = "未执行";

const coverage = (share: string) => `执行到该语句的像素：${share}`;
const percentOf = ({ reached, pixels }: FrameStats) => {
  const percent = (reached / pixels) * 100;
  return percent < 1 ? "不足 1%" : `${Math.min(Math.round(percent), 99)}%`;
};

/** describe 的几行最长能有多长，一行一条：双击变量的悬浮窗按它留宽度，数值变了窗口不变宽、图不挪 */
export function longestRange(type: PreviewType, model = false): string {
  const range = `范围 ${longestValue(1)} 到 ${longestValue(1)}`;
  if (model) return [...(type === "float" ? [range, `已执行的可见表面均为 ${longestValue(1)}`] : type === "vec2" ? [`x ${range}`] : type === "vec3" ? [signedLine("−1.23e−10"), "可见表面均为 (−0.123, −0.123, −0.123)"] : []), coverage("不足 1%")].join("\n");
  return [...(type === "float" ? [range] : type === "vec2" ? [`x ${range}`] : []), coverage("不足 1%")].join("\n");
}

/** 内容面板大图下面的说明：真正的最小值和最大值（不是配色用的分位数），有像素没走到时再写执行到的占多少 */
export function describe(stats: FrameStats, type: PreviewType): string[] {
  if (type === "output") return [];
  if (!stats.reached) return ["没走到"];
  const lines: string[] = [];
  if (type === "float" || type === "vec2") {
    const range = (c: number) => `范围 ${formatNumber(stats.min[c])} 到 ${formatNumber(stats.max[c])}`;
    if (!stats.finite) lines.push("全是 NaN 或无穷大");
    else if (isSame(stats)) lines.push(`${stats.reached < stats.pixels ? "走到的地方" : "整个画面"}都是 ${formatValue(stats.max)}`);
    else if (type === "float") lines.push(range(0));
    else lines.push(`x ${range(0)}`, `y ${range(1)}`);
  }
  if (stats.reached < stats.pixels) lines.push(coverage(percentOf(stats)));
  return lines;
}

const signedLine = (scale: string) => `中灰为 0，满幅 ±${scale}`;

/** 模型模式的说明。图里只有离相机最近的表面，所以只说「可见表面」；执行到的占多少，按模型盖住的像素算 */
export function describeSurface(stats: FrameStats, type: PreviewType, paint: Paint): string[] {
  if (type === "output") return [];
  if (!stats.pixels) return ["模型无可见像素"];
  if (!stats.reached) return ["可见表面未执行"];
  const lines: string[] = [];
  const partial = stats.reached < stats.pixels;
  const range = (c: number) => `范围 ${formatNumber(stats.min[c])} 到 ${formatNumber(stats.max[c])}`;
  if (type !== "vec4") {
    if (!stats.finite) lines.push("全是 NaN 或无穷大");
    else if (isSame(stats)) lines.push(`${partial ? "已执行的可见表面" : "可见表面"}均为 ${formatValue(stats.max)}`);
    else if (type === "float") lines.push(range(0));
    else if (type === "vec2") lines.push(`x ${range(0)}`, `y ${range(1)}`);
    else if (paint.mode === "signed") lines.push(signedLine(formatNumber(paint.a)));
  }
  if (partial) lines.push(coverage(percentOf(stats)));
  return lines;
}

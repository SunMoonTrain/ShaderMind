/**
 * 判定的指标：两张画面逐像素比，按 16×16 分块，任一块不过就不过。
 *
 * 每个像素的颜色差取 RGBA 各通道差的最大值（按 0..255 算），差大于 threshold 的算超阈值像素；
 * 每块的平均差（换算到 0..1）不超过 mean、超阈值像素不超过 maxOver 个才算过。
 * 挑战先缩小再模糊（downscale、blur），在缩小后的图上分块。数值的出处见 docs/course-plan.md「练习判定」。
 */

export const BLOCK = 16;

export interface Tolerance {
  /** 单像素阈值，按 0..255 算 */
  threshold: number;
  /** 每块平均差的上限，按 0..1 算 */
  mean: number;
  /** 每块允许的超阈值像素个数 */
  maxOver: number;
  /** 先缩小几倍（每 n×n 个像素取平均）；1 = 不缩小 */
  downscale: number;
  /** 模糊核的边长（二项式权重，3 就是 1、2、1）；1 = 不模糊 */
  blur: number;
}

export const FILL_TOLERANCE: Tolerance = { threshold: 8, mean: 0.01, maxOver: 2, downscale: 1, blur: 1 };
export const CHALLENGE_TOLERANCE: Tolerance = { ...FILL_TOLERANCE, downscale: 4, blur: 3 };

/** 一帧画面：RGBA，0..255 的浮点（缩小、模糊之后有小数），第一行是画面最下面一行 */
export interface Frame {
  width: number;
  height: number;
  data: Float32Array;
}

/**
 * 读回的像素换成要比的数据：RGB 先乘上 alpha（预乘），完全透明的地方颜色写什么都一样，
 * 半透明的地方按看得见的那份颜色比。alpha 是 1 的画面（不保留透明度的节）预乘后不变。
 */
export function toFrame(pixels: ArrayLike<number>, width: number, height: number): Frame {
  const data = Float32Array.from(pixels);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    data[i] *= a;
    data[i + 1] *= a;
    data[i + 2] *= a;
  }
  return { width, height, data };
}

/** 每 factor×factor 个像素取平均；除不尽时最右、最上剩下的不要 */
export function downscale(frame: Frame, factor: number): Frame {
  if (factor <= 1) return frame;
  const width = Math.floor(frame.width / factor);
  const height = Math.floor(frame.height / factor);
  const data = new Float32Array(width * height * 4);
  const area = factor * factor;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < factor; dy++) {
          const row = (y * factor + dy) * frame.width;
          for (let dx = 0; dx < factor; dx++) sum += frame.data[(row + x * factor + dx) * 4 + c];
        }
        data[(y * width + x) * 4 + c] = sum / area;
      }
    }
  }
  return { width, height, data };
}

/** 二项式权重：3 → [1, 2, 1] / 4，5 → [1, 4, 6, 4, 1] / 16 */
function binomial(size: number): number[] {
  let row = [1];
  for (let i = 1; i < size; i++) row = [...row, 0].map((v, k) => v + (k > 0 ? row[k - 1] : 0));
  const total = row.reduce((a, b) => a + b, 0);
  return row.map((v) => v / total);
}

/** 边长 size 的模糊，先横后竖；边上按最近的像素补 */
export function blur(frame: Frame, size: number): Frame {
  if (size <= 1) return frame;
  const kernel = binomial(size);
  const half = (size - 1) / 2;
  const { width, height } = frame;
  const pass = (src: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let k = 0; k < size; k++) {
            const sx = horizontal ? Math.min(Math.max(x + k - half, 0), width - 1) : x;
            const sy = horizontal ? y : Math.min(Math.max(y + k - half, 0), height - 1);
            sum += kernel[k] * src[(sy * width + sx) * 4 + c];
          }
          out[(y * width + x) * 4 + c] = sum;
        }
      }
    }
    return out;
  };
  return { width, height, data: pass(pass(frame.data, true), false) };
}

/** 按容差把读回的像素整理成要比的那张图：挑战先缩小再模糊，填空原样 */
export function prepare(pixels: ArrayLike<number>, width: number, height: number, tolerance: Tolerance): Frame {
  return blur(downscale(toFrame(pixels, width, height), tolerance.downscale), tolerance.blur);
}

export interface BlockResult {
  /** 块的左下角和大小，按要比的那张图的像素算（挑战是缩小后的） */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 平均差，0..1 */
  mean: number;
  /** 超阈值像素个数 */
  over: number;
  pass: boolean;
}

export interface Comparison {
  pass: boolean;
  width: number;
  height: number;
  /** 每个像素的颜色差（RGBA 各通道差的最大值，0..255），和画面一样第一行是最下面一行 */
  diff: Float32Array;
  blocks: BlockResult[];
}

export function compareFrames(a: Frame, b: Frame, tolerance: Tolerance): Comparison {
  if (a.width !== b.width || a.height !== b.height) throw new Error("要比的两张图尺寸不一样");
  const { width, height } = a;
  const diff = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]));
    diff[i] = d;
  }

  const blocks: BlockResult[] = [];
  for (let by = 0; by < height; by += BLOCK) {
    for (let bx = 0; bx < width; bx += BLOCK) {
      const w = Math.min(BLOCK, width - bx);
      const h = Math.min(BLOCK, height - by);
      let sum = 0;
      let over = 0;
      for (let y = by; y < by + h; y++) {
        for (let x = bx; x < bx + w; x++) {
          const d = diff[y * width + x];
          sum += d;
          if (d > tolerance.threshold) over++;
        }
      }
      const mean = sum / (w * h) / 255;
      blocks.push({ x: bx, y: by, width: w, height: h, mean, over, pass: mean <= tolerance.mean && over <= tolerance.maxOver });
    }
  }
  return { pass: blocks.every((b) => b.pass), width, height, diff, blocks };
}

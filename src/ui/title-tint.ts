/**
 * 标题栏渐变的颜色：当前文件的「代表色」。
 * 有缩略图时从图里取主色（饱和度高、不接近黑白的那些像素里，占得最多的色相）；
 * 图里几乎全是黑白灰时返回 null，由调用方退回文件名哈希出来的图标色。
 */

/** 色相分成多少格来数 */
const HUE_BINS = 24;
/** 饱和度、亮度低于 / 高于这些的像素不算（接近黑、白、灰） */
const MIN_SAT = 0.25;
const MIN_LIGHT = 0.12;
const MAX_LIGHT = 0.92;
/** 有颜色的像素至少占这么多（按权重），否则算没有主色 */
const MIN_COLORFUL = 0.04;

function hsl(r: number, g: number, b: number): [h: number, s: number, l: number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [((h * 60) + 360) % 360, s, l];
}

/**
 * RGBA 像素（Canvas getImageData 的格式）里的主色，`#rrggbb`；没有够鲜艳的颜色时 null。
 * 按色相分格，每个像素按饱和度加权投票；票最多的那格（连同左右相邻的格，免得一个颜色正好落在格子边上被劈开）
 * 里的像素按权重平均出颜色。
 */
export function dominantColor(data: ArrayLike<number>): string | null {
  const weight = new Float64Array(HUE_BINS);
  const pixels: { bin: number; w: number; r: number; g: number; b: number }[] = [];
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (a < 0.5) continue;
    total += 1;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const [h, s, l] = hsl(r, g, b);
    if (s < MIN_SAT || l < MIN_LIGHT || l > MAX_LIGHT) continue;
    // 越鲜艳、越接近中间亮度的像素票越重
    const w = s * (1 - Math.abs(2 * l - 1));
    const bin = Math.floor(h / (360 / HUE_BINS)) % HUE_BINS;
    weight[bin] += w;
    pixels.push({ bin, w, r: data[i], g: data[i + 1], b: data[i + 2] });
  }
  if (total === 0) return null;
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < HUE_BINS; i++) {
    const score = weight[i] + 0.5 * (weight[(i + 1) % HUE_BINS] + weight[(i + HUE_BINS - 1) % HUE_BINS]);
    if (score > bestScore) [best, bestScore] = [i, score];
  }
  const colorful = weight.reduce((sum, w) => sum + w, 0);
  if (colorful / total < MIN_COLORFUL) return null;
  const near = (bin: number) => {
    const d = Math.abs(bin - best);
    return Math.min(d, HUE_BINS - d) <= 1;
  };
  let [sr, sg, sb, sw] = [0, 0, 0, 0];
  for (const p of pixels) {
    if (!near(p.bin)) continue;
    sr += p.r * p.w;
    sg += p.g * p.w;
    sb += p.b * p.w;
    sw += p.w;
  }
  if (sw === 0) return null;
  const hex = (v: number) => Math.round(v / sw).toString(16).padStart(2, "0");
  return `#${hex(sr)}${hex(sg)}${hex(sb)}`;
}

/** 每张图只算一次（缩略图是 data URL，同一份内容的 URL 相同） */
const cache = new Map<string, Promise<string | null>>();
const SAMPLE = 24;

/** 缩略图（data URL）的主色；图读不出来或者没有主色时 null */
export function imageTint(url: string): Promise<string | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = SAMPLE;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
          resolve(dominantColor(ctx.getImageData(0, 0, SAMPLE, SAMPLE).data));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    if (cache.size > 200) cache.clear();
    cache.set(url, hit);
  }
  return hit;
}

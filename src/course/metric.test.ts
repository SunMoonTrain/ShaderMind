import { describe, expect, it } from "vitest";
import { CHALLENGE_TOLERANCE, FILL_TOLERANCE, blur, compareFrames, downscale, prepare, toFrame } from "./metric";

/** width×height 的图，每个像素的颜色由 f(x, y) 给出（RGB 相同，alpha 255） */
function image(width: number, height: number, f: (x: number, y: number) => number): Uint8Array {
  const px = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = f(x, y);
      px.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return px;
}

const fill = (px: Uint8Array) => prepare(px, 64, 64, FILL_TOLERANCE);

describe("判定指标", () => {
  it("一模一样就过；舍入那种 1/255、2/255 的差也过", () => {
    const a = image(64, 64, (x) => x * 4);
    const b = image(64, 64, (x, y) => x * 4 + ((x + y) % 3));
    expect(compareFrames(fill(a), fill(a), FILL_TOLERANCE).pass).toBe(true);
    expect(compareFrames(fill(a), fill(b), FILL_TOLERANCE).pass).toBe(true);
  });

  it("差大于 8/255 才算超阈值；一块里超阈值的不超过 2 个还能过", () => {
    const a = image(64, 64, () => 100);
    const nine = image(64, 64, (x, y) => (x === 5 && y === 5 ? 109 : 100));
    const eight = image(64, 64, (x, y) => (x < 3 && y === 0 ? 108 : 100));
    const threeOver = image(64, 64, (x, y) => (x < 3 && y === 0 ? 255 : 100));
    expect(compareFrames(fill(a), fill(nine), FILL_TOLERANCE).blocks[0].over).toBe(1);
    expect(compareFrames(fill(a), fill(eight), FILL_TOLERANCE).blocks[0].over).toBe(0);
    expect(compareFrames(fill(a), fill(nine), FILL_TOLERANCE).pass).toBe(true);
    expect(compareFrames(fill(a), fill(threeOver), FILL_TOLERANCE).pass).toBe(false);
  });

  it("分块算：漏画一个半径 2 像素的点，所在的块不过，其它块都过", () => {
    const a = image(64, 64, () => 0);
    const dot = image(64, 64, (x, y) => ((x - 40) ** 2 + (y - 40) ** 2 <= 4 ? 255 : 0));
    const result = compareFrames(fill(a), fill(dot), FILL_TOLERANCE);
    expect(result.pass).toBe(false);
    expect(result.blocks.filter((b) => !b.pass)).toEqual([expect.objectContaining({ x: 32, y: 32 })]);
  });

  it("整体偏了一点（每个像素差 5/255，没有一个超阈值）也不过：平均差超过 0.01", () => {
    const a = image(64, 64, () => 100);
    const b = image(64, 64, () => 105);
    const result = compareFrames(fill(a), fill(b), FILL_TOLERANCE);
    expect(result.blocks[0].over).toBe(0);
    expect(result.blocks[0].mean).toBeCloseTo(5 / 255);
    expect(result.pass).toBe(false);
  });

  it("挑战先缩小 4 倍再做 1-2-1 模糊：边缘宽窄不同的两个圆能过，半径差 4 像素的不过", () => {
    const disc = (r: number, soft: number) => (x: number, y: number) => {
      const d = Math.hypot(x + 0.5 - 128, y + 0.5 - 128) - r;
      return Math.round(255 * Math.min(Math.max(0.5 - d / soft, 0), 1));
    };
    const target = prepare(image(256, 256, disc(60, 2)), 256, 256, CHALLENGE_TOLERANCE);
    const softer = prepare(image(256, 256, disc(60, 3)), 256, 256, CHALLENGE_TOLERANCE);
    const bigger = prepare(image(256, 256, disc(64, 2)), 256, 256, CHALLENGE_TOLERANCE);
    expect(target.width).toBe(64);
    expect(compareFrames(target, softer, CHALLENGE_TOLERANCE).pass).toBe(true);
    expect(compareFrames(target, bigger, CHALLENGE_TOLERANCE).pass).toBe(false);
    // 不缩小、不模糊直接比，边缘宽窄不同就不过
    const raw = { ...CHALLENGE_TOLERANCE, downscale: 1, blur: 1 };
    expect(compareFrames(prepare(image(256, 256, disc(60, 2)), 256, 256, raw), prepare(image(256, 256, disc(60, 3)), 256, 256, raw), raw).pass).toBe(false);
  });

  it("预乘后比：完全透明的地方颜色写什么都行，半透明按看得见的颜色比，alpha 不同就不过", () => {
    // 左半边完全透明、右半边半透明（alpha 128）的图，颜色由 rgb 给出
    const rgba = (rgb: number, alpha: (x: number) => number) => {
      const px = new Uint8Array(64 * 64 * 4);
      for (let i = 0; i < 64 * 64; i++) px.set([rgb, rgb, rgb, alpha(i % 64)], i * 4);
      return px;
    };
    const half = (x: number) => (x < 32 ? 0 : 128);
    const target = fill(rgba(200, half));
    // 透明的地方颜色不一样，看得见的地方一样：过
    const invisible = rgba(200, half);
    for (let i = 0; i < 64 * 64; i++) if (i % 64 < 32) invisible.set([10, 90, 250], i * 4);
    expect(compareFrames(target, fill(invisible), FILL_TOLERANCE).pass).toBe(true);
    // 半透明的地方颜色差了：不过
    expect(compareFrames(target, fill(rgba(100, half)), FILL_TOLERANCE).pass).toBe(false);
    // 颜色一样、alpha 不一样：不过
    expect(compareFrames(target, fill(rgba(200, (x) => (x < 32 ? 0 : 255))), FILL_TOLERANCE).pass).toBe(false);
    // 不透明的图预乘后不变
    expect(Array.from(toFrame(new Uint8Array([10, 20, 30, 255]), 1, 1).data)).toEqual([10, 20, 30, 255]);
  });

  it("缩小是每 n×n 取平均，模糊保持总亮度、边上按最近的像素补", () => {
    const small = downscale(toFrame(image(4, 4, (x) => (x < 2 ? 0 : 200)), 4, 4), 2);
    expect(Array.from(small.data.filter((_, i) => i % 4 === 0))).toEqual([0, 200, 0, 200]);
    const flat = blur(toFrame(image(8, 8, () => 80), 8, 8), 3);
    expect(flat.data.every((v, i) => (i % 4 === 3 ? v === 255 : Math.abs(v - 80) < 1e-4))).toBe(true);
  });
});

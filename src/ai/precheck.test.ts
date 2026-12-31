import { describe, expect, it } from "vitest";
import { atSeconds, firstVisibleFrame, frameStats, precheckFrame } from "./precheck";

/** 生成 width×height 的 RGBA 像素，颜色由 (x, y) 决定 */
function image(width: number, height: number, color: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = color(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return data;
}

const THRESHOLD = 0.001;
/** 黑底上半径 r 的圆，圆里是 color */
const disk = (size: number, radius: number, color: [number, number, number]) =>
  image(size, size, (x, y) => ((x - size / 2) ** 2 + (y - size / 2) ** 2 < radius ** 2 ? color : [0, 0, 0]));

describe("本地预检", () => {
  it("纯黑：均值 0、方差 0，判为几乎全黑", () => {
    const stats = frameStats(image(64, 48, () => [0, 0, 0]));
    expect(stats).toEqual({ mean: 0, variance: 0 });
    const result = precheckFrame(stats, THRESHOLD);
    expect(result).toMatchObject({ ok: false, kind: "black" });
    if (!result.ok) expect(result.message).toBe("画面几乎全黑（亮度均值 0.000，颜色方差 0.00000）");
  });

  it("纯白判为几乎全白，纯青判为几乎只有一种颜色", () => {
    expect(precheckFrame(frameStats(image(8, 8, () => [255, 255, 255])), THRESHOLD)).toMatchObject({ ok: false, kind: "white" });
    expect(precheckFrame(frameStats(image(8, 8, () => [0, 200, 200])), THRESHOLD)).toMatchObject({ ok: false, kind: "flat" });
  });

  it("黑底上有一个亮的圆：方差够大，通过", () => {
    expect(precheckFrame(frameStats(disk(64, 10, [255, 255, 255])), THRESHOLD).ok).toBe(true);
  });

  it("黑底上的纯红圆：亮度方差很小，但 R 通道方差够大，不误判成全黑", () => {
    const pixels = disk(128, 12, [128, 0, 0]);
    // 只看亮度的话：亮度 0.2126 × 0.5，面积约 2.8%，亮度方差远低于阈值
    const lumaOnly = 0.2126 * 0.5;
    const share = (Math.PI * 12 * 12) / (128 * 128);
    expect(lumaOnly ** 2 * share * (1 - share)).toBeLessThan(THRESHOLD);
    expect(precheckFrame(frameStats(pixels), THRESHOLD).ok).toBe(true);
  });

  it("亮度相同的红、绿两半不算单色", () => {
    const stats = frameStats(image(64, 64, (x) => (x < 32 ? [255, 0, 0] : [0, 76, 0])));
    expect(precheckFrame(stats, THRESHOLD).ok).toBe(true);
  });

  it("只有一点点噪声的黑屏仍然判为全黑（方差低于阈值）", () => {
    const stats = frameStats(image(64, 64, (x, y) => ((x * 7 + y * 13) % 5 === 0 ? [3, 3, 3] : [0, 0, 0])));
    expect(stats.variance).toBeLessThan(THRESHOLD);
    expect(precheckFrame(stats, THRESHOLD)).toMatchObject({ ok: false, kind: "black" });
  });

  it("阈值可调：同一帧阈值调高后判为单色", () => {
    const stats = frameStats(image(64, 64, (x) => [x * 2, x * 2, x * 2]));
    expect(precheckFrame(stats, THRESHOLD).ok).toBe(true);
    expect(precheckFrame(stats, 1).ok).toBe(false);
  });

  it("判为单色的画面，亮度方差不会超过阈值（比文档的亮度方差只少了误判，没有多拦）", () => {
    const pixels = image(64, 64, (x, y) => [(x * 3) % 7, (y * 5) % 9, (x + y) % 6]);
    const stats = frameStats(pixels);
    expect(precheckFrame(stats, THRESHOLD).ok).toBe(false);
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const luma = (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
      sum += luma;
      sumSq += luma * luma;
    }
    const count = pixels.length / 4;
    expect(sumSq / count - (sum / count) ** 2).toBeLessThanOrEqual(stats.variance);
  });
});

describe("firstVisibleFrame：第一个时间点判为单色时再看备用时间点", () => {
  const black = image(8, 8, () => [0, 0, 0]);
  const ring = disk(64, 20, [255, 255, 255]);
  /** 按时间给画面，没列出的时间点是黑屏；记下截过哪些时间点 */
  const frames = (byTime: Record<number, Uint8ClampedArray>) => {
    const asked: number[] = [];
    const capture = (time: number) => {
      asked.push(time);
      return { time, pixels: byTime[time] ?? black };
    };
    return { asked, capture };
  };
  const TIMES = [1, 0.37, 1.73, 3.19];

  it("第一个时间点通过：只截这一帧，备用时间点一个都不画", () => {
    const { asked, capture } = frames({ 1: ring });
    const checked = firstVisibleFrame(TIMES, capture, THRESHOLD);
    expect(asked).toEqual([1]);
    expect(checked).toMatchObject({ passed: true, flat: null, shot: { time: 1 } });
  });

  it("周期效果在第 1 秒只剩一个点：用通过的备用时间点继续，记下判为单色的时间点和原因", () => {
    const { asked, capture } = frames({ 1.73: ring });
    const checked = firstVisibleFrame(TIMES, capture, THRESHOLD);
    expect(asked).toEqual([1, 0.37, 1.73]);
    expect(checked).toMatchObject({ passed: true, shot: { time: 1.73 }, flat: { times: [1, 0.37] } });
    expect(checked?.flat?.message).toContain("画面几乎全黑");
    expect(checked?.stats.variance).toBeGreaterThan(THRESHOLD);
  });

  it("所有时间点都单色才算没通过：返回第一个时间点那张，记下所有时间点", () => {
    const { asked, capture } = frames({});
    const checked = firstVisibleFrame(TIMES, capture, THRESHOLD);
    expect(asked).toEqual(TIMES);
    expect(checked).toMatchObject({ passed: false, shot: { time: 1 }, flat: { times: TIMES } });
    if (checked && !checked.passed) expect(atSeconds(checked.flat.times)).toBe("第 1.00、0.37、1.73、3.19 秒");
  });

  it("没有备用时间点：第一个时间点单色就没通过", () => {
    const { asked, capture } = frames({ 0.37: ring });
    expect(firstVisibleFrame([1], capture, THRESHOLD)).toMatchObject({ passed: false, flat: { times: [1] } });
    expect(asked).toEqual([1]);
  });

  it("没有能画的着色器：返回 null", () => {
    expect(firstVisibleFrame(TIMES, () => null, THRESHOLD)).toBeNull();
  });
});

it("画的是 3D 模型时不检查：全黑也直接用第一帧", () => {
  const asked: number[] = [];
  const capture = (time: number) => {
    asked.push(time);
    return { time, pixels: new Uint8ClampedArray(64), view: {} };
  };
  expect(firstVisibleFrame([1, 2], capture, 0.001)).toMatchObject({ passed: true, flat: null, shot: { time: 1 } });
  expect(asked).toEqual([1]);
});

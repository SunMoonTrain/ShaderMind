/**
 * 截帧自检前的本地预检：不花额度，先看画面是不是几乎全黑、全白或只有一种颜色。
 *
 * 「只有一种颜色」看的是 R、G、B 三个通道里最大的方差，而不是亮度方差：纯红的东西亮度只有 0.21，
 * 黑底上的红圆环亮度方差很小，只看亮度会被误判成「几乎全黑」（实测）；按通道看，红圆环在 R 通道上
 * 方差足够大。亮度是三个通道的加权平均，方差不会超过最大的通道方差，所以这里判为单色的画面，
 * 亮度方差也一定低于阈值；少掉的只是红、蓝图形这类误判。
 */

export interface FrameStats {
  /** 亮度均值（Rec.709 系数，0..1），用来分辨几乎全黑 / 全白 */
  mean: number;
  /** R、G、B 三个通道里最大的方差（0..1）：低于阈值说明整幅画面几乎只有一种颜色 */
  variance: number;
}

export type PrecheckResult =
  | { ok: true; stats: FrameStats }
  | { ok: false; kind: "black" | "white" | "flat"; stats: FrameStats; message: string };

/** RGBA 像素（ImageData.data 的排列）的亮度均值和最大通道方差 */
export function frameStats(pixels: ArrayLike<number>): FrameStats {
  const count = Math.floor(pixels.length / 4);
  if (!count) return { mean: 0, variance: 0 };
  let luma = 0;
  const sum = [0, 0, 0];
  const sumSq = [0, 0, 0];
  for (let i = 0; i < count * 4; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = pixels[i + c] / 255;
      sum[c] += v;
      sumSq[c] += v * v;
    }
    luma += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
  }
  const variance = Math.max(...[0, 1, 2].map((c) => sumSq[c] / count - (sum[c] / count) ** 2));
  return { mean: luma / count, variance: Math.max(0, variance) };
}

/** 「亮度均值 0.085，颜色方差 0.00657」：误判时对照它调整阈值 */
export const describeStats = (stats: FrameStats) => `亮度均值 ${stats.mean.toFixed(3)}，颜色方差 ${stats.variance.toFixed(5)}`;

/** 方差低于阈值就算「单色」；再按亮度均值分成几乎全黑 / 几乎全白 / 几乎只有一种颜色 */
export function precheckFrame(stats: FrameStats, varianceThreshold: number): PrecheckResult {
  if (stats.variance >= varianceThreshold) return { ok: true, stats };
  const numbers = describeStats(stats);
  if (stats.mean < 0.1) return { ok: false, kind: "black", stats, message: `画面几乎全黑（${numbers}）` };
  if (stats.mean > 0.9) return { ok: false, kind: "white", stats, message: `画面几乎全白（${numbers}）` };
  return { ok: false, kind: "flat", stats, message: `画面几乎只有一种颜色（${numbers}）` };
}

/** 判为单色的时间点（按截的先后）和第一个时间点的结论 */
export interface FlatFrames {
  times: number[];
  message: string;
}

/** 「第 1.30、0.37 秒」 */
export const atSeconds = (times: readonly number[]) => `第 ${times.map((t) => t.toFixed(2)).join("、")} 秒`;

export type CheckedFrame<T> =
  /** shot 是第一张通过预检的；flat 是它之前判为单色的时间点 */
  | { passed: true; shot: T; stats: FrameStats; flat: FlatFrames | null }
  /** 所有时间点都单色：shot 是第一个时间点那张 */
  | { passed: false; shot: T; stats: FrameStats; flat: FlatFrames };

/**
 * 依次按各个时间点截帧做预检，截到第一张通过的就停。只多画几帧，不花额度。
 *
 * 第一个是设置里的截帧时间点，通过了就只截这一帧。只看它会误判：周期效果可能正好回到起点（每秒一轮的圆环在第 1 秒
 * 只剩中心一个点，实测），一次性的效果可能已经结束。所以它判为单色时再看备用时间点，都是单色才算不通过。
 * 画的是 3D 模型时不做这项检查，截了就算通过：模型周围总有一圈背景，全黑的模型也判不出来。
 * 没有能画的着色器时返回 null。
 */
export function firstVisibleFrame<T extends { pixels: ArrayLike<number>; view?: unknown }>(
  times: readonly number[],
  capture: (time: number) => T | null,
  varianceThreshold: number,
): CheckedFrame<T> | null {
  let first: { shot: T; stats: FrameStats; flat: FlatFrames } | null = null;
  for (const time of times) {
    const shot = capture(time);
    if (!shot) break;
    const stats = frameStats(shot.pixels);
    if (shot.view) return { passed: true, shot, stats, flat: null };
    const result = precheckFrame(stats, varianceThreshold);
    if (result.ok) return { passed: true, shot, stats: result.stats, flat: first && first.flat };
    if (first) first.flat.times.push(time);
    else first = { shot, stats: result.stats, flat: { times: [time], message: result.message } };
  }
  return first && { passed: false, ...first };
}

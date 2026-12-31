/**
 * 判定和示意图：在一张不显示的画布上用 Renderer 把代码按固定时间画成 8 位像素，再按 metric.ts 比。
 * 用的是和预览同一套拼接头部、uniform 和纹理，所以和屏幕上看到的一致。
 */
import { CHECKER_CELL, CHECKER_COLORS, type AlphaMode, type ShaderDiagnostic } from "../glsl";
import type { Shape } from "../model/mesh";
import { DEFAULT_VIEW, lightFrom, type ModelView } from "../model/orbit";
import { CHANNEL_COUNT, Renderer } from "../renderer";
import type { LoadedTexture } from "./loader";
import { compareFrames, prepare, type Comparison, type Tolerance } from "./metric";

/** 把这一节的图放进四个纹理槽；没写的槽清成 1×1 黑色，采样方式回到默认 */
export function bindTextures(renderer: Renderer, textures: readonly LoadedTexture[]): void {
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const texture = textures.find((t) => t.channel === i);
    if (texture) {
      renderer.setChannelImage(i, texture.image, { wrap: texture.wrap, filter: texture.filter });
    } else {
      renderer.setChannelParams(i, { wrap: "repeat", filter: "linear" });
      renderer.clearChannel(i);
    }
  }
}

/** 判定的四个时间点（秒）：避开整秒和半秒，周期效果常在这些时刻回到起点 */
export const JUDGE_TIMES = [0.37, 1.23, 2.71, 4.19];

/**
 * 画模型的节，四个时间点各从一边看：只看一面的话，图案没附着在表面、背面写错都查不出来。
 * 光都在相机的右上前方，跟着相机走。和学员在预览里转到哪没关系。
 */
const JUDGE_ANGLES = [
  { yaw: 30, pitch: 20 },
  { yaw: 125, pitch: -15 },
  { yaw: -150, pitch: 45 },
  { yaw: -60, pitch: -40 },
];
export const judgeViews = (shape: Shape): ModelView[] => JUDGE_ANGLES.map((angles) => ({ ...DEFAULT_VIEW, ...angles, shape, light: lightFrom(angles) }));

/** 画不出来：代码编译不过（errors），或者显卡上下文丢了（lost：不是代码的问题，这次不判，恢复后再画） */
export type RenderFailure = { ok: false; lost: false; errors: ShaderDiagnostic[] } | { ok: false; lost: true };
export type RenderOutcome = { ok: true; frames: Uint8Array[] } | RenderFailure;
export const CONTEXT_LOST: RenderFailure = { ok: false, lost: true };

export class OffscreenShader {
  private readonly renderer: Renderer;
  /** 这一节保不保留透明度（meta.json 的 alpha） */
  private keepAlpha = false;
  /** 这一节画在哪个模型上（meta.json 的 model）；画平面的节是 null */
  private shape: Shape | null = null;

  /** onContextChange：离屏画布的显卡上下文丢了（true）或恢复了（false），见 Renderer.onContextChange */
  constructor(onContextChange?: (lost: boolean) => void) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    this.renderer = new Renderer(canvas, undefined, false);
    this.renderer.onContextChange = onContextChange ?? null;
  }

  /** 显卡上下文丢了：判定和示意图都画不出来 */
  isContextLost(): boolean {
    return this.renderer.isContextLost();
  }

  /** 换成这一节的图：判定和示意图都用它 */
  setTextures(textures: readonly LoadedTexture[]): void {
    bindTextures(this.renderer, textures);
  }

  /** 这一节保不保留透明度：保留时判定读原样的 alpha，示意图铺在棋盘格上 */
  setAlpha(keep: boolean): void {
    this.keepAlpha = keep;
  }

  /** 这一节画在哪个模型上；null 是画平面，这时不认 mainSurface */
  setModel(shape: Shape | null): void {
    this.shape = shape;
    this.renderer.models = shape !== null;
  }

  /** 课程模式拆掉时调用：把离屏画布的上下文还回去，之后不能再用 */
  dispose(): void {
    this.renderer.dispose();
  }

  /**
   * 按 times 里的每个时间点各画一帧；编译不过时返回报错（编译失败不会换掉上一份代码，所以一定要看报错）。
   * 显卡上下文丢了时返回 lost，不给半截的帧，也不给编译报错。画模型的节，第几个时间点就用 judgeViews 的第几个视角
   */
  render(source: string, width: number, height: number, times: readonly number[]): RenderOutcome {
    return this.draw(source, width, height, times, this.keepAlpha ? "keep" : "opaque", this.shape ? judgeViews(this.shape) : []);
  }

  private draw(source: string, width: number, height: number, times: readonly number[], alpha: AlphaMode, views: ModelView[]): RenderOutcome {
    if (this.renderer.isContextLost()) return CONTEXT_LOST;
    this.renderer.setAlphaMode(alpha);
    const errors = this.renderer.compile(source).filter((d) => d.severity === "error");
    // 丢了的时候 compile 什么也不做、返回空数组；编到一半丢了的报错也不作数
    if (this.renderer.isContextLost()) return CONTEXT_LOST;
    if (errors.length) return { ok: false, lost: false, errors };
    const frames: Uint8Array[] = [];
    for (const [i, time] of times.entries()) {
      // 刚编译成功，画不出来只会是画的时候显卡上下文丢了（isContextLost 可能还没变过来）
      const pixels = this.renderer.renderToPixels(width, height, time, undefined, views[i]);
      if (!pixels) return CONTEXT_LOST;
      frames.push(pixels);
    }
    return { ok: true, frames };
  }

  /** 讲解里的示意图：画一帧，转成 PNG 的 data URL。写 mainSurface 的画这一节的模型，默认视角 */
  figure(source: string, width: number, height: number, time: number): { ok: true; url: string } | RenderFailure {
    const outcome = this.draw(source, width, height, [time], this.keepAlpha ? "checker" : "opaque", this.shape ? [{ ...DEFAULT_VIEW, shape: this.shape }] : []);
    if (!outcome.ok) return outcome;
    return { ok: true, url: pixelsToCanvas(outcome.frames[0], width, height).toDataURL("image/png") };
  }
}

/**
 * 读回的像素第一行是画面最下面一行；2D 画布从上往下，翻过来画。
 * checker 时按 alpha 铺到棋盘格上（和预览的入口 glsl.ts 里的 checker 一样），透明的地方看得出来。
 */
export function pixelsToCanvas(pixels: ArrayLike<number>, width: number, height: number, checker = false): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const row = height - 1 - y;
    const src = row * width * 4;
    for (let x = 0; x < width; x++) {
      const s = src + x * 4;
      const o = (y * width + x) * 4;
      if (!checker) {
        for (let c = 0; c < 4; c++) image.data[o + c] = pixels[s + c];
        continue;
      }
      const board = CHECKER_COLORS[(Math.floor(x / CHECKER_CELL) + Math.floor(row / CHECKER_CELL)) % 2] * 255;
      const a = pixels[s + 3] / 255;
      for (let c = 0; c < 3; c++) image.data[o + c] = Math.round(board * (1 - a) + pixels[s + c] * a);
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export interface FrameVerdict {
  time: number;
  comparison: Comparison;
  student: Uint8Array;
  target: Uint8Array;
}

export interface Verdict {
  pass: boolean;
  width: number;
  height: number;
  frames: FrameVerdict[];
}

/** 四个时间点每帧都要过 */
export function judgeFrames(
  student: Uint8Array[],
  target: Uint8Array[],
  width: number,
  height: number,
  tolerance: Tolerance,
): Verdict {
  const frames = JUDGE_TIMES.map((time, i) => ({
    time,
    comparison: compareFrames(prepare(student[i], width, height, tolerance), prepare(target[i], width, height, tolerance), tolerance),
    student: student[i],
    target: target[i],
  }));
  return { pass: frames.every((f) => f.comparison.pass), width, height, frames };
}

/**
 * 差异热力图：差越大越红，差得超过单像素阈值的满红；没过的块框出来。
 * 尺寸是比较时的尺寸（挑战是缩小后的），显示时放大。
 */
export function heatmapCanvas(comparison: Comparison, tolerance: Tolerance): HTMLCanvasElement {
  const { width, height, diff, blocks } = comparison;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = diff[(height - 1 - y) * width + x];
      const k = d > tolerance.threshold ? 1 : Math.min(d / Math.max(tolerance.threshold, 1), 1) * 0.6;
      const o = (y * width + x) * 4;
      image.data[o] = Math.round(30 + 225 * k);
      image.data[o + 1] = Math.round(30 + 40 * (1 - k));
      image.data[o + 2] = Math.round(40 + 30 * (1 - k));
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.strokeStyle = "#ffd84a";
  ctx.lineWidth = Math.max(1, Math.round(width / 256));
  for (const b of blocks) {
    if (b.pass) continue;
    ctx.strokeRect(b.x + 0.5, height - b.y - b.height + 0.5, b.width - 1, b.height - 1);
  }
  return canvas;
}

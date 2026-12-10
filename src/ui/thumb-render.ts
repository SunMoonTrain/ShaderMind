import { Renderer } from "../renderer";
import { THUMB_SIZE, THUMB_TIME } from "../thumbs";

/** 后台渲染的边长：画大一点再缩到 THUMB_SIZE，细线和噪点不会糊成锯齿 */
const RENDER_SIZE = THUMB_SIZE * 4;

/**
 * RGBA 像素 → 缩略图（THUMB_SIZE 见方的 PNG，data URL）：取中心的正方形，缩小。
 * bottomUp：第一行是画面最下面一行（renderToPixels 读回来的就是这样）。画不了时返回 null。
 */
export function pixelsToThumb(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, bottomUp: boolean): string | null {
  if (width < 1 || height < 1 || pixels.length < width * height * 4) return null;
  const full = document.createElement("canvas");
  full.width = width;
  full.height = height;
  const ctx = full.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  if (bottomUp) {
    const row = width * 4;
    for (let y = 0; y < height; y++) image.data.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  } else {
    image.data.set(pixels.subarray(0, width * height * 4));
  }
  ctx.putImageData(image, 0, 0);

  const side = Math.min(width, height);
  const out = document.createElement("canvas");
  out.width = out.height = THUMB_SIZE;
  const octx = out.getContext("2d");
  if (!octx) return null;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(full, (width - side) / 2, (height - side) / 2, side, side, 0, 0, THUMB_SIZE, THUMB_SIZE);
  return out.toDataURL("image/png");
}

/** 保存时截预览用：截多宽，画面较短的那条边才够 RENDER_SIZE（画布比它小就按画布的大小） */
export const captureWidth = (canvas: HTMLCanvasElement) => Math.round(RENDER_SIZE * Math.max(1, canvas.width / Math.max(canvas.height, 1)));

/**
 * 后台渲染缩略图用的渲染器：自己一张不显示的画布、自己的 WebGL 上下文，不碰预览。
 * 编译走 compileAsync（驱动支持时在后台编，界面不卡），按 iTime = THUMB_TIME 画一帧。
 * 纹理槽跟着界面上的四个槽（ChannelPanel.mirror）。
 */
export class ThumbRenderer {
  /** 建不了 WebGL 上下文（比如显卡重置以后）时为 null：没有后台渲染，文件图标都是彩色方块 */
  readonly renderer: Renderer | null;

  constructor() {
    let renderer: Renderer | null = null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = RENDER_SIZE;
      renderer = new Renderer(canvas);
    } catch (err) {
      console.warn("建缩略图用的渲染器失败，文件图标只显示彩色方块", err);
    }
    this.renderer = renderer;
  }

  /** 图（data URL）；"failed"：编译不过；null：现在画不了（没有渲染器、显卡上下文丢了），过后再试 */
  async render(source: string): Promise<string | "failed" | null> {
    const renderer = this.renderer;
    if (!renderer || renderer.isContextLost()) return null;
    const diagnostics = await renderer.compileAsync(source);
    if (diagnostics === null) return null;
    if (diagnostics.some((d) => d.severity === "error")) return "failed";
    const pixels = renderer.renderToPixels(RENDER_SIZE, RENDER_SIZE, THUMB_TIME);
    return pixels ? pixelsToThumb(pixels, RENDER_SIZE, RENDER_SIZE, true) : null;
  }
}

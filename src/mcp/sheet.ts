/** 把拍下的帧拼成一张图：一列一个时间点，一行一组参数。先算好每帧多大再去画，不画完再缩 */
import { pixelsToCanvas } from "../course/judge";

/** 拼好的图长边最多多少像素 */
export const MAX_SIDE = 2000;
const GAP = 4;
const LABEL_HEIGHT = 26;
const FONT = '"Microsoft YaHei UI", "PingFang SC", sans-serif';

export interface SheetShape {
  cols: number;
  rows: number;
  /** 每行上面有没有一条写 label 的 */
  labels: boolean;
}

const sheetWidth = (shape: SheetShape, width: number) => shape.cols * width + (shape.cols - 1) * GAP;
const labelHeight = (shape: SheetShape) => (shape.labels ? LABEL_HEIGHT : 0);
const sheetHeight = (shape: SheetShape, height: number) => shape.rows * (height + labelHeight(shape)) + (shape.rows - 1) * GAP;

/** 每帧画多大：想要 width 宽，拼起来超过 MAX_SIDE 就按比例变小 */
export function frameSize(shape: SheetShape, width: number, aspect: number): { width: number; height: number } {
  const maxWidth = Math.floor((MAX_SIDE - (shape.cols - 1) * GAP) / shape.cols);
  const maxHeight = Math.floor((MAX_SIDE - (shape.rows - 1) * GAP) / shape.rows) - labelHeight(shape);
  const w = Math.max(1, Math.floor(Math.min(width, maxWidth, maxHeight * aspect)));
  return { width: w, height: Math.max(1, Math.min(maxHeight, Math.round(w / aspect))) };
}

/** frames[行][列] 是 renderToPixels 读回来的像素 */
export function drawSheet(
  frames: Uint8Array[][],
  size: { width: number; height: number },
  labels: string[] | null,
  times: readonly number[],
): HTMLCanvasElement {
  const shape: SheetShape = { cols: times.length, rows: frames.length, labels: labels !== null };
  const canvas = document.createElement("canvas");
  canvas.width = sheetWidth(shape, size.width);
  canvas.height = sheetHeight(shape, size.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#1b1b1b";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "middle";
  frames.forEach((row, r) => {
    let y = r * (size.height + labelHeight(shape) + GAP);
    if (labels) {
      ctx.font = `600 15px ${FONT}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(labels[r], 6, y + LABEL_HEIGHT / 2, canvas.width - 12);
      y += LABEL_HEIGHT;
    }
    row.forEach((pixels, c) => {
      const x = c * (size.width + GAP);
      ctx.drawImage(pixelsToCanvas(pixels, size.width, size.height), x, y);
      const text = `${times[c]}s`;
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = "rgba(0, 0, 0, .6)";
      ctx.fillRect(x, y, ctx.measureText(text).width + 8, 18);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x + 4, y + 10);
    });
  });
  return canvas;
}

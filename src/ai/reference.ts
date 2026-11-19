/**
 * 用户附给 AI 助手的参考图：想要的效果长什么样（截图、概念图、别的游戏里的特效）。
 *
 * 和「附上当前画面」不同：那张是编辑器现在画出来的，参考图是目标。
 * 发出去之前在本地缩小、统一转成 JPEG：模型那边长边超过 1568 像素也会缩，原图发过去只是多花上传时间；
 * 透明的地方垫成黑色（预览的背景也是黑的）。
 */

/** 一次请求最多附几张参考图 */
export const MAX_REFERENCES = 4;

/** 缩小后的长边上限（像素） */
export const REFERENCE_MAX_EDGE = 1024;

const REFERENCE_QUALITY = 0.88;

export interface ReferenceImage {
  /** JPEG 的 base64（不带 data: 前缀） */
  data: string;
  width: number;
  height: number;
  /** 来源文件名；粘贴进来的没有 */
  name?: string;
}

/** 按长边上限等比缩小；本来就不大的不放大 */
export function fitSize(width: number, height: number, maxEdge = REFERENCE_MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const referenceDataUrl = (ref: ReferenceImage) => `data:image/jpeg;base64,${ref.data}`;

/** 读一张图（data URL、blob URL 或 Blob），缩小后转成 JPEG。解不出来时 reject */
export async function prepareReference(source: string | Blob, name?: string): Promise<ReferenceImage> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { width, height } = fitSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("建不了 2D 画布");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", REFERENCE_QUALITY);
    return { data: dataUrl.slice(dataUrl.indexOf(",") + 1), width, height, name };
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

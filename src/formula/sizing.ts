import type { Size } from "./layout";

/** 盒子里的图面积固定，宽高跟着大预览的比例走（图内的坐标单位） */
const PICTURE_AREA = 14000;
const PICTURE_MIN = 60;
const PICTURE_MAX = 200;
/** 小图长边最多画多少像素 */
const CELL_MAX = 400;
/** 尺寸变化不到这么多就接着用旧的，不重画 */
const CELL_TOLERANCE = 0.15;
/** 盒子的名字在屏幕上至少这么大（像素） */
const TITLE_MIN = 10;
const TITLE_STEP = 1.05;

/** 大预览宽高比是 aspect 时，盒子里放图的地方多大。比例太极端时宽高夹住，图按比例放在中间，两边留底色 */
export function pictureSize(aspect: number): Size {
  const clamp = (value: number) => Math.min(PICTURE_MAX, Math.max(PICTURE_MIN, value));
  const width = Math.sqrt(PICTURE_AREA * (aspect > 0 && Number.isFinite(aspect) ? aspect : 1.6));
  return { width: clamp(width), height: clamp(PICTURE_AREA / width) };
}

/** 小图画多少像素：它在屏幕上实际多大就画多大。和现在用的差不多时返回现在的 */
export function cellSize(picture: Size, scale: number, pixelRatio: number, current: Size | null): Size {
  const zoom = Math.min(scale * pixelRatio, CELL_MAX / Math.max(picture.width, picture.height));
  const next = { width: Math.max(1, Math.round(picture.width * zoom)), height: Math.max(1, Math.round(picture.height * zoom)) };
  const close = (a: number, b: number) => Math.abs(a / b - 1) < CELL_TOLERANCE;
  return current && close(next.width, current.width) && close(next.height, current.height) ? current : next;
}

/** 盒子名字的字号（图内的坐标单位）：缩小时反过来放大，屏幕上不小于 TITLE_MIN。一档一档地变，缩放时不用每一下都改全部的字 */
export function titleFont(normal: number, scale: number): number {
  const steps = Math.ceil(Math.log(TITLE_MIN / scale / normal) / Math.log(TITLE_STEP) - 1e-9);
  return steps > 0 ? normal * TITLE_STEP ** steps : normal;
}

/** 从 head 尽量多留几个字，后面接省略号和 tail；留一个字都放不下是 null */
function shorten(head: string, tail: string, fits: (text: string) => boolean): string | null {
  const letters = [...head];
  for (let count = letters.length; count > 0; count--) {
    const text = `${letters.slice(0, count).join("")}…${tail}`;
    if (fits(text)) return text;
  }
  return null;
}

/**
 * 名字和类型放进 room 里：放不下先去掉类型，还放不下就截断加省略号。带行号的（循环 · 第 71 行）截中间，留着行号：
 * 几个循环靠它分开。
 * measure 量的是字号为 1 时的宽度；类型的字号是名字的 typeRatio 倍，和名字隔开 gap（也按名字的字号算）
 */
export function fitTitle(
  name: string,
  type: string | null,
  room: number,
  font: number,
  { typeRatio, gap, measure }: { typeRatio: number; gap: number; measure: (text: string) => number },
): { name: string; type: boolean } {
  const fits = (width: number) => width * font <= room;
  if (type && fits(measure(name) + gap + measure(type) * typeRatio)) return { name, type: true };
  if (fits(measure(name))) return { name, type: false };
  const line = name.match(/ · 第 (\d+ 行)$/);
  if (line) {
    const short = shorten(name.slice(0, line.index), line[1], (text) => fits(measure(text)));
    if (short) return { name: short, type: false };
  }
  const letters = [...name];
  return { name: shorten(letters.slice(0, -1).join(""), "", (text) => fits(measure(text))) ?? `${letters[0]}…`, type: false };
}

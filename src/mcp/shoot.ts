/** 「拍」：按给的时间和参数画几帧，拼成一张 JPEG */
import { usedChannels } from "../channel-usage";
import type { SlotInfo } from "../channels";
import { loadImageDataUrl } from "../config";
import { shaderMode } from "../glsl";
import { DEFAULT_VIEW, describeView } from "../model/orbit";
import { shootArgs, type Args, type ImageRef, type Row } from "./args";
import type { Camera } from "./camera";
import { McpError } from "./error";
import { describeDiagnostic, describeSlot } from "./look";
import { applyParams } from "./params";
import { drawSheet, frameSize } from "./sheet";

/** 编成 base64 以后最多多少个字符 */
const MAX_BASE64 = 1024 * 1024;
const QUALITIES = [0.92, 0.8, 0.7];
/** 还是太大时，每帧缩到这么多倍重新画；小于 MIN_WIDTH 就不拍了 */
const SHRINK = 0.75;
const MIN_WIDTH = 128;

export interface ShootDeps {
  camera: Camera;
  /** 界面上的四个槽现在是什么 */
  slots(): SlotInfo[];
  /** 预览画布上一次的像素宽高 */
  preview(): { width: number; height: number };
  /** 着色器的代码（换行已经统一成 \n）和叫什么 */
  source(args: Args): Promise<{ source: string; title: string }>;
  /** 到点了、开关关了就抛错 */
  check(): void;
}

/** 把主线程让出去一下，界面能更新。不用 setTimeout：窗口藏起来时会被放慢 */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

async function loadSlot(ref: ImageRef): Promise<SlotInfo> {
  if (!ref) return { path: null, image: null, width: 1, height: 1, wrap: "clamp", filter: "linear" };
  const image = new Image();
  try {
    const url = await loadImageDataUrl(ref.path);
    // 不用 decode()：窗口藏起来时它可能一直不回
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("不是能打开的图片"));
      image.src = url;
    });
  } catch (err) {
    throw new McpError(`图片读不了，没有拍：${ref.path}：${err instanceof Error ? err.message : String(err)}`);
  }
  return { ...ref, image, width: image.naturalWidth, height: image.naturalHeight };
}

/** 没写 label 的行标什么：改了哪些参数，什么都没改就写第几行。model：画的是 3D 模型，鼠标不起作用，不标 */
export function rowLabel(row: Row, index: number, model: boolean): string {
  if (row.label) return row.label;
  const changes = Object.entries(row.params).map(([name, value]) => `${name} = ${value}`);
  if (row.mouse && !model) changes.push(`鼠标 ${row.mouse.join(", ")}`);
  return changes.join("，") || `第 ${index + 1} 行`;
}

/** 代码用到、但是空着或者读不出来的槽，一个写一行；没有就是空数组 */
export function missingSlots(source: string, slots: readonly SlotInfo[]): string[] {
  return usedChannels(source)
    .filter((i) => !slots[i].image)
    .map((i) => `- iChannel${i}：${describeSlot(slots[i])}`);
}

/** 画的是 3D 模型时告诉 Claude 的：用的哪个模型和视角；给了鼠标就说明不适用 */
export function modelNotes(model: boolean, rows: readonly Row[]): string[] {
  if (!model) return [];
  const mouse = rows.some((row) => row.mouse) ? ["鼠标不适用：mainSurface 的 iMouse 恒为 0，给的 mouse 没有用上"] : [];
  return [`画的是 3D 模型：${describeView(DEFAULT_VIEW)}，光是默认的。固定用这个，和用户预览里选的模型、转的视角无关`, ...mouse];
}

const base64Of = (canvas: HTMLCanvasElement, quality: number) => canvas.toDataURL("image/jpeg", quality).replace(/^data:[^,]*,/, "");

export async function shoot(args: Args, deps: ShootDeps): Promise<{ text: string; image: string }> {
  const { camera } = deps;
  const { times, rows, width, images, ...rest } = shootArgs(args);
  const { source, title } = await deps.source(args);
  const sources = rows.map((row) => applyParams(source, row.params));
  const preview = deps.preview();
  const aspect = rest.aspect ?? preview.width / preview.height;
  const slots = await Promise.all(deps.slots().map((slot, i) => (images.has(i) ? loadSlot(images.get(i)!) : slot)));

  const { model } = shaderMode(source);
  const labels = rows.length > 1 || rows[0].label ? rows.map((row, i) => rowLabel(row, i, model)) : null;
  const shape = { cols: times.length, rows: rows.length, labels: labels !== null };
  const compileTimes: (number | null)[] = [];

  deps.check();
  camera.setSlots(slots);
  const draw = async (size: { width: number; height: number }) => {
    const frames: Uint8Array[][] = [];
    for (const [r, row] of rows.entries()) {
      deps.check();
      const { ms, errors } = await camera.compile(sources[r]);
      if (errors.length) {
        const which = labels ? `第 ${r + 1} 组参数「${labels[r]}」` : "代码";
        throw new McpError(`${which}编译不过，整次没有拍。\n${errors.map((d) => `- ${describeDiagnostic(d)}`).join("\n")}`);
      }
      // 图太大重画时不再记：第一次才是真花的时间
      if (compileTimes.length === r) compileTimes.push(ms);
      frames.push([]);
      for (const time of times) {
        deps.check();
        frames[r].push(camera.frame(size.width, size.height, time, row.mouse));
        await breathe();
      }
    }
    return drawSheet(frames, size, labels, times);
  };

  const wanted = frameSize(shape, width, aspect);
  let size = wanted;
  let image = "";
  let quality = 0;
  let sheet: HTMLCanvasElement;
  for (;;) {
    sheet = await draw(size);
    for (quality of QUALITIES) {
      image = base64Of(sheet, quality);
      if (image.length <= MAX_BASE64) break;
    }
    if (image.length <= MAX_BASE64) break;
    const smaller = frameSize(shape, size.width * SHRINK, aspect);
    if (smaller.width < MIN_WIDTH) {
      throw new McpError(`图太大，每帧缩到 ${size.width} 像素宽还超过 1 MB，没有交回来。少拍几帧再试`);
    }
    size = smaller;
  }

  const missing = [...new Set(sources.flatMap((s) => missingSlots(s, slots)))];
  const text = [
    `「${title}」，${rows.length} 行 × ${times.length} 列，每帧实际画了 ${size.width}×${size.height}${
      size.width === width ? "" : `（要的是 ${width} 宽，${size === wanted ? "拼起来太长" : "图超过 1 MB"}，所以画小了）`
    }，整张图 ${sheet.width}×${sheet.height}，JPEG 质量 ${quality}`,
    `时间（秒）：${times.join("、")}`,
    ...modelNotes(model, rows),
    `编译：\n${rows
      .map((row, r) => {
        const ms = compileTimes[r];
        return `- ${rowLabel(row, r, model)}：${ms === null ? "和刚编过的是同一份代码，没有再编" : `${Math.round(ms)} 毫秒`}`;
      })
      .join("\n")}`,
    `纹理槽：\n${slots.map((slot, i) => `- iChannel${i}：${describeSlot(slot)}${images.has(i) ? "（这次换的）" : ""}`).join("\n")}`,
    ...(missing.length ? [`代码用到、但是没有图的槽（画的是黑色）：\n${missing.join("\n")}`] : []),
  ].join("\n\n");
  return { text, image };
}

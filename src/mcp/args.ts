/** Claude 给的参数的检查。mcp/server.mjs 里的 schema 是给 Claude 看的，说了算的是这里 */
import { ChannelPanel, IMAGE_EXTENSIONS } from "../channels";
import { SHADER_EXTENSIONS, isShaderFile } from "../explorer";
import type { ChannelParams } from "../renderer";
import { McpError } from "./error";

export type Args = Readonly<Record<string, unknown>>;

/** 着色器从哪来 */
export type SourceRef = { kind: "tab"; id: number | undefined } | { kind: "code"; code: string } | { kind: "file"; path: string };

export interface Row {
  label: string | null;
  params: Record<string, string>;
  mouse: [number, number] | undefined;
}

/** 一个纹理槽换成什么；null 是空槽 */
export type ImageRef = ({ path: string } & ChannelParams) | null;

export interface ShootArgs {
  from: SourceRef;
  times: number[];
  rows: Row[];
  width: number;
  /** 不给就用预览画布的比例 */
  aspect: number | null;
  /** 槽号 → 换成什么；没写的槽用界面上现在的 */
  images: Map<number, ImageRef>;
}

export const MAX_FRAMES = 16;
export const WIDTH_RANGE = { min: 128, max: 1024, default: 320 };
/** 和界面上能填的画布比例一样 */
export const ASPECT_RANGE = { min: 0.05, max: 20 };
const DEFAULT_TIME = 1.3;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function numberIn(value: unknown, name: string, { min, max }: { min: number; max: number }): number {
  if (!isNumber(value) || value < min || value > max) throw new McpError(`${name} 要在 ${min} 到 ${max} 之间`);
  return value;
}

/** Windows 的盘符路径、网络路径，或者 macOS、Linux 的 / 开头 */
const isAbsolute = (path: string) => /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(path);

function shaderPath(value: unknown): string {
  if (typeof value !== "string" || !isAbsolute(value)) throw new McpError(`file 要写绝对路径，收到的是 ${JSON.stringify(value)}`);
  if (!isShaderFile(value.split(/[\\/]/).pop()!)) {
    throw new McpError(`${value} 不是着色器文件，扩展名要是 ${SHADER_EXTENSIONS.join("、")} 里的一个`);
  }
  return value;
}

/** tab、code、file 最多给一个 */
export function sourceRef(args: Args): SourceRef {
  const given = ["tab", "code", "file"].filter((key) => args[key] !== undefined);
  if (given.length > 1) throw new McpError(`${given.join("、")} 只能给一个`);
  if (args.code !== undefined) {
    if (typeof args.code !== "string" || !args.code.trim()) throw new McpError("code 是空的");
    return { kind: "code", code: args.code };
  }
  if (args.file !== undefined) return { kind: "file", path: shaderPath(args.file) };
  return { kind: "tab", id: args.tab as number | undefined };
}

function parseRow(value: unknown, index: number): Row {
  const where = `rows 的第 ${index + 1} 行`;
  if (!isObject(value)) throw new McpError(`${where}要写成 { label, params, mouse }`);
  const params: Record<string, string> = {};
  if (value.params !== undefined) {
    if (!isObject(value.params)) throw new McpError(`${where}的 params 要写成 { "名字": "值" }`);
    for (const [name, v] of Object.entries(value.params)) {
      if (!["string", "number", "boolean"].includes(typeof v)) throw new McpError(`${where}的 ${name} 要给一个值`);
      params[name] = String(v);
    }
  }
  let mouse: [number, number] | undefined;
  if (value.mouse !== undefined) {
    const at = value.mouse;
    if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => isNumber(n) && n >= 0 && n <= 1)) {
      throw new McpError(`${where}的 mouse 要写成 [x, y]，都在 0 到 1 之间，左下角是原点`);
    }
    mouse = [at[0], at[1]];
  }
  const label = typeof value.label === "string" && value.label.trim() ? value.label.trim() : null;
  return { label, params, mouse };
}

function parseImage(value: unknown, slot: string): ImageRef {
  if (value === null) return null;
  const image = typeof value === "string" ? { path: value } : value;
  if (!isObject(image) || typeof image.path !== "string") {
    throw new McpError(`images 的 ${slot} 要写图片的绝对路径、{ "path", "wrap", "filter" } 或 null`);
  }
  const { path, wrap = "clamp", filter = "linear" } = image;
  if (!isAbsolute(path)) throw new McpError(`images 的 ${slot} 要写绝对路径，收到的是 ${JSON.stringify(path)}`);
  if (!ChannelPanel.isImagePath(path)) throw new McpError(`${path} 不是图片，扩展名要是 ${IMAGE_EXTENSIONS.join("、")} 里的一个`);
  if (wrap !== "clamp" && wrap !== "repeat") throw new McpError(`images 的 ${slot} 的 wrap 只能是 clamp 或 repeat`);
  if (filter !== "linear" && filter !== "nearest") throw new McpError(`images 的 ${slot} 的 filter 只能是 linear 或 nearest`);
  return { path, wrap, filter };
}

export function shootArgs(args: Args): ShootArgs {
  const times = args.times ?? [DEFAULT_TIME];
  if (!Array.isArray(times) || times.length < 1 || times.length > 8 || !times.every((t) => isNumber(t) && t >= 0)) {
    throw new McpError("times 要给 1 到 8 个时间点（秒），不能是负数");
  }
  const rows = args.rows ?? [{}];
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 4) throw new McpError("rows 要给 1 到 4 行");
  if (rows.length * times.length > MAX_FRAMES) {
    throw new McpError(
      `没有拍：${rows.length} 行 × ${times.length} 列是 ${rows.length * times.length} 帧，一次最多 ${MAX_FRAMES} 帧。减几行或几个时间点，或者分两次拍`,
    );
  }
  const images = new Map<number, ImageRef>();
  if (args.images !== undefined) {
    if (!isObject(args.images)) throw new McpError('images 要写成 { "0": "图片的绝对路径" }');
    for (const [slot, value] of Object.entries(args.images)) {
      if (!/^[0-3]$/.test(slot)) throw new McpError(`纹理槽只有 0 到 3，没有 ${slot}`);
      images.set(Number(slot), parseImage(value, slot));
    }
  }
  return {
    from: sourceRef(args),
    times,
    rows: rows.map(parseRow),
    width: Math.round(numberIn(args.width ?? WIDTH_RANGE.default, "width", WIDTH_RANGE)),
    aspect: args.aspect === undefined ? null : numberIn(args.aspect, "aspect（宽 ÷ 高）", ASPECT_RANGE),
    images,
  };
}

/**
 * 模型模式的相机：绕着模型转，模型不动。纯函数，不碰界面和 WebGL。
 * 坐标系和 Unity 一样是左手系：x 向右，y 向上，z 背离观察者。模型正面朝 −z，从正面看时相机在 −z 方向。
 */
import { SHAPES, boundingRadius, shapeName, type Shape } from "./mesh";

export type Vec3 = [number, number, number];

export interface ModelView {
  shape: Shape;
  /** 相机从正面往左偏多少度 */
  yaw: number;
  /** 相机比模型高多少度，正的是俯视 */
  pitch: number;
  /** 相机离模型多远：起始距离的几倍 */
  zoom: number;
  /** 指向光源的单位向量，模型空间里的 */
  light: Vec3;
}

/** 视野（度），按画布短边算 */
const FIELD_OF_VIEW = 35;
/** 起始距离：外接球的投影占短边多少 */
const FILL = 0.8;
export const ZOOM_RANGE = { min: 0.4, max: 4 };
/** 俯仰最多到多少度：到 90 度时分不出哪边是上 */
const MAX_TILT = 89;
/** 鼠标拖一像素转多少度 */
const DEGREES_PER_PIXEL = 0.4;
/** 滚轮的 deltaY 每一像素，距离变多少（指数） */
const ZOOM_PER_PIXEL = 0.001;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (radians: number) => (radians * 180) / Math.PI;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};
/** right·x + up·y + back·z */
const combine = ({ right, up, back }: Axes, x: number, y: number, z: number): Vec3 =>
  [0, 1, 2].map((i) => right[i] * x + up[i] * y + back[i] * z) as Vec3;

/** 相机的三个方向；back 从模型指向相机 */
interface Axes {
  right: Vec3;
  up: Vec3;
  back: Vec3;
}

function axesOf({ yaw, pitch }: Pick<ModelView, "yaw" | "pitch">): Axes {
  const [y, p] = [radians(yaw), radians(pitch)];
  const back: Vec3 = [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
  const right: Vec3 = [Math.cos(y), 0, -Math.sin(y)];
  // 左手系：右 × back = 上
  return { right, up: cross(right, back), back };
}

const DEFAULT_ANGLES = { yaw: 30, pitch: 20 };

/** 从这个角度看时的右上前方：默认的光 */
export const lightFrom = (angles: { yaw: number; pitch: number }): Vec3 => normalize(combine(axesOf(angles), 0.6, 0.6, 0.55));

/** 缩略图、Claude 拍照固定用它；双击预览回到它（模型不变） */
export const DEFAULT_VIEW: Readonly<ModelView> = {
  shape: "sphere",
  ...DEFAULT_ANGLES,
  zoom: 1,
  light: lightFrom(DEFAULT_ANGLES),
};

/** 视角、缩放、光回到默认，模型不变 */
export const resetView = (view: ModelView): ModelView => ({ ...DEFAULT_VIEW, shape: view.shape });

/** 起始距离：外接球的投影占短边的 FILL */
export function startDistance(shape: Shape): number {
  return boundingRadius(shape) / Math.sin(Math.atan(FILL * Math.tan(radians(FIELD_OF_VIEW / 2))));
}

/** 相机的位置（模型空间），也就是 iCameraPos。和画布尺寸无关 */
export function cameraPosition(view: ModelView): Vec3 {
  const distance = startDistance(view.shape) * view.zoom;
  return axesOf(view).back.map((v) => v * distance) as Vec3;
}

/** 模型空间 → 裁剪空间的矩阵，按列存 */
export function viewProjection(view: ModelView, width: number, height: number): Float32Array {
  const { right, up, back } = axesOf(view);
  const distance = startDistance(view.shape) * view.zoom;
  const radius = boundingRadius(view.shape);
  const near = Math.max(distance - radius, radius * 0.1) * 0.9;
  const far = (distance + radius) * 1.1;
  const scale = Math.min(width, height) / Math.tan(radians(FIELD_OF_VIEW / 2));
  const [sx, sy] = [scale / width, scale / height];
  // 深度是到相机的距离：distance − back·p
  const a = (far + near) / (far - near);
  const b = (-2 * far * near) / (far - near);
  return new Float32Array([
    ...[0, 1, 2].flatMap((i) => [right[i] * sx, up[i] * sy, -back[i] * a, -back[i]]),
    ...[0, 0, distance * a + b, distance],
  ]);
}

/** 按住左键拖了 dx、dy 像素（向右、向下为正）：模型跟着手转 */
export function orbit(view: ModelView, dx: number, dy: number): ModelView {
  const yaw = view.yaw + dx * DEGREES_PER_PIXEL;
  return {
    ...view,
    // 收进 −180 到 180
    yaw: yaw - 360 * Math.round(yaw / 360),
    pitch: clamp(view.pitch + dy * DEGREES_PER_PIXEL, -MAX_TILT, MAX_TILT),
  };
}

/** 光从模型背后来（按现在的视角） */
export const lightBehind = (view: ModelView): boolean => dot(view.light, axesOf(view).back) < 0;

/**
 * 按住右键拖了 dx、dy 像素：光在画面上往那边移。光绕着屏幕的竖轴和横轴转，所以能一直转到背后去。
 * behind：开始拖的时候光在不在背后（lightBehind）。在背后时往右转在画面上是往左走，要反过来；拖到一半转过去了不反，不然会卡在边上来回跳
 */
export function turnLight(view: ModelView, dx: number, dy: number, behind: boolean): ModelView {
  const axes = axesOf(view);
  const [x, y, z] = [dot(view.light, axes.right), dot(view.light, axes.up), dot(view.light, axes.back)];
  const around = Math.atan2(x, z) + radians(dx * DEGREES_PER_PIXEL) * (behind ? -1 : 1);
  const height = radians(clamp(degrees(Math.asin(clamp(y, -1, 1))) - dy * DEGREES_PER_PIXEL, -MAX_TILT, MAX_TILT));
  return { ...view, light: normalize(combine(axes, Math.sin(around) * Math.cos(height), Math.sin(height), Math.cos(around) * Math.cos(height))) };
}

/** 滚轮转了 delta 像素：往下拉远，往上拉近 */
export function zoomBy(view: ModelView, delta: number): ModelView {
  return { ...view, zoom: clamp(view.zoom * Math.exp(delta * ZOOM_PER_PIXEL), ZOOM_RANGE.min, ZOOM_RANGE.max) };
}

/** 配置文件里存的可能来自旧版本或被改坏：不对的那一项用默认的 */
export function sanitizeView(value: unknown): ModelView {
  const { shape, yaw, pitch, zoom, light } = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const number = (v: unknown, fallback: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fallback);
  const lit = Array.isArray(light) && light.length === 3 && light.every((v) => Number.isFinite(v)) && Math.hypot(...light) > 0;
  return {
    shape: SHAPES.find((s) => s.id === shape)?.id ?? DEFAULT_VIEW.shape,
    yaw: number(yaw, DEFAULT_VIEW.yaw, -180, 180),
    pitch: number(pitch, DEFAULT_VIEW.pitch, -MAX_TILT, MAX_TILT),
    zoom: number(zoom, DEFAULT_VIEW.zoom, ZOOM_RANGE.min, ZOOM_RANGE.max),
    light: lit ? normalize(light as Vec3) : DEFAULT_VIEW.light,
  };
}

/** 写给 AI 看的：哪个模型、从哪边看 */
export function describeView(view: ModelView): string {
  const yaw = Math.round(view.yaw);
  const pitch = Math.round(view.pitch);
  const turned = yaw ? `从正面向${yaw > 0 ? "左" : "右"}偏 ${Math.abs(yaw)}°` : "正对正面";
  const tilted = pitch ? `${pitch > 0 ? "俯视" : "仰视"} ${Math.abs(pitch)}°` : "平视";
  return `${shapeName(view.shape)}，${turned}、${tilted}，距离是默认的 ${+view.zoom.toFixed(2)} 倍`;
}

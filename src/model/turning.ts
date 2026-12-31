import type { Renderer } from "../renderer";
import { lightBehind, orbit, resetView, turnLight, zoomBy, type ModelView } from "./orbit";

/**
 * 画面是 3D 模型时：左键转视角，右键转光，滚轮缩放，双击复位。画面是平面时什么也不做。
 * 看的是画面，不是编辑器里的代码：编译不过时两边可能不一样。setView：换成新的视角。
 */
export function turnWithPointer(canvas: HTMLCanvasElement, renderer: Renderer, setView: (view: ModelView) => void): void {
  let turning: { x: number; y: number; turn: (dx: number, dy: number) => ModelView } | null = null;

  canvas.addEventListener("pointerdown", (event) => {
    if (!renderer.showsModel || (event.button !== 0 && event.button !== 2)) return;
    canvas.setPointerCapture(event.pointerId);
    const behind = lightBehind(renderer.modelView);
    const turn =
      event.button === 0
        ? (dx: number, dy: number) => orbit(renderer.modelView, dx, dy)
        : (dx: number, dy: number) => turnLight(renderer.modelView, dx, dy, behind);
    turning = { x: event.clientX, y: event.clientY, turn };
  });
  canvas.addEventListener("contextmenu", (event) => {
    if (renderer.showsModel) event.preventDefault();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!turning) return;
    if (renderer.showsModel) setView(turning.turn(event.clientX - turning.x, event.clientY - turning.y));
    turning = { ...turning, x: event.clientX, y: event.clientY };
  });
  const end = () => (turning = null);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", () => {
    if (renderer.showsModel) setView(resetView(renderer.modelView));
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!renderer.showsModel || event.ctrlKey) return;
      event.preventDefault();
      // 有的鼠标按行报，不按像素
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
      setView(zoomBy(renderer.modelView, pixels));
    },
    { passive: false },
  );
}

/**
 * 拍照用的渲染器：自己的画布和 WebGL 上下文，不碰预览、缩略图和课程的。第一次用时才建，关掉开关时拆掉。
 * 「放」之前的那次编译也用它。一次只能做一件事（compileAsync 会让没编完的上一次作废），排队由 link.ts 管。
 */
import type { SlotInfo } from "../channels";
import type { ShaderDiagnostic } from "../glsl";
import { Renderer } from "../renderer";
import { GPU_LOST, McpError } from "./error";

export interface Compiled {
  /** 花了多少毫秒；和手上编好的是同一份代码、没有再编时是 null */
  ms: number | null;
  /** 空的就是编过了 */
  errors: ShaderDiagnostic[];
}

export class Camera {
  private renderer: Renderer | null = null;

  /** 能用的渲染器；建不了、显卡上下文丢了都抛错 */
  private ready(): Renderer {
    if (!this.renderer) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      try {
        this.renderer = new Renderer(canvas);
      } catch (err) {
        throw new McpError(`建不了拍照用的渲染器，不是代码的问题：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (this.renderer.isContextLost()) throw new McpError(GPU_LOST);
    return this.renderer;
  }

  async compile(source: string): Promise<Compiled> {
    const renderer = this.ready();
    if (renderer.compiled?.source === source) return { ms: null, errors: [] };
    const started = performance.now();
    // 窗口最小化以后浏览器会放慢 setTimeout，久了一分钟才走一次，后台编译等不到结果；这时没人在看，直接编
    const diagnostics = document.hidden ? renderer.compile(source) : await renderer.compileAsync(source);
    // 丢了的时候返回的是空数组或 null，不能当成编过了
    if (!diagnostics || renderer.isContextLost()) throw new McpError(GPU_LOST);
    return { ms: performance.now() - started, errors: diagnostics };
  }

  /** 四个槽照这次的要求全部重放一遍：上一次换的图不会留下来 */
  setSlots(slots: readonly SlotInfo[]): void {
    const renderer = this.ready();
    slots.forEach((slot, i) => {
      const params = { wrap: slot.wrap, filter: slot.filter };
      if (slot.image) {
        renderer.setChannelImage(i, slot.image, params);
      } else {
        renderer.setChannelParams(i, params);
        renderer.clearChannel(i);
      }
    });
  }

  /** 画一帧，返回像素（第一行是最下面一行）。画的是上一次编过的代码，所以先看 compile 的 errors */
  frame(width: number, height: number, time: number, mouse?: readonly [number, number]): Uint8Array {
    const pixels = this.ready().renderToPixels(width, height, time, mouse);
    if (!pixels) throw new McpError(GPU_LOST);
    return pixels;
  }

  dispose(): void {
    this.renderer?.dispose();
    this.renderer = null;
  }
}

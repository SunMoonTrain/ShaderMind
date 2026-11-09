import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAIL_MARK, FakeCanvas } from "../fake-gl";
import { OffscreenShader } from "./judge";

const GOOD = "void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }";
const BAD = `${GOOD}\n${FAIL_MARK}`;

// OffscreenShader 自己 document.createElement 一张画布：换成假画布，拿得到它的上下文
let canvases: FakeCanvas[] = [];
beforeEach(() => {
  canvases = [];
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = new FakeCanvas();
      canvases.push(canvas);
      return canvas;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("判定用的离屏画布丢了显卡上下文", () => {
  it("丢了不判：返回 lost，不给帧，也不报编译错；恢复后照常画、照常报错", () => {
    const changes: boolean[] = [];
    const shader = new OffscreenShader((lost) => changes.push(lost));
    const gl = canvases[0].gl;
    expect(shader.render(GOOD, 4, 4, [0.37, 1.23]).ok).toBe(true);

    gl.loseContext();
    expect(changes).toEqual([true]);
    expect(shader.isContextLost()).toBe(true);
    expect(shader.render(GOOD, 4, 4, [0.37])).toEqual({ ok: false, lost: true });
    expect(shader.render(BAD, 4, 4, [0.37])).toEqual({ ok: false, lost: true });
    expect(shader.figure(GOOD, 4, 4, 0.37)).toEqual({ ok: false, lost: true });

    gl.restoreContext();
    expect(changes).toEqual([true, false]);
    const outcome = shader.render(GOOD, 4, 4, [0.37, 1.23]);
    expect(outcome.ok && outcome.frames.every((frame) => frame.every((v) => v === gl.readback))).toBe(true);
    expect(shader.render(BAD, 4, 4, [0.37])).toMatchObject({ ok: false, lost: false });
    expect(gl.misuse).toEqual([]);
  });

  it("画的时候丢了、isContextLost 还没变过来：返回 lost，不把没画出来的缓冲当成画面", () => {
    const shader = new OffscreenShader();
    canvases[0].gl.dropReadback = true;
    expect(shader.render(GOOD, 4, 4, [0.37, 1.23])).toEqual({ ok: false, lost: true });
  });
});

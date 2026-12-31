import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAIL_MARK, FakeCanvas } from "../fake-gl";
import { cameraPosition } from "../model/orbit";
import { JUDGE_TIMES, OffscreenShader, judgeViews } from "./judge";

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

describe("画模型的节", () => {
  const MODEL = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(1.0); }";

  it("写了 model 才认 mainSurface，按那个模型画；换到别的节又不认了", () => {
    const shader = new OffscreenShader();
    const { gl } = canvases[0];
    shader.setModel("cube");
    expect(shader.render(MODEL, 4, 4, JUDGE_TIMES).ok).toBe(true);
    // 每帧先画背面、再画正面
    expect(gl.modelDraws).toHaveLength(8);
    shader.setModel(null);
    shader.render(MODEL, 4, 4, [0.37]);
    expect(gl.modelDraws).toHaveLength(8);
    expect(gl.misuse).toEqual([]);
  });

  it("四个时间点从四面看：左右前后、上下都看得到", () => {
    const eyes = judgeViews("sphere").map((view) => cameraPosition(view));
    expect(eyes).toHaveLength(JUDGE_TIMES.length);
    for (const axis of [0, 1, 2]) {
      expect(Math.min(...eyes.map((eye) => eye[axis]))).toBeLessThan(-0.4);
      expect(Math.max(...eyes.map((eye) => eye[axis]))).toBeGreaterThan(0.4);
    }
  });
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

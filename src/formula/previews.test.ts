import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewJob, PreviewSlot, Renderer } from "../renderer";
import { buildFormula } from "./graph";
import { OUTPUT_KEY, probeTargets, type ProbeTarget, type Skeleton } from "./model";
import { findPeek } from "./peek";
import { fitInside, Previews, withoutBroken, type PreviewFrame, type PreviewRequest } from "./previews";

const wrap = (body: string) => `void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n${body}\n}\n`;
const SOURCE = wrap("float a = fragCoord.x;\nfloat b = a * iTime;\nfragColor = vec4(a, b, 0.0, 1.0);");

function parse(source: string): { source: string; skeleton: Skeleton } {
  const outcome = buildFormula(source);
  if (!outcome.ok || !outcome.skeleton) throw new Error("解析失败");
  return { source, skeleton: outcome.skeleton };
}

/** 假的大预览：编译立刻有结果，画的图每个像素都是编号 */
class StubRenderer {
  compiled: { source: string; alpha: "opaque" } | null = { source: SOURCE, alpha: "opaque" };
  ready = false;
  hasPreview = () => this.ready;
  canPreview = true;
  size = { width: 800, height: 400 };
  lost = false;
  inputs = "1";
  /** 代码里有这个就编不过，报在第几行 */
  broken: { text: string; line: number } | null = null;
  readonly codes: string[] = [];
  readonly slots: PreviewSlot[] = [];
  readonly drawn: PreviewJob[][] = [];
  cleared = 0;
  isContextLost = () => this.lost;
  getTime = () => 1;
  previewInputs = () => this.inputs;
  readonly models: (boolean | undefined)[] = [];
  async compilePreview(slot: PreviewSlot, code: string, _index: string, _pass?: string, model?: boolean) {
    this.slots.push(slot);
    this.models.push(model);
    this.codes.push(code);
    if (this.broken && code.includes(this.broken.text)) return [{ severity: "error", line: this.broken.line, message: "坏了", raw: "" }];
    this.ready = true;
    return [];
  }
  clearPreview() {
    this.ready = false;
    this.cleared++;
  }
  readonly passes: number[] = [];
  /** 读回来的 a */
  alpha = 1;
  /** 给了就画成从 0 到它的渐变 */
  top: number | null = null;
  drawPreviews(_slot: PreviewSlot, jobs: PreviewJob[], pass = 0) {
    this.drawn.push(jobs);
    this.passes.push(pass);
    const cells = jobs.map((job) => new Float32Array(job.width * job.height * 4).fill(1).map((v, i) => (i % 4 === 3 ? this.alpha : this.top === null ? v : (this.top * i) / (job.width * job.height * 4))));
    return { read: () => cells, dispose: () => {} };
  }
}

let callbacks: FrameRequestCallback[] = [];
let now = 0;
/** 走 ms 毫秒，默认每 25 毫秒一帧：不到 50 fps，按像素量限速 */
async function run(ms: number, frame = 25): Promise<void> {
  for (const end = now + ms; now < end; ) {
    now += frame;
    const due = callbacks;
    callbacks = [];
    for (const callback of due) callback(now);
    await Promise.resolve();
    await Promise.resolve();
  }
}

function setup(requests: PreviewRequest[] = [{ key: "a#1", width: 40, height: 40 }], single?: ProbeTarget, pass?: () => number) {
  const renderer = new StubRenderer();
  const frames: PreviewFrame[] = [];
  const states: [boolean, string | null][] = [];
  const editor = { source: null as string | null };
  let parsed = "";
  const previews = new Previews(renderer as unknown as Renderer, {
    // 没有另外指定时，编辑器里就是刚解析过的那份
    getSource: () => editor.source ?? parsed,
    requests: () => requests,
    onFrame: (frame) => frames.push(frame),
    onState: (fresh, problem) => states.push([fresh, problem]),
    onClock: () => {},
    single,
    pass,
  });
  const setSource = previews.setSource.bind(previews);
  previews.setSource = (next) => {
    parsed = next?.source ?? parsed;
    setSource(next);
  };
  previews.setRunning(true);
  return { renderer, previews, frames, states, requests, editor };
}

beforeEach(() => {
  callbacks = [];
  now = 1000;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => callbacks.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => (callbacks = []));
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("ImageData", class {
    data: Uint8ClampedArray;
    constructor(readonly width: number, readonly height: number) {
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("什么时候编译", () => {
  it("大预览编得久、编完时代码又改了：不编，等停下来", async () => {
    const { renderer, previews, editor } = setup();
    renderer.compiled = { source: SOURCE, alpha: "opaque" };
    editor.source = SOURCE + " ";
    previews.setSource(parse(SOURCE));
    await run(1500);
    expect(renderer.codes).toHaveLength(0);
    editor.source = SOURCE;
    await run(40);
    expect(renderer.codes).toHaveLength(1);
  });

  it("停手半秒、大预览编好同一份代码以后才编", async () => {
    const { renderer, previews, states } = setup();
    renderer.compiled = null;
    previews.setSource(parse(SOURCE));
    await run(1000);
    expect(renderer.codes).toHaveLength(0);
    renderer.compiled = { source: SOURCE, alpha: "opaque" };
    await run(40);
    expect(renderer.codes).toHaveLength(1);
    expect(states.at(-1)).toEqual([true, null]);

    const next = SOURCE.replace("a * iTime", "a + iTime");
    renderer.compiled = { source: next, alpha: "opaque" };
    previews.setSource(parse(next));
    expect(states.at(-1)).toEqual([false, null]);
    await run(400);
    expect(renderer.codes).toHaveLength(1);
    await run(200);
    expect(renderer.codes).toHaveLength(2);
  });

  it("个别量编译不过：剔掉它再编，别的照样有图", async () => {
    const { renderer, previews, states } = setup();
    const index = probeTargets(parse(SOURCE).skeleton).findIndex((t) => t.name === "b");
    renderer.broken = { text: `_fvR(${index}, b)`, line: 3 };
    previews.setSource(parse(SOURCE));
    await run(700);
    expect(renderer.codes).toHaveLength(2);
    expect(renderer.codes[1]).toContain(", a);");
    expect(renderer.codes[1]).not.toContain(", b);");
    expect(states.at(-1)).toEqual([true, null]);
    expect(previews.canDraw("a#1")).toBe(true);
    expect(previews.canDraw("b#1")).toBe(false);
  });

  it("怎么都编不过：说明原因，不反复试", async () => {
    const { renderer, previews, states } = setup();
    renderer.broken = { text: "main", line: 1 };
    previews.setSource(parse(SOURCE));
    await run(3000);
    expect(states.at(-1)).toEqual([false, "节点预览编译失败：坏了"]);
    expect(previews.canDraw("a#1")).toBe(false);
    expect(renderer.codes.length).toBeLessThanOrEqual(5);
  });

  it("只画一个量：不等停手和大预览，马上编，只插这一个，用自己的位置", async () => {
    const { source, skeleton } = parse(SOURCE);
    const single = probeTargets(skeleton).find((target) => target.name === "b")!;
    const { renderer, previews, frames } = setup([{ key: single.key, width: 40, height: 40 }], single);
    renderer.compiled = null;
    previews.setSource({ source, skeleton });
    await run(100);
    expect(renderer.slots).toEqual(["peek"]);
    expect(renderer.codes[0]).toContain("_fvR(0, b);");
    expect(renderer.codes[0]).not.toContain(", a);");
    expect(frames[0].key).toBe(single.key);
  });

  it("显卡上下文丢了再恢复：重新编译", async () => {
    const { renderer, previews } = setup();
    previews.setSource(parse(SOURCE));
    await run(700);
    renderer.lost = true;
    await run(200);
    renderer.lost = false;
    renderer.ready = false;
    await run(100);
    expect(renderer.codes).toHaveLength(2);
  });
});

describe("画哪些、多久画一次", () => {
  it("帧数不高时一秒大约 10 次；输入不变以后，范围收完就不画了，再变再画", async () => {
    const { renderer, previews, frames } = setup();
    previews.setSource(parse(SOURCE));
    await run(3000);
    const settled = renderer.drawn.length;
    expect(settled).toBeGreaterThan(5);
    expect(settled).toBeLessThan(20);
    await run(1000);
    expect(renderer.drawn).toHaveLength(settled);
    renderer.inputs = "2";
    await run(200);
    expect(renderer.drawn.length).toBeGreaterThan(settled);
    expect(frames[0].image).toMatchObject({ width: 40, height: 20 });
  });

  it("界面说图还不是这个量的：输入没变也再画，画到了就停", async () => {
    const { renderer, previews, requests } = setup();
    previews.setSource(parse(SOURCE));
    await run(3000);
    const settled = renderer.drawn.length;
    requests[0].redraw = true;
    await run(150);
    expect(renderer.drawn.length).toBeGreaterThan(settled);
    requests[0].redraw = false;
    const again = renderer.drawn.length;
    await run(1000);
    expect(renderer.drawn).toHaveLength(again);
  });

  it("太多时轮流画：每一个都轮得到，正在探的（第一个）优先", async () => {
    const many = ["b#1", "a#1", OUTPUT_KEY, "fragCoord#in"].map((key) => ({ key, width: 400, height: 400 }));
    const { renderer, previews, frames } = setup(many);
    previews.setSource(parse(SOURCE));
    await run(600);
    for (let i = 0; i < 40; i++) {
      renderer.inputs = String(i);
      await run(40);
    }
    const count = (key: string) => frames.filter((frame) => frame.key === key).length;
    for (const { key } of many) expect(count(key), key).toBeGreaterThan(1);
    expect(count("b#1")).toBeGreaterThan(count("a#1"));
    expect(Math.max(...renderer.drawn.map((jobs) => jobs.length))).toBe(1);
  });

  it("放大看时一张图很大：大预览流畅也不多画，平均每帧不超过上限", async () => {
    const many = ["b#1", "a#1", OUTPUT_KEY, "fragCoord#in"].map((key) => ({ key, width: 320, height: 400 }));
    const { renderer, previews } = setup(many);
    renderer.size = { width: 400, height: 500 };
    previews.setSource(parse(SOURCE));
    await run(1200, 10);
    renderer.drawn.length = 0;
    for (let i = 0; i < 100; i++) {
      renderer.inputs = String(i);
      await run(10, 10);
    }
    const pixels = renderer.drawn.flat().reduce((sum, job) => sum + job.width * job.height, 0);
    expect(pixels / 100).toBeGreaterThan(30_000);
    expect(pixels / 100).toBeLessThan(110_000);
  });

  it("灰标签只要一个数，撒一小片点，不画图", async () => {
    const { renderer, previews, frames } = setup([{ key: "a#1", width: 1, height: 1, value: true }]);
    previews.setSource(parse(SOURCE));
    await run(700);
    expect(renderer.drawn[0]).toMatchObject([{ width: 16, height: 16 }]);
    expect(frames[0]).toMatchObject({ value: [1], image: null });
  });

  it("浮窗关着、解析失败时停下；拆掉时还掉显卡资源", async () => {
    const { renderer, previews } = setup();
    previews.setSource(parse(SOURCE));
    await run(700);
    const count = renderer.drawn.length;
    previews.setSource(null);
    renderer.inputs = "2";
    await run(500);
    expect(renderer.drawn).toHaveLength(count);
    previews.setRunning(false);
    expect(callbacks).toHaveLength(0);
    previews.dispose();
    expect(renderer.cleared).toBe(1);
  });

  it("换一个大预览：原来那边的资源还掉，在新的上面重新编译", async () => {
    const { renderer, previews } = setup();
    previews.setSource(parse(SOURCE));
    await run(700);
    const other = new StubRenderer();
    previews.setRenderer(other as unknown as Renderer);
    expect(renderer.cleared).toBe(1);
    previews.setSource(parse(SOURCE));
    await run(700);
    expect(other.codes).toHaveLength(1);
    expect(other.drawn.length).toBeGreaterThan(0);
  });
});

describe("模型模式", () => {
  const MODEL = "void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {\nfloat k = 32.0;\nfor (int i = 0; i < 8; i++) { k += pos.x; }\nfragColor = vec4(k);\n}\n";
  const start = (word: string, value = false) => {
    const out = findPeek(MODEL, "k", MODEL.indexOf(word));
    if (out.kind !== "value") throw new Error("找不到");
    const all = setup([{ key: out.target.key, width: 40, height: 40, value }], out.target);
    all.previews.setSource({ source: MODEL, skeleton: out.skeleton });
    return all;
  };

  it("写明是模型再编译；全是背景时没有像素，也没有值", async () => {
    const { renderer, frames } = start("k = 32", true);
    renderer.alpha = -1e6;
    await run(200);
    expect(renderer.models).toEqual([true]);
    expect(frames[0]).toMatchObject({ model: true, value: null, stats: { pixels: 0, reached: 0 } });
    renderer.alpha = 1;
    renderer.inputs = "2";
    await run(200);
    expect(frames.at(-1)!.value).toEqual([1]);
  });

  it("背景不算圈数", async () => {
    const { renderer, frames } = start("k += pos");
    renderer.alpha = -1e6;
    await run(200);
    expect(frames[0]).toMatchObject({ passes: 0, stats: { pixels: 0 } });
    renderer.alpha = 8;
    renderer.inputs = "2";
    await run(200);
    expect(frames.at(-1)).toMatchObject({ passes: 8 });
  });
});

describe("循环里的变量选看第几圈", () => {
  const LOOP = wrap("float a = 0.0;\nfor (int i = 0; i < 8; i++) { a += 1.0; }\nfragColor = vec4(a);");
  const at = LOOP.indexOf("a += 1.0");
  const start = (pass: () => number) => {
    const out = findPeek(LOOP, "a", at);
    if (out.kind !== "value") throw new Error("找不到");
    const all = setup([{ key: out.target.key, width: 40, height: 40 }], out.target, pass);
    all.previews.setSource({ source: LOOP, skeleton: out.skeleton });
    return all;
  };

  it("取出总圈数；没走到的是负数，还原成 0", async () => {
    const { renderer, frames } = start(() => 0);
    renderer.alpha = 8;
    await run(200);
    expect(frames[0]).toMatchObject({ passes: 8, stats: { reached: frames[0].stats.pixels } });
    renderer.alpha = -5;
    renderer.inputs = "2";
    await run(200);
    expect(frames.at(-1)).toMatchObject({ passes: 5, stats: { reached: 0 } });
  });

  it("换一圈不重新编译；输入不变也重画，一直画到范围收完", async () => {
    let pass = 0;
    const { renderer } = start(() => pass);
    await run(3000);
    const settled = renderer.drawn.length;
    await run(1000);
    expect(renderer.drawn).toHaveLength(settled);
    pass = 3;
    const changed = now;
    await run(1000);
    const middle = renderer.drawn.length;
    expect(renderer.passes.at(-1)).toBe(3);
    await run(300);
    expect(renderer.drawn.length).toBeGreaterThan(middle);
    await run(1000);
    const done = renderer.drawn.length;
    await run(1000);
    expect(renderer.drawn).toHaveLength(done);
    expect(now - changed).toBeGreaterThan(3000);
    expect(renderer.codes).toHaveLength(1);
  });

  it("换到数值小一千倍的一圈：输入不变也画到配色收完才停", async () => {
    let pass = 0;
    const { renderer, frames } = start(() => pass);
    renderer.top = 1000;
    await run(3000);
    pass = 1;
    renderer.top = 1;
    await run(8000);
    expect(frames.at(-1)!.paint.b).toBeLessThan(1.05);
    const done = renderer.drawn.length;
    await run(1000);
    expect(renderer.drawn).toHaveLength(done);
  });

  it("不在循环里的量没有圈数", async () => {
    const { previews, frames } = setup();
    previews.setSource(parse(SOURCE));
    await run(700);
    expect(frames[0].passes).toBeNull();
  });
});

it("fitInside：按宽高比完整放进去", () => {
  expect(fitInside(2, 144, 90)).toEqual([144, 72]);
  expect(fitInside(1, 144, 90)).toEqual([90, 90]);
  expect(fitInside(1000, 10, 10)).toEqual([10, 1]);
});

it("withoutBroken：行号对不上任何量时全剔掉，只留原画面", () => {
  const targets = probeTargets(parse(SOURCE).skeleton);
  expect(withoutBroken(SOURCE, targets, [3]).map((t) => t.name)).not.toContain("b");
  expect(withoutBroken(SOURCE, targets, [3]).map((t) => t.name)).toContain("a");
  expect(withoutBroken(SOURCE, targets, [null])).toEqual([]);
});

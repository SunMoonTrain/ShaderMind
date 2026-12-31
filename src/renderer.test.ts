import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAIL_MARK, FakeCanvas } from "./fake-gl";
import { DEFAULT_VIEW } from "./model/orbit";
import { Renderer } from "./renderer";

/** 一段能编译的 mainImage；名字写在注释里，看 draws 就知道画的是哪段 */
const shader = (name: string) => `// shader-${name}\nvoid mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }`;
const A = shader("a");
const B = shader("b");
const C = shader("c");
const BAD = `${shader("bad")}\n${FAIL_MARK}`;

const image = (width: number, height: number) => ({ naturalWidth: width, naturalHeight: height }) as unknown as HTMLImageElement;

function setup() {
  const canvas = new FakeCanvas();
  const renderer = new Renderer(canvas as unknown as HTMLCanvasElement);
  const changes: boolean[] = [];
  renderer.onContextChange = (lost) => changes.push(lost);
  return { canvas, gl: canvas.gl, renderer, changes };
}

// 渲染循环：rAF 的回调攒起来，nextFrame 推一帧
let pending: FrameRequestCallback[] = [];
const nextFrame = (now: number) => {
  const callbacks = pending;
  pending = [];
  for (const callback of callbacks) callback(now);
};

beforeEach(() => {
  pending = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => pending.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => (pending = []));
  vi.stubGlobal("window", { devicePixelRatio: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("显卡上下文丢了", () => {
  it("编译、探针、换图、画、读回都不碰 GL，也不抛错", async () => {
    const { gl, renderer, changes } = setup();
    expect(renderer.compile(A)).toEqual([]);
    renderer.start();
    nextFrame(16);
    expect(gl.draws).toHaveLength(1);

    gl.loseContext();
    expect(changes).toEqual([true]);
    expect(renderer.isContextLost()).toBe(true);
    // 编不了：不报编译错，返回空数组
    expect(renderer.compile(B)).toEqual([]);
    expect(renderer.compile(BAD)).toEqual([]);
    expect(await renderer.compileProbe(C)).toEqual([]);
    renderer.clearProbe();
    renderer.setChannelImage(0, image(4, 2), { wrap: "clamp" });
    renderer.setChannelParams(1, { filter: "nearest" });
    renderer.clearChannel(2);
    expect(renderer.renderToPixels(8, 8, 1)).toBeNull();
    nextFrame(32);
    nextFrame(48);
    expect(gl.draws).toHaveLength(1);
    expect(gl.misuse).toEqual([]);
  });

  it("丢了、丢失事件还没到的时候也不抛错", async () => {
    const { gl, renderer, changes } = setup();
    renderer.compile(A);
    gl.lost = true;
    expect(renderer.compile(B)).toEqual([]);
    expect(await renderer.compileProbe(C)).toEqual([]);
    renderer.setChannelImage(0, image(4, 2));
    expect(renderer.renderToPixels(8, 8, 1)).toBeNull();
    expect(changes).toEqual([]);
    expect(gl.misuse).toEqual([]);
  });

  it("恢复后重建顶点着色器、VAO、UNPACK_FLIP_Y 和四个纹理（原来的图和采样方式），照丢之前最后一次编译成功的代码接着画", () => {
    const { canvas, gl, renderer, changes } = setup();
    const picture = image(4, 2);
    renderer.setChannelImage(0, picture, { wrap: "clamp", filter: "nearest" });
    renderer.setChannelParams(3, { wrap: "clamp" });
    expect(renderer.compile(A)).toEqual([]);
    // 编不过的不换掉画面
    expect(renderer.compile(BAD)).not.toEqual([]);
    renderer.start();

    gl.loseContext();
    // 丢了的画布浏览器画成一片白：藏起来
    expect(canvas.style.visibility).toBe("hidden");
    // 丢的时候编的不算：恢复后宿主自己再编一遍
    renderer.compile(B);
    expect(gl.restoreContext()).toBe(true);
    expect(changes).toEqual([true, false]);
    expect(renderer.isContextLost()).toBe(false);
    expect(canvas.style.visibility).toBe("");

    expect(gl.flipY).toBe(true);
    expect(gl.vao?.generation).toBe(1);
    const textures = gl.liveTextures();
    expect(textures).toHaveLength(4);
    expect(textures[0]).toMatchObject({
      image: picture,
      width: 4,
      height: 2,
      flipY: true,
      params: {
        [gl.TEXTURE_WRAP_S]: gl.CLAMP_TO_EDGE,
        [gl.TEXTURE_WRAP_T]: gl.CLAMP_TO_EDGE,
        [gl.TEXTURE_MIN_FILTER]: gl.NEAREST,
        [gl.TEXTURE_MAG_FILTER]: gl.NEAREST,
      },
    });
    expect(textures[1]).toMatchObject({ image: null, width: 1, height: 1, params: { [gl.TEXTURE_WRAP_S]: gl.REPEAT, [gl.TEXTURE_MIN_FILTER]: gl.LINEAR } });
    expect(textures[3]).toMatchObject({ image: null, params: { [gl.TEXTURE_WRAP_S]: gl.CLAMP_TO_EDGE } });

    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
    // 宿主按现在的代码再编：照常换掉
    expect(renderer.compile(B)).toEqual([]);
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-b");
    expect(renderer.renderToPixels(4, 4, 1)?.every((v) => v === gl.readback)).toBe(true);
    expect(gl.misuse).toEqual([]);
  });

  it("丢的时候换的图，恢复后传的是新图", () => {
    const { gl, renderer } = setup();
    renderer.setChannelImage(1, image(4, 2));
    gl.loseContext();
    const next = image(8, 8);
    renderer.setChannelImage(1, next, { filter: "nearest" });
    renderer.clearChannel(0);
    gl.restoreContext();
    const textures = gl.liveTextures();
    expect(textures[1]).toMatchObject({ image: next, width: 8, height: 8, params: { [gl.TEXTURE_MIN_FILTER]: gl.NEAREST } });
    expect(textures[0]).toMatchObject({ image: null, width: 1, height: 1 });
    expect(gl.misuse).toEqual([]);
  });

  it("探针也照丢之前的重新编译；丢的时候换的、退出的，恢复后照新的来", async () => {
    const { gl, renderer } = setup();
    renderer.compile(A);
    await renderer.compileProbe(B);
    renderer.start();
    gl.loseContext();
    gl.restoreContext();
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-b");

    gl.loseContext();
    await renderer.compileProbe(C);
    gl.restoreContext();
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-c");

    gl.loseContext();
    renderer.clearProbe();
    gl.restoreContext();
    nextFrame(48);
    expect(gl.draws.at(-1)).toContain("shader-a");
    expect(gl.misuse).toEqual([]);
  });

  it("画的时候丢了、isContextLost 还没变过来（readPixels 什么也没写）：renderToPixels 返回 null", () => {
    const { gl, renderer } = setup();
    renderer.compile(A);
    expect(renderer.renderToPixels(4, 4, 1)?.every((v) => v === gl.readback)).toBe(true);
    gl.dropReadback = true;
    expect(renderer.renderToPixels(4, 4, 1)).toBeNull();
  });

  it("dispose 主动还回去的：不回调，也不让浏览器恢复", () => {
    const { gl, renderer, changes } = setup();
    renderer.compile(A);
    renderer.dispose();
    expect(gl.lost).toBe(true);
    expect(changes).toEqual([]);
    expect(gl.restoreContext()).toBe(false);
    expect(gl.misuse).toEqual([]);
  });

  it("丢着的时候 dispose 的，浏览器之后恢复它时马上再还回去", () => {
    const { gl, renderer, changes } = setup();
    gl.loseContext();
    renderer.dispose();
    expect(gl.restoreContext()).toBe(true);
    expect(gl.lost).toBe(true);
    expect(changes).toEqual([true]);
    expect(gl.misuse).toEqual([]);
  });

  it("建不了上下文时，报错里带上浏览器给的原因", () => {
    const canvas = new FakeCanvas();
    canvas.getContext = () => {
      canvas.dispatchEvent(Object.assign(new Event("webglcontextcreationerror"), { statusMessage: "Web page caused context loss and was blocked" }));
      return null;
    };
    expect(() => new Renderer(canvas as unknown as HTMLCanvasElement)).toThrow("建不了 WebGL2 上下文：Web page caused context loss and was blocked");
    canvas.getContext = () => null;
    expect(() => new Renderer(canvas as unknown as HTMLCanvasElement)).toThrow("当前环境不支持 WebGL2");
  });
});

describe("后台编译（compileAsync）", () => {
  function setupParallel() {
    const canvas = new FakeCanvas();
    canvas.gl.parallel = true;
    const renderer = new Renderer(canvas as unknown as HTMLCanvasElement);
    return { gl: canvas.gl, renderer };
  }

  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("编完之前画面照旧画上一份，编完换上", async () => {
    const { gl, renderer } = setupParallel();
    renderer.compile(A);
    renderer.start();
    const result = renderer.compileAsync(B);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
    await vi.runAllTimersAsync();
    expect(await result).toEqual([]);
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-b");
    expect(gl.misuse).toEqual([]);
  });

  it("编不过返回诊断，画面不动", async () => {
    const { gl, renderer } = setupParallel();
    renderer.compile(A);
    renderer.start();
    const result = renderer.compileAsync(BAD);
    await vi.runAllTimersAsync();
    expect((await result)?.length).toBeGreaterThan(0);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
  });

  it("编完之前又编了别的：这次作废，返回 null，不会盖掉后来的", async () => {
    const { gl, renderer } = setupParallel();
    renderer.start();
    const first = renderer.compileAsync(A);
    expect(renderer.compile(B)).toEqual([]);
    await vi.runAllTimersAsync();
    expect(await first).toBeNull();
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-b");
    expect(gl.misuse).toEqual([]);
  });

  it("编到一半显卡上下文丢了：作废，不碰旧对象", async () => {
    const { gl, renderer } = setupParallel();
    const result = renderer.compileAsync(A);
    gl.loseContext();
    gl.restoreContext();
    await vi.runAllTimersAsync();
    expect(await result).toBeNull();
    expect(gl.misuse).toEqual([]);
  });

  it("作废的等编完再删：Direct3D 上删正在编的程序会等它编完，画面跟着停住", async () => {
    const { gl, renderer } = setupParallel();
    const deleted = vi.spyOn(gl, "deleteProgram");
    const first = renderer.compileAsync(A);
    const second = renderer.compileAsync(B);
    await vi.advanceTimersByTimeAsync(4);
    expect(await first).toBeNull();
    expect(deleted).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(await second).toEqual([]);
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(gl.misuse).toEqual([]);
  });

  it("探针也在后台编：编完之前画面不变；编不过还是原来的探针", async () => {
    const { gl, renderer } = setupParallel();
    renderer.compile(A);
    renderer.start();
    const result = renderer.compileProbe(B);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
    await vi.runAllTimersAsync();
    expect(await result).toEqual([]);
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-b");

    const bad = renderer.compileProbe(BAD);
    await vi.runAllTimersAsync();
    expect((await bad)?.length).toBeGreaterThan(0);
    nextFrame(48);
    expect(gl.draws.at(-1)).toContain("shader-b");
    expect(gl.misuse).toEqual([]);
  });

  it("探针编完之前换了一个，或者退出了：前一个作废；用户的代码同时在编，互不影响", async () => {
    const { gl, renderer } = setupParallel();
    renderer.start();
    const user = renderer.compileAsync(A);
    const first = renderer.compileProbe(B);
    const second = renderer.compileProbe(C);
    await vi.runAllTimersAsync();
    expect([await user, await first, await second]).toEqual([[], null, []]);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-c");

    const third = renderer.compileProbe(B);
    renderer.clearProbe();
    await vi.runAllTimersAsync();
    expect(await third).toBeNull();
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-a");
    expect(gl.misuse).toEqual([]);
  });

  it("探针编到一半显卡上下文丢了：恢复后接着显示这个探针，不管恢复得早还是晚", async () => {
    for (const late of [false, true]) {
      const { gl, renderer } = setupParallel();
      renderer.compile(A);
      renderer.start();
      const result = renderer.compileProbe(B);
      gl.loseContext();
      if (!late) gl.restoreContext();
      await vi.runAllTimersAsync();
      expect(await result).toEqual([]);
      if (late) gl.restoreContext();
      nextFrame(16);
      expect(gl.draws.at(-1)).toContain("shader-b");
      expect(gl.misuse).toEqual([]);
    }
  });

  it("没有这个扩展时退回同步编译", async () => {
    const { gl, renderer } = setup();
    renderer.start();
    expect(await renderer.compileAsync(A)).toEqual([]);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
  });
});

describe("节点预览", () => {
  const P = `uniform int _fvI; ${shader("preview")}\nvoid main() {}`;
  const jobs = [
    { index: 0, width: 4, height: 2 },
    { index: 1, width: 1, height: 1 },
  ];

  it("另编一份程序，画进自己的纹理，不影响大预览；读回不等显卡，画完了才有结果", async () => {
    const { gl, renderer } = setup();
    renderer.compile(A);
    renderer.start();
    expect(renderer.drawPreviews("graph", jobs)).toBeNull();
    expect(await renderer.compilePreview("graph", P, "_fvI")).toEqual([]);
    const ticket = renderer.drawPreviews("graph", jobs)!;
    expect(gl.draws.filter((source) => source.includes("shader-preview"))).toHaveLength(2);
    expect(ticket.read()).toBeUndefined();
    gl.signaled = true;
    // 图集 5 像素宽、两行：第一张占左边 4 列，第二张是第一行的第 5 个像素
    const [first, second] = ticket.read()!;
    expect([first.length, first[0], first[16], second.length, second[0]]).toEqual([32, 0, 20, 4, 16]);
    expect(ticket.read()![0]).toBe(first);
    nextFrame(16);
    expect(gl.draws.at(-1)).toContain("shader-a");
    expect(gl.misuse).toEqual([]);
  });

  it("选看循环第几圈：代码里有那个 uniform 才传", async () => {
    const { gl, renderer } = setup();
    const sent = vi.spyOn(gl, "uniform1i");
    const passes = () => (sent.mock.calls as unknown as [{ name: string } | null, number][]).filter(([at]) => at?.name === "_fvK").map(([, value]) => value);
    await renderer.compilePreview("peek", P, "_fvI");
    renderer.drawPreviews("peek", jobs, 3);
    expect(passes()).toEqual([]);
    await renderer.compilePreview("peek", P, "_fvI", "_fvK");
    renderer.drawPreviews("peek", jobs, 3);
    renderer.drawPreviews("peek", jobs);
    expect(passes()).toEqual([3, 0]);
  });

  it("编不过返回诊断，之前编好的接着用", async () => {
    const { renderer } = setup();
    await renderer.compilePreview("graph", P, "_fvI");
    expect(await renderer.compilePreview("graph", BAD, "_fvI")).not.toEqual([]);
    expect(renderer.hasPreview("graph")).toBe(true);
  });

  it("clearPreview：程序、纹理、帧缓冲、读回缓冲都删掉，还在路上的读完也不留", async () => {
    const { gl, renderer } = setup();
    renderer.compile(A);
    const alive = () => gl.objects.filter((object) => !object.deleted).length;
    const before = alive();
    await renderer.compilePreview("graph", P, "_fvI");
    gl.signaled = true;
    renderer.drawPreviews("graph", jobs)!.read();
    const late = renderer.drawPreviews("graph", jobs)!;
    renderer.clearPreview("graph");
    late.dispose();
    expect(alive()).toBe(before);
    expect(renderer.hasPreview("graph")).toBe(false);
    expect(gl.misuse).toEqual([]);
  });

  it("显卡上下文丢了：在路上的返回 null，程序没了，恢复后能重新编译", async () => {
    const { gl, renderer } = setup();
    renderer.compile(A);
    await renderer.compilePreview("graph", P, "_fvI");
    const ticket = renderer.drawPreviews("graph", jobs)!;
    gl.loseContext();
    expect(ticket.read()).toBeNull();
    expect(renderer.drawPreviews("graph", jobs)).toBeNull();
    expect(await renderer.compilePreview("graph", P, "_fvI")).toBeNull();
    gl.restoreContext();
    ticket.dispose();
    expect(renderer.hasPreview("graph")).toBe(false);
    expect(await renderer.compilePreview("graph", P, "_fvI")).toEqual([]);
    expect(renderer.drawPreviews("graph", jobs)).not.toBeNull();
    expect(gl.misuse).toEqual([]);
  });

  it("输入没变就不用重画：换纹理、换采样方式、时间走了才变", async () => {
    const { renderer } = setup();
    renderer.compile(A);
    await renderer.compilePreview("graph", P, "_fvI");
    renderer.setPaused(true);
    // 假的 uniform 位置都不为空，iDate 每次都不一样：固定住
    vi.spyOn(Date, "now").mockReturnValue(0);
    const before = renderer.previewInputs("graph");
    expect(renderer.previewInputs("graph")).toBe(before);
    renderer.setChannelParams(0, { filter: "nearest" });
    const next = renderer.previewInputs("graph");
    expect(next).not.toBe(before);
    renderer.setChannelImage(1, image(4, 2));
    expect(renderer.previewInputs("graph")).not.toBe(next);
    vi.restoreAllMocks();
  });
});

describe("拖参数时换成 uniform 的那份（compileKnob / setKnob）", () => {
  const K1 = "// knob-1";
  const K2 = "// knob-2";
  function setup() {
    const canvas = new FakeCanvas();
    canvas.gl.parallel = true;
    const renderer = new Renderer(canvas as unknown as HTMLCanvasElement);
    renderer.compile(A);
    renderer.start();
    let now = 0;
    const shown = () => {
      nextFrame((now += 16));
      return canvas.gl.draws.at(-1);
    };
    const done = async <T>(job: Promise<T>) => {
      await vi.runAllTimersAsync();
      return job;
    };
    return { gl: canvas.gl, renderer, shown, done };
  }

  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("编好了画面先不变，给了数值才换上；之后编好的代码换回来", async () => {
    const { gl, renderer, shown, done } = setup();
    expect(await done(renderer.compileKnob(K1))).toBe(true);
    expect(shown()).toContain("shader-a");
    expect(renderer.setKnob([0.5])).toBe(true);
    expect(shown()).toContain("knob-1");
    expect(await done(renderer.compileAsync(B))).toEqual([]);
    expect(shown()).toContain("shader-b");
    // 接着拖：不用再编
    renderer.setKnob([0.6]);
    expect(shown()).toContain("knob-1");
    expect(gl.misuse).toEqual([]);
  });

  it("编代码的时候又拖了：编好的已经旧了，画面留在正在拖的那份上", async () => {
    const { renderer, shown, done } = setup();
    await done(renderer.compileKnob(K1));
    renderer.setKnob([0.5]);
    const old = renderer.compileAsync(B);
    renderer.setKnob([0.6]);
    await done(old);
    expect(shown()).toContain("knob-1");
  });

  it("换一个数来拖：新的编好、还没动之前，画面还是上一个的", async () => {
    const { gl, renderer, shown, done } = setup();
    await done(renderer.compileKnob(K1));
    renderer.setKnob([0.5]);
    await done(renderer.compileKnob(K2));
    expect(shown()).toContain("knob-1");
    renderer.setKnob([0.5]);
    expect(shown()).toContain("knob-2");
    expect(gl.misuse).toEqual([]);
  });

  it("编不过返回 false；上下文丢过以后 setKnob 返回 false，画面是用户的代码", async () => {
    const { gl, renderer, shown, done } = setup();
    expect(await done(renderer.compileKnob(BAD))).toBe(false);
    expect(renderer.setKnob([1])).toBe(false);
    await done(renderer.compileKnob(K1));
    renderer.setKnob([1]);
    gl.loseContext();
    gl.restoreContext();
    expect(renderer.setKnob([1])).toBe(false);
    expect(shown()).toContain("shader-a");
    expect(gl.misuse).toEqual([]);
  });

  it("不能后台编译时不换：同步编译会卡住界面", async () => {
    const canvas = new FakeCanvas();
    const renderer = new Renderer(canvas as unknown as HTMLCanvasElement);
    expect(await renderer.compileKnob(K1)).toBe(false);
  });
});

describe("模型模式", () => {
  const MODEL = "// shader-model\nvoid mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(1.0); }";

  it("画模型以后状态都恢复了：接着画平面、读回都正常", () => {
    const { gl, renderer } = setup();
    renderer.compile(MODEL);
    renderer.start();
    nextFrame(16);
    expect(gl.modelDraws.at(-1)).toContain("shader-model");
    expect(renderer.showsModel).toBe(true);
    expect(renderer.renderToPixels(8, 8, 1)).not.toBeNull();
    renderer.compile(A);
    // 还没画之前，画面上仍是模型
    expect(renderer.showsModel).toBe(true);
    nextFrame(32);
    expect(gl.draws.at(-1)).toContain("shader-a");
    expect(renderer.showsModel).toBe(false);
    expect(gl.misuse).toEqual([]);
  });

  it("编不过的代码不改变画的是模型还是平面", () => {
    const { renderer } = setup();
    renderer.start();
    renderer.compile(MODEL);
    nextFrame(16);
    expect(renderer.compile(BAD)).not.toEqual([]);
    nextFrame(32);
    expect(renderer.showsModel).toBe(true);
    renderer.compile(A);
    nextFrame(48);
    expect(renderer.compile(`${MODEL}\n${FAIL_MARK}`)).not.toEqual([]);
    nextFrame(64);
    expect(renderer.showsModel).toBe(false);
  });

  it("显卡上下文丢了又恢复：模型和视角都还在", () => {
    const { gl, renderer } = setup();
    renderer.compile(MODEL);
    const view = { ...renderer.modelView, yaw: 77, zoom: 2 };
    renderer.setModelView(view);
    renderer.start();
    nextFrame(16);
    gl.loseContext();
    nextFrame(32);
    // 每帧画两遍：背面、正面
    expect(gl.modelDraws).toHaveLength(2);
    gl.restoreContext();
    nextFrame(48);
    expect(gl.modelDraws).toHaveLength(4);
    expect(renderer.showsModel).toBe(true);
    expect(renderer.modelView).toEqual(view);
    expect(gl.misuse).toEqual([]);
  });

  it("写了 mainVertex：用自己的顶点着色器；只有它编不过时也报错；用完都删掉", async () => {
    const { gl, renderer } = setup();
    const VERTEX = "void mainVertex(inout vec3 p, inout vec3 n, in vec2 uv) { p *= 1.1; }";
    renderer.compile(MODEL);
    renderer.start();
    nextFrame(16);
    const shaders = () => gl.objects.filter((object) => "source" in object && !object.deleted).length;
    const before = shaders();
    expect(renderer.compile(`${VERTEX}\n${MODEL}`)).toEqual([]);
    nextFrame(32);
    expect(renderer.showsModel).toBe(true);
    // 只在顶点着色器里才有的那句编不过
    const compile = gl.compileShader.bind(gl);
    vi.spyOn(gl, "compileShader").mockImplementation((shader) => {
      compile(shader);
      if (shader?.source.includes("mainVertex(position")) shader.compiled = false;
    });
    expect(renderer.compile(`${VERTEX}\n${MODEL}`)).toMatchObject([{ severity: "error", message: expect.stringContaining("mainVertex") }]);
    expect(shaders()).toBe(before);
    expect(gl.misuse).toEqual([]);
  });

  describe("小图和探针", () => {
    // 自带 main()，看代码会当成平面
    const GENERATED = `uniform int _fvI; ${MODEL}\nvoid main() {}`;
    const jobs = [
      { index: 0, width: 4, height: 2 },
      { index: -1, width: 2, height: 2, output: true },
    ];

    it("写明是模型就画模型：普通的画一遍，原画面混合着画两遍；状态都恢复，接着画平面正常", async () => {
      const { gl, renderer } = setup();
      renderer.compile(A);
      expect(await renderer.compilePreview("peek", GENERATED, "_fvI", undefined, true)).toEqual([]);
      const ticket = renderer.drawPreviews("peek", jobs)!;
      expect(gl.modelDraws).toHaveLength(3);
      expect(gl.modelDraws[0]).toContain("sm_cell");
      gl.signaled = true;
      expect(ticket.read()!.map((cell) => cell.length)).toEqual([32, 16]);
      renderer.start();
      nextFrame(16);
      expect(gl.draws.at(-1)).toContain("shader-a");
      expect(gl.misuse).toEqual([]);
    });

    it("显卡不能往浮点纹理里混合：原画面也只画一遍，由着色器混到背景上", async () => {
      const { gl, renderer } = setup();
      gl.floatBlend = false;
      const sent = vi.spyOn(gl, "uniform4f");
      await renderer.compilePreview("peek", GENERATED, "_fvI", undefined, true);
      renderer.drawPreviews("peek", jobs);
      expect(gl.modelDraws).toHaveLength(2);
      const backdrop = (sent.mock.calls as [{ name: string }, ...number[]][]).find(([at]) => at.name === "sm_backdrop")!;
      expect(backdrop.slice(1)).toEqual([0.11, 0.11, 0.12, 1]);
    });

    it("同一处先画平面、再画模型、再画更大的平面；清掉以后一个对象都不留", async () => {
      const { gl, renderer } = setup();
      renderer.compile(MODEL);
      renderer.start();
      nextFrame(16);
      gl.signaled = true;
      const alive = () => gl.objects.filter((object) => !object.deleted).length;
      const before = alive();
      const flat = "uniform int _fvI; void main() {}";
      for (const [model, size] of [[false, 4], [true, 4], [true, 8], [false, 16]] as const) {
        await renderer.compilePreview("graph", model ? GENERATED : flat, "_fvI", undefined, model);
        renderer.drawPreviews("graph", [{ index: 0, width: size, height: size }])!.read();
      }
      renderer.clearPreview("graph");
      expect(alive()).toBe(before);
      expect(gl.misuse).toEqual([]);
    });

    it("暂停时换模型、视角、缩放、光：小图的输入都算变了；平面的不受影响", async () => {
      const { renderer } = setup();
      renderer.setPaused(true);
      vi.spyOn(Date, "now").mockReturnValue(0);
      const changes = [{ yaw: 1 }, { pitch: 1 }, { zoom: 2 }, { shape: "cube" }, { light: [1, 0, 0] }] as Partial<typeof renderer.modelView>[];
      for (const model of [true, false]) {
        await renderer.compilePreview("peek", model ? GENERATED : "void main() {}", "_fvI", undefined, model);
        for (const change of changes) {
          const before = renderer.previewInputs("peek");
          renderer.setModelView({ ...renderer.modelView, ...change });
          expect(renderer.previewInputs("peek") !== before).toBe(model);
          renderer.setModelView({ ...DEFAULT_VIEW });
        }
      }
      vi.restoreAllMocks();
    });

    it("探针：画成模型；显卡上下文恢复后重新编译的还是模型", async () => {
      const { gl, renderer } = setup();
      renderer.compile(MODEL);
      expect(await renderer.compileProbe(`// probe\n${GENERATED}`, "_fvP", true)).toEqual([]);
      renderer.start();
      nextFrame(16);
      expect(gl.modelDraws.at(-1)).toContain("// probe");
      gl.loseContext();
      gl.restoreContext();
      nextFrame(32);
      expect(gl.modelDraws.at(-1)).toContain("// probe");
      expect(renderer.showsModel).toBe(true);
      expect(gl.misuse).toEqual([]);
    });
  });

  it("课程模式的渲染器不画模型", () => {
    const canvas = new FakeCanvas();
    const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, undefined, false);
    renderer.compile(MODEL);
    renderer.renderToPixels(8, 8, 1);
    expect(canvas.gl.modelDraws).toEqual([]);
    expect(canvas.gl.draws[0]).not.toContain("iCameraPos");
  });
});

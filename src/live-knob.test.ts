import { describe, expect, it, vi } from "vitest";
import { LiveKnob } from "./live-knob";

const code = (value: string) => `void mainImage(out vec4 c, in vec2 p) { c = vec4(${value}); }`;
const FROM = code("").indexOf("vec4()") + 5;

function setup() {
  const pending: ((ok: boolean | null) => void)[] = [];
  const renderer = {
    compileKnob: vi.fn((_source: string) => new Promise<boolean | null>((resolve) => pending.push(resolve))),
    setKnob: vi.fn((_values: readonly number[]) => true),
  };
  const onFail = vi.fn();
  const live = new LiveKnob(renderer, onFail);
  const drag = (value: string) => live.drag(code(value), FROM, FROM + value.length);
  const settle = async (ok: boolean | null, i = pending.length - 1) => {
    pending[i](ok);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { renderer, onFail, live, drag, settle };
}

describe("拖参数时只传数值", () => {
  it("只编一次；编好以后画最新的数值，之后每次只传数值", async () => {
    const { renderer, drag, settle } = setup();
    expect([drag("0.1"), drag("0.25")]).toEqual([true, true]);
    expect(renderer.setKnob).not.toHaveBeenCalled();
    await settle(true);
    expect(renderer.setKnob).toHaveBeenLastCalledWith([0.25]);
    expect(drag("0.3")).toBe(true);
    expect(renderer.setKnob).toHaveBeenLastCalledWith([0.3]);
    expect(renderer.compileKnob).toHaveBeenCalledTimes(1);
  });

  it("点开滑条就先编；还没拖的时候画面不变", async () => {
    const { renderer, live, drag, settle } = setup();
    live.prepare(code("0.1"), FROM, FROM + 3);
    await settle(true);
    expect(renderer.setKnob).not.toHaveBeenCalled();
    drag("0.2");
    expect(renderer.setKnob).toHaveBeenLastCalledWith([0.2]);
    expect(renderer.compileKnob).toHaveBeenCalledTimes(1);
  });

  it("编不过：在拖就请调用方重新编译，之后都照旧；没拖过就不打扰", async () => {
    const { onFail, live, drag, settle } = setup();
    live.prepare(code("0.1"), FROM, FROM + 3);
    await settle(false);
    expect(onFail).not.toHaveBeenCalled();
    expect(drag("0.2")).toBe(false);
    live.end();
    expect(drag("0.3")).toBe(true);
    await settle(false);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(drag("0.4")).toBe(false);
  });

  it("整数照旧重新编译", () => {
    const { renderer, drag } = setup();
    expect(drag("3")).toBe(false);
    expect(renderer.compileKnob).not.toHaveBeenCalled();
  });

  it("编的时候换了别的数、或者不拖了：结果不算", async () => {
    const { renderer, onFail, live, drag, settle } = setup();
    drag("0.1");
    live.drag(code("0.1, 0.2, 0.3"), FROM, FROM + 13);
    await settle(true, 0);
    expect(renderer.setKnob).not.toHaveBeenCalled();
    live.end();
    await settle(false, 1);
    expect(onFail).not.toHaveBeenCalled();
  });

  it("显卡上下文丢过：编好的那份没了，照旧重新编译", async () => {
    const { renderer, drag, settle } = setup();
    drag("0.1");
    await settle(true);
    renderer.setKnob.mockReturnValue(false);
    expect(drag("0.2")).toBe(false);
  });
});

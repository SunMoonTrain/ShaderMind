import { describe, expect, it, vi } from "vitest";

import { connectFileOpens, type FileOpenBridge } from "./file-open";

/** 假后端：记下调用顺序，能手动发事件 */
function fakeBridge(pending: unknown) {
  const calls: string[] = [];
  let handler: ((paths: unknown) => void) | null = null;
  const bridge: FileOpenBridge = {
    listen: async (h) => {
      calls.push("listen");
      handler = h;
    },
    takePending: async () => {
      calls.push("take");
      return pending;
    },
  };
  return { bridge, calls, emit: (paths: unknown) => handler!(paths) };
}

describe("connectFileOpens", () => {
  it("先注册监听再取排队的路径，排队的马上打开", async () => {
    const { bridge, calls } = fakeBridge(["a.glsl", "b.frag"]);
    const opened: string[][] = [];
    const { idle } = await connectFileOpens(bridge, async (paths) => void opened.push(paths));
    await idle();
    expect(calls).toEqual(["listen", "take"]);
    expect(opened).toEqual([["a.glsl", "b.frag"]]);
  });

  it("没有排队的不调用打开", async () => {
    const { bridge } = fakeBridge([]);
    const open = vi.fn(async () => {});
    await (await connectFileOpens(bridge, open)).idle();
    expect(open).not.toHaveBeenCalled();
  });

  it("后来的事件排在前一批后面依次打开，不并发", async () => {
    const { bridge, emit } = fakeBridge(["first.glsl"]);
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { idle } = await connectFileOpens(bridge, async (paths) => {
      log.push(`start ${paths.join(",")}`);
      if (paths[0] === "first.glsl") await gate;
      log.push(`end ${paths.join(",")}`);
    });
    emit(["second.glsl"]);
    await Promise.resolve();
    release();
    await idle();
    expect(log).toEqual(["start first.glsl", "end first.glsl", "start second.glsl", "end second.glsl"]);
  });

  it("载荷不对的忽略掉，打开失败不影响后面的", async () => {
    const { bridge, emit } = fakeBridge("not-an-array");
    const opened: string[][] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { idle } = await connectFileOpens(bridge, async (paths) => {
      if (paths[0] === "bad.glsl") throw new Error("boom");
      opened.push(paths);
    });
    emit(null);
    emit([1, "", "bad.glsl"]);
    emit(["ok.glsl"]);
    await idle();
    expect(opened).toEqual([["ok.glsl"]]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

import { describe, expect, it, vi } from "vitest";
import { LatestJob } from "./latest-job";

/** 每次 run 记下开始时的最新值，等测试调 finish 才算做完 */
function setup() {
  const state = { latest: "a" };
  const started: string[] = [];
  const kept: string[] = [];
  const finishers: (() => void)[] = [];
  const job = new LatestJob(async (wanted) => {
    const value = state.latest;
    started.push(value);
    await new Promise<void>((resolve) => finishers.push(resolve));
    if (wanted()) kept.push(value);
  });
  const finish = async (i: number) => {
    finishers[i]();
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { state, started, kept, job, finish };
}

describe("LatestJob", () => {
  it("正在做的时候又来了好几个：做完手上的（结果照用），中间的跳过，接着做最新的", async () => {
    const { state, started, kept, job, finish } = setup();
    job.request();
    for (const value of ["b", "c", "d"]) {
      state.latest = value;
      job.request();
    }
    expect(started).toEqual(["a"]);
    await finish(0);
    expect(started).toEqual(["a", "d"]);
    await finish(1);
    expect(kept).toEqual(["a", "d"]);
    expect(started).toHaveLength(2);
  });

  it("start 顶掉正在做的：不等它，它的结果作废，后来也不会把新的当成做完了", async () => {
    const { state, started, kept, job, finish } = setup();
    job.request();
    state.latest = "b";
    job.start();
    expect(started).toEqual(["a", "b"]);
    await finish(0);
    state.latest = "c";
    job.request();
    expect(started).toEqual(["a", "b"]);
    await finish(1);
    await finish(2);
    expect(kept).toEqual(["b", "c"]);
  });

  it("cancel 以后结果作废，排着的也不做", async () => {
    const { started, kept, job, finish } = setup();
    job.request();
    job.request();
    job.cancel();
    await finish(0);
    expect(started).toEqual(["a"]);
    expect(kept).toEqual([]);
  });

  it("idle 等到排着的也做完；cancel 也算停下", async () => {
    const { job, finish } = setup();
    const done = vi.fn();
    await job.idle();
    job.request();
    job.request();
    void job.idle().then(done);
    await finish(0);
    expect(done).not.toHaveBeenCalled();
    await finish(1);
    expect(done).toHaveBeenCalledTimes(1);

    job.request();
    void job.idle().then(done);
    job.cancel();
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(2);
  });

  it("做的时候抛错：报到控制台，后面的照样能做", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn().mockRejectedValueOnce(new Error("坏了")).mockResolvedValue(undefined);
    const job = new LatestJob(run);
    job.request();
    await job.idle();
    job.request();
    await job.idle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isNewer, UpdateChecker, updateText } from "./updates";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("比版本号按数字比", () => {
  expect(isNewer("0.4.2", "0.4.1")).toBe(true);
  expect(isNewer("0.4.10", "0.4.9")).toBe(true);
  expect(isNewer("1.0.0", "0.9.9")).toBe(true);
  expect(isNewer("0.4.1", "0.4.1")).toBe(false);
  expect(isNewer("0.4.0", "0.4.1")).toBe(false);
});

it("自动检查：启动后查一次，之后每天一次；关掉就不查了", async () => {
  const ask = vi.fn(async () => "0.4.1");
  const checker = new UpdateChecker("0.4.1", () => {}, ask);
  checker.setAuto(true);
  checker.setAuto(true);
  expect(ask).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(checker.state.kind).toBe("latest");
  await vi.advanceTimersByTimeAsync(24 * 3600_000);
  expect(ask).toHaveBeenCalledTimes(2);
  checker.setAuto(false);
  await vi.advanceTimersByTimeAsync(72 * 3600_000);
  expect(ask).toHaveBeenCalledTimes(2);
});

it("有新版；之后没连上不改口。没查到时写明原因", async () => {
  let reply: () => Promise<string> = async () => "0.5.0";
  const seen: string[] = [];
  const checker: UpdateChecker = new UpdateChecker("0.4.1", () => seen.push(updateText(checker.state)), () => reply());
  await checker.check();
  reply = () => Promise.reject("连不上 GitHub");
  await checker.check();
  expect(seen).toEqual(["正在检查…", "有新版本 0.5.0", "正在检查…", "有新版本 0.5.0"]);
  const other = new UpdateChecker("0.4.1", () => {}, () => reply());
  await other.check();
  expect(updateText(other.state)).toBe("没查到：连不上 GitHub");
});

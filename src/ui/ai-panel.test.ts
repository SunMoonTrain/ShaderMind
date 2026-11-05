import { describe, expect, it } from "vitest";
import type { Usage } from "../ai/api";
import { describeUsage } from "./ai-panel";

const usage = (input: number, read: number, write: number, output: number) =>
  ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output }) as Usage;

describe("describeUsage", () => {
  it("输入是三项之和：全价 + 缓存读 + 缓存写", () => {
    expect(describeUsage(usage(1000, 0, 3000, 200))).toBe("输入 4,000（缓存读 0 / 写 3,000）· 输出 200");
  });

  it("读到缓存时写出命中率（读到的占输入的比例）", () => {
    expect(describeUsage(usage(1000, 3000, 0, 200))).toBe("输入 4,000（缓存读 3,000 / 写 0）· 输出 200 · 缓存命中 75%");
  });

  it("没开缓存：和原来一样，不写命中率", () => {
    expect(describeUsage(usage(4000, 0, 0, 200))).toBe("输入 4,000（缓存读 0 / 写 0）· 输出 200");
  });

  it("接口没返回缓存字段时按 0 算", () => {
    expect(describeUsage({ input_tokens: 10, output_tokens: 2 } as Usage)).toBe("输入 10（缓存读 0 / 写 0）· 输出 2");
  });
});

import { describe, expect, it, vi } from "vitest";

// api.ts 引用了 Tauri 的 invoke；这里只测纯函数，不发请求
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const { taskBudgetFor } = await import("./api");

describe("任务预算", () => {
  it("支持的模型：取上限的 90%，按千取整", () => {
    expect(taskBudgetFor("claude-fable-5-2", 128000)).toBe(115000);
    expect(taskBudgetFor("claude-opus-5-5", 64000)).toBe(57000);
    expect(taskBudgetFor("claude-opus-5-6", 64000)).toBe(57000);
    expect(taskBudgetFor("claude-sonnet-5-6", 64000)).toBe(57000);
    expect(taskBudgetFor("claude-haiku-5-5", 32000)).toBe(28000);
  });

  it("不到 API 要求的 20000 就不传", () => {
    expect(taskBudgetFor("claude-opus-5-5", 20000)).toBeNull();
    expect(taskBudgetFor("claude-opus-5-5", 23000)).toBe(20000);
  });

  it("不支持的模型、Sonnet 5.5 和手填的模型名不传", () => {
    expect(taskBudgetFor("claude-sonnet-5-5", 64000)).toBeNull();
    expect(taskBudgetFor("claude-sonnet-5", 64000)).toBeNull();
    expect(taskBudgetFor("claude-haiku-4-5", 64000)).toBeNull();
    expect(taskBudgetFor("my-proxy-model", 64000)).toBeNull();
  });
});

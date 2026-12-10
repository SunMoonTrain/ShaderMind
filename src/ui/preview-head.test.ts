import { describe, expect, it } from "vitest";
import { formatTime } from "./preview-head";

describe("预览标题栏的 iTime 读数", () => {
  it("数字最多 5 位：时间再长标题栏也不变宽", () => {
    expect(formatTime(0)).toBe("0.00");
    expect(formatTime(2.071)).toBe("2.07");
    expect(formatTime(12.345)).toBe("12.35");
    expect(formatTime(99.994)).toBe("99.99");
    expect(formatTime(123.45)).toBe("123.5");
    expect(formatTime(999.94)).toBe("999.9");
    expect(formatTime(1234.56)).toBe("1235");
    // 进位的边界：99.999 四舍五入成 100.00 就是 6 位了，要退到一位小数
    expect(formatTime(99.999)).toBe("100.0");
    expect(formatTime(999.99)).toBe("1000");
    for (const t of [0, 9.999, 99.999, 100, 999.99, 1000, 86399]) expect(formatTime(t).length).toBeLessThanOrEqual(5);
  });
});

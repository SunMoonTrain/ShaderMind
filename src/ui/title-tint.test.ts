import { describe, expect, it } from "vitest";
import { dominantColor } from "./title-tint";

/** 拼一张图：[颜色, 像素个数] 依次排开 */
function image(parts: [rgba: [number, number, number, number], count: number][]): Uint8ClampedArray {
  const out: number[] = [];
  for (const [rgba, count] of parts) for (let i = 0; i < count; i++) out.push(...rgba);
  return new Uint8ClampedArray(out);
}

describe("dominantColor", () => {
  it("取占得最多的鲜艳颜色", () => {
    expect(dominantColor(image([[[255, 0, 0, 255], 30], [[0, 0, 255, 255], 10]]))).toBe("#ff0000");
  });

  it("黑白灰不参与：大片黑底上的一小块橙色也取得到", () => {
    expect(dominantColor(image([[[0, 0, 0, 255], 80], [[128, 128, 128, 255], 40], [[240, 140, 30, 255], 20]]))).toBe("#f08c1e");
  });

  it("几乎全是黑白灰时没有主色", () => {
    expect(dominantColor(image([[[0, 0, 0, 255], 200], [[255, 255, 255, 255], 200], [[200, 40, 40, 255], 1]]))).toBeNull();
    expect(dominantColor(image([[[90, 90, 92, 255], 50]]))).toBeNull();
  });

  it("透明像素不算", () => {
    expect(dominantColor(image([[[0, 255, 0, 0], 100], [[0, 0, 255, 255], 5]]))).toBe("#0000ff");
    expect(dominantColor(new Uint8ClampedArray(0))).toBeNull();
  });

  it("同一色相的深浅几种颜色平均到一起", () => {
    const c = dominantColor(image([[[200, 0, 0, 255], 10], [[255, 60, 60, 255], 10]]));
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(parseInt(c!.slice(1, 3), 16)).toBeGreaterThan(200);
  });
});

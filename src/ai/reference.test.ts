import { describe, expect, it } from "vitest";
import { REFERENCE_MAX_EDGE, fitSize } from "./reference";

describe("fitSize", () => {
  it("长边超过上限时等比缩到上限", () => {
    expect(fitSize(4000, 2000)).toEqual({ width: REFERENCE_MAX_EDGE, height: REFERENCE_MAX_EDGE / 2 });
    expect(fitSize(1000, 3000, 600)).toEqual({ width: 200, height: 600 });
  });

  it("本来就不大的不放大", () => {
    expect(fitSize(320, 240)).toEqual({ width: 320, height: 240 });
  });

  it("极端比例也至少 1 像素", () => {
    expect(fitSize(100000, 10, 1000)).toEqual({ width: 1000, height: 1 });
  });
});

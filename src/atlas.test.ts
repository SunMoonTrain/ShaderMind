import { describe, expect, it } from "vitest";
import { packAtlas } from "./atlas";

const size = (width: number, height: number) => ({ width, height });

describe("小图排进图集", () => {
  const check = (sizes: { width: number; height: number }[]) => {
    const { places, width, height } = packAtlas(sizes);
    const taken = new Set<string>();
    sizes.forEach((cell, i) => {
      const { x, y } = places[i];
      expect(x + cell.width).toBeLessThanOrEqual(width);
      expect(y + cell.height).toBeLessThanOrEqual(height);
      for (let a = x; a < x + cell.width; a++)
        for (let b = y; b < y + cell.height; b++) {
          expect(taken.has(`${a},${b}`)).toBe(false);
          taken.add(`${a},${b}`);
        }
    });
    return { width, height };
  };

  it("互不重叠，都在图集里", () => {
    check([size(7, 3), size(30, 28), size(12, 11), size(12, 11), size(1, 1), size(12, 11), size(5, 28)]);
    expect(check([size(9, 4)])).toEqual({ width: 9, height: 4 });
  });
  it("大图旁边叠小图：不留大片空白", () => {
    const sizes = [size(118, 113), size(300, 287), ...Array.from({ length: 7 }, () => size(118, 113))];
    const { width, height } = packAtlas(sizes);
    const used = sizes.reduce((sum, cell) => sum + cell.width * cell.height, 0);
    expect(used / (width * height)).toBeGreaterThan(0.75);
  });
  it("很多张时叠成几层，不会宽过显卡的上限", () => {
    const { width, height } = packAtlas(Array.from({ length: 200 }, () => size(118, 113)));
    expect(width).toBeLessThanOrEqual(4096);
    expect(height).toBeLessThanOrEqual(4096);
  });
});

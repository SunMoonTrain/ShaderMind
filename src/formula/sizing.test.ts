import { describe, expect, it } from "vitest";
import { cellSize, fitTitle, pictureSize, titleFont } from "./sizing";

const rounded = ({ width, height }: { width: number; height: number }) => [Math.round(width), Math.round(height)];

describe("图的大小", () => {
  it("面积固定，比例跟着大预览", () => {
    expect(rounded(pictureSize(16 / 10))).toEqual([150, 94]);
    expect(rounded(pictureSize(701 / 867))).toEqual([106, 132]);
    expect(rounded(pictureSize(1))).toEqual([118, 118]);
  });

  it("比例太极端时宽高都夹在 60 到 200 之间；画布还没有大小时不出错", () => {
    expect(rounded(pictureSize(10))).toEqual([200, 60]);
    expect(rounded(pictureSize(0.1))).toEqual([60, 200]);
    for (const aspect of [NaN, 0, Infinity]) expect(pictureSize(aspect)).toEqual(pictureSize(1.6));
  });
});

describe("小图画多少像素", () => {
  const picture = { width: 100, height: 140 };

  it("屏幕上多大就画多大，长边最多 400", () => {
    expect(cellSize(picture, 1, 1, null)).toEqual({ width: 100, height: 140 });
    expect(cellSize(picture, 0.5, 1.5, null)).toEqual({ width: 75, height: 105 });
    expect(cellSize(picture, 2.5, 2, null)).toEqual({ width: 286, height: 400 });
    expect(cellSize({ width: 200, height: 60 }, 0.001, 1, null)).toEqual({ width: 1, height: 1 });
  });

  it("变化不到 15% 接着用现在的；比例变了要换", () => {
    const current = cellSize(picture, 1, 1, null);
    expect(cellSize(picture, 1.14, 1, current)).toBe(current);
    expect(cellSize(picture, 0.87, 1, current)).toBe(current);
    expect(cellSize(picture, 1.2, 1, current)).toEqual({ width: 120, height: 168 });
    expect(cellSize({ width: 140, height: 100 }, 1, 1, current)).toEqual({ width: 140, height: 100 });
  });
});

describe("盒子的名字", () => {
  /** 每个字宽 0.6，中文宽 1 */
  const measure = (text: string) => [...text].reduce((sum, c) => sum + (c > "⺀" ? 1 : 0.6), 0);
  const fit = (name: string, type: string | null, room: number, font = 10) => fitTitle(name, type, room, font, { typeRatio: 0.9, gap: 0.4, measure });

  it("缩小时字号反过来放大，屏幕上不小于 10 像素", () => {
    expect(titleFont(13, 1)).toBe(13);
    expect(titleFont(13, 0.8)).toBe(13);
    for (const scale of [0.7, 0.5, 0.33, 0.25]) {
      expect(titleFont(13, scale) * scale).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(titleFont(13, scale) * scale).toBeLessThan(10.51);
    }
  });

  it("放不下先去掉类型，再用省略号", () => {
    // haloW 30，类型 27，中间 4
    expect(fit("haloW", "float", 61)).toEqual({ name: "haloW", type: true });
    expect(fit("haloW", "float", 60)).toEqual({ name: "haloW", type: false });
    expect(fit("haloW", "float", 29)).toEqual({ name: "hal…", type: false });
    expect(fit("haloW", null, 30)).toEqual({ name: "haloW", type: false });
    expect(fit("haloW", "float", 1)).toEqual({ name: "h…", type: false });
  });

  it("带行号的截中间，行号留着；连行号都放不下才截后面", () => {
    expect(fit("循环 · 第 246 行", null, 200).name).toBe("循环 · 第 246 行");
    expect(fit("循环 · 第 246 行", null, 65).name).toBe("循环…246 行");
    expect(fit("循环 · 第 246 行", null, 55).name).toBe("循…246 行");
    expect(fit("循环 · 第 246 行", null, 30).name).toBe("循环…");
  });
});

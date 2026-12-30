import { describe as group, expect, it } from "vitest";
import { colorize, colorScale, describe, formatNumber, formatValue, longestRange, measure, RangeTracker, sameText, STRIPE_COLORS, zeroPosition, type PreviewType } from "./paint";

/** null 表示没走到 */
type Pixel = number[] | null;

function frame(pixels: Pixel[]): Float32Array {
  const values = new Float32Array(pixels.length * 4);
  pixels.forEach((pixel, i) => pixel && values.set([...pixel, 0, 0, 0].slice(0, 3).concat(1), i * 4));
  return values;
}
const floats = (...numbers: number[]) => frame(numbers.map((n) => [n]));

function paintOnce(type: PreviewType, values: Float32Array, width = values.length / 4) {
  const tracker = new RangeTracker(type);
  const stats = measure(values, type);
  tracker.update(stats, 0);
  const pixels = new Uint8ClampedArray(values.length);
  colorize(values, width, values.length / 4 / width, type, tracker.paint, pixels);
  const at = (i: number) => [...pixels.slice(i * 4, i * 4 + 3)];
  return { paint: tracker.paint, stats, at };
}

group("画法", () => {
  it("float 整个画面同一个数：显示数字", () => {
    const { paint, stats } = paintOnce("float", floats(32, 32, 32));
    expect(paint.mode).toBe("number");
    expect(sameText(stats, paint)).toBe("32");
  });

  it("float 有正有负：零白、负蓝、正红，两边同一个尺度，零线黑", () => {
    const { paint, at } = paintOnce("float", floats(-1, -1, 4, 4));
    expect(paint).toMatchObject({ mode: "diverging", a: 4 });
    expect(at(1)).toEqual([0, 0, 0]);
    expect(at(2)).toEqual([235, 33, 28]);
    const [r, , b] = at(0);
    expect(b).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(190); // −1 只有四分之一深
  });

  it("float 不跨零：灰度，小的黑、大的白", () => {
    const { paint, at } = paintOnce("float", floats(2, 3, 4));
    expect(paint).toEqual({ mode: "gray", a: 2, b: 4 });
    expect([at(0), at(2)]).toEqual([[0, 0, 0], [255, 255, 255]]);
    expect(paintOnce("float", floats(-4, -2)).paint).toEqual({ mode: "gray", a: -4, b: -2 });
  });

  it("个别极端值不带偏尺度，但有没有负数看真正的最小值", () => {
    const values = Array.from({ length: 200 }, (_, i) => i / 200);
    values[0] = 1000;
    expect(paintOnce("float", floats(...values)).paint.b).toBeLessThan(1);
    values[1] = -0.001;
    expect(paintOnce("float", floats(...values)).paint.mode).toBe("diverging");
  });

  it("大片背景里的小图形：两个分位数相等，尺度用真正的两头", () => {
    const values = Array<number>(200).fill(0);
    values[100] = 5;
    expect(paintOnce("float", floats(...values)).paint).toEqual({ mode: "gray", a: 0, b: 5 });
  });

  it("vec2：没有负数是 x 红 y 绿，各除以自己的最大值（不到 1 按 1）；有负数是方向和长度", () => {
    const { paint, at } = paintOnce("vec2", frame([[0, 0], [800, 0.5]]));
    expect(paint).toEqual({ mode: "positive", a: 800, b: 1 });
    expect(at(1)).toEqual([255, 128, 0]);
    const signed = paintOnce("vec2", frame([[-1, 0], [2, 0], [0, 0]]));
    expect(signed.paint).toMatchObject({ mode: "direction", a: 2 });
    expect([signed.at(0), signed.at(1), signed.at(2)]).toEqual([[0, 128, 128], [255, 0, 0], [0, 0, 0]]);
    const same = paintOnce("vec2", frame([[0.5, 2], [0.5, 2]]));
    expect(sameText(same.stats, same.paint)).toBe("(0.5, 2)");
  });

  it("vec3、vec4 直接当颜色，整个画面同一个数也一样", () => {
    const { paint, stats, at } = paintOnce("vec4", frame([[1, 0.5, -1], [1, 0.5, -1]]));
    expect(paint.mode).toBe("color");
    expect(sameText(stats, paint)).toBeNull();
    expect(at(0)).toEqual([255, 128, 0]);
  });

  it("NaN、无穷大是品红，不参与范围；没走到的是斜条纹", () => {
    const { paint, at } = paintOnce("float", frame([[1], [NaN], [Infinity], null, [3]]));
    expect(paint).toMatchObject({ a: 1, b: 3 });
    expect([at(1), at(2)]).toEqual([[255, 0, 255], [255, 0, 255]]);
    expect(STRIPE_COLORS.map((c) => Math.round(c * 255))).toContain(at(3)[0]);
  });

  it("走到的地方全是同一个数：深灰底加斜条纹，数字照样有", () => {
    const { paint, stats, at } = paintOnce("float", frame([[7], null, [7]]));
    expect(sameText(stats, paint)).toBe("7");
    expect(at(0)).toEqual(at(2));
    expect(at(1)).not.toEqual(at(0));
  });

  it("第一行是画面最下面一行", () => {
    const { at } = paintOnce("float", floats(0, 1), 1);
    expect([at(0)[0], at(1)[0]]).toEqual([255, 0]);
  });
});

group("悬浮窗的配色和色带", () => {
  const dark = (...numbers: number[]) => {
    const { paint, stats } = paintOnce("float", floats(...numbers));
    const pixels = new Uint8ClampedArray(numbers.length * 4);
    colorize(floats(...numbers), numbers.length, 1, "float", paint, pixels, true);
    const pick = (from: Uint8ClampedArray, i: number) => [...from.slice(i * 4, i * 4 + 3)];
    return { paint, stats, at: (i: number) => pick(pixels, i), scale: (i: number, width: number) => pick(colorScale(stats.min[0], stats.max[0], paint, width), i) };
  };

  it("跨过 0：零黑、正橙、负蓝，两边同一个比例尺，没有零线", () => {
    const { at } = dark(-1, 0, 1, 4);
    expect(at(1)).toEqual([0, 0, 0]);
    expect(at(3)).toEqual([255, 140, 26]);
    // 1 和 −1 都只有四分之一亮，−1 不会因为是最小的就拉满
    expect(at(2)).toEqual([64, 35, 6]);
    expect(at(0)).toEqual([10, 32, 64]);
  });

  it("不跨 0：和原来的灰度一样", () => {
    for (const numbers of [[2, 3, 4], [-4, -3, -2], [0, 1, 2]]) {
      const { at, stats, paint } = dark(...numbers);
      const old = paintOnce("float", floats(...numbers));
      numbers.forEach((_, i) => expect(at(i)).toEqual(old.at(i)));
      expect(zeroPosition(stats, paint)).toBeNull();
    }
  });

  it("色带的颜色和图里同一个数的颜色一样，0 的位置按比例", () => {
    const { at, scale, stats, paint } = dark(-1, 0, 1, 4);
    [0, 1, 2, 5].forEach((step, i) => expect(scale(step, 6)).toEqual(at(i)));
    expect(zeroPosition(stats, paint)).toBeCloseTo(0.2);
  });
});

group("范围随时间变", () => {
  const update = (tracker: RangeTracker, t: number, ...numbers: number[]) => {
    tracker.update(measure(floats(...numbers), "float"), t);
    return tracker.paint;
  };

  it("变大立刻跟上，变小大约 1 秒收完", () => {
    const tracker = new RangeTracker("float");
    update(tracker, 0, 0, 1);
    expect(update(tracker, 0.1, 0, 10).b).toBe(10);
    const soon = update(tracker, 0.2, 0, 1).b;
    expect(soon).toBeGreaterThan(6);
    expect(soon).toBeLessThan(10);
    for (let t = 0.3; t <= 1.3; t += 0.1) update(tracker, t, 0, 1);
    expect(tracker.paint.b).toBeLessThan(1.6);
  });

  it("画法只往一个方向换：画过图不再变回数字，出现过负数一直按有负数画", () => {
    const tracker = new RangeTracker("float");
    expect(update(tracker, 0, 5, 5).mode).toBe("number");
    expect(update(tracker, 1, 5, 6).mode).toBe("gray");
    expect(update(tracker, 2, 5, 5).mode).toBe("gray");
    expect(update(tracker, 3, -1, 5).mode).toBe("diverging");
    expect(update(tracker, 4, 1, 5).mode).toBe("diverging");
  });

  it("还是数字的时候出现过负数也记得", () => {
    const tracker = new RangeTracker("float");
    update(tracker, 0, -1, -1);
    expect(update(tracker, 1, 1, 2).mode).toBe("diverging");
  });

  it("一帧都没走到：保持原来的", () => {
    const tracker = new RangeTracker("float");
    update(tracker, 0, 0, 3);
    tracker.update(measure(frame([null, null]), "float"), 5);
    expect(tracker.paint).toEqual({ mode: "gray", a: 0, b: 3 });
  });
});

group("文字", () => {
  it("最多 3 位有效数字，太大太小用科学计数法", () => {
    expect([32, 858, 0.30000001, -0.6, 1234.5, 1.6449, 0, 123456, 0.0000123, -Infinity, NaN].map(formatNumber)).toEqual([
      "32", "858", "0.3", "−0.6", "1230", "1.64", "0", "1.23e5", "1.23e−5", "−∞", "NaN",
    ]);
    expect(formatValue([-0.6, 0.8])).toBe("(−0.6, 0.8)");
  });

  it("内容面板：真正的最小值最大值，走到多少", () => {
    const text = (type: PreviewType, pixels: Pixel[]) => describe(measure(frame(pixels), type), type);
    expect(text("float", [[-0.3], [1.64]])).toEqual(["范围 −0.3 到 1.64"]);
    expect(text("float", [[32], [32]])).toEqual(["整个画面都是 32"]);
    expect(text("float", [[32], null])).toEqual(["走到的地方都是 32", "走到 50%"]);
    expect(text("vec2", [[0, 1], [2, 3]])).toEqual(["x 范围 0 到 2", "y 范围 1 到 3"]);
    expect(text("vec3", [[0, 1, 2]])).toEqual([]);
    expect(text("vec3", [[0, 1, 2], null, null])).toEqual(["走到 33%"]);
    expect(text("float", [null])).toEqual(["没走到"]);
  });

  it("留宽度用的那一行，不比真的范围短", () => {
    const longest = (type: PreviewType, pixels: Pixel[]) => Math.max(...describe(measure(frame(pixels), type), type).map((line) => line.length));
    for (const n of [1.23e-10, 8.76e-5, 0.00123, 0.123, 12.34, 1234.5, 98765.4, 1.23e10, 1.23e38]) {
      expect(longest("float", [[-n], [-n / 3]])).toBeLessThanOrEqual(longestRange("float").length);
      expect(longest("vec2", [[-n, -n], [-n / 3, -n / 3]])).toBeLessThanOrEqual(longestRange("vec2").length);
    }
  });
});

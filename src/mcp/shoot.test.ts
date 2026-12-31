import { describe, expect, it } from "vitest";
import { shootArgs, sourceRef } from "./args";
import { MAX_SIDE, frameSize } from "./sheet";
import { modelNotes, rowLabel } from "./shoot";

describe("拍的参数", () => {
  it("什么都不给：当前标签、1.3 秒、一行、320 宽、预览的比例", () => {
    const args = shootArgs({});
    expect(args.from).toEqual({ kind: "tab", id: undefined });
    expect(args).toMatchObject({ times: [1.3], rows: [{ label: null, params: {}, mouse: undefined }], width: 320, aspect: null });
    expect(args.images.size).toBe(0);
  });

  it("单看都合规、乘起来超过 16 帧：不拍，说清几行乘几列", () => {
    const rows = [{}, {}, {}];
    expect(() => shootArgs({ rows, times: [0, 1, 2, 3, 4, 5] })).toThrow("3 行 × 6 列是 18 帧");
    expect(shootArgs({ rows: [{}, {}], times: [0, 1, 2, 3, 4, 5, 6, 7] }).times).toHaveLength(8);
    expect(() => shootArgs({ times: [0, 1, 2, 3, 4, 5, 6, 7, 8] })).toThrow("times");
    expect(() => shootArgs({ rows: [{}, {}, {}, {}, {}] })).toThrow("rows");
    expect(() => shootArgs({ times: [-1] })).toThrow("times");
  });

  it("params 里的数字和布尔都当文字；mouse 出了 0..1 不行", () => {
    expect(shootArgs({ rows: [{ params: { A: 0, B: true, C: "x" }, mouse: [0.5, 1] }] }).rows[0]).toEqual({
      label: null,
      params: { A: "0", B: "true", C: "x" },
      mouse: [0.5, 1],
    });
    expect(() => shootArgs({ rows: [{ mouse: [2, 0] }] })).toThrow("mouse");
  });

  it("images：只写路径时是 clamp、linear；null 是空槽；槽号、扩展名、相对路径不对都报错", () => {
    const { images } = shootArgs({ images: { "0": "D:\\a.png", "1": null, "2": { path: "/b.JPG", wrap: "repeat", filter: "nearest" } } });
    expect([...images]).toEqual([
      [0, { path: "D:\\a.png", wrap: "clamp", filter: "linear" }],
      [1, null],
      [2, { path: "/b.JPG", wrap: "repeat", filter: "nearest" }],
    ]);
    expect(() => shootArgs({ images: { "4": null } })).toThrow("没有 4");
    expect(() => shootArgs({ images: { "0": "D:\\a.psd" } })).toThrow("不是图片");
    expect(() => shootArgs({ images: { "0": "a.png" } })).toThrow("绝对路径");
  });

  it("tab、code、file 最多给一个；Unity 的 .shader 不行", () => {
    expect(() => sourceRef({ tab: 1, code: "x" })).toThrow("只能给一个");
    expect(sourceRef({ file: "D:\\x\\a.FRAG" })).toEqual({ kind: "file", path: "D:\\x\\a.FRAG" });
    expect(() => sourceRef({ file: "D:\\x\\a.shader" })).toThrow("不是着色器文件");
    expect(() => sourceRef({ file: "a.glsl" })).toThrow("绝对路径");
    expect(() => sourceRef({ code: "  " })).toThrow("空的");
  });

  it("width、aspect 超出范围", () => {
    expect(() => shootArgs({ width: 100 })).toThrow("128 到 1024");
    expect(() => shootArgs({ aspect: 0 })).toThrow("aspect");
  });
});

describe("每帧画多大", () => {
  it("放得下就按要的宽度", () => {
    expect(frameSize({ cols: 4, rows: 4, labels: true }, 320, 16 / 9)).toEqual({ width: 320, height: 180 });
  });

  it("放不下就按比例变小，整张图长边不超过上限", () => {
    for (const cols of [1, 2, 5, 8]) {
      for (const rows of [1, 2, 4]) {
        for (const aspect of [0.05, 0.5, 1, 2.35, 20]) {
          for (const labels of [true, false]) {
            const { width, height } = frameSize({ cols, rows, labels }, 1024, aspect);
            expect(cols * width + (cols - 1) * 4).toBeLessThanOrEqual(MAX_SIDE);
            expect(rows * (height + (labels ? 26 : 0)) + (rows - 1) * 4).toBeLessThanOrEqual(MAX_SIDE);
            expect(Math.abs(width - height * aspect)).toBeLessThanOrEqual(Math.max(1, aspect));
          }
        }
      }
    }
  });
});

describe("画的是 3D 模型", () => {
  const { rows } = shootArgs({ rows: [{ params: { P: "0.5" }, mouse: [0.5, 0.5] }, {}] });

  it("写明用的模型和视角；给了鼠标说明不适用，行的标注里也不写鼠标", () => {
    expect(modelNotes(true, rows)).toEqual([expect.stringContaining("球，从正面向左偏 30°、俯视 20°"), expect.stringContaining("鼠标不适用")]);
    expect(modelNotes(true, [rows[1]])).toHaveLength(1);
    expect(rowLabel(rows[0], 0, true)).toBe("P = 0.5");
  });

  it("画平面时和以前一样", () => {
    expect(modelNotes(false, rows)).toEqual([]);
    expect(rowLabel(rows[0], 0, false)).toBe("P = 0.5，鼠标 0.5, 0.5");
  });
});

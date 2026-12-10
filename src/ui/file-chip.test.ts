import { describe, expect, it } from "vitest";
import { ICON_COLORS, chipColor, chipLetter } from "./file-chip";

describe("文件图标的后备方块", () => {
  it("取名字的首字，大写，不算开头的符号", () => {
    expect(chipLetter("aurora.glsl")).toBe("A");
    expect(chipLetter("_x.glsl")).toBe("X");
    expect(chipLetter("2d-noise.frag")).toBe("2");
    expect(chipLetter("未命名")).toBe("未");
    expect(chipLetter("火焰.glsl")).toBe("火");
    expect(chipLetter("...")).toBe("?");
  });

  it("颜色只看文件名：同一个名字每次一样，不分大小写，是 6 个图标色之一", () => {
    expect(chipColor("aurora.glsl")).toBe(chipColor("aurora.glsl"));
    expect(chipColor("Aurora.GLSL")).toBe(chipColor("aurora.glsl"));
    for (const name of ["a", "未命名", "wave10.frag", ""]) expect(ICON_COLORS).toContain(chipColor(name));
  });

  it("不同的名字能分到不同的颜色（6 个都用得上）", () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => chipColor(`shader-${i}.glsl`)));
    expect(used.size).toBe(ICON_COLORS.length);
  });
});

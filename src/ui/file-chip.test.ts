import { describe, expect, it } from "vitest";
import { chipHue, chipLetters } from "./file-chip";

describe("文件小部件的彩色方块", () => {
  it("取文件名前两个字母，大写，不算扩展名和符号", () => {
    expect(chipLetters("aurora.glsl")).toBe("AU");
    expect(chipLetters("wave2.frag")).toBe("WA");
    expect(chipLetters("_x.glsl")).toBe("X");
    expect(chipLetters("mix-color")).toBe("MI");
    expect(chipLetters("a.glsl")).toBe("A");
  });

  it("中文开头只放一个字；什么字母都没有时放问号", () => {
    expect(chipLetters("未命名")).toBe("未");
    expect(chipLetters("火焰.glsl")).toBe("火");
    expect(chipLetters("a火.glsl")).toBe("A");
    expect(chipLetters("...")).toBe("?");
  });

  it("颜色只看文件名：同一个名字每次一样，不分大小写，落在 0～359", () => {
    expect(chipHue("aurora.glsl")).toBe(chipHue("aurora.glsl"));
    expect(chipHue("Aurora.GLSL")).toBe(chipHue("aurora.glsl"));
    expect(chipHue("aurora.glsl")).not.toBe(chipHue("plasma.fsh"));
    for (const name of ["a", "未命名", "wave10.frag", ""]) {
      const hue = chipHue(name);
      expect(Number.isInteger(hue) && hue >= 0 && hue < 360).toBe(true);
    }
  });
});

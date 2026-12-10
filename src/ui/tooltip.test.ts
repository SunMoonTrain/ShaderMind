import { describe, expect, it } from "vitest";
import { splitTip } from "./tooltip";

describe("悬停提示里的快捷键", () => {
  it("末尾括号里的快捷键拆成按键", () => {
    expect(splitTip("设置 (Ctrl+,)")).toEqual({ label: "设置", keys: ["Ctrl", ","] });
    expect(splitTip("另存为 (Ctrl+Shift+S)")).toEqual({ label: "另存为", keys: ["Ctrl", "Shift", "S"] });
    expect(splitTip("暂停 / 继续 (空格)")).toEqual({ label: "暂停 / 继续", keys: ["空格"] });
    expect(splitTip("上一级文件夹 (Backspace)")).toEqual({ label: "上一级文件夹", keys: ["Backspace"] });
    expect(splitTip("关闭 (Esc)")).toEqual({ label: "关闭", keys: ["Esc"] });
  });

  it("括号里不是快捷键的原样显示", () => {
    expect(splitTip("搜索文件名（含子文件夹）")).toEqual({ label: "搜索文件名（含子文件夹）", keys: [] });
    expect(splitTip("画布比例（宽:高），模拟特效所贴面片的形状").keys).toEqual([]);
    expect(splitTip("最小化")).toEqual({ label: "最小化", keys: [] });
  });

  it("多行的提示只认最后的括号", () => {
    expect(splitTip("C:\\a\\b.glsl\n双击重命名")).toEqual({ label: "C:\\a\\b.glsl\n双击重命名", keys: [] });
  });
});

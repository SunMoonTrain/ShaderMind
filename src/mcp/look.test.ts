import { describe, expect, it } from "vitest";
import type { SlotInfo } from "../channels";
import { look, type LookState, type TabInfo } from "./look";

const tab = (id: number, extra: Partial<TabInfo> = {}): TabInfo => ({
  id,
  name: `t${id}.glsl`,
  path: `D:\\t${id}.glsl`,
  dirty: false,
  active: false,
  claude: false,
  source: `// ${id}`,
  ...extra,
});
const empty: SlotInfo = { path: null, image: null, width: 1, height: 1, wrap: "repeat", filter: "linear" };
const image = {} as HTMLImageElement;

const state = (extra: Partial<LookState> = {}): LookState => ({
  version: "1.2.3",
  dev: false,
  course: false,
  tabs: [tab(1), tab(4, { active: true, dirty: true }), tab(5, { name: "冰冻", path: null, claude: true })],
  compile: { kind: "done", diagnostics: [] },
  slots: [{ ...empty, path: "D:\\a.png", image, width: 432, height: 274, wrap: "clamp" }, { ...empty, path: "D:\\没了.png" }, empty, empty],
  preview: { width: 800, height: 600, time: 1.234, paused: true, model: null },
  ...extra,
});

describe("看", () => {
  it("列出所有标签，写明当前的、没保存的、Claude 放的", () => {
    const text = look(state(), undefined, true);
    expect(text).toContain("ShaderMind 1.2.3，现在是自由模式");
    expect(text).toContain("- 1「t1.glsl」：D:\\t1.glsl，没有没保存的改动");
    expect(text).toContain("- 4「t4.glsl」（当前）：D:\\t4.glsl，有没保存的改动");
    expect(text).toContain("- 5「冰冻」：Claude 放的，还没存成文件，用户没改过");
    expect(text).toContain("「t4.glsl」的编译：通过");
    expect(text).toContain("```glsl\n// 4\n```");
    expect(text).toContain("预览：800×600，iTime 1.23 秒，暂停着");
  });

  it("画的是 3D 模型时写明模型和视角，并说明拍照固定用默认的", () => {
    const { preview } = state();
    const text = look(state({ preview: { ...preview, model: "圆环，正对正面、平视，距离是默认的 1 倍" } }), undefined, false);
    expect(text).toContain("暂停着。画的是 3D 模型：圆环，正对正面、平视，距离是默认的 1 倍（shadermind_shoot 拍的固定是球和默认视角）");
    expect(look(state(), undefined, false)).not.toContain("3D 模型");
  });

  it("纹理槽：有图的、读不出来的、空的分开写", () => {
    const text = look(state(), undefined, false);
    expect(text).toContain("- iChannel0：D:\\a.png，432×274，clamp，linear");
    expect(text).toContain("- iChannel1：读不出来：D:\\没了.png");
    expect(text).toContain("- iChannel2：空");
    expect(text).not.toContain("```");
  });

  it("编译情况的四种说法", () => {
    const diagnostics = [
      { severity: "error" as const, line: 7, message: "'foo' : undeclared identifier", raw: "" },
      { severity: "warning" as const, line: 2, message: "小心", raw: "" },
    ];
    expect(look(state({ compile: { kind: "done", diagnostics } }), 4, false)).toContain(
      "没通过\n- 错误，第 7 行：'foo' : undeclared identifier\n- 警告，第 2 行：小心",
    );
    expect(look(state({ compile: { kind: "stale" } }), 4, false)).toContain("还没编完");
    expect(look(state({ compile: { kind: "gpuLost" } }), 4, false)).toContain("显卡刚重置");
  });

  it("别的标签写没编译，给的是那个标签的代码；课程模式里照样报告", () => {
    const text = look(state({ course: true }), 5, true);
    expect(text).toContain("「冰冻」的编译：没编译");
    expect(text).toContain("// 5");
    expect(text).toContain("课程模式");
  });

  it("编号写错时说有哪些标签", () => {
    expect(() => look(state(), 9, true)).toThrow(/没有 9 号标签[\s\S]*4「t4\.glsl」/);
  });
});

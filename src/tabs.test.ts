import { describe, expect, it } from "vitest";
import {
  MAX_TABS,
  activeAfterClose,
  cycleIndex,
  defaultFileName,
  fileNameError,
  openTabConflict,
  placeFromClaude,
  renamedPath,
  samePath,
  sanitizeTabs,
  stemSelection,
  tabNameError,
} from "./tabs";

const legacy = { source: "void main(){}", shaderPath: "D:\\a.glsl" };

describe("恢复配置里的标签", () => {
  it("旧配置没有 tabs：用 source / shaderPath 开一个标签", () => {
    expect(sanitizeTabs({}, legacy)).toEqual({
      tabs: [{ path: "D:\\a.glsl", source: "void main(){}", dirty: false, cursor: 0 }],
      activeTab: 0,
    });
  });

  it("正常的配置原样恢复，包括没保存的标签和光标", () => {
    const tabs = [
      { path: "D:\\a.glsl", source: "a", dirty: false, cursor: 1 },
      { path: null, source: "b", dirty: true, cursor: 0 },
    ];
    expect(sanitizeTabs({ tabs, activeTab: 1 }, legacy)).toEqual({ tabs, activeTab: 1 });
  });

  it("坏掉的条目丢掉，activeTab 跟着挪到原来那个标签", () => {
    const result = sanitizeTabs(
      { tabs: [null, { source: 1 }, { path: "x.glsl", source: "x" }, { path: "y.glsl", source: "y", cursor: -5 }], activeTab: 3 },
      legacy,
    );
    expect(result.tabs.map((t) => t.path)).toEqual(["x.glsl", "y.glsl"]);
    expect(result.tabs[1].cursor).toBe(0);
    expect(result.activeTab).toBe(1);
  });

  it("同一个文件开了两次只留第一个（路径不分大小写）；指向重复项的 activeTab 落到留下的那个", () => {
    const result = sanitizeTabs(
      { tabs: [{ path: "D:\\A.glsl", source: "1" }, { path: "d:/a.glsl", source: "2" }, { path: null, source: "3" }, { path: null, source: "4" }], activeTab: 1 },
      legacy,
    );
    expect(result.tabs.map((t) => t.source)).toEqual(["1", "3", "4"]);
    expect(result.activeTab).toBe(0);
  });

  it("一个合法的都没有：退回旧字段；activeTab 不对：停在第一个", () => {
    expect(sanitizeTabs({ tabs: [1, "x"] }, legacy).tabs[0].path).toBe("D:\\a.glsl");
    expect(sanitizeTabs({ tabs: [{ source: "a" }], activeTab: 7 }, legacy).activeTab).toBe(0);
  });

  it("最多恢复 MAX_TABS 个；源码经过迁移函数", () => {
    const many = Array.from({ length: MAX_TABS + 5 }, (_, i) => ({ path: `${i}.glsl`, source: "old" }));
    const result = sanitizeTabs({ tabs: many }, legacy, (s) => (s === "old" ? "new" : s));
    expect(result.tabs).toHaveLength(MAX_TABS);
    expect(result.tabs[0].source).toBe("new");
  });
});

describe("关标签、换标签", () => {
  it("关的不是当前的：当前的不变", () => {
    expect(activeAfterClose(3, 2, 0)).toBe(1);
    expect(activeAfterClose(3, 0, 2)).toBe(0);
  });

  it("关的是当前的：停在右边，没有右边停在左边", () => {
    expect(activeAfterClose(3, 1, 1)).toBe(1);
    expect(activeAfterClose(3, 2, 2)).toBe(1);
  });

  it("关掉最后一个：-1", () => {
    expect(activeAfterClose(1, 0, 0)).toBe(-1);
  });

  it("Ctrl+Tab 首尾相接", () => {
    expect(cycleIndex(3, 2, 1)).toBe(0);
    expect(cycleIndex(3, 0, -1)).toBe(2);
    expect(cycleIndex(0, 0, 1)).toBe(0);
  });
});

describe("重命名", () => {
  it("文件夹不变，分隔符沿用原来的；没写扩展名沿用原来的", () => {
    expect(renamedPath("D:\\shaders\\a.glsl", "wave.frag")).toBe("D:\\shaders\\wave.frag");
    expect(renamedPath("/home/u/a.glsl", "wave")).toBe("/home/u/wave.glsl");
    expect(renamedPath("a.glsl", ".hidden")).toBe(".hidden.glsl");
  });

  it("文件名检查：空的、带非法字符的、以点结尾的、保留名都不行", () => {
    expect(fileNameError("wave.glsl")).toBeNull();
    expect(fileNameError("  ")).not.toBeNull();
    expect(fileNameError(" a.glsl")).not.toBeNull();
    expect(fileNameError("a/b.glsl")).not.toBeNull();
    expect(fileNameError("a?.glsl")).not.toBeNull();
    expect(fileNameError("a.")).not.toBeNull();
    expect(fileNameError("..")).not.toBeNull();
    expect(fileNameError("CON")).not.toBeNull();
    expect(fileNameError("nul.glsl")).not.toBeNull();
    expect(fileNameError("console.glsl")).toBeNull();
  });

  it("新路径已经在别的标签里打开着：冲突；自己（只改大小写）不算", () => {
    const paths = ["D:\\a.glsl", null, "D:\\b.glsl"];
    expect(openTabConflict(paths, 0, "d:\\B.glsl")).not.toBeNull();
    expect(openTabConflict(paths, 0, "D:\\A.glsl")).toBeNull();
    expect(openTabConflict(paths, 0, "D:\\c.glsl")).toBeNull();
  });

  it("路径比较不分大小写和斜杠方向", () => {
    expect(samePath("D:/x/A.glsl", "d:\\x\\a.glsl")).toBe(true);
    expect(samePath("D:/x/a.glsl", "D:/y/a.glsl")).toBe(false);
  });

  it("输入框默认选中扩展名前面那段", () => {
    expect(stemSelection("wave.glsl")).toEqual([0, 4]);
    expect(stemSelection("wave")).toEqual([0, 4]);
    expect(stemSelection(".hidden")).toEqual([0, 7]);
  });
});

describe("Claude 放进来的标签", () => {
  const mark = (given: string, shown: string, seq: number, source = "a") => ({ given, shown, source, seq });
  const mine = (name: string) => ({ name, keep: true });
  const put = (given: string, shown: string, seq: number, keep = false) => ({ name: shown, claude: mark(given, shown, seq), keep });

  it("没有同名的：新开，叫 Claude 给的名字；被用户自己的标签占了就加 2", () => {
    expect(placeFromClaude("冰冻", [mine("未命名"), mine("冰冻.glsl")])).toEqual({ given: "冰冻", shown: "冰冻" });
    expect(placeFromClaude("冰冻.glsl", [mine("冰冻.glsl")])).toEqual({ given: "冰冻.glsl", shown: "冰冻.glsl 2" });
  });

  it("上次放的没人动过：更新它", () => {
    expect(placeFromClaude("冰冻", [mine("a.glsl"), put("冰冻", "冰冻", 1)])).toEqual({ update: 1 });
  });

  it("改过的不动，另开「冰冻 2」；再放时更新「冰冻 2」，不会有「冰冻 3」", () => {
    const first = put("冰冻", "冰冻", 1, true);
    expect(placeFromClaude("冰冻", [first])).toEqual({ given: "冰冻", shown: "冰冻 2" });
    expect(placeFromClaude("冰冻", [first, put("冰冻", "冰冻 2", 2)])).toEqual({ update: 1 });
    // 用显示的名字来找也行
    expect(placeFromClaude("冰冻 2", [first, put("冰冻", "冰冻 2", 2)])).toEqual({ update: 1 });
  });

  it("用「冰冻 2」来放、它又改过：新的叫「冰冻 3」，不叫「冰冻 2 2」", () => {
    const tabs = [put("冰冻", "冰冻", 1, true), put("冰冻", "冰冻 2", 2, true)];
    expect(placeFromClaude("冰冻 2", tabs)).toEqual({ given: "冰冻", shown: "冰冻 3" });
  });

  it("只看最后放的那个，不是最右边的；用最小的没被占的数", () => {
    const tabs = [put("冰冻", "冰冻 3", 5), put("冰冻", "冰冻", 1), mine("冰冻 2")];
    expect(placeFromClaude("冰冻", tabs)).toEqual({ update: 0 });
    expect(placeFromClaude("冰冻", [put("冰冻", "冰冻 3", 5, true), put("冰冻", "冰冻", 1)])).toEqual({ given: "冰冻", shown: "冰冻 2" });
  });

  it("名字要一模一样：大小写、多一个字都不算同名", () => {
    expect(placeFromClaude("Ice", [put("ice", "ice", 1)])).toEqual({ given: "Ice", shown: "Ice" });
  });

  it("名字空的、太长、带换行都不行", () => {
    expect(tabNameError("")).toMatch("空");
    expect(tabNameError("冰".repeat(60))).toBeNull();
    expect(tabNameError("冰".repeat(61))).toMatch("60");
    expect(tabNameError("a\nb")).toMatch("换行");
  });

  it("另存为的默认文件名：不能用的字符换成空格，补上扩展名", () => {
    expect(defaultFileName("冰冻 2")).toBe("冰冻 2.glsl");
    expect(defaultFileName("a/b:c")).toBe("a b c.glsl");
    expect(defaultFileName("v1.2")).toBe("v1.2.glsl");
    expect(defaultFileName("水面.frag")).toBe("水面.frag");
    expect(defaultFileName("??")).toBe("shader.glsl");
    expect(defaultFileName("con")).toBe("shader.glsl");
  });

  it("存进配置再读回来：标记都在；改没改过按内容算；有文件的、坏掉的标记不要", () => {
    const claude = mark("冰冻", "冰冻 2", 3);
    const read = (tab: object) => sanitizeTabs({ tabs: [tab], activeTab: 0 }, legacy).tabs[0];
    expect(read({ path: null, source: "a", dirty: true, cursor: 0, claude })).toEqual({ path: null, source: "a", dirty: false, cursor: 0, claude });
    expect(read({ path: null, source: "b", dirty: false, cursor: 0, claude }).dirty).toBe(true);
    expect(read({ path: "D:\\x.glsl", source: "a", dirty: false, cursor: 0, claude }).claude).toBeUndefined();
    const broken = read({ path: null, source: "b", dirty: true, cursor: 0, claude: { given: "x" } });
    expect(broken.claude).toBeUndefined();
    expect(broken.dirty).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import {
  EXPLORER_WIDTH,
  dirLabel,
  dirOf,
  isInside,
  isRoot,
  isShaderFile,
  joinPath,
  matchName,
  moveError,
  parentDir,
  remapPath,
  sanitizeExplorer,
  searchIndex,
  toItems,
  uniqueName,
  walkDir,
  type DirEntry,
  type IndexEntry,
} from "./explorer";

describe("parentDir", () => {
  it("Windows 盘符路径", () => {
    expect(parentDir("C:\\a\\b")).toBe("C:\\a");
    expect(parentDir("C:\\a")).toBe("C:\\");
    expect(parentDir("C:\\")).toBeNull();
    expect(parentDir("C:")).toBeNull();
    expect(parentDir("D:/x/y/")).toBe("D:/x");
  });

  it("POSIX 路径", () => {
    expect(parentDir("/home/me/shaders")).toBe("/home/me");
    expect(parentDir("/home")).toBe("/");
    expect(parentDir("/")).toBeNull();
    expect(parentDir("/a//")).toBe("/");
  });

  it("UNC 共享的根不能再往上", () => {
    expect(parentDir("\\\\srv\\share\\fx\\a")).toBe("\\\\srv\\share\\fx");
    expect(parentDir("\\\\srv\\share\\fx")).toBe("\\\\srv\\share\\");
    expect(parentDir("\\\\srv\\share")).toBeNull();
    expect(parentDir("\\\\srv\\share\\")).toBeNull();
  });

  it("相对路径到头了返回 null", () => {
    expect(parentDir("a/b")).toBe("a");
    expect(parentDir("a")).toBeNull();
  });

  it("isRoot / dirOf", () => {
    expect(isRoot("C:\\")).toBe(true);
    expect(isRoot("/")).toBe(true);
    expect(isRoot("C:\\Users")).toBe(false);
    expect(dirOf("C:\\fx\\wave.glsl")).toBe("C:\\fx");
    expect(dirOf("/fx/wave.glsl")).toBe("/fx");
  });
});

describe("joinPath / dirLabel", () => {
  it("分隔符跟着文件夹走，根后面不重复加", () => {
    expect(joinPath("C:\\fx", "a.glsl")).toBe("C:\\fx\\a.glsl");
    expect(joinPath("C:\\", "fx")).toBe("C:\\fx");
    expect(joinPath("C:", "fx")).toBe("C:\\fx");
    expect(joinPath("/home/me", "fx")).toBe("/home/me/fx");
    expect(joinPath("/", "fx")).toBe("/fx");
    expect(joinPath("C:/fx/", "a")).toBe("C:/fx/a");
  });

  it("显示最后一段，根显示根本身", () => {
    expect(dirLabel("C:\\Users\\me\\shaders")).toBe("shaders");
    expect(dirLabel("C:\\Users\\me\\shaders\\")).toBe("shaders");
    expect(dirLabel("C:\\")).toBe("C:\\");
    expect(dirLabel("/")).toBe("/");
    expect(dirLabel("/home")).toBe("home");
  });
});

describe("toItems", () => {
  it("文件夹在前，按名字自然排序，不分大小写", () => {
    const items = toItems([
      { name: "wave10.glsl", dir: false },
      { name: "b", dir: true },
      { name: "Wave2.frag", dir: false },
      { name: "A", dir: true },
      { name: "notes.md", dir: false },
    ]);
    expect(items.map((i) => i.name)).toEqual(["A", "b", "notes.md", "Wave2.frag", "wave10.glsl"]);
  });

  it("按扩展名分类，去掉隐藏文件", () => {
    const items = toItems([
      { name: ".git", dir: true },
      { name: ".DS_Store", dir: false },
      { name: "x.GLSL", dir: false },
      { name: "y.png", dir: false },
      { name: "src.glsl", dir: true },
    ]);
    expect(items).toEqual([
      { name: "src.glsl", kind: "dir" },
      { name: "x.GLSL", kind: "shader" },
      { name: "y.png", kind: "other" },
    ]);
  });

  it("isShaderFile 沿用项目里的扩展名", () => {
    for (const name of ["a.glsl", "a.frag", "a.fs", "a.fsh", "a.txt", "A.FSH"]) expect(isShaderFile(name)).toBe(true);
    for (const name of ["a.vert", "glsl", ".glsl", "a.glsl.bak", "noext"]) expect(isShaderFile(name)).toBe(false);
  });
});

describe("sanitizeExplorer", () => {
  it("旧配置没有这些字段：展开、默认宽度、没有目录", () => {
    expect(sanitizeExplorer({})).toEqual({ explorerOpen: true, explorerWidth: EXPLORER_WIDTH.default, explorerDir: null });
  });

  it("宽度夹到范围里，坏值回落", () => {
    expect(sanitizeExplorer({ explorerWidth: 10 }).explorerWidth).toBe(EXPLORER_WIDTH.min);
    expect(sanitizeExplorer({ explorerWidth: 9999 }).explorerWidth).toBe(EXPLORER_WIDTH.max);
    expect(sanitizeExplorer({ explorerWidth: Number.NaN }).explorerWidth).toBe(EXPLORER_WIDTH.default);
    expect(sanitizeExplorer({ explorerWidth: "300" }).explorerWidth).toBe(EXPLORER_WIDTH.default);
  });

  it("折叠状态和目录照存的来", () => {
    expect(sanitizeExplorer({ explorerOpen: false, explorerDir: "C:\\fx" })).toMatchObject({ explorerOpen: false, explorerDir: "C:\\fx" });
    expect(sanitizeExplorer({ explorerOpen: "no", explorerDir: "" })).toMatchObject({ explorerOpen: true, explorerDir: null });
  });
});

describe("matchName", () => {
  it("不分大小写的包含，返回高亮范围", () => {
    expect(matchName("NOI", "value-noise.glsl")).toEqual({ start: 6, end: 9 });
    expect(matchName("  fbm ", "FBM.glsl")).toEqual({ start: 0, end: 3 });
    expect(matchName("xyz", "fbm.glsl")).toBeNull();
    expect(matchName("   ", "fbm.glsl")).toBeNull();
  });

  it("有 * 或 ? 时按通配符匹配整个名字，点和括号当普通字符", () => {
    expect(matchName("*.frag", "wave2.frag")).toEqual({ start: 0, end: 0 });
    expect(matchName("*.frag", "wave2.frag.bak")).toBeNull();
    expect(matchName("wave?.frag", "Wave2.FRAG")).not.toBeNull();
    expect(matchName("wave?.frag", "wave10.frag")).toBeNull();
    expect(matchName("a(1)*", "a(1).glsl")).not.toBeNull();
    expect(matchName("*.glsl", "aXglsl")).toBeNull();
  });
});

describe("searchIndex", () => {
  const entry = (name: string, rel = "", kind: IndexEntry["kind"] = "shader"): IndexEntry => ({
    name,
    kind,
    path: `/r/${rel ? rel + "/" : ""}${name}`,
    rel,
    depth: rel ? rel.split("/").length : 0,
  });

  it("名字相同的最前，然后开头匹配的，再按层数", () => {
    const index = [
      entry("my-noise.glsl"),
      entry("noise-deep.glsl", "a/b"),
      entry("noise.glsl", "lib"),
      entry("noise", "", "dir"),
      entry("noise-top.glsl"),
    ];
    expect(searchIndex(index, "noise").results.map((r) => r.path)).toEqual([
      "/r/noise",
      "/r/noise-top.glsl",
      "/r/lib/noise.glsl",
      "/r/a/b/noise-deep.glsl",
      "/r/my-noise.glsl",
    ]);
  });

  it("超过上限只返回前面的，total 是总数", () => {
    const index = Array.from({ length: 30 }, (_, i) => entry(`fx${i}.glsl`));
    const { results, total } = searchIndex(index, "fx", 10);
    expect(results).toHaveLength(10);
    expect(total).toBe(30);
    expect(results[0].name).toBe("fx0.glsl");
    expect(results[2].name).toBe("fx2.glsl");
  });
});

describe("walkDir", () => {
  const tree: Record<string, DirEntry[]> = {
    "/fx": [
      { name: "a.glsl", dir: false },
      { name: "sub", dir: true },
      { name: ".git", dir: true },
      { name: "node_modules", dir: true },
      { name: "locked", dir: true },
    ],
    "/fx/sub": [
      { name: "b.frag", dir: false },
      { name: "deeper", dir: true },
    ],
    "/fx/sub/deeper": [{ name: "c.fsh", dir: false }],
    "/fx/node_modules": [{ name: "x.glsl", dir: false }],
  };
  const list = async (path: string) => {
    if (tree[path]) return tree[path];
    throw new Error("拒绝访问");
  };

  it("先浅后深地列，跳过隐藏和 node_modules，列不出的子文件夹跳过", async () => {
    const seen: IndexEntry[] = [];
    const listed: string[] = [];
    const result = await walkDir("/fx", async (p) => (listed.push(p), list(p)), { onEntries: (e) => seen.push(...e) });
    expect(result.complete).toBe(true);
    expect(listed).toEqual(["/fx", "/fx/locked", "/fx/sub", "/fx/sub/deeper"]);
    expect(seen.map((e) => `${e.rel}|${e.name}|${e.depth}`)).toEqual([
      "|locked|0",
      "|node_modules|0",
      "|sub|0",
      "|a.glsl|0",
      "sub|deeper|1",
      "sub|b.frag|1",
      "sub/deeper|c.fsh|2",
    ]);
    expect(seen.find((e) => e.name === "c.fsh")?.path).toBe("/fx/sub/deeper/c.fsh");
  });

  it("碰到层数或文件夹数上限时 complete 为 false", async () => {
    const byDepth = await walkDir("/fx", list, { onEntries: () => {}, maxDepth: 1 });
    expect(byDepth.complete).toBe(false);
    const names: string[] = [];
    const byCount = await walkDir("/fx", list, { onEntries: (e) => names.push(...e.map((x) => x.name)), maxDirs: 1 });
    expect(byCount.complete).toBe(false);
    expect(names).not.toContain("b.frag");
  });

  it("取消后停下；当前文件夹本身列不出来时报错", async () => {
    let calls = 0;
    await walkDir("/fx", async (p) => (calls++, list(p)), { onEntries: () => {}, cancelled: () => calls >= 1 });
    expect(calls).toBe(1);
    await expect(walkDir("/nope", list, { onEntries: () => {} })).rejects.toThrow("拒绝访问");
  });
});

describe("移动、改名后的路径", () => {
  // 反斜杠路径用 String.raw 写，省得双写
  const w = String.raw;

  it("isInside：本身和里面的都算，名字前缀相同的不算", () => {
    expect(isInside(w`C:\a\b\c.glsl`, w`C:\a\b`)).toBe(true);
    expect(isInside(w`C:\a\b`, "c:/A/b/")).toBe(true);
    expect(isInside(w`C:\a\bc\x.glsl`, w`C:\a\b`)).toBe(false);
  });

  it("remapPath：文件本身、文件夹里的文件换前缀，别的不动", () => {
    expect(remapPath(w`C:\s\a.glsl`, w`C:\s\a.glsl`, w`C:\s\noise\a.glsl`)).toBe(w`C:\s\noise\a.glsl`);
    expect(remapPath(w`C:\s\noise\deep\f.glsl`, w`c:\S\noise`, w`C:\s\lib\noise`)).toBe(w`C:\s\lib\noise\deep\f.glsl`);
    expect(remapPath(w`C:\s\noisy.glsl`, w`C:\s\noise`, w`C:\s\x`)).toBeNull();
  });

  it("moveError：已经在那个文件夹里、移进自己里面都不行", () => {
    expect(moveError(w`C:\s\a.glsl`, w`C:\s\noise`)).toBeNull();
    expect(moveError(w`C:\s\noise\a.glsl`, w`C:\s`)).toBeNull();
    expect(moveError(w`C:\s\a.glsl`, "C:/s/")).toBe("已经在这个文件夹里了");
    expect(moveError(w`C:\s\noise`, w`C:\s\noise\deep`)).toBe("不能把文件夹移到它自己里面");
    expect(moveError(w`C:\s\noise`, w`C:\s\noise`)).toBe("不能把文件夹移到它自己里面");
  });
});

describe("uniqueName（同名时保留两者）", () => {
  it("扩展名前加 (2)，被占了往上数，不分大小写", () => {
    expect(uniqueName("wave.glsl", ["wave.glsl"])).toBe("wave (2).glsl");
    expect(uniqueName("wave.glsl", ["wave.glsl", "WAVE (2).glsl"])).toBe("wave (3).glsl");
  });

  it("本来就带 (n) 的接着数，不叠成 (2) (2)", () => {
    expect(uniqueName("wave (2).glsl", ["wave (2).glsl"])).toBe("wave (3).glsl");
  });

  it("文件夹、没有扩展名、点开头的名字", () => {
    expect(uniqueName("lib.v2", ["lib.v2"], true)).toBe("lib.v2 (2)");
    expect(uniqueName("README", ["README"])).toBe("README (2)");
    expect(uniqueName(".env", [".env"])).toBe(".env (2)");
  });
});

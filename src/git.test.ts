import { describe, expect, it, vi } from "vitest";
import { GitStatusStore, parentDir, pathKey } from "./git";

describe("文件的 Git 状态表", () => {
  it("路径不分大小写和斜杠方向", () => {
    expect(pathKey("C:/Repo/A.glsl")).toBe(pathKey("c:\\repo\\a.glsl"));
    expect(parentDir("C:\\repo\\sub\\a.glsl")).toBe("C:\\repo\\sub");
    expect(parentDir("C:/repo/a.glsl")).toBe("C:/repo");
  });

  it("查到的状态按路径取，没列出的文件没有状态", async () => {
    const store = new GitStatusStore(async () => [
      { path: "C:/repo/a.glsl", status: "modified" },
      { path: "C:/repo/sub/new.glsl", status: "untracked" },
    ]);
    await store.refresh(["C:\\repo"]);
    expect(store.get("C:\\repo\\a.glsl")).toBe("modified");
    expect(store.get("c:\\REPO\\sub\\new.glsl")).toBe("untracked");
    expect(store.get("C:\\repo\\clean.glsl")).toBeNull();
    expect(store.get(null)).toBeNull();
  });

  it("刷新一个文件夹会换掉它下面的旧状态，有变化才通知", async () => {
    let entries = [{ path: "C:/repo/a.glsl", status: "modified" as const }];
    const store = new GitStatusStore(async () => entries);
    const onChange = vi.fn();
    store.onChange = onChange;
    await store.refresh(["C:/repo", "c:\\repo"]);
    expect(onChange).toHaveBeenCalledTimes(1);
    await store.refresh(["C:/repo"]);
    expect(onChange).toHaveBeenCalledTimes(1);
    // 提交以后 a.glsl 没改动了
    entries = [];
    await store.refresh(["C:/repo"]);
    expect(store.get("C:/repo/a.glsl")).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("只换查的那个文件夹下面的，别的文件夹的状态不动", async () => {
    const store = new GitStatusStore(async (dir) =>
      dir.endsWith("one") ? [{ path: "C:/one/a.glsl", status: "modified" }] : [{ path: "C:/two/b.glsl", status: "untracked" }],
    );
    await store.refresh(["C:/one", "C:/two"]);
    await store.refresh(["C:/one"]);
    expect(store.get("C:/two/b.glsl")).toBe("untracked");
  });
});

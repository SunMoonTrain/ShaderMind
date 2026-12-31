import { describe, expect, it } from "vitest";
import { ThumbStore, contentHash, thumbName, thumbPrefix, type ThumbBackend } from "./thumbs";

const DIR = "C:\\shaders";
const A = `${DIR}\\aurora.glsl`;
const B = `${DIR}\\plasma.fsh`;

/** 假的磁盘和渲染器：记下读了什么、渲染了什么、存了什么 */
function fake(files: Record<string, string>, cached: Record<string, Record<string, string>> = {}) {
  const log: string[] = [];
  const disk = new Map(Object.entries(files));
  const caches = new Map(Object.entries(cached).map(([dir, entries]) => [dir, { ...entries }]));
  let clock = 0;
  let running = 0;
  let maxRunning = 0;
  let lost = false;
  const backend: ThumbBackend = {
    load: async (dir) => {
      log.push(`load ${dir}`);
      return { ...(caches.get(dir) ?? {}) };
    },
    save: async (dir, name, dataUrl, prefix) => {
      log.push(`save ${name}`);
      const entries = caches.get(dir) ?? {};
      for (const old of Object.keys(entries)) if (old.startsWith(prefix)) delete entries[old];
      entries[name] = dataUrl;
      caches.set(dir, entries);
    },
    readText: async (path) => {
      const text = disk.get(path);
      if (text === undefined) throw new Error("没有这个文件");
      return text;
    },
    render: async (source) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      running--;
      if (lost) return null;
      log.push(`render ${source}`);
      return source.includes("错") ? "failed" : `图(${source})`;
    },
    now: () => clock,
  };
  return {
    backend,
    log,
    disk,
    caches,
    tick: (ms: number) => (clock += ms),
    setLost: (value: boolean) => (lost = value),
    maxRunning: () => maxRunning,
  };
}

describe("缓存的键", () => {
  it("同一个文件的图名字开头一样，内容变了后半截变；文件名不分大小写", () => {
    expect(thumbName(A, "x")).toBe(`${thumbPrefix(A)}${contentHash("x")}.png`);
    expect(thumbName(A, "x")).not.toBe(thumbName(A, "y"));
    expect(thumbPrefix(A)).toBe(thumbPrefix(`${DIR}\\Aurora.GLSL`));
    expect(thumbPrefix(A)).not.toBe(thumbPrefix(B));
    expect(thumbName(A, "x")).toMatch(/^[0-9a-f]{8}-[0-9a-f]+-[0-9a-f]{8}\.png$/);
  });
});

describe("文件缩略图", () => {
  it("没有图的文件在后台渲染一帧，存进缓存，通知界面", async () => {
    const f = fake({ [A]: "极光" });
    const store = new ThumbStore(f.backend);
    const changed: string[] = [];
    store.onChange = (path) => changed.push(path);

    expect(store.get(A)).toBeNull();
    store.want([A]);
    await store.whenIdle();

    expect(store.get(A)).toBe("图(极光)");
    expect(changed).toEqual([A]);
    expect(f.caches.get(DIR)).toEqual({ [thumbName(A, "极光")]: "图(极光)" });
  });

  it("缓存里有这份内容的图就直接用，不渲染", async () => {
    const f = fake({ [A]: "极光" }, { [DIR]: { [thumbName(A, "极光")]: "存着的图" } });
    const store = new ThumbStore(f.backend);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBe("存着的图");
    expect(f.log.filter((l) => l.startsWith("render"))).toEqual([]);
  });

  it("磁盘上的内容变了：先用旧图顶着，渲染出新图后换掉，旧的缓存文件删掉", async () => {
    const f = fake({ [A]: "新内容" }, { [DIR]: { [thumbName(A, "旧内容")]: "旧图" } });
    const store = new ThumbStore(f.backend);
    const seen: (string | null)[] = [];
    store.onChange = (path) => seen.push(store.get(path));
    store.want([A]);
    await store.whenIdle();
    expect(seen).toEqual(["旧图", "图(新内容)"]);
    expect(Object.keys(f.caches.get(DIR)!)).toEqual([thumbName(A, "新内容")]);
  });

  it("编译不过的文件没有图；内容没变就不再试，改了再试", async () => {
    const f = fake({ [A]: "写错了" });
    const store = new ThumbStore(f.backend);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBeNull();

    f.tick(10_000);
    store.want([A]);
    await store.whenIdle();
    expect(f.log.filter((l) => l.startsWith("render"))).toEqual(["render 写错了"]);

    f.disk.set(A, "改好了");
    f.tick(10_000);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(改好了)");
  });

  it("一次只渲染一个；每个文件夹的缓存只读一次；短时间里重复要不重复读盘", async () => {
    const f = fake({ [A]: "极光", [B]: "等离子" });
    const store = new ThumbStore(f.backend);
    store.want([A, B]);
    store.want([A, B]);
    await store.whenIdle();
    store.want([A, B]);
    await store.whenIdle();
    expect(f.maxRunning()).toBe(1);
    expect(f.log.filter((l) => l.startsWith("load"))).toEqual([`load ${DIR}`]);
    expect(f.log.filter((l) => l.startsWith("render")).sort()).toEqual(["render 极光", "render 等离子"].sort());
  });

  it("保存时给的图马上生效并存进缓存；之后后台核对到同一份内容不再渲染", async () => {
    const f = fake({ [A]: "保存后的内容" });
    const store = new ThumbStore(f.backend);
    await store.saved(A, "保存后的内容", "截的预览");
    expect(store.get(A)).toBe("截的预览");
    expect(f.caches.get(DIR)).toEqual({ [thumbName(A, "保存后的内容")]: "截的预览" });

    f.tick(10_000);
    store.want([A]);
    await store.whenIdle();
    expect(f.log.filter((l) => l.startsWith("render"))).toEqual([]);
    expect(store.get(A)).toBe("截的预览");
  });

  it("保存的内容编译不过：图撤掉，后台也不再为这份内容渲染", async () => {
    const f = fake({ [A]: "好的" });
    const store = new ThumbStore(f.backend);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(好的)");

    f.disk.set(A, "存了一份错的");
    await store.saved(A, "存了一份错的", "failed");
    expect(store.get(A)).toBeNull();
    f.tick(10_000);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBeNull();
    expect(f.log.filter((l) => l.startsWith("render"))).toEqual(["render 好的"]);
  });

  it("显卡上下文丢了画不了：不记成失败，恢复后再要时补上", async () => {
    const f = fake({ [A]: "极光" });
    const store = new ThumbStore(f.backend);
    f.setLost(true);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBeNull();

    f.setLost(false);
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(极光)");
  });

  it("文件读不出来（删了）不报错，原来的图不动", async () => {
    const f = fake({ [A]: "极光" });
    const store = new ThumbStore(f.backend);
    store.want([A]);
    await store.whenIdle();
    f.disk.delete(A);
    f.tick(10_000);
    store.want([A, B]);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(极光)");
    expect(store.get(B)).toBeNull();
  });

  it("路径不分大小写、不分斜杠方向，是同一个文件", async () => {
    const f = fake({ [A]: "极光" });
    const store = new ThumbStore(f.backend);
    store.want([A]);
    await store.whenIdle();
    expect(store.get("c:/shaders/AURORA.glsl")).toBe("图(极光)");
  });
});

describe("保存时交给后台", () => {
  it("刚核对过也马上再核对一次，内容变了就重画", async () => {
    const { backend, log, disk } = fake({ [A]: "a" });
    const store = new ThumbStore(backend);
    store.want([A]);
    await store.whenIdle();
    disk.set(A, "b");
    store.want([A]);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(a)");
    store.refresh(A);
    await store.whenIdle();
    expect(store.get(A)).toBe("图(b)");
    expect(log.filter((line) => line.startsWith("render"))).toEqual(["render a", "render b"]);
  });
});

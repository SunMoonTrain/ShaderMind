import { describe, expect, it } from "vitest";
import { CHALLENGE_TOLERANCE } from "./metric";
import { exerciseConfig, folderName, parseCourseIndex, parseLessonMeta, toleranceFor } from "./model";

describe("course.json", () => {
  it("收下级别标题和每级的 id", () => {
    const { index, problems } = parseCourseIndex(JSON.stringify({ levels: [{ title: "坐标与颜色", lessons: ["a", "b"] }, { title: "形状", lessons: [] }] }));
    expect(problems).toEqual([]);
    expect(index).toEqual({ levels: [{ title: "坐标与颜色", lessons: ["a", "b"] }, { title: "形状", lessons: [] }] });
  });

  it("不是 JSON、没有 levels 都记成问题", () => {
    expect(parseCourseIndex("{").problems[0]).toContain("不是合法的 JSON");
    expect(parseCourseIndex("{}").problems[0]).toContain("levels");
  });
});

describe("meta.json", () => {
  const meta = (value: object) => parseLessonMeta(JSON.stringify(value), "x/meta.json");

  it("最简单的写法：没写的题用默认尺寸和默认容差", () => {
    const { meta: m, problems } = meta({ id: "uv-gradient", title: "uv 与渐变", summary: "一句话", prerequisites: [] });
    expect(problems).toEqual([]);
    expect(exerciseConfig(m!, "fill-1")).toEqual({ hints: [], size: [256, 256], tolerance: {} });
    expect(toleranceFor(m!, "challenge")).toEqual(CHALLENGE_TOLERANCE);
  });

  it("按题写提示、尺寸、放宽的容差", () => {
    const { meta: m, problems } = meta({
      id: "outline",
      title: "描边",
      summary: "……",
      exercises: { "fill-2": { hints: ["一", "二"], tolerance: { maxOver: 6 } }, challenge: { size: [512, 128], tolerance: { blur: 5 } } },
    });
    expect(problems).toEqual([]);
    expect(exerciseConfig(m!, "fill-2").hints).toEqual(["一", "二"]);
    expect(toleranceFor(m!, "fill-2").maxOver).toBe(6);
    expect(exerciseConfig(m!, "challenge").size).toEqual([512, 128]);
    expect(toleranceFor(m!, "challenge").blur).toBe(5);
  });

  it("写错的地方逐条记下来：尺寸不是 64 的倍数、填空改缩小、提示太多、多写了 level", () => {
    const { problems } = meta({
      id: "x",
      title: "t",
      summary: "s",
      level: 2,
      exercises: { "fill-1": { size: [250, 250], tolerance: { downscale: 2 }, hints: ["1", "2", "3", "4"] }, "fill-9": {} },
    });
    expect(problems.join("\n")).toMatch(/size/);
    expect(problems.join("\n")).toMatch(/不能改 downscale/);
    expect(problems.join("\n")).toMatch(/hints/);
    expect(problems.join("\n")).toMatch(/不写 level/);
    expect(problems.join("\n")).toMatch(/fill-9/);
  });

  it("挑战改了缩小倍数时，size 缩小以后还要能按 16×16 分块", () => {
    const problemsWith = (size: number[], downscale: number) =>
      meta({ id: "x", title: "t", summary: "s", exercises: { challenge: { size, tolerance: { downscale } } } }).problems.join("\n");
    expect(problemsWith([256, 192], 8)).toMatch(/size 要能被 128 整除/);
    // 缩成 0×0 就一块都没有，任何代码都判过
    expect(problemsWith([256, 256], 512)).toMatch(/size 要能被 8192 整除/);
    expect(problemsWith([256, 256], 8)).toBe("");
    expect(problemsWith([192, 192], 4)).toBe("");
  });

  it("标签只认 object / fullscreen 和 game / ui", () => {
    expect(meta({ id: "x", title: "t", summary: "s", tags: { target: "object", use: ["game", "ui"] } }).meta!.tags).toEqual({ target: "object", use: ["game", "ui"] });
    expect(meta({ id: "x", title: "t", summary: "s", tags: { target: "sprite", use: ["game"] } }).problems[0]).toContain("tags");
  });

  it("纹理按槽写：收下文件名、采样方式、来源，按槽排好", () => {
    const { meta: m, problems } = meta({
      id: "x",
      title: "t",
      summary: "s",
      textures: {
        iChannel1: { file: "noise.png", wrap: "repeat", filter: "nearest", source: "自己画的" },
        iChannel0: { file: "bricks.jpg", wrap: "clamp", filter: "linear", source: "Poly Haven（CC0）" },
      },
    });
    expect(problems).toEqual([]);
    expect(m!.textures).toEqual([
      { channel: 0, file: "bricks.jpg", wrap: "clamp", filter: "linear", source: "Poly Haven（CC0）", role: null, data: false },
      { channel: 1, file: "noise.png", wrap: "repeat", filter: "nearest", source: "自己画的", role: null, data: false },
    ]);
    expect(meta({ id: "x", title: "t", summary: "s" }).meta!.textures).toEqual([]);
  });

  it("data：存数的图写 true；只能是布尔值，写了 role 的颜色图不写", () => {
    const texture = (extra: object) => ({ file: "wall_normal.png", wrap: "repeat", filter: "linear", source: "s", ...extra });
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel1: texture({ data: true }) } }).meta!.textures[0].data).toBe(true);
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel1: texture({ data: false }) } }).meta!.textures[0].data).toBe(false);
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel1: texture({ data: "yes" }) } }).problems.join("\n")).toMatch(/data 要写 true 或 false/);
    const both = meta({ id: "x", title: "t", summary: "s", textures: { iChannel0: texture({ role: "sprite", data: true }) } });
    expect(both.problems.join("\n")).toMatch(/写了 role 的图是颜色图，不写 data/);
    expect(both.meta!.textures).toEqual([]);
  });

  it("role：iChannel0 可以写 sprite 或 screen，别的值、别的槽都不行", () => {
    const texture = (role: unknown) => ({ file: "fish.png", wrap: "clamp", filter: "linear", source: "s", role });
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel0: texture("sprite") } }).meta!.textures[0].role).toBe("sprite");
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel0: texture("screen") } }).meta!.textures[0].role).toBe("screen");
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel0: texture("mask") } }).problems.join("\n")).toMatch(/role 要是 "sprite" 或 "screen"/);
    expect(meta({ id: "x", title: "t", summary: "s", textures: { iChannel1: texture("sprite") } }).problems.join("\n")).toMatch(/role 只能写在 iChannel0 上/);
  });

  it("纹理写错的地方逐条记下来，写错的那张不收", () => {
    const { meta: m, problems } = meta({
      id: "x",
      title: "t",
      summary: "s",
      textures: {
        iChannel4: { file: "a.png", wrap: "repeat", filter: "linear", source: "s" },
        iChannel0: { file: "../a.png", wrap: "mirror", filter: "linear", size: 2 },
        iChannel1: { file: "砖墙.png", wrap: "repeat", filter: "linear", source: "s" },
        iChannel2: { file: "a.gif", wrap: "repeat", filter: "bilinear", source: "s" },
      },
    });
    const text = problems.join("\n");
    expect(text).toMatch(/iChannel4：键只能是/);
    expect(text).toMatch(/textures\.iChannel0 的 file/);
    expect(text).toMatch(/textures\.iChannel0 的 wrap/);
    expect(text).toMatch(/textures\.iChannel0 没有 source/);
    expect(text).toMatch(/textures\.iChannel0 里没有 size/);
    expect(text).toMatch(/textures\.iChannel1 的 file/);
    expect(text).toMatch(/textures\.iChannel2 的 file/);
    expect(text).toMatch(/textures\.iChannel2 的 filter/);
    expect(m!.textures).toEqual([]);
  });

  it("alpha：不写就是 false，写了要是 true 或 false", () => {
    expect(meta({ id: "x", title: "t", summary: "s" }).meta!.alpha).toBe(false);
    expect(meta({ id: "x", title: "t", summary: "s", alpha: true }).meta!.alpha).toBe(true);
    expect(meta({ id: "x", title: "t", summary: "s", alpha: "yes" }).problems.join("\n")).toMatch(/alpha 要写 true 或 false/);
  });

  it("model：不写是 null，写了要是四种模型之一", () => {
    const parse = (model: unknown) => parseLessonMeta(JSON.stringify({ id: "a", title: "a", summary: "a", model }), "a/meta.json");
    expect(parse(undefined).meta!.model).toBeNull();
    expect(parse("torus")).toMatchObject({ meta: { model: "torus" }, problems: [] });
    expect(parse("cat")).toMatchObject({ meta: { model: null }, problems: [expect.stringContaining('"sphere"')] });
  });

  it("文件夹名是 L级-两位序号-id", () => {
    expect(folderName(2, 3, "outline")).toBe("L2-03-outline");
  });
});

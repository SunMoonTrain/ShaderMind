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

  it("标签只认 object / fullscreen 和 game / ui", () => {
    expect(meta({ id: "x", title: "t", summary: "s", tags: { target: "object", use: ["game", "ui"] } }).meta!.tags).toEqual({ target: "object", use: ["game", "ui"] });
    expect(meta({ id: "x", title: "t", summary: "s", tags: { target: "sprite", use: ["game"] } }).problems[0]).toContain("tags");
  });

  it("文件夹名是 L级-两位序号-id", () => {
    expect(folderName(2, 3, "outline")).toBe("L2-03-outline");
  });
});

/**
 * 校验脚本（npm run check-course，也跟着 npm test 一起跑）：检查仓库里的 course/。
 * 规则见 docs/course-plan.md「校验脚本」；另外每个 .glsl 和讲解里的示意图都要能被 GLSL 解析器解析（只查语法，
 * 能不能编译要在应用里打开看）。
 */
import { describe, expect, it } from "vitest";
import { parseShader } from "../formula/skeleton";
import { checkCourse, type CourseFiles } from "./check";
import { renderLessonMarkdown } from "./markdown";

const raw = import.meta.glob("/course/**/*.{json,glsl,md}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const files: CourseFiles = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^\/course\//, ""), text.replace(/\r\n?/g, "\n")]),
);

describe("仓库里的课程内容", () => {
  it("course/ 存在", () => {
    expect(Object.keys(files)).toContain("course.json");
  });

  it("通过校验：库函数和正本逐字一致、填空的答案和题目在 TODO 区外逐字一致、文件结构对得上", () => {
    expect(checkCourse(files)).toEqual([]);
  });

  it("每个 .glsl 和讲解里的示意图都能被解析", () => {
    const sources: [string, string][] = [];
    for (const [path, text] of Object.entries(files)) {
      if (path.endsWith(".glsl")) sources.push([path, text]);
      if (path.endsWith(".md")) {
        for (const figure of renderLessonMarkdown(text, () => "").figures) sources.push([`${path} 的示意图 ${figure.index + 1}`, figure.source]);
      }
    }
    const failures = sources.flatMap(([where, source]) => {
      const result = parseShader(source);
      return result.ok ? [] : [`${where}：第 ${result.line} 行 ${result.message}`];
    });
    expect(failures).toEqual([]);
  });
});

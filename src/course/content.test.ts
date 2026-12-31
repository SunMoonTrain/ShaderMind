/**
 * 校验脚本（npm run check-course，也跟着 npm test 一起跑）：检查仓库里的 course/。
 * 规则见 docs/course-plan.md「校验脚本」；另外每个 .glsl 和讲解里的示意图都要能被 GLSL 解析器解析（只查语法，
 * 能不能编译要在应用里打开看）。
 */
import { describe, expect, it } from "vitest";
import { parseShader } from "../formula/skeleton";
import { checkCourse, type CourseAssets, type CourseFiles } from "./check";
import { exportedCode, hashNotice } from "./export";
import { renderLessonMarkdown } from "./markdown";

const raw = import.meta.glob("/course/**/*.{json,glsl,md}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const files: CourseFiles = Object.fromEntries(
  Object.entries(raw).map(([path, text]) => [path.replace(/^\/course\//, ""), text.replace(/\r\n?/g, "\n")]),
);

// 图读成 data: 地址，按 base64 的长度算出字节数（不用 node 的 fs，测试也照样过类型检查）
const inlined = import.meta.glob("/course/**/assets/*", { query: "?inline", import: "default", eager: true }) as Record<string, string>;
const base64Bytes = (url: string) => {
  const payload = url.slice(url.indexOf(",") + 1);
  return (payload.length * 3) / 4 - (payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0);
};
const assets: CourseAssets = Object.fromEntries(Object.entries(inlined).map(([path, url]) => [path.replace(/^\/course\//, ""), base64Bytes(url)]));

describe("仓库里的课程内容", () => {
  it("course/ 存在", () => {
    expect(Object.keys(files)).toContain("course.json");
  });

  it("通过校验：库函数和正本逐字一致、填空的答案和题目在 TODO 区外逐字一致、文件结构和纹理对得上", () => {
    expect(checkCourse(files, assets)).toEqual([]);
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
    // 两百多段 shader 逐个解析，和别的测试一起跑时会超过默认的 5 秒
  }, 60_000);

  it("挑战的骨架和参考答案带出课程（存进库、翻译成 Unity）后不剩写给课页的说明，还能解析；定义了哈希的带上许可", () => {
    const failures: string[] = [];
    for (const [path, template] of Object.entries(files)) {
      if (!path.endsWith("/challenge.start.glsl")) continue;
      const folder = path.slice(0, -"/challenge.start.glsl".length);
      for (const [name, code] of [
        ["challenge.start.glsl", exportedCode(template, template)],
        ["challenge.glsl", exportedCode(files[`${folder}/challenge.glsl`] ?? "", template)],
      ]) {
        const where = `${folder}/${name}`;
        if (/TODO 开始|TODO 结束|从零挑战|锁定不能改|THIRD-PARTY/.test(code)) failures.push(`${where}：带出去的代码里还有写给课页的说明`);
        const parsed = parseShader(code);
        if (!parsed.ok) failures.push(`${where}：带出去的代码第 ${parsed.line} 行解析不了：${parsed.message}`);
        if (/\b(?:float|vec2)\s+hash(?:12|22|13)\s*\(/.test(code) && !hashNotice(code).length) failures.push(`${where}：定义了哈希却没带上许可`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});

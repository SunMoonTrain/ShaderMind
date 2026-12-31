/**
 * 挑战过了以后把代码带出课程：存进 shader 库（.glsl 加旁边放图的文件夹）和翻译成 Unity 共用的部分。
 * 这里都是纯函数，读写文件在 view.ts。见 docs/course-plan.md「存进 shader 库和翻译成 Unity」。
 */
import { stripComments } from "../ai/diff";
import { usesChannel, type CourseTranslation } from "../ai/unity";
import { shapeName } from "../model/mesh";
import type { LessonEntry } from "./loader";
import type { LessonTexture } from "./model";

/** 课名当文件名、Shader 名用：Windows 不允许的字符（\ / : * ? " < > | 和控制字符）换成 _，结尾的点和空格去掉 */
export function safeName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim().replace(/[. ]+$/, "");
  return name || "shader";
}

/**
 * 去掉写给课页的东西：TODO 标记行，以及挑战骨架（challenge.start.glsl）里整行的注释（「从零挑战：题面在上面」
 * 「公共函数库里的……：锁定不能改」这些，标记行也是整行的注释）。学员自己写的注释留着；去掉以后开头和结尾的空行也去掉
 */
export function exportedCode(code: string, template: string): string {
  const notes = new Set(
    template
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("//")),
  );
  const lines = code.split("\n").filter((line) => !notes.has(line.trim()));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.join("\n");
}

/** common.glsl 的 hash12、hash22、hash13 的许可全文（和 course/THIRD-PARTY.md 里的一字不差，测试会比） */
export const HASH_LICENSE = `Copyright (c)2014 David Hoskins.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/**
 * 代码里定义了 hash12、hash22 或 hash13（各种噪声都会带上其中一个）时，文件开头要加的出处、版权行和
 * MIT 许可全文（MIT 要求随代码附上），每行带 //；没有定义时是空的
 */
export function hashNotice(code: string): string[] {
  const plain = stripComments(code);
  const names = ["hash12", "hash22", "hash13"].filter((name) => new RegExp(`\\b(?:float|vec2)\\s+${name}\\s*\\(`).test(plain));
  if (!names.length) return [];
  return [
    "//",
    `// ${names.join("、")} 出自 Dave Hoskins 的 Shadertoy「Hash without Sine」（https://www.shadertoy.com/view/4djSRW），按 MIT 许可使用：`,
    "//",
    ...HASH_LICENSE.split("\n").map((line) => (line ? `// ${line}` : "//")),
  ];
}

/** 出自哪一节，比如「第 7 级「2D 游戏常用招式」第 3 节「精灵溶解」」 */
export function lessonOrigin(entry: LessonEntry, levelTitle: string): string {
  return `第 ${entry.level} 级「${levelTitle}」第 ${entry.index} 节「${entry.meta.title}」`;
}

/** 代码（注释不算）用到的图 */
export function usedTextures<T extends LessonTexture>(textures: readonly T[], code: string): T[] {
  return textures.filter((t) => usesChannel(code, t.channel));
}

/**
 * 存进库的 .glsl 开头的注释：出自哪一级哪一节；用到的图放在旁边哪个文件夹、每个 iChannel 放哪张图、怎么采样
 * （自由模式打开时不会自动装图）；保留透明度的节在自由模式里看起来不一样；哈希的许可
 */
export function libraryHeader(entry: LessonEntry, levelTitle: string, name: string, code: string): string[] {
  const lines = [`// 出自 ShaderMind 课程${lessonOrigin(entry, levelTitle)}的从零挑战`];
  const textures = usedTextures(entry.meta.textures, code);
  if (textures.length) {
    lines.push(`// 用到的图复制在旁边的「${name}」文件夹里。自由模式打开这份代码时不会自动装图，要自己把图拖进纹理槽：`);
    for (const t of textures) lines.push(`//   iChannel${t.channel}：${t.file}（${t.wrap}、${t.filter}）`);
  }
  if (entry.meta.model) lines.push(`// 课里画在${shapeName(entry.meta.model)}上，打开后可以在预览标题栏换别的模型`);
  if (entry.meta.alpha) lines.push("// 这一节保留透明度：自由模式里 alpha 固定成 1，透明的地方显示的是算出的颜色");
  return [...lines, ...hashNotice(code)];
}

/** 课页翻译成 Unity 时给的约定：课名、出处、许可，以及这份代码用到的精灵、屏幕、存数据的图 */
export function courseTranslation(entry: LessonEntry, levelTitle: string, code: string): CourseTranslation {
  const textures = usedTextures(entry.meta.textures, code);
  return {
    name: safeName(entry.meta.title),
    origin: lessonOrigin(entry, levelTitle),
    notice: hashNotice(code),
    alpha: entry.meta.alpha,
    role: textures.find((t) => t.channel === 0)?.role ?? null,
    dataChannels: textures.filter((t) => t.data).map((t) => t.channel),
  };
}

/** 重名时最多试到「名字 999」 */
const MAX_COPIES = 999;

/** 库里不重名的名字：「名字.glsl」和「名字」文件夹有一个已经在了，就依次试「名字 2」「名字 3」…… */
export async function uniqueName(base: string, taken: (name: string) => Promise<boolean>): Promise<string> {
  for (let n = 1; n <= MAX_COPIES; n++) {
    const name = n === 1 ? base : `${base} ${n}`;
    if (!(await taken(name))) return name;
  }
  throw new Error(`「${base}」重名的已经有 ${MAX_COPIES} 份了`);
}

/** 拼路径：沿用文件夹路径里的分隔符（Windows 上一般是 \） */
export function joinPath(dir: string, name: string): string {
  return `${dir.replace(/[\\/]+$/, "")}${dir.includes("\\") ? "\\" : "/"}${name}`;
}

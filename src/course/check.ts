/**
 * 课程内容的校验（docs/course-plan.md「校验脚本」）：公共函数库的抄本和正本逐字一致、填空的答案和题目在 TODO 区外
 * 逐字一致，以及文件结构和纹理。输入是课程文件夹里的全部文本文件（路径相对课程文件夹，用 / 分隔，换行统一成 \n）
 * 和各节 assets/ 里的图（路径和字节数），输出是问题列表，没有问题就是空数组。src/course/content.test.ts 用它检查仓库里的 course/。
 */
import { renderLessonMarkdown } from "./markdown";
import {
  EXERCISE_KEYS,
  FILL_KEYS,
  answerFile,
  folderName,
  parseCourseIndex,
  parseLessonMeta,
  templateFile,
  type ExerciseKey,
  type LessonMeta,
} from "./model";
import { outsideRegions, parseRegions } from "./regions";

export type CourseFiles = Record<string, string>;

/** 各节 assets/ 里的图：路径（相对课程文件夹）→ 字节数 */
export type CourseAssets = Record<string, number>;

/** 一张图最大多少字节 */
export const MAX_ASSET_BYTES = 600 * 1024;

/** 从这一级起（招式课和 3D 模型的课）要写 tags，iChannel0 才能写 role */
const TAGGED_FROM_LEVEL = 7;

export interface GlslFunction {
  name: string;
  /** 从返回类型开头到结尾的花括号后面 */
  from: number;
  to: number;
  text: string;
}

/** 注释换成等长的空格（换行留着），位置不变 */
function maskComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
}

/** 注释和预处理指令换成等长的空格（换行留着），位置不变 */
function mask(source: string): string {
  return maskComments(source).replace(/^[ \t]*#[^\n]*/gm, (m) => " ".repeat(m.length));
}

const FUNCTION_HEADER = /^\s*((?:(?:highp|mediump|lowp|const)\s+)*[A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*$/;

/** 顶层的函数定义（不含只有声明没有函数体的） */
export function topLevelFunctions(source: string): GlslFunction[] {
  const masked = mask(source);
  const out: GlslFunction[] = [];
  let statement = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === ";") {
      statement = i + 1;
    } else if (ch === "{") {
      let depth = 0;
      let end = i;
      for (; end < masked.length; end++) {
        if (masked[end] === "{") depth++;
        else if (masked[end] === "}" && --depth === 0) break;
      }
      const header = masked.slice(statement, i);
      const m = FUNCTION_HEADER.exec(header);
      if (m && m[1] !== "struct") {
        const from = statement + header.search(/\S/);
        out.push({ name: m[2], from, to: end + 1, text: source.slice(from, end + 1) });
      }
      i = end;
      statement = end + 1;
    }
  }
  return out;
}

interface LessonFolder {
  folder: string;
  meta: LessonMeta;
}

/** 这一节有哪几道题：填空按 fill-1、fill-2、fill-3 的顺序找，挑战一定有 */
export function exercisesIn(files: CourseFiles, folder: string): ExerciseKey[] {
  const keys: ExerciseKey[] = [];
  for (const key of FILL_KEYS) {
    if (`${folder}/${templateFile(key)}` in files) keys.push(key);
  }
  return [...keys, "challenge"];
}

export function checkCourse(files: CourseFiles, assets: CourseAssets = {}): string[] {
  const problems: string[] = [];

  // ---------------------------------------------------------------- course.json 和各节的 meta.json
  if (!("course.json" in files)) return ["课程文件夹里没有 course.json"];
  const { index, problems: indexProblems } = parseCourseIndex(files["course.json"]);
  problems.push(...indexProblems);
  if (!index) return problems;
  if (!("common.glsl" in files)) problems.push("课程文件夹里没有 common.glsl（公共函数库的正本，没有函数也要有这个文件）");

  const folders = new Set(
    Object.keys(files)
      .filter((path) => path.includes("/"))
      .map((path) => path.slice(0, path.indexOf("/"))),
  );
  const byId = new Map<string, LessonFolder>();
  for (const folder of [...folders].sort()) {
    const metaPath = `${folder}/meta.json`;
    if (!(metaPath in files)) {
      problems.push(`${folder}/ 里没有 meta.json`);
      continue;
    }
    const { meta, problems: metaProblems } = parseLessonMeta(files[metaPath], metaPath);
    problems.push(...metaProblems);
    if (!meta) continue;
    const other = byId.get(meta.id);
    if (other) problems.push(`${folder}/ 和 ${other.folder}/ 的 id 都是 ${meta.id}`);
    else byId.set(meta.id, { folder, meta });
  }

  // ---------------------------------------------------------------- 结构：course.json 和文件夹对得上
  const order = new Map<string, number>();
  /** 节在第几级，从 1 起 */
  const levelOf = new Map<string, number>();
  index.levels.forEach((level, li) => {
    level.lessons.forEach((id, i) => {
      if (order.has(id)) {
        problems.push(`course.json 里 ${id} 出现了不止一次`);
        return;
      }
      order.set(id, order.size);
      levelOf.set(id, li + 1);
      const found = byId.get(id);
      if (!found) {
        problems.push(`course.json 第 ${li + 1} 级的 ${id} 没有对应的文件夹（找 meta.json 里 id 是 ${id} 的）`);
        return;
      }
      const expected = folderName(li + 1, i + 1, id);
      if (found.folder !== expected) problems.push(`${found.folder}/ 在 course.json 里是第 ${li + 1} 级第 ${i + 1} 节，文件夹名应该是 ${expected}`);
    });
  });
  for (const { folder, meta } of byId.values()) {
    if (!order.has(meta.id)) problems.push(`${folder}/ 不在 course.json 里`);
    for (const pre of meta.prerequisites) {
      if (!order.has(pre)) problems.push(`${folder}/meta.json 的前置节 ${pre} 不存在`);
      else if (order.has(meta.id) && order.get(pre)! >= order.get(meta.id)!) problems.push(`${folder}/meta.json 的前置节 ${pre} 要排在这一节前面`);
    }
  }

  // ---------------------------------------------------------------- 第 7 级起的标签、role 和透明度（翻译成 Unity 时按它们选模板）
  for (const { folder, meta } of byId.values()) {
    const level = levelOf.get(meta.id);
    if (level === undefined) continue;
    const at = `${folder}/meta.json`;
    const tagged = level >= TAGGED_FROM_LEVEL;
    if (tagged && !meta.tags) problems.push(`${at}：第 7 级起的节要写 tags（贴物体还是全屏、用在游戏还是界面）`);
    if (!tagged && meta.tags) problems.push(`${at}：第 1 到 6 级不写 tags`);
    for (const texture of meta.textures) {
      if (!texture.role) continue;
      if (!tagged) problems.push(`${at}：role 只用在第 7 级起`);
      else if (meta.tags && (texture.role === "sprite") !== (meta.tags.target === "object")) {
        problems.push(`${at}：role "${texture.role}" 要配 target "${texture.role === "sprite" ? "object" : "fullscreen"}"`);
      }
      if (texture.role === "sprite" && !meta.alpha) problems.push(`${at}：用了精灵（role "sprite"）的节要写 "alpha": true`);
    }
    if (meta.model) {
      if (meta.tags && meta.tags.target !== "object") problems.push(`${at}：写了 model 的节 target 要是 "object"`);
      if (meta.alpha) problems.push(`${at}：写了 model 的节不写 alpha（模型的 alpha 就是不透明度）`);
      if (meta.textures.some((t) => t.role)) problems.push(`${at}：写了 model 的节，图不写 role`);
    }
    if (meta.tags?.target === "fullscreen" && meta.alpha) {
      problems.push(`${at}：全屏的节不写 alpha（翻译成全屏照旧输出 1；要和画面混合，就读屏幕 iChannel0 自己混）`);
    }
  }

  // ---------------------------------------------------------------- 每一节的文件
  const library = topLevelFunctions(files["common.glsl"] ?? "");
  const libraryNames = new Set(library.map((f) => f.name));

  for (const { folder, meta } of byId.values()) {
    for (const name of ["lesson.md", "example.glsl", "challenge.start.glsl", "challenge.glsl", "challenge.md"]) {
      if (!(`${folder}/${name}` in files)) problems.push(`${folder}/ 里没有 ${name}`);
    }
    const exercises = exercisesIn(files, folder);
    const fills = exercises.length - 1;
    if (fills < 2) problems.push(`${folder}/ 只有 ${fills} 道填空，每节要 2 到 3 道`);
    const gap = FILL_KEYS.findIndex((key) => !exercises.includes(key));
    if (gap >= 0 && FILL_KEYS.slice(gap + 1).some((key) => exercises.includes(key))) {
      problems.push(`${folder}/ 的填空要从 fill-1 起连着编号：课页读到第一个缺的就停，后面的题出不来`);
    }
    for (const key of FILL_KEYS) {
      const has = exercises.includes(key);
      if (!has && `${folder}/${answerFile(key)}` in files) problems.push(`${folder}/ 有 ${answerFile(key)} 但没有 ${templateFile(key)}`);
      if (has && !(`${folder}/${answerFile(key)}` in files)) problems.push(`${folder}/ 有 ${templateFile(key)} 但没有 ${answerFile(key)}`);
    }
    for (const key of EXERCISE_KEYS) {
      if (meta.exercises[key] && !exercises.includes(key)) problems.push(`${folder}/meta.json 写了 ${key} 的配置，但没有这道题`);
    }

    // 入口：写了 model 的节画模型，别的节画平面。讲解里的示意图两种都行
    for (const [path, text] of Object.entries(files)) {
      if (!path.startsWith(`${folder}/`) || !path.endsWith(".glsl")) continue;
      const names = topLevelFunctions(text).map((f) => f.name);
      const [entry, other] = meta.model ? ["mainSurface", "mainImage"] : ["mainImage", "mainSurface"];
      if (names.includes(other)) problems.push(`${path} 的入口是 ${other}，这一节${meta.model ? "写了" : "没写"} model，要用 ${entry}`);
      else if (meta.model && !names.includes(entry)) problems.push(`${path} 里没有 ${entry}`);
    }

    // 填空：题目和答案在 TODO 区外逐字一致
    for (const key of exercises) {
      if (key === "challenge") continue;
      const templatePath = `${folder}/${templateFile(key)}`;
      const answerPath = `${folder}/${answerFile(key)}`;
      const template = parseRegions(files[templatePath]);
      if (!template.ok) {
        problems.push(`${templatePath}：${template.error}`);
        continue;
      }
      if (!template.regions.length) problems.push(`${templatePath} 里没有 TODO 区`);
      if (!(answerPath in files)) continue;
      const answer = parseRegions(files[answerPath]);
      if (!answer.ok) {
        problems.push(`${answerPath}：${answer.error}`);
        continue;
      }
      if (answer.regions.length !== template.regions.length) {
        problems.push(`${answerPath} 有 ${answer.regions.length} 个 TODO 区，${templateFile(key)} 有 ${template.regions.length} 个`);
      } else if (outsideRegions(files[answerPath]) !== outsideRegions(files[templatePath])) {
        problems.push(`${answerPath} 和 ${templateFile(key)} 在 TODO 区以外不一样`);
      }
    }

    // 挑战骨架：只有一个 TODO 区，库函数都在它前面，和参考答案用的库函数是同一组
    const startPath = `${folder}/challenge.start.glsl`;
    if (startPath in files) {
      const start = files[startPath];
      const parsed = parseRegions(start);
      if (!parsed.ok) problems.push(`${startPath}：${parsed.error}`);
      else if (parsed.regions.length !== 1) problems.push(`${startPath} 要正好有一个 TODO 区，现在有 ${parsed.regions.length} 个`);
      else {
        const regionStart = start.split("\n").slice(0, parsed.regions[0].startLine).join("\n").length;
        const inSkeleton = topLevelFunctions(start).filter((f) => libraryNames.has(f.name));
        for (const f of inSkeleton) {
          if (f.to > regionStart) problems.push(`${startPath} 的库函数 ${f.name} 要放在 TODO 区前面`);
        }
        const reference = `${folder}/challenge.glsl` in files ? topLevelFunctions(files[`${folder}/challenge.glsl`]) : [];
        const a = [...new Set(inSkeleton.map((f) => f.name))].sort().join("、");
        const b = [...new Set(reference.filter((f) => libraryNames.has(f.name)).map((f) => f.name))].sort().join("、");
        if (a !== b) problems.push(`${startPath} 里的库函数（${a || "无"}）和 challenge.glsl 用的（${b || "无"}）不是同一组`);
      }
    }

    // 纹理：写了的图都在 assets/ 里，assets/ 里没有用不上的图、也不太大；代码和示意图用到的槽都写了
    const declared = new Set(meta.textures.map((t) => `${folder}/assets/${t.file}`));
    for (const t of meta.textures) {
      if (!(`${folder}/assets/${t.file}` in assets)) problems.push(`${folder}/meta.json 的 textures 写了 ${t.file}，但 assets/ 里没有这张图`);
    }
    for (const [path, size] of Object.entries(assets)) {
      if (!path.startsWith(`${folder}/assets/`)) continue;
      if (!declared.has(path)) problems.push(`${path} 没有写进 meta.json 的 textures`);
      if (size > MAX_ASSET_BYTES) problems.push(`${path} 有 ${Math.ceil(size / 1024)} KB，每张图不超过 ${MAX_ASSET_BYTES / 1024} KB`);
    }
    const channels = new Set(meta.textures.map((t) => t.channel));
    const shaders = Object.entries(files).filter(([path]) => path.startsWith(`${folder}/`) && path.endsWith(".glsl"));
    const lessonPath = `${folder}/lesson.md`;
    if (lessonPath in files) {
      const rendered = renderLessonMarkdown(files[lessonPath], () => "");
      for (const p of rendered.problems) problems.push(`${lessonPath} 的${p}`);
      for (const figure of rendered.figures) {
        shaders.push([`${lessonPath} 的示意图 ${figure.index + 1}`, figure.source]);
      }
    }
    for (const [where, source] of shaders) {
      // 只去掉注释：#define 里写的 iChannel 也算用到了
      const used = new Set([...maskComments(source).matchAll(/\biChannel([0-3])\b/g)].map((m) => Number(m[1])));
      for (const channel of [...used].sort()) {
        if (!channels.has(channel)) problems.push(`${where} 用了 iChannel${channel}，但 meta.json 的 textures 里没写这个槽`);
      }
    }
  }

  // ---------------------------------------------------------------- 公共函数库的抄本和正本逐字一致
  for (const [path, text] of Object.entries(files)) {
    if (!path.includes("/") || !path.endsWith(".glsl")) continue;
    const spans = (() => {
      const parsed = parseRegions(text);
      if (!parsed.ok) return [];
      const lines = text.split("\n");
      const offset = (line: number) => lines.slice(0, line).join("\n").length + (line > 0 ? 1 : 0);
      return parsed.regions.map((r) => [offset(r.startLine), offset(r.endLine)] as const);
    })();
    for (const f of topLevelFunctions(text)) {
      if (!libraryNames.has(f.name)) continue;
      if (spans.some(([from, to]) => f.from >= from && f.from < to)) {
        problems.push(`${path} 的库函数 ${f.name} 在 TODO 区里，要放在锁定区`);
      }
      if (!library.some((g) => g.name === f.name && g.text === f.text)) {
        problems.push(`${path} 的 ${f.name} 和 common.glsl 里的不一样（库函数要原样抄）`);
      }
    }
  }

  return problems;
}

/**
 * 扫描课程文件夹：course.json 定级别和顺序，每个子文件夹读 meta.json 按 id 对上；一节课的文件打开时才读。
 */
import type { CourseSource } from "./fs";
import {
  FILL_KEYS,
  answerFile,
  parseCourseIndex,
  parseLessonMeta,
  templateFile,
  type ExerciseKey,
  type LessonMeta,
  type LessonTexture,
} from "./model";

export interface LessonEntry {
  id: string;
  folder: string;
  /** 第几级、这一级的第几节，都从 1 起 */
  level: number;
  index: number;
  meta: LessonMeta;
}

export interface CourseMap {
  levels: { title: string; lessons: LessonEntry[] }[];
  /** 读的时候发现的问题：缺文件、JSON 写错、course.json 里的 id 找不到文件夹 */
  problems: string[];
}

export async function loadCourseMap(source: CourseSource): Promise<CourseMap> {
  const problems: string[] = [];
  let indexText: string;
  try {
    indexText = await source.read("course.json");
  } catch {
    return { levels: [], problems: [`${source.label} 里没有 course.json：课程文件夹选对了吗？`] };
  }
  const { index, problems: indexProblems } = parseCourseIndex(indexText);
  problems.push(...indexProblems);
  if (!index) return { levels: [], problems };

  const byId = new Map<string, { folder: string; meta: LessonMeta }>();
  let folders: string[] = [];
  try {
    folders = await source.folders();
  } catch (err) {
    problems.push(`列不出 ${source.label} 里的文件夹：${String(err)}`);
  }
  await Promise.all(
    folders.map(async (folder) => {
      let text: string;
      try {
        text = await source.read(`${folder}/meta.json`);
      } catch {
        return; // 不是课的文件夹（比如以后放图片的）
      }
      const { meta, problems: metaProblems } = parseLessonMeta(text, `${folder}/meta.json`);
      problems.push(...metaProblems);
      if (meta) byId.set(meta.id, { folder, meta });
    }),
  );

  const levels = index.levels.map((level, li) => ({
    title: level.title,
    lessons: level.lessons.flatMap((id, i): LessonEntry[] => {
      const found = byId.get(id);
      if (!found) {
        problems.push(`course.json 第 ${li + 1} 级的 ${id} 没有对应的文件夹`);
        return [];
      }
      return [{ id, folder: found.folder, level: li + 1, index: i + 1, meta: found.meta }];
    }),
  }));
  return { levels, problems };
}

export interface ExerciseFiles {
  key: ExerciseKey;
  /** 题目：fill-N.glsl 或 challenge.start.glsl */
  template: string;
  /** 参考答案：fill-N.answer.glsl 或 challenge.glsl */
  answer: string;
}

/** meta.json 写的一张图，已经读好、解码好 */
export interface LoadedTexture extends LessonTexture {
  image: HTMLImageElement;
}

export interface LessonContent {
  lesson: string;
  example: string;
  challengeText: string;
  exercises: ExerciseFiles[];
  textures: LoadedTexture[];
}

export async function loadLesson(source: CourseSource, entry: LessonEntry): Promise<LessonContent> {
  const read = (name: string) => source.read(`${entry.folder}/${name}`);
  const textures = await Promise.all(
    entry.meta.textures.map(async (texture) => {
      try {
        return { ...texture, image: await source.image(`${entry.folder}/assets/${texture.file}`) };
      } catch (err) {
        throw new Error(`读不了 assets/${texture.file}：${String(err)}`);
      }
    }),
  );
  const exercises: ExerciseFiles[] = [];
  for (const key of FILL_KEYS) {
    let template: string;
    try {
      template = await read(templateFile(key));
    } catch {
      break;
    }
    exercises.push({ key, template, answer: await read(answerFile(key)) });
  }
  exercises.push({ key: "challenge", template: await read(templateFile("challenge")), answer: await read(answerFile("challenge")) });
  const [lesson, example, challengeText] = await Promise.all([read("lesson.md"), read("example.glsl"), read("challenge.md")]);
  return { lesson, example, challengeText, exercises, textures };
}

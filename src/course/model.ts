/**
 * 课程内容的文件格式：course.json、每节的 meta.json，以及每道题的配置。
 * 格式见 docs/course-plan.md「course.json 和 meta.json」。解析时把能用的部分收下来，不对的地方记成问题，
 * 课程地图和校验脚本都显示这些问题。
 */
import { SHAPES, type Shape } from "../model/mesh";
import type { FilterMode, WrapMode } from "../renderer";
import { BLOCK, CHALLENGE_TOLERANCE, FILL_TOLERANCE, type Tolerance } from "./metric";

export const EXERCISE_KEYS = ["fill-1", "fill-2", "fill-3", "challenge"] as const;
export type ExerciseKey = (typeof EXERCISE_KEYS)[number];
export type FillKey = Exclude<ExerciseKey, "challenge">;
export const FILL_KEYS: FillKey[] = ["fill-1", "fill-2", "fill-3"];

/** 判定尺寸的默认值；宽和高都要是 64 的倍数（挑战缩小 4 倍后还能整除 16） */
export const DEFAULT_SIZE: [number, number] = [256, 256];
export const SIZE_STEP = 64;

export interface CourseIndex {
  /** 顺序就是第 1 级、第 2 级…… */
  levels: { title: string; lessons: string[] }[];
}

export interface LessonTags {
  target: "object" | "fullscreen";
  use: ("game" | "ui")[];
}

export const TARGET_LABELS: Record<LessonTags["target"], string> = { object: "贴物体", fullscreen: "全屏" };
export const USE_LABELS: Record<LessonTags["use"][number], string> = { game: "游戏", ui: "界面" };

/** 课页标题上的一行：贴物体还是全屏、用在哪；没有标签的节（第 1 到 6 级）是空的 */
export function tagsLabel(tags: LessonTags | null): string {
  if (!tags) return "";
  return [TARGET_LABELS[tags.target], tags.use.map((u) => USE_LABELS[u]).join("、")].join(" · ");
}

export interface ExerciseConfig {
  hints: string[];
  size: [number, number];
  /** 只写了要改的那几项；和默认值合起来见 toleranceFor */
  tolerance: Partial<Tolerance>;
}

/** meta.json 的 textures 里的一张图：整节（示例、填空、挑战、示意图、判定）都用它 */
export interface LessonTexture {
  /** 纹理槽，0 到 3 */
  channel: number;
  /** assets/ 里的文件名 */
  file: string;
  wrap: WrapMode;
  filter: FilterMode;
  /** 从哪来、什么授权 */
  source: string;
  /**
   * 第 7、8 级的 iChannel0 可以写：这张图代替精灵（sprite）还是代替屏幕（screen）。
   * 课页照样当普通的图用，翻译成 Unity 时换成 SpriteRenderer 或 cmd.Blit 给的 _MainTex（docs/course-plan.md「存进 shader 库和翻译成 Unity」）
   */
  role: TextureRole | null;
  /**
   * 这张图存的是数（比如法线），不是颜色：课页照样当普通的图用，翻译成 Unity 时读它的结果不换算色彩空间，
   * 用法说明写明导入时把 sRGB 关掉（docs/course-plan.md「存进 shader 库和翻译成 Unity」）
   */
  data: boolean;
}

export type TextureRole = "sprite" | "screen";
export const TEXTURE_ROLE_LABELS: Record<TextureRole, string> = { sprite: "代替精灵", screen: "代替屏幕" };

export const CHANNEL_KEYS = ["iChannel0", "iChannel1", "iChannel2", "iChannel3"] as const;

export interface LessonMeta {
  id: string;
  title: string;
  prerequisites: string[];
  summary: string;
  /** 第 7 级起才有 */
  tags: LessonTags | null;
  /** 按纹理槽排好；没有图就是空数组 */
  textures: LessonTexture[];
  /** 保留 mainImage 写出的 alpha：预览铺在棋盘格上，判定按预乘后的颜色比（docs/course-plan.md「透明度」） */
  alpha: boolean;
  /** 这一节画在哪个 3D 模型上，代码写 mainSurface；画平面的节是 null */
  model: Shape | null;
  exercises: Partial<Record<ExerciseKey, ExerciseConfig>>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";

function parseJson(text: string, where: string, problems: string[]): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    problems.push(`${where} 不是合法的 JSON：${(err as Error).message}`);
    return null;
  }
}

export function parseCourseIndex(text: string): { index: CourseIndex | null; problems: string[] } {
  const problems: string[] = [];
  const raw = parseJson(text, "course.json", problems);
  if (raw === null) return { index: null, problems };
  if (!isObject(raw) || !Array.isArray(raw.levels)) {
    problems.push("course.json 里要有 levels 数组");
    return { index: null, problems };
  }
  const levels = raw.levels.map((level, i) => {
    const where = `course.json 第 ${i + 1} 级`;
    if (!isObject(level)) {
      problems.push(`${where}不是对象`);
      return { title: `第 ${i + 1} 级`, lessons: [] };
    }
    if (!isString(level.title) || !level.title.trim()) problems.push(`${where}没有 title`);
    const lessons = Array.isArray(level.lessons) ? level.lessons : [];
    if (!Array.isArray(level.lessons)) problems.push(`${where}没有 lessons 数组`);
    if (lessons.some((id) => !isString(id) || !id)) problems.push(`${where}的 lessons 里有不是字符串的 id`);
    return { title: isString(level.title) ? level.title : `第 ${i + 1} 级`, lessons: lessons.filter((id): id is string => isString(id) && !!id) };
  });
  return { index: { levels }, problems };
}

function parseSize(value: unknown, where: string, problems: string[]): [number, number] {
  if (value === undefined) return [...DEFAULT_SIZE];
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !value.every((n) => Number.isInteger(n) && n >= SIZE_STEP && n <= 4096 && n % SIZE_STEP === 0)
  ) {
    problems.push(`${where} 的 size 要写成 [宽, 高]，宽和高都是 ${SIZE_STEP} 的倍数`);
    return [...DEFAULT_SIZE];
  }
  return [value[0], value[1]];
}

const TOLERANCE_KEYS: (keyof Tolerance)[] = ["threshold", "mean", "maxOver", "downscale", "blur"];

function parseTolerance(value: unknown, where: string, challenge: boolean, problems: string[]): Partial<Tolerance> {
  if (value === undefined) return {};
  if (!isObject(value)) {
    problems.push(`${where} 的 tolerance 要是对象`);
    return {};
  }
  const out: Partial<Tolerance> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!TOLERANCE_KEYS.includes(key as keyof Tolerance)) {
      problems.push(`${where} 的 tolerance 里没有 ${key} 这一项`);
      continue;
    }
    if (!challenge && (key === "downscale" || key === "blur")) {
      problems.push(`${where} 是填空，不能改 ${key}（只有挑战先缩小再模糊）`);
      continue;
    }
    const ok =
      typeof v === "number" &&
      Number.isFinite(v) &&
      v >= 0 &&
      (key === "mean" || Number.isInteger(v)) &&
      (key !== "downscale" || v >= 1) &&
      (key !== "blur" || (v >= 1 && v % 2 === 1));
    if (!ok) {
      problems.push(`${where} 的 tolerance.${key} 不对（blur 要是正奇数，downscale、threshold、maxOver 要是整数）`);
      continue;
    }
    out[key as keyof Tolerance] = v as number;
  }
  return out;
}

function parseTextures(value: unknown, where: string, problems: string[]): LessonTexture[] {
  if (value === undefined) return [];
  if (!isObject(value)) {
    problems.push(`${where} 的 textures 要是对象，键是 ${CHANNEL_KEYS.join("、")}`);
    return [];
  }
  const out: LessonTexture[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const at = `${where} 的 textures.${key}`;
    const channel = (CHANNEL_KEYS as readonly string[]).indexOf(key);
    if (channel < 0) {
      problems.push(`${at}：键只能是 ${CHANNEL_KEYS.join("、")}`);
      continue;
    }
    if (!isObject(entry)) {
      problems.push(`${at} 要是对象`);
      continue;
    }
    for (const extra of Object.keys(entry)) {
      if (!["file", "wrap", "filter", "source", "role", "data"].includes(extra)) problems.push(`${at} 里没有 ${extra} 这一项`);
    }
    const { file, wrap, filter, source, role, data } = entry;
    const before = problems.length;
    // 只认英文文件名：路径里不能有子文件夹，也省得在不同系统上碰到编码问题
    if (!isString(file) || !/^[\w.-]+\.(png|jpe?g|webp)$/i.test(file)) problems.push(`${at} 的 file 要是 assets/ 里的图片文件名（英文，png、jpg 或 webp）`);
    if (wrap !== "repeat" && wrap !== "clamp") problems.push(`${at} 的 wrap 要是 "repeat" 或 "clamp"`);
    if (filter !== "linear" && filter !== "nearest") problems.push(`${at} 的 filter 要是 "linear" 或 "nearest"`);
    if (!isString(source) || !source.trim()) problems.push(`${at} 没有 source（图从哪来、什么授权）`);
    if (role !== undefined && role !== "sprite" && role !== "screen") problems.push(`${at} 的 role 要是 "sprite" 或 "screen"`);
    else if (role !== undefined && channel !== 0) problems.push(`${at}：role 只能写在 iChannel0 上`);
    if (data !== undefined && typeof data !== "boolean") problems.push(`${at} 的 data 要写 true 或 false`);
    // 精灵和屏幕都是颜色图
    else if (data === true && role !== undefined) problems.push(`${at}：写了 role 的图是颜色图，不写 data`);
    if (problems.length === before) {
      const parsedRole = (role as TextureRole | undefined) ?? null;
      out.push({
        channel,
        file: file as string,
        wrap: wrap as WrapMode,
        filter: filter as FilterMode,
        source: source as string,
        role: parsedRole,
        data: data === true,
      });
    }
  }
  return out.sort((a, b) => a.channel - b.channel);
}

export function parseLessonMeta(text: string, where: string): { meta: LessonMeta | null; problems: string[] } {
  const problems: string[] = [];
  const raw = parseJson(text, where, problems);
  if (raw === null) return { meta: null, problems };
  if (!isObject(raw)) {
    problems.push(`${where} 要是一个对象`);
    return { meta: null, problems };
  }
  if (!isString(raw.id) || !/^[a-z0-9][a-z0-9-]*$/.test(raw.id)) {
    problems.push(`${where} 的 id 要是小写英文短名（字母、数字、连字符）`);
    return { meta: null, problems };
  }
  if (!isString(raw.title) || !raw.title.trim()) problems.push(`${where} 没有 title`);
  if (!isString(raw.summary) || !raw.summary.trim()) problems.push(`${where} 没有 summary（一句话总结）`);
  const prerequisites = Array.isArray(raw.prerequisites) ? raw.prerequisites.filter(isString) : [];
  if (raw.prerequisites !== undefined && (!Array.isArray(raw.prerequisites) || prerequisites.length !== raw.prerequisites.length)) {
    problems.push(`${where} 的 prerequisites 要是 id 数组`);
  }
  if ("level" in raw) problems.push(`${where} 里不写 level：节属于哪一级只看 course.json`);
  if (raw.alpha !== undefined && typeof raw.alpha !== "boolean") problems.push(`${where} 的 alpha 要写 true 或 false`);

  const model = SHAPES.find((s) => s.id === raw.model)?.id ?? null;
  if (raw.model !== undefined && !model) problems.push(`${where} 的 model 要是 ${SHAPES.map((s) => `"${s.id}"`).join("、")}`);

  let tags: LessonTags | null = null;
  if (raw.tags !== undefined) {
    const t = raw.tags;
    const use = isObject(t) && Array.isArray(t.use) ? t.use : null;
    if (
      !isObject(t) ||
      (t.target !== "object" && t.target !== "fullscreen") ||
      !use ||
      !use.length ||
      !use.every((u) => u === "game" || u === "ui") ||
      new Set(use).size !== use.length
    ) {
      problems.push(`${where} 的 tags 要写成 { "target": "object" 或 "fullscreen", "use": ["game"]、["ui"] 或 ["game", "ui"] }`);
    } else {
      tags = { target: t.target as LessonTags["target"], use: use as LessonTags["use"] };
    }
  }

  const exercises: Partial<Record<ExerciseKey, ExerciseConfig>> = {};
  if (raw.exercises !== undefined && !isObject(raw.exercises)) problems.push(`${where} 的 exercises 要是对象`);
  for (const [key, value] of Object.entries(isObject(raw.exercises) ? raw.exercises : {})) {
    const at = `${where} 的 exercises.${key}`;
    if (!(EXERCISE_KEYS as readonly string[]).includes(key)) {
      problems.push(`${at}：题名只能是 ${EXERCISE_KEYS.join("、")}`);
      continue;
    }
    if (!isObject(value)) {
      problems.push(`${at} 要是对象`);
      continue;
    }
    const hints = Array.isArray(value.hints) ? value.hints.filter((h): h is string => isString(h) && !!h.trim()) : [];
    if (value.hints !== undefined && (!Array.isArray(value.hints) || hints.length !== value.hints.length || hints.length < 1 || hints.length > 3)) {
      problems.push(`${at} 的 hints 要是 1 到 3 条文字`);
    }
    for (const extra of Object.keys(value)) {
      if (!["hints", "size", "tolerance"].includes(extra)) problems.push(`${at} 里没有 ${extra} 这一项`);
    }
    const size = parseSize(value.size, at, problems);
    const tolerance = parseTolerance(value.tolerance, at, key === "challenge", problems);
    // 缩小以后还要能整块地按 16×16 分：除不尽时最右、最上剩下的像素不比，缩成 0 的话任何代码都判过
    const downscale = tolerance.downscale ?? (key === "challenge" ? CHALLENGE_TOLERANCE : FILL_TOLERANCE).downscale;
    if (size.some((n) => n % (downscale * BLOCK) !== 0)) {
      problems.push(`${at} 的 size 要能被 ${downscale * BLOCK} 整除（缩小 ${downscale} 倍以后按 ${BLOCK}×${BLOCK} 分块）`);
    }
    exercises[key as ExerciseKey] = { hints: hints.slice(0, 3), size, tolerance };
  }

  return {
    meta: {
      id: raw.id,
      title: isString(raw.title) ? raw.title : raw.id,
      prerequisites,
      summary: isString(raw.summary) ? raw.summary : "",
      tags,
      textures: parseTextures(raw.textures, where, problems),
      alpha: raw.alpha === true,
      model,
      exercises,
    },
    problems,
  };
}

export function exerciseConfig(meta: LessonMeta, key: ExerciseKey): ExerciseConfig {
  return meta.exercises[key] ?? { hints: [], size: [...DEFAULT_SIZE], tolerance: {} };
}

export function toleranceFor(meta: LessonMeta, key: ExerciseKey): Tolerance {
  return { ...(key === "challenge" ? CHALLENGE_TOLERANCE : FILL_TOLERANCE), ...exerciseConfig(meta, key).tolerance };
}

/** 文件夹名：L级-两位序号-id，只给人看，程序以 course.json 为准（校验脚本检查两者一致） */
export function folderName(level: number, index: number, id: string): string {
  return `L${level}-${String(index).padStart(2, "0")}-${id}`;
}

export const EXERCISE_LABELS: Record<ExerciseKey, string> = {
  "fill-1": "填空 1",
  "fill-2": "填空 2",
  "fill-3": "填空 3",
  challenge: "挑战",
};

/** 题目文件：哈希记的就是它 */
export function templateFile(key: ExerciseKey): string {
  return key === "challenge" ? "challenge.start.glsl" : `${key}.glsl`;
}

/** 参考答案文件：目标窗口画的、判定比的都是它 */
export function answerFile(key: ExerciseKey): string {
  return key === "challenge" ? "challenge.glsl" : `${key}.answer.glsl`;
}

/**
 * 进度（progress.json，放在 config.json 旁边）：每道题的状态、尝试次数、学员当前代码、题目文件的哈希、通过时间。
 * 这里只有数据结构和纯函数，读写见 fs.ts。
 */
import { FILL_KEYS, type ExerciseKey, type FillKey, type LessonMeta } from "./model";

/** 未做、进行中、通过 */
export type ExerciseStatus = "todo" | "doing" | "passed";

export interface ExerciseProgress {
  status: ExerciseStatus;
  /** 通过的方式：自动判定过的，还是点了「我觉得一样了」 */
  passMode: "auto" | "manual" | null;
  /** 点「检查」的次数 */
  attempts: number;
  /** 学员当前代码（全文）；没改过时为 null */
  code: string | null;
  /** 存档时题目文件的哈希：和现在的不一样，说明题目改过 */
  hash: string | null;
  /** 第一次通过的时间（ISO 字符串） */
  passedAt: string | null;
}

export interface CourseProgress {
  version: 1;
  lessons: Record<string, Partial<Record<ExerciseKey, ExerciseProgress>>>;
}

export const emptyProgress = (): CourseProgress => ({ version: 1, lessons: {} });

/** 进度的格式版本；读到比它大的，说明是更新的 ShaderMind 写的 */
export const PROGRESS_VERSION = 1;

/** 更新版本写的进度：这个版本认不出来，也不能拿空进度去覆盖它 */
export function isNewerProgress(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const version = (value as Record<string, unknown>).version;
  return typeof version === "number" && version > PROGRESS_VERSION;
}

const blank = (): ExerciseProgress => ({ status: "todo", passMode: null, attempts: 0, code: null, hash: null, passedAt: null });

function sanitizeExercise(value: unknown): ExerciseProgress | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const status: ExerciseStatus = r.status === "passed" || r.status === "doing" ? r.status : "todo";
  return {
    status,
    passMode: status === "passed" ? (r.passMode === "manual" ? "manual" : "auto") : null,
    attempts: Number.isInteger(r.attempts) && (r.attempts as number) >= 0 ? (r.attempts as number) : 0,
    code: typeof r.code === "string" ? r.code : null,
    hash: typeof r.hash === "string" ? r.hash : null,
    passedAt: typeof r.passedAt === "string" ? r.passedAt : null,
  };
}

/** 磁盘上的进度可能是旧版本或被手工改坏的：逐项收敛，认不出的丢掉 */
export function sanitizeProgress(value: unknown): CourseProgress {
  const out = emptyProgress();
  if (!value || typeof value !== "object") return out;
  const lessons = (value as Record<string, unknown>).lessons;
  if (!lessons || typeof lessons !== "object") return out;
  for (const [id, entry] of Object.entries(lessons as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const exercises: Partial<Record<ExerciseKey, ExerciseProgress>> = {};
    for (const [key, ex] of Object.entries(entry as Record<string, unknown>)) {
      const clean = sanitizeExercise(ex);
      if (clean && (key === "challenge" || (FILL_KEYS as string[]).includes(key))) exercises[key as ExerciseKey] = clean;
    }
    out.lessons[id] = exercises;
  }
  return out;
}

export function exerciseProgress(progress: CourseProgress, lesson: string, key: ExerciseKey): ExerciseProgress {
  return progress.lessons[lesson]?.[key] ?? blank();
}

/** 改一道题的进度（没有就新建），返回改后的那一条 */
export function updateExercise(
  progress: CourseProgress,
  lesson: string,
  key: ExerciseKey,
  change: Partial<ExerciseProgress>,
): ExerciseProgress {
  const entry = (progress.lessons[lesson] ??= {});
  const next = { ...exerciseProgress(progress, lesson, key), ...change };
  entry[key] = next;
  return next;
}

/** 本节完成 = 挑战通过（自动或手动） */
export const lessonCompleted = (progress: CourseProgress, lesson: string) =>
  exerciseProgress(progress, lesson, "challenge").status === "passed";

/** 可学 = 前置节都完成了 */
export const lessonUnlocked = (progress: CourseProgress, meta: LessonMeta) =>
  meta.prerequisites.every((id) => lessonCompleted(progress, id));

/** 填空过了解锁下一道；第一道一直能做 */
export function fillUnlocked(progress: CourseProgress, lesson: string, key: FillKey): boolean {
  const i = FILL_KEYS.indexOf(key);
  return i === 0 || exerciseProgress(progress, lesson, FILL_KEYS[i - 1]).status === "passed";
}

/** 题目文件的哈希（FNV-1a，32 位，加上长度）：只用来发现题目改过，不用防碰撞 */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(16)}-${h.toString(16).padStart(8, "0")}`;
}

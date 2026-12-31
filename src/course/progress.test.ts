import { describe, expect, it } from "vitest";
import type { LessonMeta } from "./model";
import { emptyProgress, fillUnlocked, hashText, isNewerProgress, lessonCompleted, lessonUnlocked, sanitizeProgress, updateExercise } from "./progress";

const meta = (id: string, prerequisites: string[] = []): LessonMeta => ({ id, title: id, prerequisites, summary: "", tags: null, textures: [], alpha: false, model: null, exercises: {} });

describe("进度", () => {
  it("挑战通过才算本节完成；前置节都完成了才解锁", () => {
    const p = emptyProgress();
    expect(lessonUnlocked(p, meta("b", ["a"]))).toBe(false);
    updateExercise(p, "a", "fill-1", { status: "passed" });
    expect(lessonCompleted(p, "a")).toBe(false);
    updateExercise(p, "a", "challenge", { status: "passed", passMode: "manual" });
    expect(lessonCompleted(p, "a")).toBe(true);
    expect(lessonUnlocked(p, meta("b", ["a"]))).toBe(true);
  });

  it("填空过了解锁下一道，第一道一直能做", () => {
    const p = emptyProgress();
    expect(fillUnlocked(p, "a", "fill-1")).toBe(true);
    expect(fillUnlocked(p, "a", "fill-2")).toBe(false);
    updateExercise(p, "a", "fill-1", { status: "passed" });
    expect(fillUnlocked(p, "a", "fill-2")).toBe(true);
    expect(fillUnlocked(p, "a", "fill-3")).toBe(false);
  });

  it("磁盘上的进度逐项收敛：认不出的题名、状态、类型都不要", () => {
    const p = sanitizeProgress({
      lessons: { a: { "fill-1": { status: "passed", passMode: "weird", attempts: 3, code: "x", hash: "h" }, "fill-9": { status: "passed" }, challenge: { status: "??", attempts: -1 } } },
    });
    expect(p.lessons.a["fill-1"]).toEqual({ status: "passed", passMode: "auto", attempts: 3, code: "x", hash: "h", passedAt: null });
    expect(p.lessons.a.challenge).toEqual({ status: "todo", passMode: null, attempts: 0, code: null, hash: null, passedAt: null });
    expect(Object.keys(p.lessons.a)).not.toContain("fill-9");
    expect(sanitizeProgress("garbage")).toEqual(emptyProgress());
  });

  it("哈希只看内容：一样的文本一样，改一个字就不一样", () => {
    expect(hashText("abc")).toBe(hashText("abc"));
    expect(hashText("abc")).not.toBe(hashText("abd"));
  });

  it("更新版本写的进度认得出来（不拿去覆盖），旧的、坏的、空的都不算", () => {
    expect(isNewerProgress({ version: 2, lessons: {} })).toBe(true);
    expect(isNewerProgress({ version: 1, lessons: {} })).toBe(false);
    expect(isNewerProgress({ lessons: {} })).toBe(false);
    expect(isNewerProgress(null)).toBe(false);
    expect(isNewerProgress("x")).toBe(false);
  });
});

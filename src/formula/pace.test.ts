import { expect, it } from "vitest";
import { Pace } from "./pace";

/** 跑 seconds 秒，每帧 frameMs、在小图上花 workMs，数一数每种图画了几次 */
function run(pace: Pace, from: number, seconds: number, frameMs: number, workMs = 0): { now: number; focus: number; small: number } {
  let now = from;
  const drawn = { focus: from, small: from };
  const count = { focus: 0, small: 0 };
  while (now < from + seconds * 1000) {
    now += frameMs;
    pace.frame(now);
    pace.work(workMs);
    for (const kind of ["focus", "small"] as const) {
      if (!pace.due(now - drawn[kind], kind === "focus")) continue;
      drawn[kind] = now;
      count[kind]++;
    }
  }
  return { now, focus: count.focus / seconds, small: count.small / seconds };
}

it("大预览流畅：几秒里加到一秒三十多次；不同刷新率的屏幕差不多", () => {
  for (const hz of [60, 75, 144]) {
    const pace = new Pace();
    const { now } = run(pace, 1000, 10, 1000 / hz);
    const { focus, small } = run(pace, now, 5, 1000 / hz);
    expect(focus, `${hz}`).toBeGreaterThan(28);
    expect(focus, `${hz}`).toBeLessThan(40);
    expect(small, `${hz}`).toBeCloseTo(focus, 0);
  }
});

it("掉帧：都退回一秒不到 10 次；小图先退，盯着看的那张后退", () => {
  const pace = new Pace();
  let { now } = run(pace, 1000, 10, 13);
  ({ now } = run(pace, now, 0.8, 30));
  expect(pace.spare).toBeLessThan(0.3);
  expect(pace.due(40, true)).toBe(true);
  expect(pace.due(40, false)).toBe(false);
  ({ now } = run(pace, now, 3, 30));
  const { focus, small } = run(pace, now, 5, 30);
  expect(focus).toBeLessThanOrEqual(10);
  expect(small).toBeLessThanOrEqual(10);
});

it("一直画得慢的着色器，从一开始就不加", () => {
  const pace = new Pace();
  expect(run(pace, 1000, 10, 25).small).toBeLessThanOrEqual(10);
});

it("主线程花在小图上的时间太多：预览没掉帧也往回让", () => {
  const pace = new Pace();
  const { now } = run(pace, 1000, 10, 13);
  expect(pace.spare).toBe(1);
  run(pace, now, 3, 13, 5);
  expect(pace.spare).toBeLessThan(0.5);
});

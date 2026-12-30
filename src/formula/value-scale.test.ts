import { expect, it } from "vitest";
import { follow } from "./value-scale";

it("0 的刻度：抖一点点不动，真的在动才跟，最多落后 slack", () => {
  let shown = follow(null, 0.5, 0.01);
  expect(shown).toBe(0.5);
  for (const at of [0.501, 0.499, 0.5005, 0.4995]) expect((shown = follow(shown, at, 0.01))).toBe(0.5);
  expect((shown = follow(shown, 0.6, 0.01))).toBeCloseTo(0.59);
  // 跟上以后又开始抖：停在原地
  expect(follow(shown, 0.599, 0.01)).toBe(shown);
  expect(follow(shown, 0.4, 0.01)).toBeCloseTo(0.41);
});

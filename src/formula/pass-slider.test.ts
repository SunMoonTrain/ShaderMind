import { expect, it } from "vitest";
import { passAt, stepOf } from "./pass-slider";

it("滑条共「总圈数 + 1」格：第 1 圈在最左，最后一圈右边还有一格末次", () => {
  expect([0, 1, 62, 63, 64].map((step) => passAt(step, 64))).toEqual([1, 2, 63, 64, 0]);
  for (let step = 0; step <= 160; step++) expect(stepOf(passAt(step, 160), 160)).toBe(step);
  // 出了两头就停在两头
  expect([passAt(-1, 64), passAt(65, 64)]).toEqual([1, 0]);
});

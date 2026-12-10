import { describe, expect, it } from "vitest";
import { diffLines, hunkKind, splitLines, type LineHunk } from "./line-diff";

/** 按 hunk 把 a 改成 b：结果必须和 b 一样 */
function apply(a: string[], b: string[], hunks: LineHunk[]): string[] {
  const out: string[] = [];
  let i = 0;
  for (const h of hunks) {
    out.push(...a.slice(i, h.aFrom));
    out.push(...b.slice(h.bFrom, h.bTo));
    i = h.aTo;
  }
  out.push(...a.slice(i));
  return out;
}

/** 最长公共子序列的长度（动态规划，当作参照） */
function lcs(a: string[], b: string[]): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length];
}

const L = (s: string) => (s ? s.split(",") : []);

describe("按行对比", () => {
  it("一样时没有改动", () => {
    expect(diffLines(L("a,b,c"), L("a,b,c"))).toEqual([]);
  });

  it("新增、删除、修改各认得出", () => {
    const added = diffLines(L("a,b,c"), L("a,x,y,b,c"));
    expect(added).toEqual([{ aFrom: 1, aTo: 1, bFrom: 1, bTo: 3 }]);
    expect(hunkKind(added[0])).toBe("added");

    const deleted = diffLines(L("a,b,c,d"), L("a,d"));
    expect(deleted).toEqual([{ aFrom: 1, aTo: 3, bFrom: 1, bTo: 1 }]);
    expect(hunkKind(deleted[0])).toBe("deleted");

    const modified = diffLines(L("a,b,c"), L("a,B,c"));
    expect(modified).toEqual([{ aFrom: 1, aTo: 2, bFrom: 1, bTo: 2 }]);
    expect(hunkKind(modified[0])).toBe("modified");
  });

  it("几处改动混在一起时分成几段", () => {
    const a = L("1,2,3,4,5,6,7,8");
    const b = L("1,new,2,3,FOUR,5,7,8,tail");
    const hunks = diffLines(a, b);
    expect(hunks.map(hunkKind)).toEqual(["added", "modified", "deleted", "added"]);
    expect(apply(a, b, hunks)).toEqual(b);
  });

  it("开头、结尾的改动", () => {
    expect(diffLines(L("a,b"), L("x,a,b"))).toEqual([{ aFrom: 0, aTo: 0, bFrom: 0, bTo: 1 }]);
    expect(diffLines(L("a,b"), L("b"))).toEqual([{ aFrom: 0, aTo: 1, bFrom: 0, bTo: 0 }]);
    expect(diffLines(L("a,b"), L("a"))).toEqual([{ aFrom: 1, aTo: 2, bFrom: 1, bTo: 1 }]);
    expect(diffLines(L(""), L("a,b"))).toEqual([{ aFrom: 0, aTo: 0, bFrom: 0, bTo: 2 }]);
  });

  it("CRLF 和 LF 切出来的行一样", () => {
    expect(splitLines("a\r\nb\nc\rd")).toEqual(["a", "b", "c", "d"]);
    expect(diffLines(splitLines("a\r\nb\r\n"), splitLines("a\nb\n"))).toEqual([]);
  });

  it("随机的输入：按结果能把 a 改成 b，并且改的行数最少", () => {
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let round = 0; round < 400; round++) {
      const alphabet = 2 + Math.floor(rand() * 5);
      const line = () => String.fromCharCode(97 + Math.floor(rand() * alphabet));
      const a = Array.from({ length: Math.floor(rand() * 14) }, line);
      const b = Array.from({ length: Math.floor(rand() * 14) }, line);
      const hunks = diffLines(a, b);
      expect(apply(a, b, hunks)).toEqual(b);
      const changed = hunks.reduce((n, h) => n + (h.aTo - h.aFrom) + (h.bTo - h.bFrom), 0);
      expect(changed).toBe(a.length + b.length - 2 * lcs(a, b));
      // 段落按顺序、不重叠，中间至少隔一行相同的
      for (let i = 1; i < hunks.length; i++) expect(hunks[i].aFrom).toBeGreaterThan(hunks[i - 1].aTo);
    }
  });

  it("差别巨大时整段算一处修改，不卡", () => {
    const a = Array.from({ length: 6000 }, (_, i) => `a${i}`);
    const b = Array.from({ length: 6000 }, (_, i) => `b${i}`);
    const t = performance.now();
    expect(diffLines(a, b)).toEqual([{ aFrom: 0, aTo: 6000, bFrom: 0, bTo: 6000 }]);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe("按行对比的开销", () => {
  it("改动在 1000 步以内的长文件照常细比，结果正确", () => {
    const a = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
    const b = a.slice();
    for (let i = 0; i < 3000; i += 10) b[i] = `changed ${i}`;
    const t = performance.now();
    const hunks = diffLines(a, b);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(hunks).toHaveLength(300);
    expect(hunks.every((h) => h.aTo - h.aFrom === 1 && h.bTo - h.bFrom === 1)).toBe(true);
  });
});

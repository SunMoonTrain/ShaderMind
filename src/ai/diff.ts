/**
 * 按行比较两版代码，生成带上下文的差异块，用于在助手面板里展示这次改了什么。
 */

export interface DiffLine {
  kind: "same" | "del" | "add";
  text: string;
  /** 在旧版 / 新版里的行号，从 1 起 */
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffResult {
  hunks: DiffLine[][];
  added: number;
  removed: number;
}

export const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");

/**
 * 去掉注释和排版后的词法单元。不能简单删掉所有空白：`- -a` 和 `--a`、`#define F(x)` 和 `#define F (x)` 只差空白，意思却不一样。
 * 所以多字符运算符算一个单元；预处理行的换行有意义，整行算一个单元，只合并里面连续的空白。
 */
function tokensOf(code: string): string[] {
  return stripComments(code)
    .split("\n")
    .flatMap((line) =>
      line.trimStart().startsWith("#")
        ? [line.trim().replace(/\s+/g, " ")]
        : (line.match(/[A-Za-z_]\w*|\.?\d[\w.]*|\+\+|--|<<=?|>>=?|&&|\|\||\^\^|[-+*/%<>=!&|^]=|\S/g) ?? []),
    );
}

/** 除注释和排版外程序有没有变；没变时画面也不会变 */
export function sameCode(before: string, after: string): boolean {
  const a = tokensOf(before);
  const b = tokensOf(after);
  return a.length === b.length && a.every((token, i) => token === b[i]);
}

/** 代码里的数值（不含注释），按值比较：1. 和 1.0 算同一个；vec3、p2 这样的名字里的数字不算 */
function numbersIn(code: string): number[] {
  const found = stripComments(code).match(/(?<![\w.])(?:0[xX][\da-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g);
  return (found ?? []).map(Number);
}

/** 在 a 里、但 b 里没有的值，重复的值按个数算 */
function minus(a: number[], b: number[]): number[] {
  const rest = [...b];
  return a.filter((n) => {
    const i = rest.indexOf(n);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

/**
 * 看差异之前要先知道的一句话。只动了注释和空白时说清楚，这时也不做自检（用户要的是改画面时，从这句就能看出模型没改对）。
 * 整段重写已有代码（rewrite）的差异会铺满屏幕，手调过的数值被动了很难看出来，所以在本地比一遍数值少了哪些、多了哪些。
 * 其余情况看差异就够了，返回 undefined。
 */
export function describeChange(before: string, after: string, rewrite: boolean): { text: string; warn: boolean } | undefined {
  if (sameCode(before, after)) return { text: "只动了注释和空白，代码和数值都没变，画面不会变，没有做自检", warn: false };
  if (!rewrite) return undefined;
  const lost = minus(numbersIn(before), numbersIn(after));
  const added = minus(numbersIn(after), numbersIn(before));
  if (!lost.length && !added.length) return { text: "整段重写：除注释和空白外代码也改了，数值都没变，请看差异确认", warn: false };
  const list = (values: number[]) => `${values.slice(0, 8).join("、") || "无"}${values.length > 8 ? ` 等 ${values.length} 个` : ""}`;
  return { text: `整段重写：数值有变化，请确认是这次要求改的（少了 ${list(lost)}；多了 ${list(added)}）`, warn: true };
}

/** 中间不同的部分超过这个规模（行数乘积）就不逐行比对，直接整段算删除 + 新增 */
const MAX_CELLS = 4_000_000;

export function diffLines(before: string, after: string, context = 2): DiffResult {
  const a = before.split("\n");
  const b = after.split("\n");

  // 先去掉首尾相同的行，只对中间做 LCS
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const ops: DiffLine[] = [];
  for (let i = 0; i < start; i++) ops.push({ kind: "same", text: a[i], oldLine: i + 1, newLine: i + 1 });

  const n = endA - start;
  const m = endB - start;
  if (n * m <= MAX_CELLS) {
    // lcs[i][j]：a[start+i..endA) 和 b[start+j..endB) 的最长公共子序列长度
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i][j] = a[start + i] === b[start + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) {
        ops.push({ kind: "same", text: a[start + i], oldLine: start + i + 1, newLine: start + j + 1 });
        i++;
        j++;
      } else if (i < n && (j === m || lcs[i + 1][j] >= lcs[i][j + 1])) {
        // 先删后加，和常见的 diff 一样
        ops.push({ kind: "del", text: a[start + i], oldLine: start + i + 1, newLine: null });
        i++;
      } else {
        ops.push({ kind: "add", text: b[start + j], oldLine: null, newLine: start + j + 1 });
        j++;
      }
    }
  } else {
    for (let i = start; i < endA; i++) ops.push({ kind: "del", text: a[i], oldLine: i + 1, newLine: null });
    for (let j = start; j < endB; j++) ops.push({ kind: "add", text: b[j], oldLine: null, newLine: j + 1 });
  }

  const shift = b.length - a.length;
  for (let i = endA; i < a.length; i++) ops.push({ kind: "same", text: a[i], oldLine: i + 1, newLine: i + 1 + shift });

  // 每处改动前后各留 context 行，挨得近的合成一块
  const keep = new Uint8Array(ops.length);
  ops.forEach((op, k) => {
    if (op.kind === "same") return;
    for (let d = Math.max(0, k - context); d <= Math.min(ops.length - 1, k + context); d++) keep[d] = 1;
  });
  const hunks: DiffLine[][] = [];
  let current: DiffLine[] | null = null;
  ops.forEach((op, k) => {
    if (!keep[k]) {
      current = null;
      return;
    }
    if (!current) hunks.push((current = []));
    current.push(op);
  });

  return {
    hunks,
    added: ops.filter((op) => op.kind === "add").length,
    removed: ops.filter((op) => op.kind === "del").length,
  };
}

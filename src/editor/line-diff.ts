/**
 * 按行对比（Myers 的 O(ND) 差异算法）：HEAD 里的版本 a 和编辑器里现在的内容 b。
 * 结果是一段一段的改动（hunk），给行号旁的改动标记用。只有纯函数。
 */

/** 一段改动：a 里 [aFrom, aTo) 这几行变成了 b 里 [bFrom, bTo) 这几行（都从 0 数，左闭右开） */
export interface LineHunk {
  aFrom: number;
  aTo: number;
  bFrom: number;
  bTo: number;
}

export type HunkKind = "added" | "modified" | "deleted";

export function hunkKind(h: LineHunk): HunkKind {
  if (h.aFrom === h.aTo) return "added";
  if (h.bFrom === h.bTo) return "deleted";
  return "modified";
}

/** 按换行切成行；\r\n、\r 都算换行（磁盘上的文件可能是 CRLF，Git 里存的是 LF） */
export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/**
 * 中间不同的那段超过这么多步编辑还没对上，就不再细比，整段算一处修改：
 * 着色器文件不会有这么大的差别，只是防一个巨大的文件整个换掉时卡住输入
 */
const MAX_EDITS = 1000;

/**
 * a、b 两组行的差异。先去掉开头、结尾相同的行，中间用 Myers 算最短编辑序列，再把挨着的删除和插入并成一段。
 */
export function diffLines(a: string[], b: string[]): LineHunk[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  if (start === endA && start === endB) return [];
  if (start === endA || start === endB) return [{ aFrom: start, aTo: endA, bFrom: start, bTo: endB }];

  const edits = myers(a, b, start, endA, start, endB);
  if (!edits) return [{ aFrom: start, aTo: endA, bFrom: start, bTo: endB }];
  return group(edits, start, endA, start, endB);
}

/** 编辑序列里的一步：删 a 的第 i 行，或插入 b 的第 j 行（相同的行不记） */
type Edit = { del: true; i: number; j: number } | { del: false; i: number; j: number };

/** Myers：在 a[a0, a1) 和 b[b0, b1) 之间找最短编辑序列；超过 MAX_EDITS 步返回 null */
function myers(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number): Edit[] | null {
  const n = a1 - a0;
  const m = b1 - b0;
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  // 每一轮开始时 v 里用得到的那一段（k 从 -d-1 到 d+1）：倒着走回去时要用。只存这一段，内存是 O(D²) 而不是 O(D·(N+M))
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return null;

  // 从终点倒着走回起点，记下每一步是删还是插
  const edits: Edit[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    // trace[d] 的第 0 个对应 k = -d-1
    const at = (k: number) => trace[d][k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
    }
    if (down) edits.push({ del: false, i: a0 + x, j: b0 + prevY });
    else edits.push({ del: true, i: a0 + prevX, j: b0 + y });
    x = prevX;
    y = prevY;
  }
  return edits.reverse();
}

/** 把编辑序列按位置并成一段段：中间没有相同行隔开的删除和插入算同一段 */
function group(edits: Edit[], a0: number, a1: number, b0: number, b1: number): LineHunk[] {
  const hunks: LineHunk[] = [];
  let cur: LineHunk | null = null;
  for (const e of edits) {
    // 这一步在 a、b 里的位置：删除是 (i, j)，插入是 (i, j)，j / i 是另一边此刻走到的位置
    const ai = e.i;
    const bj = e.j;
    if (cur && ai === cur.aTo && bj === cur.bTo) {
      if (e.del) cur.aTo++;
      else cur.bTo++;
      continue;
    }
    if (cur) hunks.push(cur);
    cur = { aFrom: ai, aTo: ai + (e.del ? 1 : 0), bFrom: bj, bTo: bj + (e.del ? 0 : 1) };
  }
  if (cur) hunks.push(cur);
  // 防御：段落应当都落在 [a0, a1) × [b0, b1) 之内
  return hunks.filter((h) => h.aFrom >= a0 && h.aTo <= a1 && h.bFrom >= b0 && h.bTo <= b1);
}

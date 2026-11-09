/**
 * 填空和挑战的 TODO 区：能改的行用整行的 `// TODO 开始` 和 `// TODO 结束` 圈出，区外都锁定，标记行本身也锁定。
 * 这里只看文本：编辑器的锁定（editor/locks.ts）、校验脚本、题目改过后的「保留」都用它。
 * 传进来的文本要先统一成 \n 换行（课程文件读进来时就统一了）。
 */

export const TODO_START = "// TODO 开始";
export const TODO_END = "// TODO 结束";

export interface TodoRegion {
  /** 两条标记行的行号，从 0 起 */
  startLine: number;
  endLine: number;
}

export type RegionParse = { ok: true; regions: TodoRegion[] } | { ok: false; error: string };

export function parseRegions(text: string): RegionParse {
  const lines = text.split("\n");
  const regions: TodoRegion[] = [];
  let open = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === TODO_START) {
      if (open >= 0) return { ok: false, error: `第 ${i + 1} 行：第 ${open + 1} 行开始的 TODO 区还没结束` };
      open = i;
    } else if (line === TODO_END) {
      if (open < 0) return { ok: false, error: `第 ${i + 1} 行：「${TODO_END}」前面没有「${TODO_START}」` };
      if (i === open + 1) return { ok: false, error: `第 ${open + 1} 行开始的 TODO 区是空的，至少要有一行` };
      regions.push({ startLine: open, endLine: i });
      open = -1;
    }
  }
  if (open >= 0) return { ok: false, error: `第 ${open + 1} 行开始的 TODO 区没有「${TODO_END}」` };
  return { ok: true, regions };
}

/** 每一行开头的字符位置 */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

/**
 * 能编辑的几段（字符位置，两端都算）：每个区从第一行的行首到最后一行的行尾（不含行尾的换行）。
 * 所以在区里随便换行都行，但删不掉区的第一行前面、最后一行后面的换行，标记行就碰不到。标记不成对时全锁。
 */
export function editableSpans(text: string): { from: number; to: number }[] {
  const parsed = parseRegions(text);
  if (!parsed.ok) return [];
  const starts = lineStarts(text);
  return parsed.regions.map(({ startLine, endLine }) => ({ from: starts[startLine + 1], to: starts[endLine] - 1 }));
}

/** 每个 TODO 区里的内容（不含标记行），按顺序；标记不成对时为 null */
export function regionContents(text: string): string[] | null {
  const parsed = parseRegions(text);
  if (!parsed.ok) return null;
  const lines = text.split("\n");
  return parsed.regions.map((r) => lines.slice(r.startLine + 1, r.endLine).join("\n"));
}

/** 把各区的内容按顺序填进 template 的 TODO 区（题目改过后的「保留」）；个数对不上或标记不成对时为 null */
export function fillRegions(template: string, contents: readonly string[]): string | null {
  const parsed = parseRegions(template);
  if (!parsed.ok || parsed.regions.length !== contents.length) return null;
  const lines = template.split("\n");
  const out: string[] = [];
  let cursor = 0;
  parsed.regions.forEach((r, i) => {
    out.push(...lines.slice(cursor, r.startLine + 1), contents[i]);
    cursor = r.endLine;
  });
  out.push(...lines.slice(cursor));
  return out.join("\n");
}

/** TODO 区以外的部分：每个区的内容换成同一个占位，标记行留着。答案和题目在区外是否逐字一致，就比这个 */
export function outsideRegions(text: string): string | null {
  const contents = regionContents(text);
  return contents && fillRegions(text, contents.map(() => "\u0000"));
}

/** 某个字符位置在不在 TODO 区里（含标记行之间的所有行，不含标记行） */
export function inRegion(text: string, pos: number): boolean {
  return editableSpans(text).some((s) => pos >= s.from && pos <= s.to);
}

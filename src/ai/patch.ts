/**
 * 补丁应用器：把模型给的「查找-替换」修改块精确地打到代码上。
 *
 * 规则（不做模糊匹配）：
 * - 每块的 old 必须在原代码里恰好出现一次，按原样比较，空格、缩进、换行都算；
 * - 各块都对照同一份原代码定位，匹配范围不能重叠；
 * - 只要有一块不满足，整次修改都不应用，返回每个失败块的原因。
 */

export interface EditBlock {
  old: string;
  new: string;
  /** 模型给的一句话说明：这一块改了什么 */
  explain: string;
}

export type FailureReason = "empty" | "not_found" | "multiple" | "overlap";

export interface EditFailure {
  /** 第几块，从 0 起 */
  index: number;
  reason: FailureReason;
  /** multiple：old 出现的次数 */
  count?: number;
  /** overlap：和哪一块重叠 */
  other?: number;
}

/** 相对于原代码的一处替换，可以直接交给 CodeMirror */
export interface Change {
  from: number;
  to: number;
  insert: string;
}

export interface AppliedEdit {
  index: number;
  /** old 在原代码里的起始行号，从 1 起 */
  line: number;
  explain: string;
}

export type PatchResult =
  | { ok: true; code: string; changes: Change[]; applied: AppliedEdit[] }
  | { ok: false; failures: EditFailure[] };

function lineAt(source: string, pos: number): number {
  let line = 1;
  for (let i = source.indexOf("\n"); i >= 0 && i < pos; i = source.indexOf("\n", i + 1)) line++;
  return line;
}

/** 出现次数，重叠的也算（"aa" 在 "aaa" 里算两次）——只要不唯一就是歧义 */
function occurrences(source: string, needle: string): number[] {
  const found: number[] = [];
  for (let at = source.indexOf(needle); at >= 0; at = source.indexOf(needle, at + 1)) found.push(at);
  return found;
}

export function applyEdits(source: string, edits: EditBlock[]): PatchResult {
  const failures: EditFailure[] = [];
  const located: { index: number; from: number; to: number }[] = [];

  edits.forEach((edit, index) => {
    if (!edit.old) return failures.push({ index, reason: "empty" });
    const found = occurrences(source, edit.old);
    if (found.length === 0) return failures.push({ index, reason: "not_found" });
    if (found.length > 1) return failures.push({ index, reason: "multiple", count: found.length });
    located.push({ index, from: found[0], to: found[0] + edit.old.length });
  });

  located.sort((a, b) => a.from - b.from);
  for (let i = 1; i < located.length; i++) {
    if (located[i].from < located[i - 1].to) {
      failures.push({ index: located[i].index, reason: "overlap", other: located[i - 1].index });
    }
  }
  if (failures.length) return { ok: false, failures: failures.sort((a, b) => a.index - b.index) };

  let code = "";
  let pos = 0;
  const changes: Change[] = [];
  const applied: AppliedEdit[] = [];
  for (const { index, from, to } of located) {
    const edit = edits[index];
    code += source.slice(pos, from) + edit.new;
    pos = to;
    changes.push({ from, to, insert: edit.new });
    applied.push({ index, line: lineAt(source, from), explain: edit.explain });
  }
  code += source.slice(pos);
  return { ok: true, code, changes, applied };
}

/** 一个失败块的原因，给模型和界面看 */
export function describeFailure(failure: EditFailure): string {
  const n = failure.index + 1;
  switch (failure.reason) {
    case "empty":
      return `第 ${n} 块：old 是空的`;
    case "not_found":
      return `第 ${n} 块：old 在当前代码里找不到`;
    case "multiple":
      return `第 ${n} 块：old 在当前代码里出现了 ${failure.count} 次，不唯一`;
    case "overlap":
      return `第 ${n} 块：和第 ${(failure.other ?? 0) + 1} 块改的是同一段代码（范围重叠）`;
  }
}

/**
 * 把一次已经算好的修改（changes 相对 base）套到 current 上：等待回复期间用户改了代码时用。
 * 每处修改改掉的原文当成修改块的 old，按同样的规则（恰好出现一次、不重叠）在 current 里定位；
 * 用户改到了模型要改的地方、或者原文不再唯一时返回 null，不猜。applied 和 changes 一一对应（applyEdits 按位置排好的顺序）。
 */
export function rebaseChanges(
  base: string,
  changes: Change[],
  applied: AppliedEdit[],
  current: string,
): { code: string; changes: Change[]; applied: AppliedEdit[] } | null {
  if (!changes.length) return null;
  const edits = changes.map((c, i) => ({ old: base.slice(c.from, c.to), new: c.insert, explain: applied[i]?.explain ?? "" }));
  const result = applyEdits(current, edits);
  return result.ok ? { code: result.code, changes: result.changes, applied: result.applied } : null;
}

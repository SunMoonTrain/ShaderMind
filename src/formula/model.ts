/**
 * 公式视图的数据。解析在后台线程做（一份几 KB 的着色器要解析上百毫秒），主线程只负责显示和改写代码，
 * 所以这里都是能跨线程传的普通数据，也不依赖解析器。
 */

/** 探针版代码的插入点 */
export interface ProbeSite {
  /** 语句结束的位置（分号后面） */
  at: number;
  /** 语句是不带花括号的 if / else 分支时，要先包一层花括号，这里是语句开头；否则是 null */
  wrapFrom: number | null;
}

/** 一次赋值对应的一行公式 */
export interface AssignRow {
  kind: "assign";
  /** 变量编号：mainImage 里第几次赋值，从 1 起 */
  id: number;
  name: string;
  /** 这个名字第几次被赋值，从 1 起 */
  version: number;
  /** 这个名字一共被赋值几次；只有一次时不显示版本上标 */
  versions: number;
  tex: string;
  /** 源码范围（语句开头到分号后面） */
  from: number;
  to: number;
  depth: number;
  /** 显不显示探针按钮：只看变量类型 */
  probeable: boolean;
  /** 探针的插入点；不能探针时是 null */
  site: ProbeSite | null;
  /** 按钮置灰时的提示 */
  blocked: string | null;
}

/** 循环、if 这些结构的头部：不是公式，只说明下面几行在什么条件下执行 */
export interface BlockRow {
  kind: "block";
  text: string;
  depth: number;
  /** 循环：这一级原样显示，标注「未折叠」 */
  unfolded: boolean;
}

export type Row = AssignRow | BlockRow;

export interface Skeleton {
  rows: Row[];
  /** mainImage 定义的开头 */
  mainFrom: number;
  /** mainImage 第一个参数的名字：探针写到这里（不一定叫 fragColor） */
  outParam: string;
}

export type ParseOutcome =
  /** skeleton 为 null：代码没问题，但没有 mainImage */
  | { ok: true; skeleton: Skeleton | null }
  | { ok: false; line: number; column: number; message: string };

/** 探针目标：用名字 + 版本认，代码改动后位置和编号都可能变 */
export function probeKey(row: AssignRow): string {
  return `${row.name}#${row.version}`;
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** 探针角标上的名字：col⁽²⁾；只赋值过一次的变量没有上标 */
export function rowLabel(row: AssignRow): string {
  if (row.versions <= 1) return row.name;
  const digits = [...String(row.version)].map((d) => SUPERSCRIPT[Number(d)]).join("");
  return `${row.name}⁽${digits}⁾`;
}

/**
 * 光标对应哪一行公式：包含光标的最内层赋值；光标不在任何赋值里、但这一行上有赋值
 * （比如停在行首缩进或行尾注释上），取这一行上离光标最近的那个。
 */
export function findRowAt(rows: Row[], source: string, pos: number): AssignRow | null {
  const assigns = rows.filter((row): row is AssignRow => row.kind === "assign");
  const size = (row: AssignRow) => row.to - row.from;

  const inside = assigns.filter((row) => row.from <= pos && pos <= row.to);
  if (inside.length) return inside.reduce((a, b) => (size(b) < size(a) ? b : a));

  const lineStart = source.lastIndexOf("\n", pos - 1) + 1;
  const newline = source.indexOf("\n", pos);
  const lineEnd = newline < 0 ? source.length : newline;
  const distance = (row: AssignRow) => (pos < row.from ? row.from - pos : pos - row.to);
  const onLine = assigns.filter((row) => row.from <= lineEnd && row.to >= lineStart);
  return onLine.length ? onLine.reduce((a, b) => (distance(b) < distance(a) ? b : a)) : null;
}

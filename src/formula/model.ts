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
  /** return、break 这些语句。只有依赖图的内容面板显示，逐行页签不显示 */
  exit?: boolean;
  /** 语句开头的源码位置：依赖图的内容面板靠它找注释 */
  from?: number;
}

export type Row = AssignRow | BlockRow;

/** 依赖图内容面板里的一行：可以带源码注释，显示在它上面 */
export type GraphRow = Row & { notes?: string[] };

/**
 * 依赖图里的东西。盒子：输出、变量、辅助函数、代码块；灰标签：内建输入、输入类变量。
 */
export type GraphNodeKind = "output" | "variable" | "function" | "block" | "builtin" | "inputVar";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** 盒子上写的字：col⁽²⁾、sdGlass、循环 · 第 71 行 */
  label: string;
  /** 函数定义、代码块上面的源码注释 */
  notes: string[];
  /** 代入后的公式，一行一条。多出来的行：按分量写入、中间版本被别处读到、中间版本太长不代入、长的求和按项分行 */
  tex: string[];
  /** tex 每一行上面显示的源码注释。同一段注释在一个盒子里只出现一次 */
  texNotes: string[][];
  /** 并进这个盒子的短变量：不出盒子，名字留在公式里，式子列在公式下面（「其中」） */
  where: string[];
  /** where 每一行上面显示的源码注释 */
  whereNotes: string[][];
  /** 辅助函数的「其中」、代码块的块内逐行骨架 */
  rows: GraphRow[];
  /** 直接依赖的盒子 */
  deps: string[];
  /** 直接依赖的灰标签 */
  inputs: string[];
  /** 直接用到它的盒子和灰标签 */
  users: string[];
  /** 代码块：块里赋值、块外用到的变量 */
  flows: string[];
  /** 节点高度：到叶子的最长路径。灰标签不参与分层，是 -1 */
  layer: number;
}

export interface Graph {
  nodes: GraphNode[];
  /** 顶层盒子，也就是输出 */
  top: string;
}

export interface Skeleton {
  rows: Row[];
  /** mainImage 定义的开头 */
  mainFrom: number;
  /** mainImage 第一个参数的名字：探针写到这里（不一定叫 fragColor） */
  outParam: string;
  /** 依赖图；建图出错时是 null，这时看 graphError，逐行页签不受影响 */
  graph?: Graph | null;
  graphError?: string;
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

/** 带版本的名字：col⁽²⁾。gate：if 两个分支汇合之后的值，带一撇，和分支里的版本分开：col⁽²′⁾ */
export function versionLabel(name: string, version: number, gate = false): string {
  const digits = [...String(version)].map((d) => SUPERSCRIPT[Number(d)]).join("");
  return `${name}⁽${digits}${gate ? "′" : ""}⁾`;
}

/** 探针角标上的名字：col⁽²⁾；只赋值过一次的变量没有上标 */
export function rowLabel(row: AssignRow): string {
  return row.versions <= 1 ? row.name : versionLabel(row.name, row.version);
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

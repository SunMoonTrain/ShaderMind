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
  /** 变量的类型；推断不出来时是 unknown */
  type: string;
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

/** 目标所在的最内层循环：计数插在循环体开头 */
export interface LoopBody {
  /** 循环体的花括号后面；省略花括号时是循环体开头 */
  from: number;
  /** 省略花括号时是循环体结束的位置，要补一对花括号；否则是 null */
  to: number | null;
}

/** 一个能探针的量：逐行页签的一行，或者依赖图里没有对应行的（if 汇合之后、循环之后、函数写的变量） */
export interface ProbeTarget {
  /** 用名字 + 版本认，代码改动后位置和编号都可能变。和逐行页签同一个版本时一样 */
  key: string;
  /** 角标上的名字 */
  label: string;
  /** 看的是哪个变量（写进探针版代码的表达式） */
  name: string;
  /** 它的类型：决定用哪种画法 */
  type: string;
  /** 探针的插入点；不能探针时是 null */
  site: ProbeSite | null;
  /**
   * 还要插的地方，都在 site 前面。只有盒子的值写在 #if 里时才有：#if 和 #else 常常各写一份同名变量，
   * 哪一份编译了只有显卡知道，所以每次赋值后面都插，最后走到的那次算数
   */
  also: ProbeSite[];
  /** 按钮置灰时的提示 */
  blocked: string | null;
  /** 在循环体里：能选看第几圈的值。只有双击变量时才有，一份代码里只能有这一个目标 */
  loop?: LoopBody;
}

/** 输出不是变量，是整个画面：预览和探针用这个编号认它 */
export const OUTPUT_KEY = "output";

/**
 * 依赖图里的东西。盒子：输出、变量、坐标（只靠 fragCoord、vUV 和常量算出来的变量）、代码块；
 * 灰标签：输入类变量（整个画面都一样）、辅助函数。内建输入里 fragCoord、vUV 是盒子，其余是灰标签。
 * 模型模式里 mainSurface 的三个参数和 vUV、gl_FragCoord 都是坐标。gl_FrontFacing 也是每个像素不一样，但它是 bool，没有图，画成灰标签。
 */
export type GraphNodeKind = "output" | "variable" | "coordinate" | "function" | "block" | "builtin" | "inputVar";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** 模型模式：mainSurface 的第几个参数（1 是位置，2 是法线，3 是贴图坐标）。说明按它写，和用户起的名字无关 */
  param?: number;
  /** 盒子上写的字：col⁽²⁾、sdGlass、循环 · 第 71 行 */
  label: string;
  /**
   * 数据类型：变量、灰标签是它自己的类型，函数是返回值的类型（重载的返回值不一样时用「 | 」连起来）。
   * 代码块不是一个值，是 null，流出的变量各自的类型在 flowTypes；推断不出来的也是 null
   */
  type: string | null;
  /** 函数定义、代码块上面的源码注释 */
  notes: string[];
  /** 代入后的公式，一行一条。多出来的行：按分量写入、中间版本被别处读到、中间版本太长不代入、长的求和按项分行 */
  tex: string[];
  /** tex 每一行上面显示的源码注释。同一段注释在一个盒子里只出现一次 */
  texNotes: string[][];
  /** tex 每一行的探针。按项分行时，每一项的探针看的是加到这一项为止的结果 */
  texProbes: (ProbeTarget | null)[];
  /** 并进这个盒子的短变量：不出盒子，名字留在公式里，式子列在公式下面（「其中」） */
  where: string[];
  /** where 每一行上面显示的源码注释 */
  whereNotes: string[][];
  whereProbes: (ProbeTarget | null)[];
  /** 这个盒子最终的值：预览图画它；探针开着时点这个盒子，探针跟过来。函数、输出、画不出来的类型没有 */
  probe: ProbeTarget | null;
  /** 辅助函数的「其中」、代码块的块内逐行骨架 */
  rows: GraphRow[];
  /** 直接依赖的盒子 */
  deps: string[];
  /** 直接依赖的灰标签（layer 是 -1 的），不含函数 */
  inputs: string[];
  /** 直接用到的辅助函数 */
  helpers: string[];
  /** 直接用到它的盒子和灰标签 */
  users: string[];
  /** 代码块：块里赋值、块外用到的变量 */
  flows: string[];
  /** flows 每个变量的探针：看的是块结束之后的值 */
  flowProbes: (ProbeTarget | null)[];
  /** flows 每个变量的数据类型 */
  flowTypes: (string | null)[];
  /**
   * 第几列。先按到叶子的最长路径算，再把没有依赖、只有一个依赖的盒子挪到最早用到它的那一列的左边。
   * 灰标签不参与分层，是 -1
   */
  layer: number;
}

export interface Graph {
  nodes: GraphNode[];
  /** 顶层盒子，也就是输出 */
  top: string;
  /** 模型模式：入口是 mainSurface */
  model?: boolean;
}

export interface Skeleton {
  rows: Row[];
  /** mainImage 定义的开头 */
  mainFrom: number;
  /** mainImage 函数体的花括号后面 */
  bodyFrom: number;
  /** mainImage 第一个参数的名字：探针写到这里（不一定叫 fragColor） */
  outParam: string;
  /** 依赖图；建图出错时是 null，这时看 graphError，逐行页签不受影响 */
  graph?: Graph | null;
  graphError?: string;
  /** 模型模式：上面说的 mainImage 都是 mainSurface */
  model?: boolean;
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

/** 带版本的名字：col⁽²⁾。gate：if 两个分支汇合之后的值，带撇，和分支里的版本分开：col⁽²′⁾ */
export function versionLabel(name: string, version: number, gate = 0): string {
  const digits = [...String(version)].map((d) => SUPERSCRIPT[Number(d)]).join("");
  return `${name}⁽${digits}${"′".repeat(gate)}⁾`;
}

/** 探针角标上的名字：col⁽²⁾；只赋值过一次的变量没有上标 */
export function rowLabel(row: AssignRow): string {
  return row.versions <= 1 ? row.name : versionLabel(row.name, row.version);
}

export function rowProbe(row: AssignRow): ProbeTarget {
  return { key: probeKey(row), label: rowLabel(row), name: row.name, type: row.type, site: row.site, also: [], blocked: row.blocked };
}

/** 依赖图上这个节点所有的探针：它的公式、其中、流出的变量、块内的行 */
export function nodeProbes(node: GraphNode): ProbeTarget[] {
  const inRows = node.kind === "block" ? node.rows.flatMap((row) => (row.kind === "assign" && row.probeable ? [rowProbe(row)] : [])) : [];
  return [node.probe, ...node.texProbes, ...node.whereProbes, ...node.flowProbes, ...inRows].filter((probe) => probe !== null);
}

/** 所有能插进去的探针目标，每个 key 一个。盒子最终的值排在前面：同一个 key 在逐行页签里也有，但盒子的插入点可能不止一处 */
export function probeTargets(skeleton: Skeleton): ProbeTarget[] {
  const nodes = skeleton.graph?.nodes ?? [];
  const rows = skeleton.rows.flatMap((row) => (row.kind === "assign" && row.probeable ? [rowProbe(row)] : []));
  const targets = new Map<string, ProbeTarget>();
  for (const probe of [...nodes.map((node) => node.probe), ...rows, ...nodes.flatMap(nodeProbes)]) {
    if (probe?.site && !targets.has(probe.key)) targets.set(probe.key, probe);
  }
  return [...targets.values()];
}

/** 盒子的图画什么：输出是原画面，别的是它最终的值。函数、画不出来或插不进去的没有图 */
export function previewOf(node: GraphNode): { key: string; type: string } | null {
  if (node.kind === "output") return { key: OUTPUT_KEY, type: "output" };
  return node.probe?.site ? { key: node.probe.key, type: node.probe.type } : null;
}

/** 按 key 找能插进去的探针目标 */
export function findProbe(skeleton: Skeleton, key: string): ProbeTarget | undefined {
  return probeTargets(skeleton).find((probe) => probe.key === key);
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

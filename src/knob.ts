/**
 * 拖滑条、取色、拖数字时不重新编译：把正在拖的那几个数换成 uniform，编一份，之后只传新的数值。
 * 这里是纯文本处理：认出能换的数，改写代码。怎么用见 live-knob.ts。
 *
 * GLSL ES 3.00 里 const 和全局变量的初始值必须是编译时就知道的，不能用 uniform。所以用到这个数的（隔着几层也算）：
 * 全局的改成不带初始值的普通变量，在入口（mainImage、mainSurface、mainVertex、main）开头赋值；函数里的只去掉 const。名字不变，别处照用。
 * 数组大小、#if 这些真的要写死的地方改写不了，编不过，由调用方退回重新编译。
 */
import { stripComments } from "./channel-usage";

export const KNOB_UNIFORM = "sm_knob";
const INIT = "sm_init";

/** 正在拖的数：代码里它前面、后面的部分，和现在的值 */
export interface Knob {
  before: string;
  after: string;
  /** 1 到 4 个；vec2 调节板是 2 个，取色是 3 或 4 个 */
  values: number[];
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** source 里 from..to 是正在拖的数（几个用逗号隔开）。单独的整数不行：它多半是次数、大小，或者类型就要整数 */
export function knobAt(source: string, from: number, to: number): Knob | null {
  const parts = source.slice(from, to).split(",").map((part) => part.trim());
  if (parts.length > 4 || !parts.every((part) => NUMBER.test(part))) return null;
  if (parts.length === 1 && !/[.eE]/.test(parts[0])) return null;
  return { before: source.slice(0, from), after: source.slice(to), values: parts.map(Number) };
}

/** 除了数值都一样：已经编好的那份还能用 */
export function sameKnob(a: Knob, b: Knob): boolean {
  return a.values.length === b.values.length && a.before === b.before && a.after === b.after;
}

/** 一条要跟着改的声明 */
interface Declaration {
  /** 声明的名字：它也变成了拖的时候会变的 */
  names: string[];
  /** 初始值里出现的名字 */
  uses: string[];
  from: number;
  to: number;
  /** 改成什么 */
  text: string;
  /** 全局变量在入口开头怎么赋值；函数里的没有 */
  assign?: string;
}

const words = (text: string): string[] => text.match(/[A-Za-z_]\w*/g) ?? [];

/** 按最外层的逗号切开 */
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if ("([{".includes(text[i])) depth++;
    else if (")]}".includes(text[i])) depth--;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

const GLOBAL = /^\s*(?:const\s+)?((?:(?:highp|mediump|lowp)\s+)?(\w+)(?:\s*\[[^\]]*\])?)\s+(\w[\s\S]*)$/;
const DECLARATOR = /^\s*(\w+)\s*(\[[^\]]*\])?\s*(?:=(?!=)([\s\S]*))?$/;
const NOT_A_TYPE = new Set(["uniform", "in", "out", "inout", "layout", "precision", "struct", "flat", "smooth", "centroid", "invariant", "return"]);

function globalDeclaration(statement: string, from: number, to: number): Declaration | null {
  const match = GLOBAL.exec(statement);
  if (!match || NOT_A_TYPE.has(match[2]) || !statement.includes("=")) return null;
  const parts = splitTop(match[3]).map((part) => DECLARATOR.exec(part));
  if (parts.some((part) => !part)) return null;
  return {
    names: parts.map((part) => part![1]),
    uses: words(parts.map((part) => part![3] ?? "").join(" ")),
    from,
    to,
    text: `${match[1]} ${parts.map((part) => part![1] + (part![2] ?? "")).join(", ")};`,
    assign: parts.map((part) => (part![3] ? `${part![1]} = ${part![3]};` : "")).join(" "),
  };
}

/** 函数里的 const：去掉这个词就行 */
function localConst(statement: string, from: number): Declaration | null {
  const at = /\bconst\b/.exec(statement);
  if (!at) return null;
  return {
    names: [...statement.matchAll(/(\w+)\s*(?:\[[^\]]*\])?\s*=(?!=)/g)].map((m) => m[1]),
    uses: words(statement),
    from: from + at.index,
    to: from + at.index + 5,
    text: "     ",
  };
}

/** 全局变量的声明和函数里的 const。code 是去掉注释的代码 */
function declarations(code: string): Declaration[] {
  const found: (Declaration | null)[] = [];
  let brace = 0;
  let paren = 0;
  /** 每层 #if 开始时在第几层：各个分支都从那一层算起，分支里括号不配对也不会算乱 */
  const branches: [number, number][] = [];
  /** 现在这一句从哪开始 */
  let start = 0;
  for (const token of code.matchAll(/^[ \t]*#[ \t]*(\w*)(?:\\\n|[^\n])*|[(){};]/gm)) {
    const at = token.index;
    const end = at + token[0].length;
    if (token[1] !== undefined) {
      if (token[1].startsWith("if")) branches.push([brace, paren]);
      else if (token[1] === "endif") branches.pop();
      else if (token[1].startsWith("el")) [brace, paren] = branches[branches.length - 1] ?? [brace, paren];
      start = end;
      continue;
    }
    switch (token[0]) {
      case "(":
        paren++;
        continue;
      case ")":
        paren--;
        continue;
      case "{":
        brace++;
        break;
      case "}":
        brace--;
        break;
      default:
        if (paren > 0) continue;
        found.push(brace ? localConst(code.slice(start, at), start) : globalDeclaration(code.slice(start, at), start, end));
    }
    start = end;
  }
  return found.filter((d) => d !== null);
}

const ENTRY = /\bvoid\s+main(?:Image|Surface|Vertex)?\s*\([^)]*\)\s*\{/g;

/** 换上 uniform 以后的代码（值从 KNOB_UNIFORM 传，vec4）；改写不了返回 null。只拿来画，行号和原来的对不上 */
export function knobSource({ before, after, values }: Knob): string | null {
  const reads = values.map((_, i) => `${KNOB_UNIFORM}.${"xyzw"[i]}`);
  const code = stripComments(before + (reads.length === 1 ? `(${reads[0]})` : reads.join(", ")) + after);
  // 初始值挪到了后面才算，中间 #undef 过的宏就不是原来的意思了
  if (/^[ \t]*#[ \t]*undef\b/m.test(code)) return null;

  const defines = [...code.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)((?:\\\n|[^\n])*)/gm)].map((m) => ({ names: [m[1]], uses: words(m[2]) }));
  const all = declarations(code);
  const moving = new Set([KNOB_UNIFORM]);
  const affected = new Set<Declaration>();
  for (let before = 0; before !== moving.size + affected.size; ) {
    before = moving.size + affected.size;
    const touched = (item: { uses: string[] }) => item.uses.some((name) => moving.has(name));
    for (const define of defines.filter(touched)) for (const name of define.names) moving.add(name);
    for (const item of all.filter(touched)) {
      for (const name of item.names) moving.add(name);
      affected.add(item);
    }
  }

  const edits = [...affected].map(({ from, to, text, assign }, i) =>
    // 声明可能在没生效的 #if 分支里：声明了才赋值
    assign === undefined ? { from, to, text } : { from, to, text: `\n${text}\n#define ${INIT}_${i}\n` },
  );
  const assigns = [...affected].map(({ assign }, i) => (assign === undefined ? "" : `#ifdef ${INIT}_${i}\n${assign}\n#endif\n`)).join("");
  if (assigns) {
    const entries = [...code.matchAll(ENTRY)].map((m) => m.index + m[0].length);
    if (!entries.length) return null;
    edits.push(...entries.map((at) => ({ from: at, to: at, text: ` ${INIT}();` })));
  }
  edits.sort((a, b) => b.from - a.from);
  const body = edits.reduce((text, e) => text.slice(0, e.from) + e.text + text.slice(e.to), code);
  return `uniform vec4 ${KNOB_UNIFORM};\nvoid ${INIT}();\n${body}\nvoid ${INIT}() {\n${assigns}}\n`;
}

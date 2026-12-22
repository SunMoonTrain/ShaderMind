/**
 * 改参数：把着色器最外层的 `const 类型 名字 = 值;` 和 `#define 名字 值` 换成别的值，只用在拍照上。
 * 纯文本处理，不管 #if 哪个分支生效，所以同一个名字写了两次就不改：不知道该改哪个。
 */
import { stripComments } from "../channel-usage";
import { McpError } from "./error";

interface Constant {
  name: string;
  kind: "const" | "define";
  /** const 的类型是 float：给的是整数时要补小数点，不然编不过 */
  float: boolean;
  /** 值在代码里的位置 */
  from: number;
  to: number;
  /** 改不了的原因；能改是 null */
  fixed: string | null;
}

const CONST = /const\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s*(\[[^\]]*\])?\s*(\w+)\s*(\[[^\]]*\])?\s*=/y;
const DEFINE = /#[ \t]*define[ \t]+(\w+)(\([^)]*\))?/y;
const CONDITION = /#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b/y;

/** 列表里一个值最多写多长 */
const SHOWN_VALUE = 80;

/** 最外层的常量，按出现的先后。code 是去掉注释的代码（注释换成空格，位置不变） */
function findConstants(code: string): Constant[] {
  const found: Constant[] = [];
  const at = (pattern: RegExp, index: number) => {
    pattern.lastIndex = index;
    return pattern.exec(code);
  };
  /** 去掉两头空白 */
  const trim = (from: number, to: number): [number, number] => {
    while (from < to && /\s/.test(code[from])) from++;
    while (to > from && /\s/.test(code[to - 1])) to--;
    return [from, to];
  };

  /** 在第几层括号里，0 是最外层 */
  let depth = 0;
  /** 每层 #if 开始时在第几层：各个分支都从这一层算起，分支里括号不配对也不会算乱 */
  const branches: number[] = [];
  /** 前面是一句的结尾，这里可以开始新的一句 */
  let fresh = true;
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "#") {
      // 指令到行尾为止，行尾是反斜杠就接着下一行
      let end = i;
      while (end < code.length && !(code[end] === "\n" && code[end - 1] !== "\\")) end++;
      const branch = at(CONDITION, i)?.[1];
      if (branch === "endif") branches.pop();
      else if (branch === "else" || branch === "elif") depth = branches[branches.length - 1] ?? depth;
      else if (branch) branches.push(depth);
      const define = depth === 0 ? at(DEFINE, i) : null;
      if (define) {
        const [from, to] = trim(DEFINE.lastIndex, end);
        const fixed = define[2] ? "带参数的宏" : from === to ? "没有值" : null;
        found.push({ name: define[1], kind: "define", float: false, from, to, fixed });
      }
      i = end;
      fresh = true;
      continue;
    }
    const match = depth === 0 && fresh && c === "c" ? at(CONST, i) : null;
    if (match) {
      let inner = 0;
      let several = false;
      let end = CONST.lastIndex;
      for (; end < code.length && !(code[end] === ";" && inner === 0); end++) {
        if ("([{".includes(code[end])) inner++;
        else if (")]}".includes(code[end])) inner--;
        else if (code[end] === "," && inner === 0) several = true;
      }
      const [from, to] = trim(CONST.lastIndex, end);
      const fixed = match[2] || match[4] ? "数组" : several ? "一条语句里声明了好几个" : null;
      found.push({ name: match[3], kind: "const", float: match[1] === "float", from, to, fixed });
      i = end;
      continue;
    }
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth = Math.max(0, depth - 1);
    fresh = c === ";" || c === "}";
    i++;
  }
  return found;
}

/** 这份代码里有哪些名字、现在是什么值；改不了的写明原因，免得再试一次 */
function describeConstants(code: string, constants: Constant[]): string {
  const names = new Map<string, Constant[]>();
  for (const c of constants) names.set(c.name, [...(names.get(c.name) ?? []), c]);
  const lines = { ok: [] as string[], fixed: [] as string[] };
  for (const [name, all] of names) {
    const values = all.map((c) => {
      const value = code.slice(c.from, c.to).replace(/\s+/g, " ");
      return value.length > SHOWN_VALUE ? `${value.slice(0, SHOWN_VALUE)}…` : value;
    });
    const why = whyFixed(all);
    lines[why ? "fixed" : "ok"].push(`- ${name} = ${values.join(" / ")}${why ? `（${why}）` : ""}`);
  }
  return [
    lines.ok.length ? `能改的：\n${lines.ok.join("\n")}` : "这份代码里没有能改的名字。",
    ...(lines.fixed.length ? [`改不了的：\n${lines.fixed.join("\n")}`] : []),
  ].join("\n");
}

function whyFixed(all: Constant[]): string | null {
  return all.length > 1 ? `出现了 ${all.length} 次` : all[0].fixed;
}

/**
 * 换掉 params 里写的几个值，返回新的代码。行数不变，报错的行号才对得上。
 * 有一个改不了就抛错，附上这份代码里有哪些名字。
 */
export function applyParams(source: string, params: Readonly<Record<string, string>>): string {
  const wanted = Object.entries(params);
  if (!wanted.length) return source;
  const code = stripComments(source);
  const constants = findConstants(code);

  const problems: string[] = [];
  const edits: { from: number; to: number; insert: string }[] = [];
  for (const [name, given] of wanted) {
    const all = constants.filter((c) => c.name === name);
    const why = all.length ? whyFixed(all) : "找不到这个名字";
    if (why) {
      problems.push(`${name}：${why}`);
      continue;
    }
    const { kind, float, from, to } = all[0];
    let value = given.replace(/\s*[\r\n]+\s*/g, " ").trim();
    if (float && /^[+-]?\d+$/.test(value)) value += ".0";
    const extra = source.slice(from, to).split("\n").length - 1;
    edits.push({ from, to, insert: value + (kind === "define" ? " \\\n" : "\n").repeat(extra) });
  }
  if (problems.length) {
    throw new McpError(`参数改不了，没有拍。\n${problems.map((p) => `- ${p}`).join("\n")}\n\n${describeConstants(code, constants)}`);
  }
  edits.sort((a, b) => b.from - a.from);
  return edits.reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), source);
}

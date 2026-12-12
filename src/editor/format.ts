import { isolateHistory } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { type ChangeSpec } from "@codemirror/state";
import { type Command, type EditorView } from "@codemirror/view";

import { isLocked } from "./locks";

/**
 * GLSL 代码格式化，规则参考 Rider（C# / C++ 的默认风格）：
 * - 大括号另起一行（Allman）：`if (x)\n{\n    ...\n}`，`else` / `while`（do-while）也另起一行
 * - 二元、赋值、比较、三元运算符两边加空格；一元 `-x` `!x` `++i` 不加；逗号后加空格，`for` 里的分号后加空格
 * - `if (` `for (` `while (` `switch (` `return (` 关键字和括号之间加空格，函数调用 `f(x)` 不加；括号内侧不加空格
 * - 按大括号层级重算缩进；没写完的语句换行接着写时多缩一级（括号跨行再多一级）；`switch` 里 `case` 下面的语句多缩一级
 * - 最多保留 2 行连续空行，`{` 后和 `}` 前不留空行，删行尾空白；预处理指令（`#define` 等）放在行首、内容不动
 *
 * 只改空白，不改任何别的字符：不合并、不拆分代码行以外的东西，也不改注释内容（多行块注释整体跟着首行平移）。
 * 格式化前后按词法单元逐个比对，对不上（理论上不会）就原样返回，绝不改坏代码。
 */

export interface FormatOptions {
  /** 一级缩进，默认 4 个空格 */
  indent?: string;
  /** 最多保留几行连续空行（Rider 默认 2） */
  maxBlankLines?: number;
}

type Kind = "word" | "num" | "punct" | "line" | "block" | "pp" | "str" | "other";

interface Token {
  kind: Kind;
  text: string;
  /** 前面的换行数 */
  nl: number;
  /** 紧挨在前面的水平空白（最后一个换行之后） */
  ws: string;
  /** 是本行第一个记号时，它在原文里的列（字符数）；不是第一个时为 -1 */
  col: number;
}

const PUNCTS = [
  "<<=", ">>=",
  "++", "--", "<<", ">>", "<=", ">=", "==", "!=", "&&", "||", "^^", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
  "+", "-", "*", "/", "%", "<", ">", "=", "!", "~", "&", "|", "^", "?", ":", ".", ",", ";", "(", ")", "[", "]", "{", "}",
];

const BINARY = new Set([
  "=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=",
  "==", "!=", "<", ">", "<=", ">=", "&&", "||", "^^",
  "+", "-", "*", "/", "%", "&", "|", "^", "<<", ">>", "?", ":",
]);

/** 后面跟 `(` 时中间加空格的关键字 */
const SPACE_BEFORE_PAREN = new Set(["if", "for", "while", "switch", "return", "else", "do", "case"]);
/** 后面的 `(` 是条件 / 循环头的关键字 */
const HEADER_KEYWORDS = new Set(["if", "for", "while", "switch"]);
/** 这些词后面的 `-` `+` 是一元的（`return -1`） */
const EXPR_KEYWORDS = new Set(["return", "case", "else", "do"]);

const NUMBER = /(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)[a-zA-Z]*/y;
const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let nl = 0;
  let ws = "";
  let atLineStart = true;
  const n = src.length;
  const push = (kind: Kind, text: string) => {
    tokens.push({ kind, text, nl, ws, col: atLineStart ? ws.length : -1 });
    nl = 0;
    ws = "";
    atLineStart = false;
  };
  const sticky = (re: RegExp) => {
    re.lastIndex = i;
    const m = re.exec(src);
    return m && m.index === i ? m[0] : null;
  };

  while (i < n) {
    const ch = src[i];
    if (ch === "\n") {
      nl++;
      ws = "";
      atLineStart = true;
      i++;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      if (ch !== "\r") ws += ch;
      i++;
      continue;
    }
    // 预处理指令：行首的 #，到行尾（反斜杠续行算在里面）
    if (ch === "#" && atLineStart) {
      let j = i;
      while (j < n && src[j] !== "\n") {
        if (src[j] === "\\" && /^\\[ \t\r]*\n/.test(src.slice(j, j + 8))) j = src.indexOf("\n", j) + 1;
        else j++;
      }
      push("pp", src.slice(i, j).replace(/[ \t\r]+$/, ""));
      i = j;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      let j = src.indexOf("\n", i);
      if (j < 0) j = n;
      push("line", src.slice(i, j).replace(/[ \t\r]+$/, ""));
      i = j;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      let j = src.indexOf("*/", i + 2);
      j = j < 0 ? n : j + 2;
      push("block", src.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"' && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      j = Math.min(n, j + 1);
      push("str", src.slice(i, j));
      i = j;
      continue;
    }
    const num = /[0-9.]/.test(ch) ? sticky(NUMBER) : null;
    if (num) {
      push("num", num);
      i += num.length;
      continue;
    }
    const word = sticky(WORD);
    if (word) {
      push("word", word);
      i += word.length;
      continue;
    }
    const punct = PUNCTS.find((p) => src.startsWith(p, i));
    if (punct) {
      push("punct", punct);
      i += punct.length;
      continue;
    }
    push("other", ch);
    i++;
  }
  return tokens;
}

type Role = "unary" | "prefix" | "postfix" | "binary" | "label" | "init-open" | "init-close" | null;

interface Brace {
  init: boolean;
  /** struct / interface block 这类：`}` 后面可以跟名字 */
  type: boolean;
  isSwitch: boolean;
  inCase: boolean;
}

interface Paren {
  line: number;
  keyword: string | null;
}

const isComment = (t: Token) => t.kind === "line" || t.kind === "block";

export function formatGlsl(src: string, options: FormatOptions = {}): string {
  const indent = options.indent ?? "    ";
  const maxBlank = options.maxBlankLines ?? 2;
  const tokens = tokenize(src);
  if (!tokens.length) return src;

  const lines: string[] = [];
  let line = "";
  let lineStarted = false;
  const braces: Brace[] = [];
  const parens: Paren[] = [];
  let prevSig: Token | null = null;
  let prevSigRole: Role = null;
  let prevOnLine: Token | null = null;
  let prevOnLineRole: Role = null;
  let stmtEnded = true;
  let stmtStart = 0;
  let caseLabel = false;
  let pendingSwitch = false;
  let breakAfter: "hard" | "open" | "close" | null = null;
  let closedType = false;

  const isOperandEnd = (t: Token | null, role: Role) =>
    !!t &&
    (t.kind === "num" ||
      t.kind === "str" ||
      (t.kind === "word" && !EXPR_KEYWORDS.has(t.text)) ||
      t.text === ")" ||
      t.text === "]" ||
      role === "postfix");

  const roleOf = (t: Token): Role => {
    if (t.kind !== "punct") return null;
    switch (t.text) {
      case "-":
      case "+":
        return isOperandEnd(prevSig, prevSigRole) ? "binary" : "unary";
      case "++":
      case "--":
        return isOperandEnd(prevSig, prevSigRole) ? "postfix" : "prefix";
      case "!":
      case "~":
        return "unary";
      case ":":
        return caseLabel ? "label" : "binary";
      default:
        return BINARY.has(t.text) ? "binary" : null;
    }
  };

  const space = (p: Token, pr: Role, c: Token, cr: Role): string => {
    if (c.kind === "line") return c.ws || " ";
    if (c.kind === "block" || p.kind === "block") return c.ws;
    const pt = p.text;
    const ct = c.text;
    if (ct === "," || ct === ";" || ct === ")" || ct === "]") return "";
    if (ct === "." || pt === ".") return "";
    if (pt === "(" || pt === "[") return "";
    if (cr === "label" || cr === "postfix") return "";
    if (pr === "unary" || pr === "prefix") {
      // `- -x` 不能挤成 `--x`
      return (pt.endsWith("-") && ct.startsWith("-")) || (pt.endsWith("+") && ct.startsWith("+")) ? " " : "";
    }
    if (ct === "(") {
      if (p.kind === "word") return SPACE_BEFORE_PAREN.has(pt) ? " " : "";
      if (pt === ")" || pt === "]") return "";
    }
    if (ct === "[" && (p.kind === "word" || pt === ")" || pt === "]")) return "";
    if (pr === "init-open" && cr === "init-close") return "";
    if (pr === "init-open" || cr === "init-close") return " ";
    if (pr === "binary" || cr === "binary") return " ";
    if (cr === "unary" || cr === "prefix") return " ";
    if (pt === "," || pt === ";") return " ";
    const wordy = (t: Token) => t.kind === "word" || t.kind === "num" || t.kind === "str";
    if (wordy(c) && (wordy(p) || pt === ")" || pt === "]")) return " ";
    return c.ws ? " " : "";
  };

  /** 新起一行时这一行的缩进层数 */
  const levelFor = (t: Token): number => {
    if (t.kind === "pp") return 0;
    const top = braces[braces.length - 1];
    if (t.text === "}") return Math.max(0, braces.length - 1);
    let level = braces.length;
    if (top?.isSwitch && top.inCase && t.text !== "case" && t.text !== "default") level++;
    if (t.text === "{" || stmtEnded) return level;
    const current = lines.length;
    const parenLines = new Set(parens.filter((p) => p.line > stmtStart && p.line < current).map((p) => p.line));
    return level + (current > stmtStart ? 1 : 0) + parenLines.size;
  };

  const flush = () => {
    lines.push(line.replace(/[ \t]+$/, ""));
    line = "";
  };

  for (const t of tokens) {
    const comment = isComment(t);
    const role = t.text === "{" || t.text === "}" ? null : roleOf(t);

    // `{` 是代码块还是初始化列表
    let openInit = false;
    let openType = false;
    const top = braces[braces.length - 1];
    if (t.text === "{" && t.kind === "punct") {
      openInit = !!top?.init || (!!prevSig && ["=", ",", "(", "["].includes(prevSig.text));
      openType = !openInit && prevSig?.kind === "word" && prevSig.text !== "else" && prevSig.text !== "do";
    }
    const closing = t.text === "}" && t.kind === "punct" ? top : undefined;
    const blockOpen = t.text === "{" && t.kind === "punct" && !openInit;
    const blockClose = !!closing && !closing.init;

    // ---- 这个记号前要不要换行
    let breaks = t.nl;
    if (lineStarted) {
      let forced = false;
      if (breakAfter === "hard") forced = true;
      else if (breakAfter === "open") forced = !(comment && t.nl === 0);
      else if (breakAfter === "close")
        forced = !(t.text === ";" || t.text === "," || (comment && t.nl === 0) || (closedType && t.nl === 0));
      if (blockOpen || blockClose || t.kind === "pp") forced = true;
      if (forced) breaks = Math.max(breaks, 1);
      let cap = maxBlank + 1;
      if (breakAfter === "open" || blockClose) cap = 1;
      breaks = Math.min(breaks, cap);
    } else {
      breaks = 0;
    }
    // 注释留在 `{` / `}` 那一行时，换行的要求留给后面的记号
    if (!(comment && breaks === 0)) breakAfter = null;

    let text = t.text;
    if (breaks > 0 || !lineStarted) {
      if (lineStarted) {
        flush();
        for (let k = 1; k < breaks; k++) lines.push("");
      }
      const pad = indent.repeat(levelFor(t));
      // 多行块注释：后面几行跟着首行一起平移
      if (t.kind === "block" && t.col >= 0 && text.includes("\n")) {
        const delta = pad.length - t.col;
        text = text
          .split("\n")
          .map((l, k) => {
            if (k === 0) return l;
            if (delta > 0) return l.trim() ? " ".repeat(delta) + l : l;
            const lead = /^[ \t]*/.exec(l)![0].length;
            return l.slice(Math.min(lead, -delta));
          })
          .map((l) => l.replace(/[ \t\r]+$/, ""))
          .join("\n");
      } else if (t.kind === "block") {
        text = text.replace(/[ \t\r]+\n/g, "\n");
      }
      line = pad + text;
      lineStarted = true;
      prevOnLine = t;
      prevOnLineRole = role;
    } else {
      if (t.kind === "block") text = text.replace(/[ \t\r]+\n/g, "\n");
      const spRole = openInit ? "init-open" : closing?.init ? "init-close" : role;
      line += space(prevOnLine!, prevOnLineRole, t, spRole) + text;
      prevOnLine = t;
      prevOnLineRole = spRole;
    }
    if (openInit) prevOnLineRole = "init-open";
    else if (closing?.init) prevOnLineRole = "init-close";

    // ---- 更新状态
    if (t.kind === "pp" || t.kind === "line") {
      breakAfter = "hard";
      continue;
    }
    if (comment) continue;

    if (stmtEnded && !blockOpen && !blockClose) {
      stmtEnded = false;
      stmtStart = lines.length;
    }
    if (t.kind === "punct") {
      switch (t.text) {
        case "(":
        case "[":
          parens.push({ line: lines.length, keyword: prevSig?.kind === "word" && HEADER_KEYWORDS.has(prevSig.text) ? prevSig.text : null });
          break;
        case ")":
        case "]": {
          const p = parens.pop();
          if (p?.keyword === "switch" && !parens.length) pendingSwitch = true;
          break;
        }
        case "{":
          braces.push({ init: openInit, type: openType, isSwitch: pendingSwitch && !openInit, inCase: false });
          if (!openInit) {
            pendingSwitch = false;
            stmtEnded = true;
            breakAfter = "open";
          }
          break;
        case "}":
          braces.pop();
          if (closing && !closing.init) {
            stmtEnded = true;
            breakAfter = "close";
            closedType = closing.type;
          }
          break;
        case ";":
          if (!parens.length) stmtEnded = true;
          break;
        case ":":
          if (role === "label") {
            caseLabel = false;
            stmtEnded = true;
            const sw = braces[braces.length - 1];
            if (sw?.isSwitch) sw.inCase = true;
          }
          break;
      }
    } else if (t.kind === "word" && (t.text === "case" || t.text === "default") && !parens.length) {
      caseLabel = true;
    }
    prevSig = t;
    prevSigRole = role;
  }
  if (lineStarted) flush();

  let out = lines.join("\n");
  if (/\n[ \t\r]*$/.test(src)) out += "\n";

  // 保险：去掉空白后逐个记号对照，对不上就不改
  const strip = (s: string) => s.replace(/\s+/g, "");
  const before = tokens.map((t) => strip(t.text));
  const after = tokenize(out).map((t) => strip(t.text));
  if (before.length !== after.length || before.some((s, k) => s !== after[k])) return src;
  return out;
}

/**
 * 把 before → after 拆成只动空白的几处小改动（两份文本去掉空白后必须一样，否则返回 null）。
 * 这样光标、选区、折叠、改动标记都能照常跟着映射，撤销也只撤这些空白。
 * 每段空白再去掉前后相同的部分：缩进 "\n  " → "\n    " 只是在行首后面插两个空格，改动落在这一行里，
 * 课程的 TODO 区从区里第一行的行首算起，这样区里第一行的缩进也算在区里。
 */
export function whitespaceChanges(before: string, after: string): { from: number; to: number; insert: string }[] | null {
  const changes: { from: number; to: number; insert: string }[] = [];
  const isWs = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v";
  let i = 0;
  let j = 0;
  for (;;) {
    const i0 = i;
    const j0 = j;
    while (i < before.length && isWs(before[i])) i++;
    while (j < after.length && isWs(after[j])) j++;
    const a = before.slice(i0, i);
    const b = after.slice(j0, j);
    if (a !== b) {
      let head = 0;
      while (head < a.length && head < b.length && a[head] === b[head]) head++;
      let tail = 0;
      while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
      changes.push({ from: i0 + head, to: i - tail, insert: b.slice(head, b.length - tail) });
    }
    if (i >= before.length || j >= after.length) {
      return i >= before.length && j >= after.length ? changes : null;
    }
    if (before[i] !== after[j]) return null;
    i++;
    j++;
  }
}

/**
 * 格式化整个文档；作为单独的一步撤销。没东西要改时返回 false。
 * 有锁定区的编辑器（课程模式）只改能编辑的 TODO 区，区外的锁定代码一个空格都不动：
 * 缩进仍按整份代码的层级算，所以区里的代码和外面对得齐。
 */
export const formatDocument: Command = (view: EditorView) => {
  const { state } = view;
  const source = state.doc.toString();
  const formatted = formatGlsl(source, { indent: state.facet(indentUnit) });
  if (formatted === source) return false;
  const changes = whitespaceChanges(source, formatted)?.filter((c) => !isLocked(state, c.from, c.to));
  if (!changes?.length) return false;
  view.dispatch({
    changes: changes as ChangeSpec[],
    annotations: isolateHistory.of("full"),
    userEvent: "input.format",
  });
  return true;
};

import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, type Command } from "@codemirror/view";

import { collectDeclarations, stripComments } from "./completion";

// ------------------------------------------------------------------ 找定义

/** pos 处的标识符（光标贴在词尾也算）；分量访问（.xy）和数字不算。 */
export function wordAt(state: EditorState, pos: number): { from: number; to: number; text: string } | null {
  const line = state.doc.lineAt(pos);
  let start = pos;
  let end = pos;
  while (start > line.from && /\w/.test(line.text[start - line.from - 1])) start--;
  while (end < line.to && /\w/.test(line.text[end - line.from])) end++;
  if (start === end) return null;
  const text = line.text.slice(start - line.from, end - line.from);
  if (!/^[A-Za-z_]/.test(text) || line.text[start - line.from - 1] === ".") return null;
  return { from: start, to: end, text };
}

/**
 * 声明在 decl 处的名字到了 use 处还看不看得见：从声明往后扫到使用处，看它所在的块有没有先关上。
 * 函数参数、for 的循环变量写在圆括号里，作用域是紧跟着的那对花括号。
 */
function visibleAt(src: string, decl: number, use: number): boolean {
  let braces = 0;
  let parens = 0;
  let inParens = false;
  let opened = false;
  for (let i = decl; i < use; i++) {
    const c = src[i];
    if (c === "(") parens++;
    else if (c === ")") {
      if (--parens < 0) {
        inParens = true;
        parens = 0;
      }
    } else if (c === "{") {
      braces++;
      opened = true;
    } else if (c === "}") {
      braces--;
      if (braces < 0 || (inParens && opened && braces === 0)) return false;
    }
  }
  return true;
}

/**
 * 在 pos 处的名字对应哪个声明：取使用处之前、作用域还覆盖得到的最后一个同名声明；
 * 前面没有就取后面第一个（比如写在后面的函数）。内置函数、uniform 等找不到，返回 null。
 */
export function findDefinition(state: EditorState, pos: number): { from: number; to: number } | null {
  const word = wordAt(state, pos);
  if (!word) return null;
  const source = state.doc.toString();
  const decls = collectDeclarations(source).filter((d) => d.name === word.text);
  if (!decls.length) return null;
  const self = decls.find((d) => d.from === word.from);
  if (self) return self;
  const src = stripComments(source);
  const before = decls.filter((d) => d.from < word.from && visibleAt(src, d.to, word.from));
  return before.length ? before[before.length - 1] : (decls.find((d) => d.from > word.from) ?? null);
}

// ------------------------------------------------------------------ 前进 / 后退

interface NavHistory {
  back: readonly number[];
  forward: readonly number[];
}

const MAX_HISTORY = 50;
const setNav = StateEffect.define<NavHistory>();

/** 跳转历史跟着编辑器状态走：每个标签各有一份，文档改了位置也跟着挪。 */
const navField = StateField.define<NavHistory>({
  create: () => ({ back: [], forward: [] }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setNav)) return e.value;
    if (!tr.docChanged) return value;
    return {
      back: value.back.map((p) => tr.changes.mapPos(p)),
      forward: value.forward.map((p) => tr.changes.mapPos(p)),
    };
  },
});

function moveTo(view: EditorView, pos: number, nav: NavHistory) {
  view.dispatch({
    selection: { anchor: pos },
    effects: [setNav.of(nav), EditorView.scrollIntoView(pos, { y: "center" })],
    userEvent: "select",
  });
}

/** 从 origin 跳到 pos 处名字的定义；记下 origin，Alt+← 能回来。 */
function jumpToDefinition(view: EditorView, pos: number, origin: number): boolean {
  const target = findDefinition(view.state, pos);
  if (!target) return false;
  if (target.from <= pos && pos <= target.to) return false; // 已经在定义处：Ctrl+单击照常放光标
  const { back } = view.state.field(navField);
  moveTo(view, target.from, { back: [...back, origin].slice(-MAX_HISTORY), forward: [] });
  return true;
}

/** F12：跳到光标处符号的定义。 */
export const goToDefinition: Command = (view) => {
  const head = view.state.selection.main.head;
  return jumpToDefinition(view, head, head);
};

function step(from: "back" | "forward"): Command {
  return (view) => {
    const nav = view.state.field(navField);
    const list = nav[from];
    // 没有可回的位置也吞掉这个键：不然会退回成按词移动光标，WebView 还可能把 Alt+← 当成页面后退
    if (!list.length) return true;
    const pos = Math.min(list[list.length - 1], view.state.doc.length);
    const head = view.state.selection.main.head;
    const rest = list.slice(0, -1);
    moveTo(
      view,
      pos,
      from === "back"
        ? { back: rest, forward: [...nav.forward, head].slice(-MAX_HISTORY) }
        : { back: [...nav.back, head].slice(-MAX_HISTORY), forward: rest },
    );
    return true;
  };
}

/** Alt+←：回到跳转前的位置。 */
export const navigateBack = step("back");
/** Alt+→：再跳回去。 */
export const navigateForward = step("forward");

/** 历史字段 + Ctrl+单击跳转到定义（和 VS Code 一样）。 */
export const definitionNavigation: Extension = [
  navField,
  EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.button !== 0) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null || !jumpToDefinition(view, pos, pos)) return false;
      event.preventDefault();
      return true;
    },
  }),
];

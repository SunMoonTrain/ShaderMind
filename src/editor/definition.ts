import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type Command, type DecorationSet, type ViewUpdate } from "@codemirror/view";

import { collectDeclarations, stripComments, type Declaration } from "./completion";
import { showUsages } from "./usages-panel";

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
  return resolve(stripComments(source), decls, word.from);
}

/** 从 at 处出现的名字往回找它的声明；decls 是同名的那些声明，按位置排好 */
function resolve(src: string, decls: Declaration[], at: number): Declaration | null {
  if (!decls.length) return null;
  const self = decls.find((d) => d.from === at);
  if (self) return self;
  const before = decls.filter((d) => d.from < at && visibleAt(src, d.to, at));
  return before.length ? before[before.length - 1] : (decls.find((d) => d.from > at) ?? null);
}

/** 一处用法：名字的位置、行号列号（从 1 起）和那一行的文字 */
export interface Usage {
  from: number;
  to: number;
  line: number;
  col: number;
  lineText: string;
}

/**
 * def 处声明的那个名字在哪些地方用到了（不含声明本身，按位置排好）。
 * 注释里的、分量访问（.name）、被同名局部变量遮住的都不算。
 */
export function findUsages(state: EditorState, def: { from: number; to: number }): Usage[] {
  const source = state.doc.toString();
  const name = source.slice(def.from, def.to);
  if (!/^[A-Za-z_]\w*$/.test(name)) return [];
  const src = stripComments(source);
  const decls = collectDeclarations(source).filter((d) => d.name === name);
  const out: Usage[] = [];
  const re = new RegExp(`(?<![\\w.])${name}\\b`, "g");
  for (let m: RegExpExecArray | null; (m = re.exec(src)); ) {
    if (m.index === def.from || resolve(src, decls, m.index)?.from !== def.from) continue;
    const line = state.doc.lineAt(m.index);
    out.push({ from: m.index, to: m.index + name.length, line: line.number, col: m.index - line.from + 1, lineText: line.text });
  }
  return out;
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

/** 从 origin 跳到 pos；记下 origin，Alt+← 能回来 */
function jumpTo(view: EditorView, pos: number, origin: number): void {
  const { back } = view.state.field(navField);
  moveTo(view, pos, { back: [...back, origin].slice(-MAX_HISTORY), forward: [] });
}

/**
 * 从 origin 跳到 pos 处名字的定义。已经在定义处时改成列出用法（和 Rider 一样）：
 * 只有一处直接跳过去，多处弹列表挑。
 */
function jumpToDefinition(view: EditorView, pos: number, origin: number): boolean {
  const target = findDefinition(view.state, pos);
  if (!target) return false;
  if (target.from <= pos && pos <= target.to) {
    const usages = findUsages(view.state, target);
    if (usages.length === 1) jumpTo(view, usages[0].from, origin);
    else {
      const name = view.state.sliceDoc(target.from, target.to);
      showUsages(view, name, target.from, usages, (u) => jumpTo(view, u.from, origin));
    }
    return true;
  }
  jumpTo(view, target.from, origin);
  return true;
}

/** F12：跳到光标处符号的定义；已经在定义处就列出用法。 */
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

// ------------------------------------------------------------------ 按住 Ctrl 悬停：标识符变成链接

type Range = { from: number; to: number };
const setLink = StateEffect.define<Range | null>();
const linkMark = Decoration.mark({ class: "cm-def-link" });

const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setLink)) return e.value ? Decoration.set([linkMark.range(e.value.from, e.value.to)]) : Decoration.none;
    }
    // 改了字、跳走了（Ctrl+单击跳到定义后鼠标下已经不是这个名字）都收掉，下次移动鼠标再算
    return tr.docChanged || tr.isUserEvent("select") ? Decoration.none : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const linkModifier = (e: MouseEvent | KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;

/**
 * 按住 Ctrl（macOS 上 Cmd）时，鼠标下能跳转的名字变色、加下划线，和 Rider / VS Code 一样，提示「点了能跳」。
 * 先按键再移鼠标、先移到名字上再按键都行。
 */
const linkHover = ViewPlugin.fromClass(
  class {
    x = -1;
    y = -1;
    current: Range | null = null;
    /** 上次查过的名字和结果：鼠标在同一个名字里移动时不重查 */
    probe: { doc: unknown; from: number; ok: boolean } | null = null;

    constructor(readonly view: EditorView) {
      window.addEventListener("keydown", this.onKey, true);
      window.addEventListener("keyup", this.onKey, true);
      window.addEventListener("blur", this.onBlur);
    }

    update(update: ViewUpdate) {
      // 字段自己收掉了（见 linkField）：记的也清掉，不然鼠标回到同一个名字上时以为没变、不再显示
      if (update.state.field(linkField) === Decoration.none) this.current = null;
    }

    destroy() {
      window.removeEventListener("keydown", this.onKey, true);
      window.removeEventListener("keyup", this.onKey, true);
      window.removeEventListener("blur", this.onBlur);
    }

    onKey = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta" || e.key === "Alt" || e.key === "Shift") this.refresh(linkModifier(e));
    };

    onBlur = () => this.refresh(false);

    refresh(held: boolean) {
      const next = held && this.x >= 0 ? this.linkAt(this.x, this.y) : null;
      if (next?.from === this.current?.from && next?.to === this.current?.to) return;
      this.current = next;
      this.view.dispatch({ effects: setLink.of(next) });
    }

    linkAt(x: number, y: number): Range | null {
      const { view } = this;
      const pos = view.posAtCoords({ x, y });
      if (pos === null) return null;
      const word = wordAt(view.state, pos);
      if (!word) return null;
      // 鼠标在行尾后面的空白处时 posAtCoords 也会给出行尾：要真的落在名字上
      const start = view.coordsAtPos(word.from, 1);
      const end = view.coordsAtPos(word.to, -1);
      if (!start || !end || x < start.left || x > end.right || y < start.top || y > end.bottom) return null;
      const doc = view.state.doc;
      if (!(this.probe && this.probe.doc === doc && this.probe.from === word.from)) {
        this.probe = { doc, from: word.from, ok: findDefinition(view.state, word.from) !== null };
      }
      return this.probe.ok ? { from: word.from, to: word.to } : null;
    }
  },
  {
    eventHandlers: {
      mousemove(event) {
        this.x = event.clientX;
        this.y = event.clientY;
        this.refresh(linkModifier(event));
      },
      mouseleave() {
        this.x = -1;
        this.refresh(false);
      },
    },
  },
);

const linkTheme = EditorView.baseTheme({
  // 里面还套着语法高亮的 span，颜色要一起盖掉
  ".cm-def-link, .cm-def-link *": {
    color: "var(--ui-accent-text) !important",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
    cursor: "pointer",
  },
});

/** 历史字段 + Ctrl+单击跳转到定义（在定义处 Ctrl+单击列出用法）+ Ctrl 悬停的链接样式。 */
export const definitionNavigation: Extension = [
  navField,
  linkField,
  linkHover,
  linkTheme,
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

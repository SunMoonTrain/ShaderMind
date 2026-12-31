import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, keymap, repositionTooltips, showTooltip, type Tooltip } from "@codemirror/view";

import { collectUserSymbols, renderSymbolInfo } from "./completion";
import { KEYWORDS, lookupSymbol, QUALIFIERS, TYPES } from "./glsl-data";
import { modeOf } from "./shader-mode";

/**
 * 双击变量，旁边弹出悬浮窗，画出这一步算出来的值（内容见 formula/peek-view.ts）。
 * 双击照常选中这个词；一打字、按 Esc、点别处就关。开着的时候不出悬停提示，不然两个窗叠在一起。
 */

/** 双击的那个词，交给画内容的一方 */
export interface PeekWord {
  source: string;
  name: string;
  /** 词开头的位置 */
  from: number;
  /** 解析完知道了类型、声明在第几行（内建的是 null），改写悬浮窗上的说明 */
  describe(type: string, declared: number | null): void;
  /** 内容齐了，显示出来。之前藏着：先小后大地长出来，看着像窗口在跳 */
  show(): void;
  /** 解析完发现不是变量：关掉 */
  dismiss(): void;
}

/** 在这个东西上操作时悬浮窗不关：画面是 3D 模型时的预览画布和模型下拉框 */
export type PeekStays = (target: Node) => boolean;

/** 往 host 里画内容，返回拆掉它的函数 */
export type PeekProvider = (host: HTMLElement, word: PeekWord) => () => void;

interface PeekState {
  from: number;
  to: number;
  create: Tooltip["create"];
}

const openPeek = StateEffect.define<PeekState>();
const closePeek = StateEffect.define<null>();

const peekField = StateField.define<PeekState | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(closePeek)) return null;
      if (e.is(openPeek)) return e.value;
    }
    if (!value || tr.docChanged) return null;
    const { ranges, main } = tr.newSelection;
    return ranges.length === 1 && main.from === value.from && main.to === value.to ? value : null;
  },
  provide: (f) => showTooltip.from(f, (s): Tooltip | null => (s ? { pos: s.from, end: s.to, above: true, create: s.create } : null)),
});

/** 悬停提示用：悬浮窗开着时不出 */
export const peekShown = (state: EditorView["state"]): boolean => !!state.field(peekField, false);
export const opensPeek = (effects: readonly StateEffect<unknown>[]): boolean => effects.some((e) => e.is(openPeek));

const NOT_VARIABLES = new Set([...KEYWORDS, ...QUALIFIERS, ...TYPES]);

/** 双击的是不是一个可能是变量的词。只排除一眼看得出不是的，剩下的解析完才知道 */
export function peekWordAt(state: EditorView["state"], pos: number): { name: string; from: number; to: number } | null {
  const line = state.doc.lineAt(pos);
  let [from, to] = [pos - line.from, pos - line.from];
  while (from > 0 && /\w/.test(line.text[from - 1])) from--;
  while (to < line.length && /\w/.test(line.text[to])) to++;
  const name = line.text.slice(from, to);
  if (!/^[A-Za-z_]/.test(name) || NOT_VARIABLES.has(name)) return null;
  // 分量（.xy）、预处理指令、注释
  if (/\.\s*$/.test(line.text.slice(0, from)) || /^\s*#/.test(line.text)) return null;
  if (/comment/i.test(syntaxTree(state).resolveInner(line.from + from, 1).name)) return null;
  const builtin = lookupSymbol(name, modeOf(state))?.kind;
  if (builtin === "内置函数" || builtin === "类型") return null;
  const user = collectUserSymbols(state.doc.toString()).find((s) => s.name === name);
  if (user && user.kind !== "variable") return null;
  return { name, from: line.from + from, to: line.from + to };
}

export function variablePeek(provider: PeekProvider, stays: PeekStays = () => false): Extension {
  const open = (view: EditorView, word: { name: string; from: number; to: number }) => {
    const create = (): ReturnType<Tooltip["create"]> => {
      const dom = document.createElement("div");
      dom.className = "sm-peek pending";
      // 显示以后大小又变了：CodeMirror 自己要过 50 毫秒才重新摆，那之前会盖住双击的那一行
      const resized = new MutationObserver(() => repositionTooltips(view));
      resized.observe(dom, { subtree: true, childList: true, characterData: true, attributeFilter: ["class", "data-longest"] });
      // 点悬浮窗不动光标，也不让编辑器失去焦点
      dom.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      const host = document.createElement("div");
      host.className = "sm-peek-value";
      const known = collectUserSymbols(view.state.doc.toString()).find((s) => s.name === word.name);
      const builtin = lookupSymbol(word.name, modeOf(view.state));
      const info = (signature: string, line: number | null) =>
        renderSymbolInfo(line === null && builtin ? builtin.kind : "变量", { signature, doc: "" }, line === null ? undefined : `第 ${line} 行`);
      let head = info(known?.signature ?? word.name, known && !builtin ? known.line : null);
      dom.append(host, head);
      const stop = provider(host, {
        source: view.state.doc.toString(),
        name: word.name,
        from: word.from,
        describe: (type, declared) => {
          const next = info(`${type} ${word.name}`, declared);
          head.replaceWith(next);
          head = next;
        },
        show: () => {
          if (!dom.classList.contains("pending")) return;
          // 下一帧先按最后的大小摆好，紧接着才露出来
          repositionTooltips(view);
          requestAnimationFrame(() => dom.classList.remove("pending"));
        },
        dismiss: () => view.dispatch({ effects: closePeek.of(null) }),
      });
      // 编辑器里的点击会动光标，自然就关了；别的按钮很多不抢焦点，要另外管
      const outside = (event: PointerEvent) => {
        const target = event.target as Node;
        if (!dom.contains(target) && !view.contentDOM.contains(target) && !stays(target)) view.dispatch({ effects: closePeek.of(null) });
      };
      document.addEventListener("pointerdown", outside, true);
      // 在画布上转模型，编辑器不失去焦点；下拉框要焦点才打得开，选完再还回来
      const hold = (event: MouseEvent) => {
        if (stays(event.target as Node) && !(event.target instanceof HTMLSelectElement)) event.preventDefault();
      };
      const giveBack = (event: Event) => {
        if (stays(event.target as Node)) view.focus();
      };
      document.addEventListener("mousedown", hold, true);
      document.addEventListener("change", giveBack);
      return {
        dom,
        destroy: () => {
          document.removeEventListener("pointerdown", outside, true);
          document.removeEventListener("mousedown", hold, true);
          document.removeEventListener("change", giveBack);
          resized.disconnect();
          stop();
        },
      };
    };
    view.dispatch({ effects: openPeek.of({ from: word.from, to: word.to, create }) });
  };

  return [
    peekField,
    EditorView.domEventHandlers({
      // 不用 dblclick：光标所在的词会高亮，两次按下之间那段 DOM 换过了，浏览器就不发这个事件
      mouseup(event, view) {
        if (event.detail !== 2 || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
        // 双击已经选中了一个词：以选中的为准
        const { ranges, main } = view.state.selection;
        const word = ranges.length === 1 ? peekWordAt(view.state, main.from) : null;
        if (word && word.from === main.from && word.to === main.to) open(view, word);
        return false;
      },
      blur(_event, view) {
        // 切到别的程序再回来，还留着
        if (!document.hasFocus()) return false;
        setTimeout(() => {
          const focused = document.activeElement;
          if (peekShown(view.state) && !view.hasFocus && !(focused && stays(focused))) view.dispatch({ effects: closePeek.of(null) });
        });
        return false;
      },
    }),
    Prec.highest(
      keymap.of([
        {
          key: "Escape",
          run(view) {
            if (!peekShown(view.state)) return false;
            view.dispatch({ effects: closePeek.of(null) });
            return true;
          },
        },
      ]),
    ),
  ];
}

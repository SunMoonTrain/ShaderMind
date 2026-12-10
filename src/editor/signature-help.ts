/**
 * 参数提示（和 Rider / VS Code 一样）：在函数调用的括号里打字时，上方浮一个签名，正在填的那个参数加粗。
 * 打「(」或「,」时出现，光标离开括号、按 Esc、编辑器失焦时收起；Ctrl+Shift+Space 手动叫出来。
 */
import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { EditorView, showTooltip, type Command, type Tooltip } from "@codemirror/view";

import { collectUserSymbols, stripComments } from "./completion";
import { BUILTIN_FUNCTIONS, KEYWORDS } from "./glsl-data";

// ------------------------------------------------------------------ 光标在哪个调用的第几个参数

export interface CallSite {
  /** 函数名和它的起点 */
  name: string;
  nameFrom: number;
  /** 左括号的位置 */
  open: number;
  /** 光标在第几个参数（从 0 起） */
  arg: number;
}

/** 往回最多看这么远：再远的左括号多半不是当前这个调用了 */
const LOOKBEHIND = 4000;
/** 这些后面跟括号不是函数调用 */
const NOT_CALLS = new Set([...KEYWORDS, "return"]);

/**
 * text 里 pos 处的光标在哪个调用的括号里、第几个参数。从光标往回扫：跳过配对的括号，数同一层的逗号，
 * 碰到没配对的「(」就是了；它前面不是函数名（比如 (a + b) 这种分组括号）就接着往外找。
 * 碰到同一层的「;」「{」「}」（出了这条语句）或者在 [] 里面，返回 null。text 里的注释要先换成空白。
 */
export function callAt(text: string, pos: number): CallSite | null {
  let depth = 0;
  let commas = 0;
  const stop = Math.max(0, pos - LOOKBEHIND);
  for (let i = pos - 1; i >= stop; i--) {
    const c = text[i];
    if (c === ")" || c === "]") depth++;
    else if (c === "(" || c === "[") {
      if (depth > 0) {
        depth--;
        continue;
      }
      if (c === "[") return null;
      let end = i;
      while (end > 0 && /\s/.test(text[end - 1])) end--;
      let start = end;
      while (start > 0 && /\w/.test(text[start - 1])) start--;
      const name = text.slice(start, end);
      if (name && /^[A-Za-z_]/.test(name)) {
        if (NOT_CALLS.has(name)) return null;
        return { name, nameFrom: start, open: i, arg: commas };
      }
      // 分组括号：里面的逗号不算外层的参数
      commas = 0;
    } else if (depth === 0) {
      if (c === ",") commas++;
      else if (c === ";" || c === "{" || c === "}") return null;
    }
  }
  return null;
}

// ------------------------------------------------------------------ 签名

/** 构造函数不在内置函数表里：给几个最常用的 */
const CONSTRUCTORS: Record<string, string> = {
  vec2: "vec2 vec2(float x, float y)\nvec2 vec2(float v)",
  vec3: "vec3 vec3(float x, float y, float z)\nvec3 vec3(vec2 xy, float z)\nvec3 vec3(float v)",
  vec4: "vec4 vec4(float x, float y, float z, float w)\nvec4 vec4(vec3 xyz, float w)\nvec4 vec4(vec2 xy, vec2 zw)\nvec4 vec4(float v)",
  mat2: "mat2 mat2(float a, float b, float c, float d)\nmat2 mat2(vec2 col0, vec2 col1)\nmat2 mat2(float diagonal)",
};

export interface Overload {
  returns: string;
  name: string;
  /** 每个参数「类型 名字」 */
  params: string[];
}

/** 「genType mix(genType x, genType y, genType a)」拆开；认不出的返回 null */
export function parseSignature(line: string): Overload | null {
  const m = /^\s*(.*?)\s*([A-Za-z_]\w*)\s*\((.*)\)\s*$/.exec(line);
  if (!m) return null;
  const params = m[3].trim() ? m[3].split(",").map((p) => p.trim()) : [];
  return { returns: m[1], name: m[2], params };
}

/** 名字对应的签名（可能有几种重载）和说明：内置函数、构造函数、自己写的函数；都不是返回 null */
export function signaturesFor(name: string, source: string): { overloads: Overload[]; doc: string } | null {
  const builtin = BUILTIN_FUNCTIONS[name];
  const text = builtin?.signature ?? CONSTRUCTORS[name] ?? collectUserSymbols(source).find((s) => s.name === name && s.kind === "function")?.signature;
  if (!text) return null;
  const overloads = text.split("\n").map(parseSignature).filter((o): o is Overload => o !== null);
  return overloads.length ? { overloads, doc: builtin?.doc ?? "" } : null;
}

// ------------------------------------------------------------------ 浮窗

function renderHelp(overloads: Overload[], doc: string, arg: number): HTMLElement {
  const box = document.createElement("div");
  box.className = "sm-info sm-sig-help";
  for (const o of overloads) {
    const row = document.createElement("div");
    row.className = "sm-sig";
    // 参数不够多的重载（已经填到第 3 个，它只有 2 个）淡下去
    if (overloads.length > 1 && arg >= o.params.length && !(arg === 0 && o.params.length === 0)) row.classList.add("sig-off");
    const span = (cls: string, text: string) => {
      const s = document.createElement("span");
      if (cls) s.className = cls;
      s.textContent = text;
      return s;
    };
    row.append(span("sm-tok-type", o.returns), " ", span("sm-tok-fn", o.name), "(");
    o.params.forEach((p, i) => {
      if (i) row.append(", ");
      const cut = p.lastIndexOf(" ");
      const param = document.createElement("span");
      param.className = i === arg ? "sig-param sig-active" : "sig-param";
      if (cut > 0) param.append(span("sm-tok-type", p.slice(0, cut)), " ", span("sm-tok-param", p.slice(cut + 1)));
      else param.append(span("sm-tok-param", p));
      row.append(param);
    });
    row.append(")");
    box.append(row);
  }
  if (doc) {
    const d = document.createElement("div");
    d.className = "sm-doc";
    d.textContent = doc;
    box.append(d);
  }
  return box;
}

interface HelpState {
  active: boolean;
  tooltip: Tooltip | null;
  /** 当前浮窗对应的调用：没变时沿用同一个浮窗，打字时不闪 */
  key: string;
}

const setActive = StateEffect.define<boolean>();
const OFF: HelpState = { active: false, tooltip: null, key: "" };

function compute(state: EditorState, prev: HelpState): HelpState {
  const sel = state.selection.main;
  if (!sel.empty) return OFF;
  const head = sel.head;
  const from = Math.max(0, head - LOOKBEHIND);
  const text = stripComments(state.doc.sliceString(from, head));
  const call = callAt(text, text.length);
  if (!call) return OFF;
  const source = state.doc.toString();
  const sigs = signaturesFor(call.name, source);
  if (!sigs) return OFF;
  const nameFrom = from + call.nameFrom;
  const key = `${nameFrom}:${call.name}:${call.arg}:${sigs.overloads.map((o) => o.params.join()).join("|")}`;
  if (key === prev.key && prev.tooltip) return prev;
  const dom = renderHelp(sigs.overloads, sigs.doc, call.arg);
  return { active: true, key, tooltip: { pos: nameFrom, above: true, strictSide: false, arrow: false, create: () => ({ dom }) } };
}

const helpField = StateField.define<HelpState>({
  create: () => OFF,
  update(value, tr) {
    let active = value.active;
    let forced = false;
    for (const e of tr.effects) {
      if (e.is(setActive)) {
        active = e.value;
        forced = true;
      }
    }
    // 打了「(」或「,」：叫出来（自动补全括号插进来的「()」也算）
    if (tr.docChanged && tr.isUserEvent("input")) {
      tr.changes.iterChanges((_a, _b, _c, _d, inserted) => {
        if (/[(,]/.test(inserted.toString())) active = true;
      });
    }
    if (!active) return value.active ? OFF : value;
    if (!forced && value.active && !tr.docChanged && !tr.selection) return value;
    return compute(tr.state, value.active ? value : OFF);
  },
  provide: (f) => showTooltip.from(f, (v) => v.tooltip),
});

/** Ctrl+Shift+Space：手动叫出参数提示 */
export const showParameterHints: Command = (view) => {
  view.dispatch({ effects: setActive.of(true) });
  return view.state.field(helpField).active;
};

/** Esc：收起参数提示；没开着时不管（让给别的 Esc） */
export const closeParameterHints: Command = (view) => {
  if (!view.state.field(helpField).active) return false;
  view.dispatch({ effects: setActive.of(false) });
  return true;
};

export const signatureHelp = [
  helpField,
  // 点到编辑器外面就收起
  EditorView.focusChangeEffect.of((_state, focusing) => (focusing ? null : setActive.of(false))),
];

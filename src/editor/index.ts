import { autocompletion, closeBrackets } from "@codemirror/autocomplete";
import { history, isolateHistory } from "@codemirror/commands";
import { bracketMatching, foldGutter, indentOnInput, indentUnit } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, search } from "@codemirror/search";
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  countColumn,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  scrollPastEnd,
  type DecorationSet,
} from "@codemirror/view";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";

import type { ShaderDiagnostic } from "../glsl";
import { fontStack, type EditorSettings } from "../settings";
import { glslCompletionSource, glslHover } from "./completion";
import { bracketColors, colorSwatches, fullHeightSelection, numberScrub, wrapIndent } from "./decorations";
import { glsl } from "./glsl-language";
import { variablePeek, type PeekProvider, type PeekStays } from "./peek";
import { openedSlider, valueSliders } from "./sliders";
import { definitionNavigation } from "./definition";
import { modelsSupported, surfaceClass } from "./shader-mode";
import { signatureHelp } from "./signature-help";
import { vscodeKeymap } from "./keymap";
import { findTheme } from "./themes";
import { keepCaretInText } from "./caret-fix";
import { changeMarkers, setGitBase } from "./change-markers";

// ------------------------------------------------------------------ 出错行底色

const setErrorLines = StateEffect.define<number[]>();
const errorLineMark = Decoration.line({ class: "cm-error-line" });

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setErrorLines)) continue;
      const ranges = [...new Set(effect.value)]
        .filter((n) => n >= 1 && n <= tr.state.doc.lines)
        .sort((a, b) => a - b)
        .map((n) => errorLineMark.range(tr.state.doc.line(n).from));
      value = Decoration.set(ranges);
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ------------------------------------------------------------------ 静态外观

/** 颜色、间距、字号全部引用 CSS 变量（见 theme.css），切主题不需要重建这里。 */
const baseTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--text-primary)",
    backgroundColor: "var(--bg-card)",
    "--indent-marker-bg-color": "var(--ed-indent)",
    "--indent-marker-active-bg-color": "var(--ed-indent-active)",
    "--syn-surface": "var(--syn-variable)",
  },
  "&.sm-surface": { "--syn-surface": "var(--syn-uniform)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { overflowX: "auto" },
  // 行号和代码之间的 --gutter-gap 全部由行号右边的两栏占：折叠箭头（--gutter-gap 减去改动标记那 6px）+ 改动标记（6px），
  // 代码区自己左边不留白：当前行 / 出错行的底色从第 0 列开始，不会比缩进参考线多伸出去一截
  // 上下只留 2px：上面紧接标签栏，标签栏这一行的下半截已经是空
  ".cm-content": { caretColor: "var(--ed-cursor)", padding: "var(--space-2) 0 var(--space-8)" },
  ".cm-line": { padding: "0 var(--space-16) 0 0" },
  // 缩进参考线插件默认往右挪 2px + 半个字符；抵消掉，参考线正好落在列边界上（和 VS Code 一样），
  // 第 0 列的参考线也就和高亮底色的左边缘对齐
  ".cm-indent-markers::before": { left: "-0.5ch" },
  // 参考线是 z-index: -1 的伪元素，默认画在行背景下面，当前行 / 出错行的底色会把它盖住；
  // 让每行自成一个层叠上下文，参考线就夹在行背景和文字之间
  ".cm-indent-markers": { isolation: "isolate" },
  ".cm-cursor, .cm-dropCursor": { borderLeft: "2px solid var(--ed-cursor)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--ed-selection)",
  },
  ".cm-content ::selection": { backgroundColor: "transparent" },
  ".cm-activeLine": { backgroundColor: "var(--ed-active-line)" },
  ".cm-gutters": {
    backgroundColor: "var(--bg-card)",
    color: "var(--ed-gutter-fg)",
    border: "none",
    paddingLeft: "var(--space-4)",
  },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ed-gutter-active-fg)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 0 0 var(--space-12)", minWidth: "36px" },
  ".cm-foldGutter .cm-gutterElement": {
    width: "calc(var(--gutter-gap) - 6px)",
    color: "var(--text-secondary)",
    opacity: "0",
    transition: "opacity .15s",
    cursor: "pointer",
    textAlign: "center",
  },
  ".cm-gutters:hover .cm-foldGutter .cm-gutterElement": { opacity: "1" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--bg-raised)",
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
    borderRadius: "var(--radius-sm)",
    padding: "0 var(--space-6)",
    margin: "0 var(--space-4)",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--ed-bracket-match)",
    outline: "1px solid var(--ed-indent-active)",
    borderRadius: "var(--radius-xs)",
  },
  ".cm-nonmatchingBracket": { color: "var(--error) !important" },
  ".cm-selectionMatch": { backgroundColor: "var(--ed-selection-match)" },
  ".cm-searchMatch": { backgroundColor: "var(--ed-search-match)", outline: "none" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--ed-search-match-active)" },
  ".cm-error-line": { backgroundColor: "var(--ed-error-line)" },

  // 括号配对着色
  ".cm-bk-0": { color: "var(--bk-0)" },
  ".cm-bk-1": { color: "var(--bk-1)" },
  ".cm-bk-2": { color: "var(--bk-2)" },
  ".cm-bk-bad": { color: "var(--error)" },

  // 诊断波浪线
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--error)",
    textDecorationSkipInk: "none",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-warning": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--warning)",
    textUnderlineOffset: "3px",
  },
  // 行号旁边的问题圆点：不用 CodeMirror 自带的图，画成和主题一致的实心圆
  ".cm-lint-marker": { width: "0.5em", height: "0.5em", margin: "0 auto", borderRadius: "var(--radius-round)", content: "normal" },
  ".cm-lint-marker-error": { content: "normal", backgroundColor: "var(--error)" },
  ".cm-lint-marker-warning": { content: "normal", backgroundColor: "var(--warning)" },
  ".cm-gutter-lint .cm-gutterElement": { display: "flex", alignItems: "center", padding: "0" },

  // 改动标记（change-markers.ts）：紧挨代码的一栏，3px 宽的竖条；删除是两行之间的红色小三角（和报错的红圆点区分开）
  ".cm-changeGutter": { width: "6px" },
  ".cm-changeGutter .cm-gutterElement": { position: "relative", overflow: "visible", cursor: "pointer" },
  ".cm-change": { position: "absolute", inset: "0" },
  ".cm-change-added::before, .cm-change-modified::before": {
    content: '""',
    position: "absolute",
    left: "1px",
    top: "0",
    bottom: "0",
    width: "3px",
  },
  ".cm-change-added::before": { backgroundColor: "var(--success)" },
  ".cm-change-modified::before": { backgroundColor: "var(--warning)" },
  // 朝右的三角，尖对着代码，中线压在两行的分界上
  ".cm-change-deleted::before": {
    content: '""',
    position: "absolute",
    left: "1px",
    width: "0",
    height: "0",
    borderTop: "4px solid transparent",
    borderBottom: "4px solid transparent",
    borderLeft: "6px solid var(--error)",
    zIndex: "1",
  },
  ".cm-change-deleted.cm-change-top::before": { top: "-4px" },
  ".cm-change-deleted.cm-change-bottom::before": { bottom: "-4px" },
  ".cm-changeGutter .cm-gutterElement:hover .cm-change-added::before, .cm-changeGutter .cm-gutterElement:hover .cm-change-modified::before": {
    left: "1px",
    width: "5px",
  },
  // 滚动条上的标记：盖在滚动条轨道上，不挡拖动
  ".cm-change-ruler": { position: "absolute", top: "0", right: "0", bottom: "0", width: "12px", pointerEvents: "none", zIndex: "3" },
  ".cm-change-ruler-mark": { position: "absolute", left: "3px", right: "3px", borderRadius: "1px" },
  ".cm-change-ruler-added": { backgroundColor: "var(--success)" },
  ".cm-change-ruler-modified": { backgroundColor: "var(--warning)" },
  ".cm-change-ruler-deleted": { height: "2px", marginTop: "-1px", backgroundColor: "var(--error)" },
  // 点标记弹出的浮层
  ".cm-tooltip.cm-change-popover": { padding: "var(--space-8) var(--space-10)", maxWidth: "560px", fontFamily: "var(--font-ui)" },
  ".cm-change-popover-head": { fontSize: "var(--fs-secondary)", color: "var(--text-secondary)", marginBottom: "var(--space-6)" },
  ".cm-change-popover-base": {
    margin: "0 0 var(--space-8)",
    padding: "var(--space-6) var(--space-8)",
    maxHeight: "16em",
    overflow: "auto",
    color: "var(--text-secondary)",
    backgroundColor: "var(--bg-card)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    whiteSpace: "pre",
  },
  ".cm-change-popover-base.blank": { fontStyle: "italic" },
  ".cm-change-popover-actions": { display: "flex", gap: "var(--space-6)", justifyContent: "flex-end" },
  ".cm-change-popover-btn": {
    height: "var(--control-sm)",
    padding: "0 var(--space-10)",
    fontSize: "var(--fs-secondary)",
    color: "var(--text-primary)",
    background: "transparent",
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-md)",
    cursor: "pointer",
  },
  ".cm-change-popover-btn:hover": { backgroundColor: "var(--bg-hover)" },
  ".cm-change-popover-btn.primary": { backgroundColor: "var(--accent)", borderColor: "var(--accent)", color: "var(--accent-fg)" },
  ".cm-change-popover-btn.primary:hover": { filter: "brightness(1.1)", backgroundColor: "var(--accent)" },
  ".cm-diagnostic": { padding: "var(--space-6) var(--space-10)", borderLeft: "3px solid var(--error)", fontFamily: "var(--font-ui)" },
  ".cm-diagnostic-error": { borderLeftColor: "var(--error)" },
  ".cm-diagnostic-warning": { borderLeftColor: "var(--warning)" },

  // 浮层
  ".cm-tooltip": {
    backgroundColor: "var(--bg-popup)",
    color: "var(--text-primary)",
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-lg)",
    boxShadow: "var(--shadow-md)",
  },
  // 补全说明浮窗是挂在补全列表里、定位到列表外面的，所以列表本身不能裁剪
  ".cm-tooltip-autocomplete": { overflow: "visible" },
  ".cm-tooltip.cm-tooltip-hover": { maxWidth: "520px" },
  ".cm-tooltip-autocomplete > ul": { maxHeight: "18em", padding: "var(--space-4)", borderRadius: "var(--radius-lg)" },
  ".cm-tooltip-autocomplete > ul > li": {
    padding: "var(--space-1) var(--space-8) var(--space-1) var(--space-4) !important",
    borderRadius: "var(--radius-sm)",
    lineHeight: "1.7",
    display: "flex",
    alignItems: "center",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--ed-selection)",
    color: "var(--text-primary)",
  },
  ".cm-completionLabel": { flex: "1" },
  ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "700" },
  ".cm-completionDetail": {
    marginLeft: "var(--space-16)",
    fontStyle: "normal",
    color: "var(--text-secondary)",
    fontSize: "0.88em",
    fontFamily: "var(--font-ui)",
  },
  ".cm-tooltip.cm-completionInfo": { padding: "0", maxWidth: "420px", marginLeft: "var(--space-4)" },

  // 查找 / 跳转面板
  ".cm-panels": { backgroundColor: "var(--bg-popup)", color: "var(--text-primary)", fontFamily: "var(--font-ui)" },
  ".cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": { padding: "var(--space-6) var(--space-32) var(--space-6) var(--space-10)", fontSize: "var(--fs-secondary)" },
  ".cm-panel.cm-search label": { fontSize: "var(--fs-secondary)", color: "var(--text-secondary)" },
  ".cm-panel.cm-search input[type=checkbox]": { accentColor: "var(--accent)", verticalAlign: "-2px" },
  ".cm-panel.cm-search [name=close]": { color: "var(--text-secondary)", fontSize: "var(--fs-title)", right: "var(--space-8)", top: "var(--space-4)" },
  ".cm-textfield": {
    backgroundColor: "var(--bg-raised)",
    color: "var(--text-primary)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-sm)",
    padding: "var(--space-4) var(--space-6)",
    fontSize: "var(--fs-secondary)",
    outline: "none",
  },
  ".cm-textfield:focus": { borderColor: "var(--accent)" },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--bg-raised)",
    color: "var(--text-primary)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-sm)",
    padding: "var(--space-2) var(--space-8)",
    fontSize: "var(--fs-secondary)",
  },
  ".cm-button:hover": { backgroundColor: "var(--bg-hover)" },
  ".cm-panel.cm-gotoLine": { padding: "var(--space-6) var(--space-10)", fontSize: "var(--fs-secondary)" },
});

const chinesePhrases = EditorState.phrases.of({
  Find: "查找",
  Replace: "替换",
  next: "下一个",
  previous: "上一个",
  all: "全部",
  "match case": "区分大小写",
  "by word": "全字匹配",
  regexp: "正则",
  replace: "替换",
  "replace all": "全部替换",
  close: "关闭",
  "current match": "当前匹配",
  "replaced $ matches": "已替换 $ 处",
  "replaced match on line $": "已替换第 $ 行的匹配",
  "on line": "行",
  "Go to line": "跳转到行",
  go: "跳转",
  "Folded lines": "已折叠",
  "Unfold line": "展开",
  "Fold line": "折叠",
  unfold: "展开",
  Diagnostics: "问题",
  "No diagnostics": "没有问题",
  "Control character": "控制字符",
  Completions: "补全",
});

// ------------------------------------------------------------------ 可切换的部分

const compartments = {
  dark: new Compartment(),
  font: new Compartment(),
  tab: new Compartment(),
  wrap: new Compartment(),
  gutters: new Compartment(),
  activeLine: new Compartment(),
  brackets: new Compartment(),
  indentGuides: new Compartment(),
  swatches: new Compartment(),
  sliders: new Compartment(),
  completion: new Compartment(),
};

function fontTheme(s: EditorSettings): Extension {
  const family = fontStack(s.fontFamily);
  const ligatures = s.ligatures ? '"calt" 1, "liga" 1' : '"calt" 0, "liga" 0';
  return EditorView.theme({
    "&": { fontSize: `${s.fontSize}px` },
    ".cm-scroller": {
      fontFamily: family,
      lineHeight: String(s.lineHeight),
      fontFeatureSettings: ligatures,
    },
    ".cm-tooltip-autocomplete > ul": { fontFamily: `${family} !important`, fontSize: `${Math.max(11, s.fontSize - 1)}px` },
    ".sm-sig": { fontFamily: family },
  });
}

function reconfigure(s: EditorSettings): Record<keyof typeof compartments, Extension> {
  return {
    dark: EditorView.darkTheme.of(findTheme(s.theme).dark),
    font: fontTheme(s),
    tab: [EditorState.tabSize.of(s.tabSize), indentUnit.of(" ".repeat(s.tabSize))],
    wrap: s.wordWrap ? [EditorView.lineWrapping, wrapIndent] : [],
    gutters: [
      // 问题圆点放在行号左边：行号右边到代码只有 --gutter-gap，留给折叠箭头和改动标记
      lintGutter({ hoverTime: 200 }),
      s.lineNumbers ? lineNumbers() : [],
      foldGutter({
        markerDOM(open) {
          const el = document.createElement("span");
          el.className = open ? "cm-fold-open" : "cm-fold-closed";
          el.textContent = open ? "⌄" : "›";
          return el;
        },
      }),
    ],
    activeLine: s.highlightActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
    brackets: s.bracketColors ? bracketColors : [],
    indentGuides: s.indentGuides
      ? indentationMarkers({ highlightActiveBlock: true, markerType: "fullScope", thickness: 1, activeThickness: 1 })
      : [],
    swatches: s.colorSwatches ? colorSwatches : [],
    sliders: s.valueSliders ? valueSliders : [],
    completion: s.autocomplete
      ? autocompletion({ override: [glslCompletionSource], icons: true, maxRenderedOptions: 60, defaultKeymap: false })
      : [],
  };
}

// ------------------------------------------------------------------ 对外接口

export interface CursorInfo {
  line: number;
  col: number;
  selections: number;
  selectedChars: number;
}

export interface EditorHandle {
  view: EditorView;
  getSource(): string;
  setSource(source: string): void;
  /**
   * AI 助手的改动：整段替换成 source，但只改首尾相同部分之间的那一段，光标和滚动位置尽量不动。
   * 作为单独的一步撤销（Ctrl+Z 回到改动前）。
   */
  replaceAll(source: string): void;
  /** 和 replaceAll 一样，改的是没显示着的标签的状态，返回新的状态 */
  replaceIn(state: EditorState, source: string): EditorState;
  /** AI 助手的修改块：位置相对于当前内容，按顺序排好、互不重叠；同样是单独的一步撤销 */
  applyChanges(changes: { from: number; to: number; insert: string }[]): void;
  /**
   * 换成一份新文档（课程模式切题、重置本题）：撤销历史清空，extensions 换成给的这几个（比如 TODO 区的锁定）。
   * 不触发 onChange，调用方自己编译。
   */
  load(source: string, extensions?: Extension[]): void;
  /**
   * 多文件标签：给一份新文件建一个状态（撤销历史各自独立），光标放在 cursor（超出文档长度时夹住）。
   * 只建不显示，用 swap 换上。
   */
  createState(source: string, cursor?: number): EditorState;
  /**
   * 换上另一个标签的状态（撤销历史、光标跟着它走），scroll 是换走时 view.scrollSnapshot() 记下的滚动位置。
   * 这个状态是在别的设置下建的也没关系：换上时按当前设置重新配置一遍。不触发 onChange，调用方自己编译。
   */
  swap(state: EditorState, scroll?: StateEffect<unknown>): void;
  setProblems(diagnostics: ShaderDiagnostic[]): void;
  /**
   * 当前标签的文件在 Git HEAD 里的内容，行号旁的改动标记拿它来比（见 change-markers.ts）；
   * null：不在仓库里、没被跟踪或读不出来，不画标记。存在编辑器状态里，换标签时跟着走
   */
  setGitBase(text: string | null): void;
  applySettings(settings: EditorSettings): void;
  goToLine(line: number): void;
  focus(): void;
  /** 不再用了（课程模式的开关关掉）：拆掉编辑器，摘掉它挂在 window、document 上的监听 */
  destroy(): void;
}

export interface TextRange {
  from: number;
  to: number;
}

export interface EditorOptions {
  parent: HTMLElement;
  doc: string;
  settings: EditorSettings;
  /** 额外的扩展，加在最后（课程模式的锁定区）；load 时可以换 */
  extensions?: Extension[];
  /**
   * 每次文档变化时调用（未做防抖，防抖在调用方）。
   * live 不是 null 表示改动来自拖动调值 / 滑条 / 取色，调用方应立即更新画面；它是正在调的那几个数在 source 里的位置。
   */
  onChange(source: string, live: TextRange | null): void;
  /** 点开了滑条、调节板或取色板，还没拖：range 是它要调的那几个数 */
  onSliderOpen?(source: string, range: TextRange): void;
  onCursor(info: CursorInfo): void;
  /** 双击变量弹出的悬浮窗里画什么（见 peek.ts）；不给就没有这个功能 */
  peek?: PeekProvider;
  /** 在哪些东西上操作时悬浮窗不关 */
  peekStays?: PeekStays;
  /** 支不支持 mainSurface，不给就支持。load 时重新问一次：课程模式有的节支持，有的不支持 */
  models?: () => boolean;
}

export function cursorInfo(state: EditorState): CursorInfo {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  return {
    line: line.number,
    col: countColumn(line.text.slice(0, main.head - line.from), state.tabSize) + 1,
    selections: state.selection.ranges.length,
    selectedChars: state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0),
  };
}

/** 编译器报的错没有列号：优先定位到消息里用引号标出的记号，否则标整行（去掉缩进）。 */
function toLintDiagnostics(state: EditorState, list: ShaderDiagnostic[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const d of list) {
    if (d.line === null) continue;
    const line = state.doc.line(Math.min(Math.max(d.line, 1), state.doc.lines));
    let from = line.from + (line.text.length - line.text.trimStart().length);
    let to = line.to;
    const quoted = /'([^']+)'/.exec(d.message)?.[1]?.trim();
    if (quoted) {
      const idx = /^\w+$/.test(quoted)
        ? line.text.search(new RegExp(`\\b${quoted}\\b`))
        : line.text.indexOf(quoted);
      if (idx >= 0) {
        from = line.from + idx;
        to = from + quoted.length;
      }
    }
    out.push({ from, to: Math.max(from, to), severity: d.severity, message: d.message, source: "GLSL" });
  }
  return out;
}

/** 这些来源的改动需要立即看到画面变化，不走防抖。 */
const LIVE_EVENTS = ["input.scrub", "input.slider", "input.color"];

export function createEditor(options: EditorOptions): EditorHandle {
  /** 当前的设置：load 新建状态时按它配置可切换的部分 */
  let current = options.settings;

  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged) {
      let range: TextRange | null = null;
      for (const tr of update.transactions) {
        if (LIVE_EVENTS.some((event) => tr.isUserEvent(event))) tr.changes.iterChanges((_fromA, _toA, from, to) => (range = { from, to }));
      }
      options.onChange(update.state.doc.toString(), range);
    }
    const opened = options.onSliderOpen && openedSlider(update);
    if (opened) options.onSliderOpen!(update.state.doc.toString(), opened);
    if (update.docChanged || update.selectionSet) options.onCursor(cursorInfo(update.state));
  });

  const stateFor = (doc: string, extra: Extension[]) => {
    const initial = reconfigure(current);
    return EditorState.create({
      doc,
      extensions: [
        ...(Object.keys(compartments) as (keyof typeof compartments)[]).map((k) => compartments[k].of(initial[k])),
        EditorState.allowMultipleSelections.of(true),
        // Alt+单击 添加光标、Shift+Alt+拖动 列选择 —— 与 VS Code 一致
        EditorView.clickAddsSelectionRange.of((e) => e.altKey && !e.shiftKey),
        rectangularSelection({ eventFilter: (e) => e.altKey && e.shiftKey }),
        highlightSpecialChars(),
        history(),
        drawSelection({ cursorBlinkRate: 1100 }),
        fullHeightSelection,
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches({ highlightWordAroundCursor: true, minSelectionLength: 2 }),
        search({ top: true }),
        scrollPastEnd(),
        glsl(),
        glslHover,
        modelsSupported.of(options.models?.() ?? true),
        surfaceClass,
        options.peek ? variablePeek(options.peek, options.peekStays) : [],
        numberScrub,
        definitionNavigation,
        signatureHelp,
        errorLineField,
        // 改动标记的那一栏排在行号、折叠、报错圆点后面，紧挨着代码
        changeMarkers,
        keymap.of(vscodeKeymap()),
        baseTheme,
        chinesePhrases,
        keepCaretInText,
        listener,
        extra,
      ],
    });
  };

  const view = new EditorView({ parent: options.parent, state: stateFor(options.doc, options.extensions ?? []) });
  options.onCursor(cursorInfo(view.state));

  /** 把 current 换成 source 要改的那一段：首尾相同的部分不动。一样时是 null */
  const replacement = (current: string, source: string) => {
    const max = Math.min(current.length, source.length);
    let head = 0;
    while (head < max && current.charCodeAt(head) === source.charCodeAt(head)) head++;
    let tail = 0;
    while (tail < max - head && current.charCodeAt(current.length - 1 - tail) === source.charCodeAt(source.length - 1 - tail)) tail++;
    if (head === current.length && head === source.length) return null;
    return { from: head, to: current.length - tail, insert: source.slice(head, source.length - tail) };
  };

  const applyChanges = (changes: { from: number; to: number; insert: string }[]) => {
    if (!changes.length) return;
    view.dispatch({
      changes,
      annotations: isolateHistory.of("full"),
      userEvent: "input.ai",
      effects: EditorView.scrollIntoView(changes[0].from, { y: "nearest" }),
    });
  };

  return {
    view,
    getSource: () => view.state.doc.toString(),
    setSource(source) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
        selection: { anchor: 0 },
        scrollIntoView: true,
      });
    },
    replaceAll(source) {
      const change = replacement(view.state.doc.toString(), source);
      if (change) applyChanges([change]);
    },
    replaceIn(state, source) {
      const change = replacement(state.doc.toString(), source);
      return change ? state.update({ changes: change, annotations: isolateHistory.of("full"), userEvent: "input.ai" }).state : state;
    },
    applyChanges,
    load(source, extensions = []) {
      view.setState(stateFor(source, extensions));
      options.onCursor(cursorInfo(view.state));
    },
    createState(source, cursor = 0) {
      const state = stateFor(source, []);
      const head = Math.min(Math.max(cursor, 0), state.doc.length);
      return head ? state.update({ selection: { anchor: head } }).state : state;
    },
    swap(state, scroll) {
      view.setState(state);
      const next = reconfigure(current);
      view.dispatch({
        effects: [
          ...(Object.keys(compartments) as (keyof typeof compartments)[]).map((k) => compartments[k].reconfigure(next[k])),
          scroll ?? EditorView.scrollIntoView(state.selection.main.head, { y: "center" }),
        ],
      });
      options.onCursor(cursorInfo(view.state));
    },
    setGitBase(text) {
      view.dispatch({ effects: setGitBase.of(text) });
    },
    setProblems(list) {
      view.dispatch(setDiagnostics(view.state, toLintDiagnostics(view.state, list)));
      view.dispatch({
        effects: setErrorLines.of(
          list.filter((d) => d.severity === "error" && d.line !== null).map((d) => d.line!),
        ),
      });
    },
    applySettings(settings) {
      current = settings;
      const next = reconfigure(settings);
      view.dispatch({
        effects: (Object.keys(compartments) as (keyof typeof compartments)[]).map((k) =>
          compartments[k].reconfigure(next[k]),
        ),
      });
    },
    goToLine(line) {
      const clamped = Math.min(Math.max(line, 1), view.state.doc.lines);
      const pos = view.state.doc.line(clamped).from;
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
      view.focus();
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}

/**
 * 行号旁的改动标记（和 Rider 一样）：编辑器里现在的内容（含没保存的）对比这个文件在 Git HEAD 里的版本。
 *
 * - 新增的行：绿色竖条；修改的行：黄色竖条；删掉的行：在删除位置的两行之间画一个红色小三角
 *   （不用圆点：行号旁的红色圆点是编译报错）。颜色取主题的成功色 / 警告色 / 错误色。
 * - 停止输入 200ms 后重新比一次；这之间已有的标记跟着编辑挪位置，不会错行。
 * - 右侧滚动条上画同样颜色的细标记。
 * - 点标记弹出浮层：HEAD 里原来的内容，「撤回这处」把这段恢复成 HEAD 里的样子（单独一步，Ctrl+Z 能撤销回来）。
 *
 * HEAD 里的内容由外面用 setGitBase 给（main.ts 通过 Rust 调 git 取）；给 null（不在仓库、没被跟踪、读取失败）就什么都不画。
 * 基准放在编辑器状态里：每个标签一个状态，换标签时跟着走。
 */
import { isolateHistory } from "@codemirror/commands";
import { Prec, RangeSet, RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, GutterMarker, ViewPlugin, gutter, keymap, showTooltip, type Tooltip, type ViewUpdate } from "@codemirror/view";
import { diffLines, hunkKind, splitLines, type HunkKind } from "./line-diff";

/** 停止输入多久之后重新比 */
const DIFF_DELAY = 200;

/** 编辑器里的一段改动；位置是文档里的偏移，编辑时跟着挪 */
export interface ChangeHunk {
  kind: HunkKind;
  /** 第一行的行首；删除是删除位置下面那一行的行首（删的是最后几行时是最后一行的行首，见 atEnd） */
  from: number;
  /** 最后一行的行首；删除时和 from 一样 */
  to: number;
  /** 这段在 HEAD 里原来的几行（新增时是空的） */
  base: string[];
  /** 删掉的是文件最后几行：三角画在最后一行的下边 */
  atEnd: boolean;
}

/** 换基准：HEAD 里的内容；null 表示没有（不画标记） */
export const setGitBase = StateEffect.define<string | null>();
const setHunks = StateEffect.define<ChangeHunk[]>();
const openPopover = StateEffect.define<ChangeHunk>();
const closePopover = StateEffect.define<null>();

const baseField = StateField.define<string[] | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setGitBase)) value = e.value === null ? null : splitLines(e.value);
    return value;
  },
});

/** 把编辑器内容和基准比一遍 */
export function computeHunks(state: EditorState): ChangeHunk[] {
  const base = state.field(baseField, false);
  if (!base) return [];
  const doc = state.doc;
  const current: string[] = [];
  for (const iter = doc.iterLines(); !iter.next().done; ) current.push(iter.value);
  return diffLines(base, current).map((h) => {
    const kind = hunkKind(h);
    const atEnd = kind === "deleted" && h.bFrom >= doc.lines;
    const first = atEnd ? doc.lines : h.bFrom + 1;
    const last = kind === "deleted" ? first : h.bTo;
    return { kind, from: doc.line(first).from, to: doc.line(last).from, base: base.slice(h.aFrom, h.aTo), atEnd };
  });
}

/** 挪过位置以后仍然落在行首 */
function lineStart(state: EditorState, pos: number): number {
  return state.doc.lineAt(Math.min(pos, state.doc.length)).from;
}

const hunkField = StateField.define<ChangeHunk[]>({
  create: () => [],
  update(hunks, tr) {
    for (const e of tr.effects) {
      if (e.is(setHunks)) return e.value;
      if (e.is(setGitBase) && e.value === null) return [];
    }
    if (!tr.docChanged || !hunks.length) return hunks;
    // 还没重新比之前，已有的标记跟着编辑挪
    return hunks.map((h) => ({
      ...h,
      from: lineStart(tr.state, tr.changes.mapPos(h.from, -1)),
      to: lineStart(tr.state, tr.changes.mapPos(h.to, -1)),
    }));
  },
});

// ------------------------------------------------------------------ 行号旁的标记

class ChangeMarker extends GutterMarker {
  constructor(readonly kind: HunkKind, readonly edge: "" | "top" | "bottom") {
    super();
  }
  eq(other: ChangeMarker): boolean {
    return other.kind === this.kind && other.edge === this.edge;
  }
  toDOM(): Node {
    const el = document.createElement("div");
    el.className = `cm-change cm-change-${this.kind}${this.edge ? ` cm-change-${this.edge}` : ""}`;
    return el;
  }
}

const MARKERS = {
  added: new ChangeMarker("added", ""),
  modified: new ChangeMarker("modified", ""),
  deletedTop: new ChangeMarker("deleted", "top"),
  deletedBottom: new ChangeMarker("deleted", "bottom"),
};

const markerField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    const hunks = tr.state.field(hunkField);
    if (hunks === tr.startState.field(hunkField)) return set;
    const builder = new RangeSetBuilder<GutterMarker>();
    // 还没重新比、标记跟着编辑挪的时候，两段可能挤到同一行上：只要求位置不往回走
    let last = -1;
    const add = (pos: number, marker: GutterMarker) => {
      if (pos < last) return;
      builder.add(pos, pos, marker);
      last = pos;
    };
    for (const h of hunks) {
      if (h.kind === "deleted") {
        add(h.from, h.atEnd ? MARKERS.deletedBottom : MARKERS.deletedTop);
        continue;
      }
      const marker = MARKERS[h.kind];
      for (let pos = h.from; ; ) {
        const line = tr.state.doc.lineAt(pos);
        add(line.from, marker);
        if (line.from >= h.to || line.to >= tr.state.doc.length) break;
        pos = line.to + 1;
      }
    }
    return builder.finish();
  },
});

/** 这一行上的那段改动：落在一段新增 / 修改里，或者是删除位置下面那一行 */
function hunkAtLine(state: EditorState, lineFrom: number): ChangeHunk | null {
  for (const h of state.field(hunkField)) {
    if (h.kind === "deleted" ? h.from === lineFrom : lineFrom >= h.from && lineFrom <= h.to) return h;
  }
  return null;
}

const changeGutter = gutter({
  class: "cm-changeGutter",
  markers: (view) => view.state.field(markerField),
  initialSpacer: () => MARKERS.added,
  domEventHandlers: {
    mousedown(view, line, event) {
      const hunk = hunkAtLine(view.state, line.from);
      if (!hunk) return false;
      event.preventDefault();
      view.dispatch({ effects: openPopover.of(hunk) });
      return true;
    },
  },
});

// ------------------------------------------------------------------ 撤回

/** 把这段恢复成 HEAD 里的样子；作为单独的一步撤销 */
export function revertHunk(view: EditorView, hunk: ChangeHunk): void {
  const doc = view.state.doc;
  const first = doc.lineAt(hunk.from);
  const last = doc.lineAt(hunk.to);
  const text = hunk.base.join("\n");
  let change: { from: number; to?: number; insert?: string };
  if (hunk.kind === "modified") change = { from: first.from, to: last.to, insert: text };
  else if (hunk.kind === "deleted") change = hunk.atEnd ? { from: doc.length, insert: `\n${text}` } : { from: first.from, insert: `${text}\n` };
  else if (last.number < doc.lines) change = { from: first.from, to: doc.line(last.number + 1).from };
  else if (first.number > 1) change = { from: doc.line(first.number - 1).to, to: last.to };
  else change = { from: 0, to: doc.length };
  view.dispatch({
    changes: change,
    annotations: isolateHistory.of("full"),
    userEvent: "revert",
    effects: closePopover.of(null),
  });
}

// ------------------------------------------------------------------ 点标记弹出的浮层

const KIND_LABEL: Record<HunkKind, string> = {
  added: "新增的内容（HEAD 里没有）",
  modified: "HEAD 里原来的内容",
  deleted: "这里删掉了，HEAD 里原来是",
};

function popoverTooltip(state: EditorState, hunk: ChangeHunk): Tooltip {
  const doc = state.doc;
  // 弹在这段代码下面：新增 / 修改挂在最后一行；删除是删除位置上面那一行（删的是开头几行时只好挂在第一行上）
  const anchorLine =
    hunk.kind !== "deleted" ? doc.lineAt(hunk.to) : hunk.atEnd ? doc.line(doc.lines) : doc.lineAt(Math.max(0, hunk.from - 1));
  return {
    // 挂在行首：浮层从代码的左边开始，正好在这段下面
    pos: anchorLine.from,
    above: false,
    arrow: false,
    create(view) {
      const dom = document.createElement("div");
      dom.className = "cm-change-popover";
      const head = document.createElement("div");
      head.className = "cm-change-popover-head";
      head.textContent = hunk.kind === "added" ? `${KIND_LABEL.added}：${doc.lineAt(hunk.to).number - doc.lineAt(hunk.from).number + 1} 行` : KIND_LABEL[hunk.kind];
      dom.append(head);
      if (hunk.kind !== "added") {
        const pre = document.createElement("pre");
        pre.className = "cm-change-popover-base";
        // 原来全是空行时框里什么都看不见，像是出错了：写明是空行
        const blank = hunk.base.every((line) => line.trim() === "");
        pre.textContent = blank ? `（${hunk.base.length} 个空行）` : hunk.base.join("\n");
        pre.classList.toggle("blank", blank);
        pre.style.fontFamily = getComputedStyle(view.scrollDOM).fontFamily;
        dom.append(pre);
      }
      const actions = document.createElement("div");
      actions.className = "cm-change-popover-actions";
      const revert = document.createElement("button");
      revert.className = "cm-change-popover-btn primary";
      revert.textContent = "撤回这处";
      revert.title = "把这一段恢复成 HEAD 里的样子（Ctrl+Z 能撤销回来）";
      revert.addEventListener("mousedown", (e) => e.preventDefault());
      revert.addEventListener("click", () => {
        revertHunk(view, hunk);
        view.focus();
      });
      const close = document.createElement("button");
      close.className = "cm-change-popover-btn";
      close.textContent = "关闭";
      close.title = "关闭 (Esc)";
      close.addEventListener("mousedown", (e) => e.preventDefault());
      close.addEventListener("click", () => view.dispatch({ effects: closePopover.of(null) }));
      actions.append(revert, close);
      dom.append(actions);

      // 点浮层外面关掉（捕获阶段，比别的点击处理先跑；点另一个标记会先关再开那个）
      const onDown = (e: MouseEvent) => {
        if (!dom.contains(e.target as Node) && view.state.field(popoverField, false)) view.dispatch({ effects: closePopover.of(null) });
      };
      return {
        dom,
        mount: () => document.addEventListener("mousedown", onDown, true),
        destroy: () => document.removeEventListener("mousedown", onDown, true),
      };
    },
  };
}

const popoverField = StateField.define<ChangeHunk | null>({
  create: () => null,
  update(open, tr) {
    for (const e of tr.effects) {
      if (e.is(openPopover)) return e.value;
      if (e.is(closePopover)) return null;
      if (e.is(setGitBase)) return null;
    }
    // 改了代码，这段改动可能已经不是这个样子了
    return tr.docChanged ? null : open;
  },
  provide: (field) => showTooltip.compute([field], (state) => {
    const hunk = state.field(field);
    return hunk ? popoverTooltip(state, hunk) : null;
  }),
});

const popoverKeys = Prec.highest(
  keymap.of([
    {
      key: "Escape",
      run(view) {
        if (!view.state.field(popoverField, false)) return false;
        view.dispatch({ effects: closePopover.of(null) });
        return true;
      },
    },
  ]),
);

// ------------------------------------------------------------------ 什么时候重新比

const differ = ViewPlugin.fromClass(
  class {
    private timer = 0;
    constructor(readonly view: EditorView) {
      // 换上另一个标签的状态时插件会重建：马上比一次
      this.schedule(0);
    }
    update(update: ViewUpdate) {
      const baseChanged = update.transactions.some((tr) => tr.effects.some((e) => e.is(setGitBase)));
      if (baseChanged || update.transactions.some((tr) => tr.isUserEvent("revert"))) this.schedule(0);
      else if (update.docChanged) this.schedule(DIFF_DELAY);
    }
    schedule(delay: number) {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        const state = this.view.state;
        if (!state.field(baseField, false)) return;
        this.view.dispatch({ effects: setHunks.of(computeHunks(state)) });
      }, delay);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

// ------------------------------------------------------------------ 滚动条上的标记

const ruler = ViewPlugin.fromClass(
  class {
    readonly dom: HTMLElement;
    constructor(readonly view: EditorView) {
      this.dom = document.createElement("div");
      this.dom.className = "cm-change-ruler";
      this.dom.setAttribute("aria-hidden", "true");
      view.dom.append(this.dom);
      this.draw();
    }
    update(update: ViewUpdate) {
      if (update.geometryChanged || update.heightChanged || update.state.field(hunkField) !== update.startState.field(hunkField)) this.draw();
    }
    draw() {
      const view = this.view;
      view.requestMeasure({
        key: this,
        // 滚动条的轨道对应整个可滚动的高度；文档顶到可滚动区域顶的距离（内边距）也算进去
        read: () => ({
          total: view.scrollDOM.scrollHeight,
          top: view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop,
        }),
        write: ({ total, top }) => {
          const hunks = view.state.field(hunkField);
          if (!hunks.length || total <= 0) return this.dom.replaceChildren();
          this.dom.replaceChildren(
            ...hunks.map((h) => {
              const mark = document.createElement("div");
              mark.className = `cm-change-ruler-mark cm-change-ruler-${h.kind}`;
              const a = view.lineBlockAt(h.from);
              const b = view.lineBlockAt(h.to);
              const y0 = h.kind === "deleted" && !h.atEnd ? a.top : h.kind === "deleted" ? b.bottom : a.top;
              const y1 = h.kind === "deleted" ? y0 : b.bottom;
              mark.style.top = `${((top + y0) / total) * 100}%`;
              mark.style.height = h.kind === "deleted" ? "" : `max(2px, ${((y1 - y0) / total) * 100}%)`;
              return mark;
            }),
          );
        },
      });
    }
    destroy() {
      this.dom.remove();
    }
  },
);

export const changeMarkers: Extension = [baseField, hunkField, markerField, popoverField, popoverKeys, changeGutter, differ, ruler];

/** 现在的改动（测试和外面要用时） */
export function currentHunks(state: EditorState): ChangeHunk[] {
  return state.field(hunkField, false) ?? [];
}

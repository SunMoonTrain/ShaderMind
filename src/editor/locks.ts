import { EditorState, Facet, StateField, type Extension } from "@codemirror/state";

/**
 * 锁定区：只有给定的几段能改（课程模式的 TODO 区），其余都锁住。
 * 一次编辑只要碰到锁定区就整笔拒绝，并调用 onReject 给个提示；滑条、Alt 拖动、色块这些自己改源码的地方
 * 用 isLocked 先问一下，锁住的数字不弹调节器。没有加这个扩展的编辑器（自由模式）什么都不锁。
 */

/** 能编辑的一段：文档里的字符位置，两端都算在里面 */
export interface Span {
  from: number;
  to: number;
}

interface LockConfig {
  /** 从全文算出能编辑的几段；文档每变一次重算（课程的代码只有几十行） */
  spansOf: (text: string) => Span[];
  onReject: () => void;
}

const lockConfig = Facet.define<LockConfig, LockConfig | null>({ combine: (values) => values[0] ?? null });

const spansField = StateField.define<Span[]>({
  create: (state) => state.facet(lockConfig)?.spansOf(state.doc.toString()) ?? [],
  update: (spans, tr) => (tr.docChanged ? (tr.state.facet(lockConfig)?.spansOf(tr.state.doc.toString()) ?? []) : spans),
});

const within = (spans: readonly Span[], from: number, to: number) => spans.some((s) => from >= s.from && to <= s.to);

/** [from, to] 不全在能编辑的段里就算锁定；没有锁定区的编辑器永远返回 false */
export function isLocked(state: EditorState, from: number, to = from): boolean {
  if (!state.facet(lockConfig)) return false;
  return !within(state.field(spansField), from, to);
}

/** 自己拦下来的操作（点了锁定区里的色块）也给同样的提示 */
export function notifyLocked(state: EditorState): void {
  state.facet(lockConfig)?.onReject();
}

export function lockedEditing(spansOf: (text: string) => Span[], onReject: () => void): Extension {
  return [
    lockConfig.of({ spansOf, onReject }),
    spansField,
    EditorState.transactionFilter.of((tr) => {
      if (!tr.docChanged) return tr;
      const spans = tr.startState.field(spansField);
      let ok = true;
      tr.changes.iterChangedRanges((fromA, toA) => {
        if (!within(spans, fromA, toA)) ok = false;
      });
      if (ok) return tr;
      // 过滤器里不做副作用：提示放到这次更新之后
      queueMicrotask(onReject);
      return [];
    }),
  ];
}

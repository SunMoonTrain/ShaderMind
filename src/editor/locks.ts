import { EditorState, Facet, StateField, type Extension, type Text } from "@codemirror/state";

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

/**
 * 整行删除会连着区外的一个换行一起删：Ctrl+Shift+K 删区里第一行带上它前面的换行，
 * 不选中按 Ctrl+X 剪区里最后一行带上它后面的换行。删 [from, to) 和整体错开一位删，
 * 只要两头那个字符一样（都是换行），删完的文档就一样；错开以后落在区里就放行。
 */
function shiftedDeletionWithin(doc: Text, spans: readonly Span[], from: number, to: number): boolean {
  if (to <= from) return false;
  const at = (pos: number) => doc.sliceString(pos, pos + 1);
  if (to < doc.length && at(from) === at(to) && within(spans, from + 1, to + 1)) return true;
  return from > 0 && at(from - 1) === at(to - 1) && within(spans, from - 1, to - 1);
}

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
      const doc = tr.startState.doc;
      let ok = true;
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (within(spans, fromA, toA)) return;
        if (inserted.length === 0 && shiftedDeletionWithin(doc, spans, fromA, toA)) return;
        ok = false;
      });
      // 改完能编辑的段数要不变：在区里打出或粘进一行标记，整份代码就解析不了、全部锁死
      if (ok && spansOf(tr.newDoc.toString()).length !== spans.length) ok = false;
      if (ok) return tr;
      // 过滤器里不做副作用：提示放到这次更新之后
      queueMicrotask(onReject);
      return [];
    }),
  ];
}

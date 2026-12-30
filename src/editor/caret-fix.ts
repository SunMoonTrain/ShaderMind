import { EditorView } from "@codemirror/view";

/**
 * 光标前面紧挨着的那段文字的末尾；前面是颜色块之类的小部件、或者已经到行首时是 null。
 */
function textEndBefore(node: Node, offset: number): Text | null {
  let at: Node | null = node.childNodes[offset - 1] ?? null;
  while (at) {
    if (at.nodeType === Node.TEXT_NODE) return at as Text;
    if (at instanceof HTMLElement && at.contentEditable === "false") return null;
    at = at.lastChild;
  }
  return null;
}

/**
 * 绕开 CodeMirror（到 6.44.5 都有）和 Chromium 之间的一个问题：下一个字会打到这个词中间。
 *
 * 词变色时（打完 float 的最后一个 t，变成类型的颜色），CodeMirror 把原来的文字节点挪进新的 span。
 * 浏览器把光标从文字节点里挤到了外面那一行上，CodeMirror 以为光标还在原处，不去重设；
 * 位置看着对，但 Chromium 接着打字时用的是它自己记的旧位置。词的前半截还带着报错波浪线、
 * 分成两段时，空格就落在两段之间（fl oat）。
 *
 * 所以每次更新完看一眼：光标被挤到了元素上，就放回它前面那段文字的末尾。输入法正在组字时不碰。
 */
export const keepCaretInText = EditorView.updateListener.of(({ view, state }) => {
  if (view.compositionStarted || !state.selection.main.empty || !view.hasFocus) return;
  const selection = view.contentDOM.ownerDocument.getSelection();
  const node = selection?.focusNode;
  if (!selection?.isCollapsed || !node || node.nodeType !== Node.ELEMENT_NODE || !view.contentDOM.contains(node)) return;
  const text = textEndBefore(node, selection.focusOffset);
  // 只在同一个位置上挪：和编辑器认为的光标对不上就不管
  if (text && view.posAtDOM(text, text.length) === state.selection.main.head) selection.collapse(text, text.length);
});

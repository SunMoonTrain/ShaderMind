import { EditorState, Transaction } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { editableSpans } from "../course/regions";
import { isLocked, lockedEditing } from "./locks";

const DOC = ["vec2 uv = vUV;", "// TODO 开始", "vec3 col = vec3(0.5);", "// TODO 结束", "fragColor = vec4(col, 1.0);"].join("\n");
const TODO_LINE = DOC.indexOf("vec3 col");
const TODO_END = TODO_LINE + "vec3 col = vec3(0.5);".length;

function setup() {
  let rejected = 0;
  const state = EditorState.create({ doc: DOC, extensions: lockedEditing(editableSpans, () => rejected++) });
  return { state, rejected: () => rejected };
}

/** 编辑之后的文档；被拒绝时文档不变 */
const edit = (state: EditorState, changes: { from: number; to?: number; insert?: string }[]) =>
  state.update({ changes, annotations: Transaction.userEvent.of("input.type") }).state.doc.toString();

describe("TODO 区以外锁定", () => {
  it("TODO 区里随便改、随便换行", () => {
    const { state } = setup();
    expect(edit(state, [{ from: TODO_LINE, to: TODO_END, insert: "vec3 col = vec3(vUV, 0.0);\ncol *= 2.0;" }])).toContain("col *= 2.0;\n// TODO 结束");
    expect(edit(state, [{ from: TODO_END, insert: "\n" }])).toContain("vec3(0.5);\n\n// TODO 结束");
  });

  it("碰到锁定区的整笔拒绝：改锁定的行、删到标记行、多光标里有一个落在锁定区", async () => {
    const { state, rejected } = setup();
    expect(edit(state, [{ from: 0, to: 4, insert: "vec3" }])).toBe(DOC);
    // 区里最后一行行尾的换行一删，标记行就并上来了
    expect(edit(state, [{ from: TODO_END, to: TODO_END + 1 }])).toBe(DOC);
    // 区里第一行行首往前删，会并到开始标记上
    expect(edit(state, [{ from: TODO_LINE - 1, to: TODO_LINE }])).toBe(DOC);
    expect(edit(state, [{ from: TODO_LINE, insert: "x" }, { from: 0, insert: "y" }])).toBe(DOC);
    await Promise.resolve();
    expect(rejected()).toBe(4);
  });

  it("isLocked：区里的位置可以改，区外的、跨出区的都锁着；没加锁定的编辑器什么都不锁", () => {
    const { state } = setup();
    expect(isLocked(state, TODO_LINE + 2)).toBe(false);
    expect(isLocked(state, TODO_LINE, TODO_END)).toBe(false);
    expect(isLocked(state, 2)).toBe(true);
    expect(isLocked(state, TODO_LINE, TODO_END + 1)).toBe(true);
    expect(isLocked(EditorState.create({ doc: DOC }), 2)).toBe(false);
  });

  it("在区里打出或粘进标记行整笔拒绝：不然整份代码解析不了，全部锁死", async () => {
    const { state, rejected } = setup();
    expect(edit(state, [{ from: TODO_END, insert: "\n// TODO 结束" }])).toBe(DOC);
    expect(edit(state, [{ from: TODO_LINE, insert: "  // TODO 开始\n" }])).toBe(DOC);
    // 一对标记会把一个区拆成两个，也不行
    expect(edit(state, [{ from: TODO_END, insert: "\n// TODO 结束\nx\n// TODO 开始" }])).toBe(DOC);
    await Promise.resolve();
    expect(rejected()).toBe(3);
  });

  it("区里有几行时，Ctrl+Shift+K 删第一行、不选中按 Ctrl+X 剪最后一行都放行；区里只剩一行时照旧拒绝", () => {
    const lines = ["vec2 uv = vUV;", "// TODO 开始", "float a = 1.0;", "float b = 2.0;", "// TODO 结束", "x"];
    const doc = lines.join("\n");
    const state = EditorState.create({ doc, extensions: lockedEditing(editableSpans, () => {}) });
    const first = doc.indexOf("float a");
    const last = doc.indexOf("float b");
    const without = (prefix: string) => lines.filter((l) => !l.startsWith(prefix)).join("\n");
    // 删行：这一行连同前面的换行
    expect(edit(state, [{ from: first - 1, to: first + "float a = 1.0;".length }])).toBe(without("float a"));
    // 剪切整行：这一行连同后面的换行
    expect(edit(state, [{ from: last, to: last + "float b = 2.0;".length + 1 }])).toBe(without("float b"));
    expect(edit(setup().state, [{ from: TODO_LINE - 1, to: TODO_END }])).toBe(DOC);
  });
});

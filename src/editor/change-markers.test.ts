import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { changeMarkers, computeHunks, setGitBase } from "./change-markers";

function hunks(base: string | null, doc: string) {
  const state = EditorState.create({ doc, extensions: changeMarkers }).update({ effects: setGitBase.of(base) }).state;
  return computeHunks(state).map((h) => ({
    kind: h.kind,
    first: state.doc.lineAt(h.from).number,
    last: state.doc.lineAt(h.to).number,
    base: h.base,
    atEnd: h.atEnd,
  }));
}

describe("编辑器内容和 HEAD 比出来的改动", () => {
  it("没有基准时什么都没有", () => {
    expect(hunks(null, "a\nb")).toEqual([]);
  });

  it("新增、修改落在编辑器里的行号上", () => {
    expect(hunks("a\nb\nc", "a\nx\ny\nb\nc")).toEqual([{ kind: "added", first: 2, last: 3, base: [], atEnd: false }]);
    expect(hunks("a\nb\nc", "a\nB\nc")).toEqual([{ kind: "modified", first: 2, last: 2, base: ["b"], atEnd: false }]);
  });

  it("删除标在删除位置下面那一行；删的是最后几行时标在最后一行的下边", () => {
    expect(hunks("a\nb\nc", "a\nc")).toEqual([{ kind: "deleted", first: 2, last: 2, base: ["b"], atEnd: false }]);
    expect(hunks("a\nb\nc", "a")).toEqual([{ kind: "deleted", first: 1, last: 1, base: ["b", "c"], atEnd: true }]);
  });

  it("CRLF 的 HEAD 内容和编辑器里的 LF 比，没有改动", () => {
    expect(hunks("a\r\nb\r\n", "a\nb\n")).toEqual([]);
  });
});

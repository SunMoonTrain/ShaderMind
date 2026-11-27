import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";
import { applyEdits, describeFailure, rebaseChanges } from "./patch";

const SOURCE = `const float SPEED = 1.0;
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    float t = iTime * SPEED;
    vec3 col = vec3(1.0);
    col *= 0.5;
    col *= 0.5;
    fragColor = vec4(col, 1.0);
}
`;

const edit = (old: string, replacement: string) => ({ old, new: replacement, explain: "测试" });

describe("applyEdits", () => {
  it("每块都唯一匹配时全部应用，位置按原代码算", () => {
    const result = applyEdits(SOURCE, [
      edit("vec3 col = vec3(1.0);", "vec3 col = vec3(0.0, 1.0, 1.0);"),
      edit("const float SPEED = 1.0;", "const float SPEED = 0.5;"),
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.code).toBe(
      SOURCE.replace("vec3(1.0);", "vec3(0.0, 1.0, 1.0);").replace("SPEED = 1.0", "SPEED = 0.5"),
    );
    // changes 按位置排好序，可以直接交给编辑器
    expect(result.changes.map((c) => c.from)).toEqual([0, SOURCE.indexOf("vec3 col")]);
    expect(result.applied.map((a) => a.line)).toEqual([1, 4]);
  });

  it("old 不存在：整次修改都不应用，返回失败原因", () => {
    const result = applyEdits(SOURCE, [
      edit("const float SPEED = 1.0;", "const float SPEED = 0.5;"),
      edit("vec3 col = vec3(2.0);", "vec3 col = vec3(0.0);"),
    ]);
    expect(result).toEqual({ ok: false, failures: [{ index: 1, reason: "not_found" }] });
    if (result.ok) return;
    expect(describeFailure(result.failures[0])).toBe("第 2 块：old 在当前代码里找不到");
  });

  it("old 出现两次：整次修改都不应用，报出现次数", () => {
    const result = applyEdits(SOURCE, [
      edit("const float SPEED = 1.0;", "const float SPEED = 0.5;"),
      edit("    col *= 0.5;\n", "    col *= 0.8;\n"),
    ]);
    expect(result).toEqual({ ok: false, failures: [{ index: 1, reason: "multiple", count: 2 }] });
    if (result.ok) return;
    expect(describeFailure(result.failures[0])).toBe("第 2 块：old 在当前代码里出现了 2 次，不唯一");
  });

  it("不做模糊匹配：缩进或空格不同就算找不到", () => {
    const result = applyEdits(SOURCE, [edit("  float t = iTime * SPEED;", "x"), edit("float t = iTime *SPEED;", "y")]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // 第一块其实是原文的一部分（前面 4 个空格里的后 2 个），所以能唯一匹配；第二块少了空格，找不到
    expect(result.failures).toEqual([{ index: 1, reason: "not_found" }]);
  });

  it("重叠出现也算不唯一", () => {
    const result = applyEdits("aaa", [edit("aa", "b")]);
    expect(result).toEqual({ ok: false, failures: [{ index: 0, reason: "multiple", count: 2 }] });
  });

  it("两块范围重叠时整次不应用", () => {
    const result = applyEdits(SOURCE, [edit("vec3 col = vec3(1.0);\n    col", "x"), edit("(1.0);\n    col *=", "y")]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failures.map((f) => f.reason)).toEqual(["overlap"]);
  });

  it("old 为空时不应用", () => {
    expect(applyEdits(SOURCE, [edit("", "x")])).toEqual({ ok: false, failures: [{ index: 0, reason: "empty" }] });
  });

  it("所有失败块都会一起报出来", () => {
    const result = applyEdits(SOURCE, [edit("nope", "x"), edit("col *= 0.5;", "y"), edit("SPEED = 1.0", "z")]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failures.map((f) => [f.index, f.reason])).toEqual([
      [0, "not_found"],
      [1, "multiple"],
    ]);
  });

  it("new 为空就是删除", () => {
    const result = applyEdits(SOURCE, [edit("    col *= 0.5;\n    col *= 0.5;\n", "")]);
    expect(result.ok && result.code).toBe(SOURCE.replace("    col *= 0.5;\n    col *= 0.5;\n", ""));
  });
});

describe("diffLines", () => {
  it("只列出改动的行和上下文", () => {
    const after = SOURCE.replace("vec3 col = vec3(1.0);", "vec3 col = vec3(0.0, 1.0, 1.0);");
    const diff = diffLines(SOURCE, after, 1);
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0].map((l) => l.kind)).toEqual(["same", "del", "add", "same"]);
    expect(diff.hunks[0][1]).toMatchObject({ oldLine: 4, newLine: null });
    expect(diff.hunks[0][2]).toMatchObject({ oldLine: null, newLine: 4 });
  });

  it("插入行后，后面的行号跟着变", () => {
    const after = SOURCE.replace("    col *= 0.5;\n", "    col *= 0.5;\n    // 新加的一行\n");
    const diff = diffLines(SOURCE, after, 0);
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(0);
    expect(diff.hunks).toEqual([[{ kind: "add", text: "    // 新加的一行", oldLine: null, newLine: 6 }]]);
  });

  it("相同内容没有差异块", () => {
    expect(diffLines(SOURCE, SOURCE)).toEqual({ hunks: [], added: 0, removed: 0 });
  });
});

describe("rebaseChanges", () => {
  const base = "float a = 1.0;\nfloat b = 2.0;\nfloat c = 3.0;\n";
  const edits = [
    { old: "float a = 1.0;", new: "float a = 5.0;", explain: "改 a" },
    { old: "float c = 3.0;", new: "float c = 7.0;", explain: "改 c" },
  ];
  const patched = applyEdits(base, edits);
  if (!patched.ok) throw new Error("前提不成立");

  it("用户改的是别处：套到现在的代码上，说明跟着走，行号按现在的代码算", () => {
    const current = "// 用户加的注释\nfloat a = 1.0;\nfloat b = 9.0;\nfloat c = 3.0;\n";
    const result = rebaseChanges(base, patched.changes, patched.applied, current);
    expect(result?.code).toBe("// 用户加的注释\nfloat a = 5.0;\nfloat b = 9.0;\nfloat c = 7.0;\n");
    expect(result?.applied.map((a) => [a.line, a.explain])).toEqual([[2, "改 a"], [4, "改 c"]]);
  });

  it("用户改到了模型要改的那一处：不猜，返回 null", () => {
    const current = "float a = 1.5;\nfloat b = 2.0;\nfloat c = 3.0;\n";
    expect(rebaseChanges(base, patched.changes, patched.applied, current)).toBeNull();
  });

  it("原文在现在的代码里不唯一：返回 null", () => {
    const current = base + "float a = 1.0;\n";
    expect(rebaseChanges(base, patched.changes, patched.applied, current)).toBeNull();
  });

  it("没有修改：返回 null", () => {
    expect(rebaseChanges(base, [], [], base)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { editableSpans, fillRegions, inRegion, outsideRegions, parseRegions, regionContents } from "./regions";

const TEMPLATE = [
  "void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
  "    vec2 uv = fragCoord / iResolution.xy;",
  "    // TODO 开始",
  "    vec3 col = vec3(0.5);",
  "    // TODO 结束",
  "    fragColor = vec4(col, 1.0);",
  "    // TODO 开始",
  "    fragColor.r *= 1.0;",
  "    // TODO 结束",
  "}",
].join("\n");

describe("TODO 区", () => {
  it("按整行的标记找出各个区，标记前后的空白不算", () => {
    const parsed = parseRegions(TEMPLATE.replace("// TODO 开始", "\t// TODO 开始  "));
    expect(parsed).toEqual({ ok: true, regions: [{ startLine: 2, endLine: 4 }, { startLine: 6, endLine: 8 }] });
  });

  it("标记不成对、区是空的，都报出是哪一行", () => {
    expect(parseRegions("// TODO 开始\nx;\n")).toMatchObject({ ok: false, error: expect.stringContaining("第 1 行") });
    expect(parseRegions("x;\n// TODO 结束")).toMatchObject({ ok: false, error: expect.stringContaining("第 2 行") });
    expect(parseRegions("// TODO 开始\n// TODO 结束")).toMatchObject({ ok: false, error: expect.stringContaining("空的") });
    expect(parseRegions("// TODO 开始\na;\n// TODO 开始\nb;\n// TODO 结束")).toMatchObject({ ok: false });
  });

  it("能编辑的段从区里第一行的行首到最后一行的行尾，碰不到标记行和它们的换行", () => {
    const [first] = editableSpans(TEMPLATE);
    expect(TEMPLATE.slice(first.from, first.to)).toBe("    vec3 col = vec3(0.5);");
    expect(TEMPLATE[first.from - 1]).toBe("\n");
    expect(TEMPLATE[first.to]).toBe("\n");
    expect(inRegion(TEMPLATE, first.from)).toBe(true);
    expect(inRegion(TEMPLATE, first.from - 1)).toBe(false);
    expect(editableSpans("// TODO 开始\nx;")).toEqual([]);
  });

  it("「保留」：把旧存档里各区的内容按顺序填进新题目，个数不一样时不填", () => {
    const old = TEMPLATE.replace("vec3 col = vec3(0.5);", "vec3 col = vec3(uv, 0.0);\n    col *= 2.0;");
    const contents = regionContents(old)!;
    expect(contents).toEqual(["    vec3 col = vec3(uv, 0.0);\n    col *= 2.0;", "    fragColor.r *= 1.0;"]);

    const updated = TEMPLATE.replace("vec2 uv = fragCoord / iResolution.xy;", "vec2 uv = vUV;");
    const merged = fillRegions(updated, contents)!;
    expect(merged).toContain("vec2 uv = vUV;");
    expect(merged).toContain("col *= 2.0;");
    expect(regionContents(merged)).toEqual(contents);

    expect(fillRegions(updated, contents.slice(0, 1))).toBeNull();
  });

  it("区外的部分：只改了区里的内容时一样，改了锁定区就不一样", () => {
    const answer = TEMPLATE.replace("vec3(0.5)", "vec3(uv, 0.0)");
    expect(outsideRegions(answer)).toBe(outsideRegions(TEMPLATE));
    expect(outsideRegions(answer.replace("1.0);", "0.5);"))).not.toBe(outsideRegions(TEMPLATE));
  });
});

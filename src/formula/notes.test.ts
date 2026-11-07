import { describe, expect, it } from "vitest";
import { SourceNotes } from "./notes";

/** 这段代码里 statement 这条语句的说明 */
function notesOf(text: string, statement: string): string[] {
  const from = text.indexOf(statement);
  if (from < 0) throw new Error(`没有 ${statement}`);
  return new SourceNotes(text).at(from, from + statement.length);
}

describe("源码注释", () => {
  it("行尾的注释说的是这一条语句", () => {
    const text = "float a = 1.0; // 第一个\nfloat b = 2.0;\n";
    expect(notesOf(text, "float a = 1.0;")).toEqual(["第一个"]);
    expect(notesOf(text, "float b = 2.0;")).toEqual([]);
  });

  it("整行的注释说的是下面这一段，到空行为止", () => {
    const text = "// 相机\nfloat a = 1.0;\nfloat b = 2.0;\n\nfloat c = 3.0;\n";
    expect(notesOf(text, "float a = 1.0;")).toEqual(["相机"]);
    expect(notesOf(text, "float b = 2.0;")).toEqual(["相机"]);
    expect(notesOf(text, "float c = 3.0;")).toEqual([]);
  });

  it("这一段的和它自己的都要：先大后小", () => {
    const text = "// 一段\nfloat a = 1.0; // 只说 a\nfloat b = 2.0;\n";
    expect(notesOf(text, "float a = 1.0;")).toEqual(["一段", "只说 a"]);
    expect(notesOf(text, "float b = 2.0;")).toEqual(["一段"]);
  });

  it("往上找到最近的一组：中间隔了别的注释，就用近的", () => {
    const text = "// 第一段\nfloat a = 1.0;\n// 第二段\nfloat b = 2.0;\nfloat c = 3.0;\n";
    expect(notesOf(text, "float a = 1.0;")).toEqual(["第一段"]);
    expect(notesOf(text, "float b = 2.0;")).toEqual(["第二段"]);
    expect(notesOf(text, "float c = 3.0;")).toEqual(["第二段"]);
  });

  it("花括号是边界：块外的注释不算块里语句的，块后面的语句也不算", () => {
    const text = "// 打光\nif (t > 0.0) {\n  float a = 1.0;\n}\nfloat b = 2.0;\n";
    expect(notesOf(text, "float a = 1.0;")).toEqual([]);
    expect(notesOf(text, "float b = 2.0;")).toEqual([]);
    expect(notesOf(text, "if (t > 0.0) {")).toEqual(["打光"]);
  });

  it("折成几行写的接回一句：中文不加空格，英文加", () => {
    expect(notesOf("// 先在表面处，\n// 求出反射。\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["先在表面处，求出反射。"]);
    expect(notesOf("// first part\n// second part\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["first part second part"]);
  });

  it("多行语句：行尾的注释看最后一行", () => {
    const text = "vec2 a = vec2(1.0,\n  2.0); // 说明\n";
    expect(notesOf(text, "vec2 a = vec2(1.0,\n  2.0);")).toEqual(["说明"]);
  });

  it("被注释掉的代码不算说明", () => {
    expect(notesOf("float a = 1.0; // tpl(iChannel0, p);\n", "float a = 1.0;")).toEqual([]);
    expect(notesOf("//vec3 r = normalize(x);\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual([]);
    expect(notesOf("// col += x\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual([]);
    expect(notesOf("// if (x) {\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual([]);
  });

  it("说明里带等号、带函数名的不算代码", () => {
    expect(notesOf("// SDF 梯度 = 向外的法线方向\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["SDF 梯度 = 向外的法线方向"]);
    expect(notesOf("float a = 1.0; // 也可以用 exp(-t) 之类的雾\n", "float a = 1.0;")).toEqual(["也可以用 exp(-t) 之类的雾"]);
  });

  it("一组注释里混着被注释掉的代码：只留说明", () => {
    expect(notesOf("// 单位方向光线。\n//vec3 r = normalize(x);\n// 镜头畸变。\nvec3 r = x;\n", "vec3 r = x;")).toEqual(["单位方向光线。镜头畸变。"]);
  });

  it("连着写的两段：代码去掉，说明留下", () => {
    expect(notesOf("float a = 1.0; //(x + y)*.5; // 也可以相加。\n", "float a = 1.0;")).toEqual(["也可以相加。"]);
  });

  it("网址里的 // 不拆开", () => {
    expect(notesOf("// 见 https://example.com/a.html\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["见 https://example.com/a.html"]);
  });

  it("/* */ 也算注释；里面被注释掉的代码不影响下面", () => {
    expect(notesOf("/* 说明 */\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["说明"]);
    expect(notesOf("float a = 1.0; /* 说明 */\n", "float a = 1.0;")).toEqual(["说明"]);
    expect(notesOf("/*\nfloat old = 1.0;\n说明\n\n还有\n*/\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["说明还有"]);
  });

  it("分隔线和只有符号的注释不算", () => {
    expect(notesOf("// ------\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual([]);
    expect(notesOf("// ---- 相机 ----\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["相机"]);
    expect(notesOf("//\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual([]);
  });

  it("空的 // 也算注释行，不打断一组", () => {
    expect(notesOf("// 第一句\n//\n// 第二句\nfloat a = 1.0;\n", "float a = 1.0;")).toEqual(["第一句第二句"]);
  });

  it("Windows 换行也一样", () => {
    expect(notesOf("// 相机\r\nfloat a = 1.0;\r\n\r\nfloat b = 2.0; // 说明\r\n", "float a = 1.0;")).toEqual(["相机"]);
    expect(notesOf("// 相机\r\nfloat a = 1.0;\r\n\r\nfloat b = 2.0; // 说明\r\n", "float b = 2.0;")).toEqual(["说明"]);
  });

  it("没有注释、文件开头、范围为空都不出错", () => {
    expect(notesOf("float a = 1.0;", "float a = 1.0;")).toEqual([]);
    expect(new SourceNotes("// 说明\nfloat a;").at(8, 8)).toEqual(["说明"]);
    expect(new SourceNotes("").at(0, 0)).toEqual([]);
  });
});

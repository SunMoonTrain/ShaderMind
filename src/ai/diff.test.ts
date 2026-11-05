import { describe, expect, it } from "vitest";
import { describeChange, sameCode } from "./diff";

const CODE = `// Ring settings
const float PERIOD = 1.0;   // seconds per ring
const float WIDTH  = 0.04;

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    /* normalized coordinates, 2 units tall */
    vec2 uv = (fragCoord * 2.0 - iResolution.xy) / iResolution.y;
    float ring = smoothstep(WIDTH, 0.0, abs(length(uv) - 0.5));
    fragColor = vec4(vec3(ring), 1.0);
}
`;

const COMMENTS_ONLY = "只动了注释和空白，代码和数值都没变，画面不会变，没有做自检";

describe("sameCode：除注释和排版外程序有没有变", () => {
  it("注释、缩进、换行、运算符两边的空格都不算", () => {
    const after = CODE.replace("// Ring settings", "// 圆环参数")
      .replace("// seconds per ring", "// 每轮多少秒")
      .replace("/* normalized coordinates, 2 units tall */", "// 归一化坐标")
      .replace("WIDTH  =", "WIDTH=")
      .replace(/ {4}/g, "\t")
      .replace("void mainImage(out vec4 fragColor, in vec2 fragCoord) {", "void mainImage(out vec4 fragColor, in vec2 fragCoord)\n{");
    expect(sameCode(CODE, after)).toBe(true);
    expect(sameCode("if(a<=b){c+=1.0;}", "if (a <= b) {\n    c += 1.0;\n}\n")).toBe(true);
  });

  it("换行符不同不算", () => {
    expect(sameCode("#define A 1\nfloat b = A;\n", "#define A 1\r\nfloat b = A;\r\n")).toBe(true);
  });

  it("预处理行里连续的空白不算", () => {
    expect(sameCode("#define   A    1", "  #define A 1")).toBe(true);
  });

  it("只差空白、意思却不一样的算变了", () => {
    expect(sameCode("x = - -y;", "x = --y;")).toBe(false);
    expect(sameCode("x = a + +b;", "x = a ++b;")).toBe(false);
    expect(sameCode("float a;", "floata;")).toBe(false);
    expect(sameCode("#define F(x) x", "#define F (x) x")).toBe(false);
    expect(sameCode("#define A 1\nfloat b = A;", "#define A 1 float b = A;")).toBe(false);
  });

  it("把注释里的代码放出来、把代码注释掉，都算变了", () => {
    expect(sameCode("// col *= 2.0;\n", "col *= 2.0;\n")).toBe(false);
    expect(sameCode("col *= 2.0;\n", "// col *= 2.0;\n")).toBe(false);
  });

  it("数值、名字改了算变了，1. 和 1.0 写法不同也算（保守一点，多查一次）", () => {
    expect(sameCode("float a = 0.35;", "float a = 0.4;")).toBe(false);
    expect(sameCode("float a = 1.0;", "float b = 1.0;")).toBe(false);
    expect(sameCode("float a = 1.;", "float a = 1.0;")).toBe(false);
  });
});

describe("describeChange：看差异之前要先知道的一句话", () => {
  it("只动了注释和空白：修改块和整段重写都说明，不算警告", () => {
    const after = CODE.replace("// Ring settings", "// 圆环参数").replace(/ {4}/g, "\t");
    expect(describeChange(CODE, after, true)).toEqual({ text: COMMENTS_ONLY, warn: false });
    expect(describeChange(CODE, after, false)).toEqual({ text: COMMENTS_ONLY, warn: false });
  });

  it("修改块改了代码：看差异就够了，不用多说", () => {
    expect(describeChange(CODE, CODE.replace("0.04", "0.05"), false)).toBeUndefined();
  });

  it("整段重写改了名字、数值没变：不算警告，但说明代码也改了", () => {
    const outcome = describeChange(CODE, CODE.replace(/\bring\b/g, "band"), true);
    expect(outcome?.warn).toBe(false);
    expect(outcome?.text).toContain("除注释和空白外代码也改了，数值都没变");
  });

  it("整段重写时名字里的数字不算数值，1. 和 1.0 算同一个", () => {
    expect(describeChange("vec3 a = vec3(1.);", "vec4 a = vec4(1.0);", true)?.warn).toBe(false);
  });

  it("整段重写时注释里的数字不算数值", () => {
    expect(describeChange("// 0.35\nfloat a = 1.0;", "// 0.4\nfloat a = 1.0;", true)?.text).toBe(COMMENTS_ONLY);
    expect(describeChange("// 0.35\nfloat a = 1.0;", "// 0.35\nfloat b = 1.0;", true)?.warn).toBe(false);
  });

  it("整段重写时手调过的数值被改了：警告，列出少了和多了哪些", () => {
    const outcome = describeChange(CODE, CODE.replace("0.04", "0.05"), true);
    expect(outcome?.warn).toBe(true);
    expect(outcome?.text).toBe("整段重写：数值有变化，请确认是这次要求改的（少了 0.04；多了 0.05）");
  });

  it("重复的数值按个数算，少了一处也能看出来", () => {
    expect(describeChange("float a = 0.5; float b = 0.5;", "float a = 0.5; float b;", true)?.text).toContain("少了 0.5；多了 无");
  });

  it("代码被省略掉了：数值少了一大片，超过 8 个时只列前几个", () => {
    const many = Array.from({ length: 12 }, (_, i) => `float a${i} = ${i}.5;`).join("\n");
    const outcome = describeChange(many, "// 其余不变", true);
    expect(outcome?.warn).toBe(true);
    expect(outcome?.text).toContain("少了 0.5、1.5、2.5、3.5、4.5、5.5、6.5、7.5 等 12 个；多了 无");
  });

  it("科学计数法和十六进制按值比较", () => {
    expect(describeChange("float a = 1e3; int b = 0x10;", "float a = 1000.0; int b = 16;", true)?.warn).toBe(false);
  });
});

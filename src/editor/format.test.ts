import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { indentUnit } from "@codemirror/language";
import { editableSpans } from "../course/regions";
import { formatDocument, formatGlsl, whitespaceChanges } from "./format";
import { lockedEditing } from "./locks";

const SHADERS = import.meta.glob(["/course/**/*.glsl", "/src/**/*.glsl"], { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

const fmt = (src: string) => formatGlsl(src);

describe("大括号另起一行", () => {
  it("函数体、if / else、for、do-while", () => {
    const src = "void main(){\nif(a){b();}else{c();}\nfor(int i=0;i<3;i++){d();}\ndo{x--;}while(x>0);\n}\n";
    expect(fmt(src)).toBe(
      [
        "void main()",
        "{",
        "    if (a)",
        "    {",
        "        b();",
        "    }",
        "    else",
        "    {",
        "        c();",
        "    }",
        "    for (int i = 0; i < 3; i++)",
        "    {",
        "        d();",
        "    }",
        "    do",
        "    {",
        "        x--;",
        "    }",
        "    while (x > 0);",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("struct 的 `};` 和 interface block 的 `} name;` 留在同一行", () => {
    expect(fmt("struct Ray { vec3 o; };\nuniform B { vec4 a; } blk;")).toBe(
      "struct Ray\n{\n    vec3 o;\n};\nuniform B\n{\n    vec4 a;\n} blk;",
    );
  });

  it("`{` / `}` 后面同一行的注释留在原处", () => {
    expect(fmt("void f() { // 入口\n    x();\n} // 完")).toBe("void f()\n{ // 入口\n    x();\n} // 完");
  });

  it("初始化列表的大括号不换行", () => {
    expect(fmt("float a[2] = {1.0,2.0};")).toBe("float a[2] = { 1.0, 2.0 };");
  });
});

describe("运算符和括号的空格", () => {
  it("二元运算符两边加空格，一元的不加", () => {
    expect(fmt("x=a*-b+c/d-e;")).toBe("x = a * -b + c / d - e;");
    expect(fmt("b=!a&&c||d;")).toBe("b = !a && c || d;");
    expect(fmt("return -1.0;")).toBe("return -1.0;");
    expect(fmt("i = ++j - k--;")).toBe("i = ++j - k--;");
    expect(fmt("y=f(-x)*2.;")).toBe("y = f(-x) * 2.;");
  });

  it("两个一元减号不会挤成 --", () => {
    expect(fmt("x = - -y;")).toBe("x = - -y;");
  });

  it("三元运算符和比较", () => {
    expect(fmt("t=x>0.?1.0:-1.0;")).toBe("t = x > 0. ? 1.0 : -1.0;");
  });

  it("关键字和 ( 之间加空格，函数调用不加；括号内侧、逗号前不加", () => {
    expect(fmt("v = mix( a ,b , smoothstep (0.0,1.0,t) );")).toBe("v = mix(a, b, smoothstep(0.0, 1.0, t));");
    expect(fmt("while(x){}")).toBe("while (x)\n{\n}");
  });

  it("成员访问、下标、数组构造", () => {
    expect(fmt("c = texture(t, uv ).rgb + a [ i ].x;")).toBe("c = texture(t, uv).rgb + a[i].x;");
    expect(fmt("float b[] = float[](1.,2.);")).toBe("float b[] = float[](1., 2.);");
  });

  it("科学计数法、十六进制、后缀不拆开", () => {
    expect(fmt("x=1e-3+2.5E+2+0xFFu+3u;")).toBe("x = 1e-3 + 2.5E+2 + 0xFFu + 3u;");
  });

  it("layout 限定符", () => {
    expect(fmt("layout(location=0) out vec4 o;")).toBe("layout(location = 0) out vec4 o;");
  });
});

describe("缩进", () => {
  it("按层级重算，续行多缩一级，括号跨行再多一级", () => {
    const src = "void f(){\n  float v = mix(a,\nb, smoothstep(0.0,\n1.0, t));\nif (x)\nreturn;\n}";
    expect(fmt(src)).toBe(
      [
        "void f()",
        "{",
        "    float v = mix(a,",
        "        b, smoothstep(0.0,",
        "            1.0, t));",
        "    if (x)",
        "        return;",
        "}",
      ].join("\n"),
    );
  });

  it("switch：case 缩一级，case 下面的语句再缩一级", () => {
    expect(fmt("switch(k){\ncase 1:\nx=1;\nbreak;\ndefault:\nx=2;\n}")).toBe(
      "switch (k)\n{\n    case 1:\n        x = 1;\n        break;\n    default:\n        x = 2;\n}",
    );
  });

  it("用设置里的缩进宽度", () => {
    expect(formatGlsl("void f(){x();}", { indent: "  " })).toBe("void f()\n{\n  x();\n}");
  });

  it("多行块注释跟着首行平移", () => {
    expect(fmt("void f(){\n/* a\n   b */\nx();\n}")).toBe("void f()\n{\n    /* a\n       b */\n    x();\n}");
  });
});

describe("空行、预处理、注释", () => {
  it("最多保留 2 行空行，{ 后和 } 前不留空行，删行尾空白", () => {
    expect(fmt("void f()\n{\n\n  a();   \n\n\n\n\n  b();\n\n}\n")).toBe("void f()\n{\n    a();\n\n\n    b();\n}\n");
  });

  it("预处理指令放在行首，内容不动", () => {
    expect(fmt("void f(){\n  #ifdef  X\n  a();\n  #endif\n}")).toBe("void f()\n{\n#ifdef  X\n    a();\n#endif\n}");
    expect(fmt("#define F(a)  ((a)*2.0)\n")).toBe("#define F(a)  ((a)*2.0)\n");
  });

  it("行尾注释前的对齐空格保留，注释内容不动", () => {
    expect(fmt("x = 1;   // a+b=c\ny=2;")).toBe("x = 1;   // a+b=c\ny = 2;");
  });

  it("同一行的多条语句不拆开", () => {
    expect(fmt("a=1; b=2;")).toBe("a = 1; b = 2;");
  });

  it("末尾换行按原文保留", () => {
    expect(fmt("x=1;")).toBe("x = 1;");
    expect(fmt("x=1;\n\n\n")).toBe("x = 1;\n");
  });

  it("空文档和只有空白的文档原样返回", () => {
    expect(fmt("")).toBe("");
    expect(fmt("  \n")).toBe("  \n");
  });
});

/** 测试里没有 DOM：formatDocument 只用到 view.state 和 view.dispatch */
function fakeView(state: EditorState) {
  const view = {
    state,
    dispatch(spec: TransactionSpec) {
      view.state = view.state.update(spec).state;
    },
  };
  return view as typeof view & EditorView;
}

describe("课程模式（有锁定区）", () => {
  const COURSE = [
    "void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
    "  vec2 uv=fragCoord/iResolution.xy;",
    "    // TODO 开始",
    "  float d=length(uv-0.5);",
    "  if(d<0.3){d=0.0;}",
    "    // TODO 结束",
    "  fragColor=vec4(vec3(d),1.0);",
    "}",
  ].join("\n");

  it("只格式化 TODO 区，区外的锁定代码一个字符都不动；锁定过滤器不拒绝", () => {
    let rejected = 0;
    const state = EditorState.create({ doc: COURSE, extensions: [indentUnit.of("    "), lockedEditing(editableSpans, () => rejected++)] });
    const view = fakeView(state);
    expect(formatDocument(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(
      [
        "void mainImage(out vec4 fragColor, in vec2 fragCoord) {",
        "  vec2 uv=fragCoord/iResolution.xy;",
        "    // TODO 开始",
        "    float d = length(uv - 0.5);",
        "    if (d < 0.3)",
        "    {",
        "        d = 0.0;",
        "    }",
        "    // TODO 结束",
        "  fragColor=vec4(vec3(d),1.0);",
        "}",
      ].join("\n"),
    );
    expect(rejected).toBe(0);
    // 再按一次：区里已经整理好，区外的改不了，什么都不做
    expect(formatDocument(view)).toBe(false);
  });

  it("没有锁定区的编辑器照常格式化整篇", () => {
    const view = fakeView(EditorState.create({ doc: "void f(){x=1;}", extensions: indentUnit.of("    ") }));
    expect(formatDocument(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("void f()\n{\n    x = 1;\n}");
  });
});

describe("安全性", () => {
  it("仓库里的所有着色器：只改空白，确实改了（没走保险回退），格式化两次结果相同", () => {
    const entries = Object.entries(SHADERS);
    expect(entries.length).toBeGreaterThan(100);
    for (const [path, raw] of entries) {
      const src = raw.replace(/\r\n/g, "\n");
      const once = fmt(src);
      expect(once, path).not.toBe(src);
      expect(fmt(once), path).toBe(once);
      expect(whitespaceChanges(src, once), path).not.toBeNull();
    }
  });

  it("whitespaceChanges：只动空白的几处，非空白字符对不上时返回 null", () => {
    expect(whitespaceChanges("a  b\nc", "a b\n\nc")).toEqual([
      { from: 2, to: 3, insert: "" },
      { from: 5, to: 5, insert: "\n" },
    ]);
    // 缩进只在行首后面插空格，改动落在这一行里
    expect(whitespaceChanges("a;\n  b;", "a;\n    b;")).toEqual([{ from: 5, to: 5, insert: "  " }]);
    expect(whitespaceChanges("ab", "a b")).toEqual([{ from: 1, to: 1, insert: " " }]);
    expect(whitespaceChanges("ab", "ac")).toBeNull();
    expect(whitespaceChanges("ab", "abc")).toBeNull();
  });
});

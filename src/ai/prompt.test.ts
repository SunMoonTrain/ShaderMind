import { describe, expect, it } from "vitest";
import { FRAGMENT_HEADER, HEADER_LINES, SURFACE_HEADER, parseShaderLog } from "../glsl";
import type { MessageParam } from "./api";
import {
  SYSTEM_PROMPT,
  TOOLS,
  buildMessages,
  formatCompileErrors,
  precheckFeedback,
  selfCheckContent,
  systemFor,
  trimHistory,
  withHistoryBreakpoint,
} from "./prompt";

const SOURCE = Array.from({ length: 10 }, (_, i) => `// 第 ${i + 1} 行`).join("\n");

/** 模拟驱动日志：给出的是拼上头部之后的完整源码行号 */
const log = (...lines: string[]) => parseShaderLog(lines.join("\n"), HEADER_LINES, SOURCE.split("\n").length);

describe("formatCompileErrors", () => {
  it("mainSurface 的头部多两行，行号照样对得上", () => {
    const source = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) {\n  c = foo;\n}\n\n";
    const raw = `ERROR: 0:${HEADER_LINES + 2 + 2}: 'foo' : undeclared identifier`;
    expect(formatCompileErrors(parseShaderLog(raw), source)).toEqual(["ERROR: 0:2: 'foo' : undeclared identifier"]);
    // 课程模式不支持 mainSurface，用的是普通头部
    expect(formatCompileErrors(parseShaderLog(raw), source, HEADER_LINES)[0]).toContain("0:4:");
  });

  it("头部行数和 FRAGMENT_HEADER 实际行数一致（23 行）", () => {
    expect(HEADER_LINES).toBe(23);
    expect(FRAGMENT_HEADER.split("\n").length - 1).toBe(HEADER_LINES);
  });

  it("行号减去头部行数，换成编辑器里的行号", () => {
    const diagnostics = log(`ERROR: 0:${HEADER_LINES + 4}: 'foo' : undeclared identifier`);
    expect(formatCompileErrors(diagnostics, SOURCE)).toEqual(["ERROR: 0:4: 'foo' : undeclared identifier"]);
  });

  it("落在用户代码之后（补上的 main() 里）的错误单独说明，不夹到最后一行", () => {
    const diagnostics = log(`ERROR: 0:${HEADER_LINES + 13}: 'mainImage' : no matching overloaded function found`);
    // parseShaderLog 给编辑器用的行号会夹到最后一行
    expect(diagnostics[0].line).toBe(10);
    expect(formatCompileErrors(diagnostics, SOURCE)).toEqual([
      "ERROR: （位置在程序自动补上的 main() 入口里，多半是 mainImage 的写法不对）: 'mainImage' : no matching overloaded function found",
    ]);
  });

  it("只回传错误，不回传警告；没有行号的原样回传", () => {
    const diagnostics = log(
      `WARNING: 0:${HEADER_LINES + 2}: 'x' : unused`,
      "ERROR: Linking failed",
      `ERROR: 0:${HEADER_LINES + 1}: '' : syntax error`,
    );
    expect(formatCompileErrors(diagnostics, SOURCE)).toEqual(["ERROR: Linking failed", "ERROR: 0:1: '' : syntax error"]);
  });
});

describe("提示词缓存", () => {
  it("开着：系统提示词上打一个断点，内容和关着时一样", () => {
    expect(systemFor(true)).toEqual([{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }]);
  });

  it("关着：还是原来的字符串，请求里没有任何缓存标记", () => {
    expect(systemFor(false)).toBe(SYSTEM_PROMPT);
  });

  it("工具固定这三个、固定这个顺序，每次都是同一个数组", () => {
    expect(TOOLS.map((t) => t.name)).toEqual(["edit_shader", "write_shader", "check_frame"]);
  });

  it("系统提示词只有固定的规则：没有时间、当前代码，两次生成逐字节相同", () => {
    expect(JSON.stringify(systemFor(true))).toBe(JSON.stringify(systemFor(true)));
    expect(SYSTEM_PROMPT).not.toMatch(/\b20[12]\d-\d\d-\d\d\b/);
    expect(SYSTEM_PROMPT).not.toContain(SOURCE);
  });

  it("当前代码、报错、截图都在最后一条 user 消息里，历史只有要求和一句话说明", () => {
    const messages = buildMessages({
      request: "现在的要求",
      source: SOURCE,
      canvas: { width: 1, height: 1 },
      history: [{ request: "之前的要求", summary: "之前的说明" }],
      errors: ["ERROR: 0:4: 'foo' : undeclared identifier"],
      frame: { data: "BASE64", width: 512, height: 384, time: 1 },
    });
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(messages.slice(0, 2))).not.toMatch(/第 1 行|ERROR|BASE64/);
    expect(JSON.stringify(messages[2])).toMatch(/第 1 行/);
    expect(JSON.stringify(messages[2])).toMatch(/ERROR: 0:4/);
    expect(JSON.stringify(messages[2])).toMatch(/BASE64/);
  });
});

describe("withHistoryBreakpoint：倒数第二条 user 消息的最后一个内容块上打断点", () => {
  const text = (t: string) => ({ type: "text" as const, text: t });
  const user = (...blocks: object[]) => ({ role: "user", content: blocks }) as MessageParam;
  const assistant = (t: string): MessageParam => ({ role: "assistant", content: t });
  const marker = { type: "ephemeral" };
  const stripped = (messages: MessageParam[]) => JSON.stringify(messages, (key, value) => (key === "cache_control" ? undefined : value));

  it("只有一条 user 消息：没有之前的历史，不打", () => {
    const messages = [user(text("现在"))];
    expect(withHistoryBreakpoint(messages)).toBe(messages);
  });

  it("多轮：打在倒数第二条 user 消息上，最后一条不打，assistant 不算", () => {
    const messages = [user(text("一")), assistant("a"), user(text("二")), assistant("b"), user(text("三"))];
    const sent = withHistoryBreakpoint(messages);
    expect(sent[0]).toEqual(user(text("一")));
    expect(sent[2]).toEqual(user({ ...text("二"), cache_control: marker }));
    expect(sent[4]).toEqual(user(text("三")));
  });

  it("修复轮：打在上一轮 tool_result 块本身上，不打进它的内容里", () => {
    const result = { type: "tool_result", tool_use_id: "t1", content: [{ type: "image", source: {} }, text("报错")] };
    const messages = [user(text("要求")), assistant("a"), user(result), assistant("b"), user({ type: "tool_result", tool_use_id: "t2", content: "x" })];
    const sent = withHistoryBreakpoint(messages);
    expect(sent[2]).toEqual(user({ ...result, cache_control: marker }));
    expect(JSON.stringify(sent[4])).not.toContain("cache_control");
  });

  it("多个内容块：只打最后一块", () => {
    const messages = [user({ type: "image", source: {} }, text("二")), assistant("a"), user(text("三"))];
    expect(withHistoryBreakpoint(messages)[0]).toEqual(user({ type: "image", source: {} }, { ...text("二"), cache_control: marker }));
  });

  it("自检调用（upTo）：断点留在上一次普通调用的位置，新消息上不打", () => {
    const check = { type: "tool_result", tool_use_id: "t2", content: [{ type: "image", source: {} }, text("自检")] };
    const earlier = [user(text("上一轮")), assistant("a"), user(text("代码")), assistant("b"), user({ type: "tool_result", tool_use_id: "t1", content: "报错" })];
    const messages = [...earlier, assistant("c"), user(check)];
    const sent = withHistoryBreakpoint(messages, earlier.length);
    expect(sent).toHaveLength(messages.length);
    expect(sent[2]).toEqual(user({ ...text("代码"), cache_control: marker }));
    expect(JSON.stringify(sent).match(/cache_control/g)).toHaveLength(1);
    expect(sent[6]).toEqual(user(check));
  });

  it("自检调用之前对话还没有写过（上一次调用只有一条 user 消息）：不打，只读工具和系统提示词", () => {
    const messages = [user(text("代码")), assistant("a"), user({ type: "tool_result", tool_use_id: "t1", content: "自检" })];
    expect(withHistoryBreakpoint(messages, 1)).toBe(messages);
  });

  it("字符串内容换成一个文字块再打（模型没调用工具时的重给不会走到这里，但万一有）", () => {
    const messages: MessageParam[] = [{ role: "user", content: "二" }, assistant("a"), user(text("三"))];
    expect(withHistoryBreakpoint(messages)[0]).toEqual(user({ ...text("二"), cache_control: marker }));
  });

  it("不改传入的对话：反复调用断点不累积，去掉断点后和原来逐字节相同", () => {
    const messages = [user(text("一")), assistant("a"), user(text("二"))];
    const before = JSON.stringify(messages);
    const once = withHistoryBreakpoint(messages);
    expect(JSON.stringify(messages)).toBe(before);
    expect(stripped(once)).toBe(before);
    // 对话追加一轮：断点挪到后一条，前面的没有残留
    messages.push(assistant("b"), user(text("三")));
    const twice = withHistoryBreakpoint(messages);
    expect(JSON.stringify(twice).match(/cache_control/g)).toHaveLength(1);
    expect(twice[2]).toEqual(user({ ...text("二"), cache_control: marker }));
  });
});

describe("trimHistory：最多 N 轮，满了才一次去掉前面一半", () => {
  const turns = (...ids: number[]) => ids.map((id) => ({ request: `要求 ${id}`, summary: `说明 ${id}` }));

  it("没满：原样返回，开头不变", () => {
    const history = turns(1, 2, 3);
    expect(trimHistory(history, 6)).toBe(history);
    expect(trimHistory(turns(1, 2, 3, 4, 5, 6), 6)).toEqual(turns(1, 2, 3, 4, 5, 6));
  });

  it("超了：只留最近一半，之后几次请求开头不变，只在后面追加", () => {
    let history = turns(1, 2, 3, 4, 5, 6, 7);
    history = trimHistory(history, 6);
    expect(history).toEqual(turns(5, 6, 7));
    for (const id of [8, 9, 10]) {
      history.push(...turns(id));
      history = trimHistory(history, 6);
      expect(history[0]).toEqual(turns(5)[0]);
    }
    history.push(...turns(11));
    expect(trimHistory(history, 6)).toEqual(turns(9, 10, 11));
  });

  it("从不超过上限；0 轮不带历史；1 轮只留最近一轮", () => {
    expect(trimHistory(turns(1, 2), 0)).toEqual([]);
    expect(trimHistory(turns(1, 2), 1)).toEqual(turns(2));
    expect(trimHistory(turns(1, 2, 3, 4, 5, 6, 7, 8), 7).length).toBeLessThanOrEqual(7);
  });
});

describe("buildMessages", () => {
  const base = { request: "颜色改成青色", source: SOURCE, canvas: { width: 640, height: 480 }, history: [] };

  it("代码编译不过时把报错带进第一条消息，要求放在最后", () => {
    const [message] = buildMessages({ ...base, errors: ["ERROR: 0:4: 'foo' : undeclared identifier"] });
    const [{ text }] = message.content as { text: string }[];
    expect(text).toContain("这份代码现在编译不过");
    expect(text).toContain("ERROR: 0:4: 'foo' : undeclared identifier");
    expect(text.endsWith("我的要求：颜色改成青色")).toBe(true);
  });

  it("能编译时不提报错", () => {
    const [message] = buildMessages({ ...base, errors: [] });
    expect(JSON.stringify(message.content)).not.toContain("编译不过");
  });

  it("附上画面时图片放在文字前面，文字里写明第几秒和截图尺寸", () => {
    const frame = { data: "BASE64", width: 512, height: 384, time: 1.25 };
    const [message] = buildMessages({ ...base, errors: [], frame });
    const [image, text] = message.content as { type: string; source?: unknown; text?: string }[];
    expect(image).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BASE64" } });
    expect(text.type).toBe("text");
    expect(text.text).toContain("第 1.25 秒（iTime），截图缩成 512×384 像素");
    expect(text.text).not.toContain("上一次编译成功");
    expect(text.text!.endsWith("我的要求：颜色改成青色")).toBe(true);
  });

  it("附参考图时参考图在前、当前画面在后，文字里写明哪几张是参考图", () => {
    const frame = { data: "FRAME", width: 512, height: 384, time: 1.25 };
    const references = [
      { data: "REF1", width: 1024, height: 768 },
      { data: "REF2", width: 600, height: 600 },
    ];
    const [message] = buildMessages({ ...base, errors: [], frame, references });
    const blocks = message.content as { type: string; source?: { data: string }; text?: string }[];
    expect(blocks.map((b) => b.source?.data ?? b.type)).toEqual(["REF1", "REF2", "FRAME", "text"]);
    const text = blocks[3].text!;
    expect(text).toContain("第 1–2 张图是我附的参考图（1024×768、600×600 像素），是我想要的效果，不是现在的画面。第 3 张是当前预览画面的截图。");
    expect(text.endsWith("我的要求：颜色改成青色")).toBe(true);
  });

  it("只附一张参考图、不附画面", () => {
    const [message] = buildMessages({ ...base, errors: [], references: [{ data: "REF", width: 800, height: 450 }] });
    const blocks = message.content as { type: string; text?: string }[];
    expect(blocks.map((b) => b.type)).toEqual(["image", "text"]);
    expect(blocks[1].text).toContain("第 1 张图是我附的参考图（800×450 像素）");
    expect(blocks[1].text).not.toContain("当前预览画面的截图");
  });

  it("没附参考图时不提参考图", () => {
    const [message] = buildMessages({ ...base, errors: [], references: [] });
    expect(JSON.stringify(message.content)).not.toContain("参考图");
  });

  const FRAME = { data: "BASE64", width: 512, height: 495, time: 1 };

  it("自检时提醒模型对照参考图；没附参考图时不提", () => {
    const [, withRefs] = selfCheckContent("照着参考图做", FRAME, SOURCE, SOURCE, null, 2);
    const [, without] = selfCheckContent("颜色改成红色", FRAME, SOURCE, SOURCE);
    expect(withRefs.type === "text" && withRefs.text).toContain("用户还附了 2 张参考图");
    expect(without.type === "text" && without.text).not.toContain("参考图");
  });
  const checkText = (source: string, seen: string) => {
    const [, text] = selfCheckContent("颜色改成红色", FRAME, source, seen);
    if (text.type !== "text") throw new Error("第二块应该是文字");
    return text.text;
  };

  it("自检内容：截图在前，文字写明固定的时间点、用户的要求、只看静止画面", () => {
    const [image, text] = selfCheckContent("颜色改成红色", FRAME, SOURCE, SOURCE);
    expect(image).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BASE64" } });
    if (text.type !== "text") throw new Error("第二块应该是文字");
    expect(text.text).toContain("按第 1.00 秒（iTime 固定）截的一帧，缩成 512×495 像素");
    expect(text.text).toContain("用户的要求：颜色改成红色");
    expect(text.text).toContain("运动快慢、节奏、闪烁一帧里看不出来");
    expect(text.text).toContain("先对照代码算出这个时间点该是什么样");
    expect(text.text).not.toContain("换了这个时间点");
  });

  it("自检不重发完整代码：只发模型最近一次看到完整代码之后改的行，行号是现在的行号", () => {
    const source = SOURCE.replace("// 第 5 行", "// 改过的第 5 行\n// 新加的一行");
    const text = checkText(source, SOURCE);
    expect(text).not.toContain("```glsl");
    expect(text).toContain("现在的代码共 11 行");
    expect(text).toContain("- | // 第 5 行");
    expect(text).toContain("+ 5| // 改过的第 5 行");
    expect(text).toContain("+ 6| // 新加的一行");
    // 前后各留两行上下文，别的行不发
    expect(text).toContain("  4| // 第 4 行");
    expect(text).toContain("  7| // 第 6 行");
    expect(text).not.toContain("// 第 1 行");
    expect(text).not.toContain("// 第 10 行");
  });

  it("自检时代码和模型看到的一样（它自己整段写的、报错时刚发过）：一行代码都不发", () => {
    const text = checkText(SOURCE, SOURCE);
    expect(text).toContain("现在的代码就是你最近一次看到的完整代码");
    expect(text).not.toContain("// 第 1 行");
  });

  it("改得太多、差异比整份代码还长：发整份", () => {
    const source = SOURCE.replace(/第/g, "改过的第");
    const text = checkText(source, SOURCE);
    expect(text).toContain("```glsl");
    expect(text).toContain(" 1| // 改过的第 1 行");
    expect(text).not.toContain("```diff");
  });

  it("自检用的是备用时间点时，文字里说明为什么换了时间点", () => {
    const flat = { times: [1], message: "画面几乎全黑（亮度均值 0.000，颜色方差 0.00021）" };
    const [, text] = selfCheckContent("圆环", { ...FRAME, time: 0.37 }, SOURCE, SOURCE, flat);
    if (text.type !== "text") throw new Error("第二块应该是文字");
    expect(text.text).toContain("按第 0.37 秒（iTime 固定）截的一帧");
    expect(text.text).toContain("第 1.00 秒画面几乎全黑（亮度均值 0.000，颜色方差 0.00021），所以换了这个时间点");
  });

  it("本地预检不通过的回传：写明问题和看过的时间点，附上代码，允许说明本来就该这样", () => {
    const message = "画面几乎全黑（亮度均值 0.000，颜色方差 0.00000）";
    const feedback = precheckFeedback({ times: [1, 0.37, 1.73], message }, SOURCE, "edit");
    expect(feedback).toContain("按第 1.00 秒（iTime 固定）截的这一帧画面几乎全黑");
    expect(feedback).toContain("又看了第 0.37、1.73 秒，也都是这样");
    expect(feedback).toContain("调用 edit_shader");
    expect(feedback).toContain("10| // 第 10 行");
    expect(feedback).toContain("空的 edits");
    expect(precheckFeedback({ times: [1], message }, SOURCE, "edit")).not.toContain("又看了");
  });

  it("系统提示词说明截帧时固定了哪些输入", () => {
    expect(SYSTEM_PROMPT).toContain("iMouse 全为 0（等于没点过）");
    expect(SYSTEM_PROMPT).toContain("iDate 固定为 2000 年 1 月 1 日 0 点过 iTime 秒");
  });

  it("代码编译不过时说明截图是上一次编译成功的画面", () => {
    const frame = { data: "BASE64", width: 512, height: 384, time: 0 };
    const [message] = buildMessages({ ...base, errors: ["ERROR: 0:4: 'foo' : undeclared identifier"], frame });
    const [, text] = message.content as { type: string; text?: string }[];
    expect(text.text).toContain("截图是上一次编译成功时的画面");
  });
});

describe("模型模式", () => {
  const model = "圆环，从正面向左偏 30°、俯视 20°，距离是默认的 1 倍";
  const frame = { data: "x", width: 512, height: 495, time: 1 };
  const textOf = (blocks: unknown) => JSON.stringify(blocks);

  it("系统提示词里两种入口都有，头部取自源码", () => {
    expect(SYSTEM_PROMPT).toContain("void mainImage(out vec4 fragColor, in vec2 fragCoord)");
    expect(SYSTEM_PROMPT).toContain("void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)");
    expect(SYSTEM_PROMPT).toContain(SURFACE_HEADER.trimEnd());
    expect(SYSTEM_PROMPT).toContain("编辑器里已有代码时沿用它的入口");
  });

  it("附图和自检写明模型和视角；画平面时不写", () => {
    const attached = (f: typeof frame & { model?: string }) =>
      textOf(buildMessages({ request: "亮一点", source: SOURCE, canvas: { width: 1, height: 1 }, history: [], errors: [], frame: f }));
    expect(attached({ ...frame, model })).toContain(`画面是 3D 模型：${model}。`);
    expect(attached(frame)).not.toContain("3D 模型");
    expect(textOf(selfCheckContent("亮一点", { ...frame, model }, SOURCE, SOURCE))).toContain(`画面是 3D 模型：${model}（固定的默认视角和光，不是用户现在看的角度）。`);
    expect(textOf(selfCheckContent("亮一点", frame, SOURCE, SOURCE))).not.toContain("3D 模型");
  });
});

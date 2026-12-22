import { describe, expect, it } from "vitest";
import type { Message } from "./api";
import { CHECK_STEP_TOOLS, firstStepTools, fixStepTools } from "./prompt";
import { interpret } from "./reply";

const CODE = "void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n    fragColor = vec4(1.0);\n}\n";

function message(content: unknown[], stop_reason = "tool_use"): Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test",
    content,
    stop_reason,
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Message;
}
const tool = (name: string, input: unknown) => message([{ type: "tool_use", id: "toolu_1", name, input }]);
const write = tool("write_shader", { code: CODE, summary: "写了一个白色画面" });
const edit = tool("edit_shader", {
  edits: [{ old: "vec4(1.0)", new: "vec4(0.0, 1.0, 1.0, 1.0)", explain: "改成青色" }],
  summary: "改成青色",
});

describe("interpret：每一步能用哪个工具", () => {
  it("已有代码的第一步，修改块和整段都接受（改动遍布整份代码时才整段）", () => {
    expect(interpret(edit, CODE, firstStepTools("edit"))).toMatchObject({ kind: "done", toolUseId: "toolu_1" });
    expect(interpret(write, CODE, firstStepTools("edit"))).toMatchObject({ kind: "done", code: CODE, changes: null });
  });

  it("空编辑器的第一步只接受 write_shader", () => {
    const outcome = interpret(edit, "", firstStepTools("write"));
    expect(outcome.kind).toBe("retry");
    if (outcome.kind === "retry") expect(outcome.reason).toBe("编辑器是空的，模型却给了修改块");
    expect(interpret(write, "", firstStepTools("write"))).toMatchObject({ kind: "done", code: CODE, changes: null });
  });

  it("空编辑器开始的请求，修复时修改块和整段都接受", () => {
    const viaEdit = interpret(edit, CODE, fixStepTools("write"));
    expect(viaEdit).toMatchObject({ kind: "done", toolUseId: "toolu_1" });
    if (viaEdit.kind === "done") {
      expect(viaEdit.code).toContain("vec4(0.0, 1.0, 1.0, 1.0)");
      expect(viaEdit.changes).toHaveLength(1);
    }
    expect(interpret(write, CODE, fixStepTools("write"))).toMatchObject({ kind: "done", changes: null });
  });

  it("已有代码开始的请求，修复时仍然只接受修改块", () => {
    const refused = interpret(write, CODE, fixStepTools("edit"));
    expect(refused.kind).toBe("retry");
    if (refused.kind === "retry") {
      expect(refused.reason).toBe("模型想整段重写已有的代码");
      expect(JSON.stringify(refused.reply.content)).toContain('"is_error":true');
    }
    expect(interpret(edit, CODE, fixStepTools("edit")).kind).toBe("done");
  });

  it("整段代码连「行号| 」前缀一起抄回来时剥掉，只有部分行带前缀的不动", () => {
    const numbered = tool("write_shader", { code: " 1| void f() {\n 2|     int a;\n 3| \n 4|\n 5| }\n", summary: "x" });
    expect(interpret(numbered, CODE, firstStepTools("edit"))).toMatchObject({ kind: "done", code: "void f() {\n    int a;\n\n\n}\n" });
    const mixed = "int a;\n 2| int b;\n";
    expect(interpret(tool("write_shader", { code: mixed, summary: "x" }), CODE, firstStepTools("edit"))).toMatchObject({ kind: "done", code: mixed });
  });

  it("没调用工具时回一句文字，点名这一步能用的工具", () => {
    const outcome = interpret(message([{ type: "text", text: "好的" }], "end_turn"), CODE, fixStepTools("write"));
    expect(outcome.kind).toBe("retry");
    if (outcome.kind === "retry") {
      expect(outcome.reply.content).toEqual([{ type: "text", text: "你没有调用工具，代码没有改。请调用 edit_shader 或 write_shader。" }]);
    }
  });

  it("修改块对不上时回传每块的原因（tool_result 标成错误）", () => {
    const bad = tool("edit_shader", { edits: [{ old: "vec4(2.0)", new: "x", explain: "x" }], summary: "x" });
    const outcome = interpret(bad, CODE, firstStepTools("edit"));
    expect(outcome.kind).toBe("retry");
    if (outcome.kind !== "retry") return;
    expect(outcome.reason).toContain("第 1 块：old 在当前代码里找不到");
    expect(JSON.stringify(outcome.reply.content)).toContain("修改块没有应用");
  });

  it("被拒绝时不重给，直接停下", () => {
    expect(interpret(message([], "refusal"), CODE, firstStepTools("edit"))).toMatchObject({ kind: "fail" });
  });

  it("格式不合要求被服务端停下（Opus 5.6）：看着完整的工具调用也不执行，作废重给", () => {
    for (const content of [[], write.content, edit.content]) {
      const outcome = interpret(message(content, "schema_enforcement_failed"), CODE, firstStepTools("edit"));
      expect(outcome).toMatchObject({ kind: "retry", discard: true });
      if (outcome.kind !== "retry") return;
      // 作废的回复不进对话，所以这里不能是 tool_result
      expect(outcome.reply.content).toEqual([{ type: "text", text: expect.stringContaining("edit_shader") }]);
    }
  });
});

describe("interpret：回复被截断", () => {
  const cut = (content: unknown[]) => {
    const m = message(content, "max_tokens");
    m.usage.output_tokens = 16000;
    return m;
  };
  const thinking = { type: "thinking", thinking: "", signature: "sig" };
  const partial = (name: string) => ({ type: "tool_use", id: "toolu_1", name, input: {} });

  it("修改块放不下、这一步还能写整段：不接进对话，让它换 write_shader 重给", () => {
    const outcome = interpret(cut([thinking, partial("edit_shader")]), CODE, firstStepTools("edit"));
    expect(outcome).toMatchObject({ kind: "retry", discard: true });
    if (outcome.kind !== "retry") return;
    expect(outcome.reason).toBe("修改块写到 16,000 token 超过了「单次回复上限」，被截断了");
    expect(outcome.reply.role).toBe("user");
    // 被截断的工具调用不进对话，所以这里不能是 tool_result
    expect(outcome.reply.content).toEqual([{ type: "text", text: expect.stringContaining("write_shader") }]);
  });

  it("只写了思考、还没开始写代码：停下，建议调低思考强度", () => {
    const outcome = interpret(cut([thinking]), CODE, firstStepTools("edit"));
    expect(outcome.kind).toBe("fail");
    if (outcome.kind === "fail") {
      expect(outcome.reason).toContain("模型还没开始写代码，思考就写到 16,000 token");
      expect(outcome.reason).toContain("思考强度调低一档");
    }
  });

  it("整段也放不下、自检被截断：同样的上限再来一次也一样，停下提示调大", () => {
    for (const [content, allowed] of [
      [[partial("write_shader")], firstStepTools("edit")],
      [[partial("check_frame")], CHECK_STEP_TOOLS],
    ] as const) {
      const outcome = interpret(cut([...content]), CODE, allowed);
      expect(outcome.kind).toBe("fail");
      if (outcome.kind === "fail") expect(outcome.reason).toContain("写到 16,000 token 超过了「单次回复上限」，被截断了，这一步没有应用。可以在设置里调大后重发");
    }
  });

  it("已有代码的修复步骤不能写整段：修改块放不下就停下", () => {
    expect(interpret(cut([partial("edit_shader")]), CODE, fixStepTools("edit")).kind).toBe("fail");
  });
});

describe("interpret：截帧自检（check_frame）", () => {
  const check = (input: unknown) => tool("check_frame", input);

  it("符合：代码不动，带回结论", () => {
    const outcome = interpret(check({ matches: true, problems: "无", edits: [] }), CODE, CHECK_STEP_TOOLS);
    expect(outcome).toMatchObject({ kind: "done", code: CODE, changes: [], check: { matches: true, problems: "无" } });
  });

  it("不符合且给了修改块：按修改块改", () => {
    const outcome = interpret(
      check({ matches: false, problems: "画面是白的，要求是青色", edits: [{ old: "vec4(1.0)", new: "vec4(0.0, 1.0, 1.0, 1.0)", explain: "改成青色" }] }),
      CODE,
      CHECK_STEP_TOOLS,
    );
    expect(outcome).toMatchObject({ kind: "done", check: { matches: false, problems: "画面是白的，要求是青色" } });
    if (outcome.kind === "done") expect(outcome.code).toContain("vec4(0.0, 1.0, 1.0, 1.0)");
  });

  it("不符合但没给修改块：代码不动，只带回问题", () => {
    const outcome = interpret(check({ matches: false, problems: "看不出圆环", edits: [] }), CODE, CHECK_STEP_TOOLS);
    expect(outcome).toMatchObject({ kind: "done", code: CODE, changes: [], check: { matches: false } });
  });

  it("自检的修改块对不上：回传原因，让它重新调用 check_frame", () => {
    const outcome = interpret(check({ matches: false, problems: "x", edits: [{ old: "nope", new: "x", explain: "x" }] }), CODE, CHECK_STEP_TOOLS);
    expect(outcome.kind).toBe("retry");
    if (outcome.kind !== "retry") return;
    expect(outcome.reason).toContain("自检给的修改块对不上");
    expect(JSON.stringify(outcome.reply.content)).toContain("重新调用 check_frame");
  });

  it("自检时没发完整代码，修改块对不上时补上，重给才有依据", () => {
    const outcome = interpret(check({ matches: false, problems: "x", edits: [{ old: "nope", new: "x", explain: "x" }] }), CODE, CHECK_STEP_TOOLS);
    if (outcome.kind !== "retry") throw new Error("应该重给");
    const reply = JSON.stringify(outcome.reply.content);
    expect(reply).toContain("请对照下面的当前代码");
    expect(reply).toContain("```glsl");
    expect(reply).toContain("void mainImage");
  });

  it("自检这一步调用了修改工具：不接受", () => {
    const outcome = interpret(edit, CODE, CHECK_STEP_TOOLS);
    expect(outcome.kind).toBe("retry");
    if (outcome.kind === "retry") expect(outcome.reason).toBe("模型调用了这一步不能用的工具 edit_shader");
  });

  it("修改那一步调用了 check_frame：不接受", () => {
    expect(interpret(check({ matches: true, problems: "无", edits: [] }), CODE, firstStepTools("edit")).kind).toBe("retry");
  });
});

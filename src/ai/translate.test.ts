import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import type { TranslatedInfo } from "../ui/ai-panel";
import type { Message, MessageParams } from "./api";
import { translateToUnity, type TranslateJob, type TranslateView } from "./translate";
import { OBJECT_TEMPLATE, TRANSLATE_SYSTEM_PROMPT, WRITE_UNITY_SHADER_TOOL, type CourseTranslation } from "./unity";

const createMessage = vi.hoisted(() => vi.fn<(params: MessageParams) => Promise<Message>>());
vi.mock("./api", async (importOriginal) => ({ ...(await importOriginal<typeof import("./api")>()), createMessage }));

/** 放进用户代码后能过本地检查的贴物体结果 */
const GOOD = OBJECT_TEMPLATE.replace(
  "// 翻译后的用户代码放在这里：static const、函数、mainImage",
  "void mainImage(out float4 fragColor, float2 fragCoord)\n{\n    fragColor = float4(1.0, 0.0, 0.0, 1.0);\n}",
);
const BAD = GOOD.replace("fragColor = float4(1.0, 0.0, 0.0, 1.0);", "fragColor = vec4(1.0);");

function reply(shader: string): Message {
  return {
    id: "msg",
    type: "message",
    role: "assistant",
    model: "test",
    content: [{ type: "tool_use", id: "toolu_1", name: WRITE_UNITY_SHADER_TOOL.name, input: { shader, summary: "红色", notes: ["模型的提醒"] } }],
    stop_reason: "tool_use",
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 10, output_tokens: 20 },
  } as unknown as Message;
}

/** 记下 view 收到的每一次调用 */
function recorder() {
  const calls: { kind: string; args: unknown[] }[] = [];
  let translated: TranslatedInfo | null = null;
  const view: TranslateView = {
    status: (...args) => void calls.push({ kind: "status", args }),
    usage: (...args) => void calls.push({ kind: "usage", args }),
    note: (...args) => void calls.push({ kind: "note", args }),
    fail: (...args) => void calls.push({ kind: "fail", args }),
    translated: (info) => {
      translated = info;
      calls.push({ kind: "translated", args: [info] });
    },
  };
  return { view, calls, result: () => translated };
}

function job(extra: Partial<TranslateJob> = {}): TranslateJob {
  return {
    source: "void mainImage(out vec4 c, in vec2 p) {\n    c = texture(iChannel0, p);\n}",
    target: "object",
    shaderPath: "D:\\fx\\red.glsl",
    canvas: { width: 640, height: 480 },
    channels: () => [{ wrap: "repeat", filter: "linear" }, null, null, null],
    settings: { ...DEFAULT_SETTINGS, aiEnabled: true },
    upgrade: false,
    gpuLost: () => false,
    compileErrors: () => [],
    stopped: () => null,
    onBusy: vi.fn(),
    save: vi.fn(async (path: string) => path),
    retry: vi.fn(),
    ...extra,
  };
}

beforeEach(() => createMessage.mockReset());

describe("translateToUnity", () => {
  const MODEL = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(1.0); }";

  it("模型着色器选了全屏：写明只能贴物体，不调用模型", async () => {
    const { view, calls } = recorder();
    await translateToUnity(job({ source: MODEL, target: "fullscreen" }), view);
    expect(calls).toEqual([{ kind: "fail", args: [expect.stringContaining("贴物体")] }]);
    expect(createMessage).not.toHaveBeenCalled();
  });

  it("模型着色器贴物体：按模型着色器的模板检查，平面的结果不算过", async () => {
    createMessage.mockResolvedValue(reply(GOOD));
    const { view, result } = recorder();
    await translateToUnity(job({ source: MODEL }), view);
    expect(result()!.problems).toContain("没有 mainSurface");
    expect(result()!.howTo).toContain("3D 物体");
  });

  it("自由模式：请求和以前一样（主模型、翻译的系统提示词带缓存断点、只给 write_unity_shader），结果带文件头、用法和纹理槽的提醒", async () => {
    createMessage.mockResolvedValueOnce(reply(GOOD));
    const { view, result } = recorder();
    const j = job();
    await translateToUnity(j, view);

    expect(createMessage).toHaveBeenCalledTimes(1);
    const params = createMessage.mock.calls[0][0];
    expect(params.model).toBe(DEFAULT_SETTINGS.aiModel);
    expect(params.max_tokens).toBe(DEFAULT_SETTINGS.aiMaxTokens);
    expect(params.system).toEqual([{ type: "text", text: TRANSLATE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }]);
    expect(params.tools).toEqual([WRITE_UNITY_SHADER_TOOL]);
    expect(params.tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true });
    const text = JSON.stringify(params.messages);
    expect(text).toContain("Shader 路径：ShaderMind/red");
    expect(text).toContain("预览画布现在是 640×480 像素");
    expect(text).not.toContain("课程的例外");

    const info = result()!;
    expect(info.code.split("\n")[0]).toBe("// 由 ShaderMind 从 red.glsl 翻译（贴物体，URP 12 的写法）。未经 Unity 编译验证。");
    expect(info.howTo).toContain("默认是现在预览画布的尺寸");
    expect(info.notes).toEqual([expect.stringContaining("iChannel0 在 ShaderMind 里是 Repeat、Bilinear"), "模型的提醒"]);
    expect(info.problems).toEqual([]);
    await info.save();
    expect(j.save).toHaveBeenCalledWith("D:\\fx\\red.shader", info.code);
    expect(vi.mocked(j.onBusy).mock.calls).toEqual([[true], [false]]);
  });

  it("本地检查没过：回传原因重给一次，第二次过了就用第二次的", async () => {
    createMessage.mockResolvedValueOnce(reply(BAD)).mockResolvedValueOnce(reply(GOOD));
    const { view, calls, result } = recorder();
    await translateToUnity(job(), view);
    expect(createMessage).toHaveBeenCalledTimes(2);
    const second = createMessage.mock.calls[1][0].messages;
    expect(second).toHaveLength(3);
    expect(JSON.stringify(second[2])).toContain('"is_error":true');
    expect(calls.some((c) => c.kind === "note" && String(c.args[0]).includes("已把原因回传给模型重给（1/1）"))).toBe(true);
    expect(result()!.code).toContain("float4(1.0, 0.0, 0.0, 1.0)");
  });

  it("回复格式不合要求（Opus 5.6）：不用里面的结果，也不接进对话，重给一次", async () => {
    const failed = { ...reply(GOOD), stop_reason: "schema_enforcement_failed" } as unknown as Message;
    createMessage.mockResolvedValueOnce(failed).mockResolvedValueOnce(reply(GOOD));
    const { view, result } = recorder();
    await translateToUnity(job(), view);
    expect(createMessage).toHaveBeenCalledTimes(2);
    expect(createMessage.mock.calls[1][0].messages.map((m) => m.role)).toEqual(["user", "user"]);
    expect(result()!.code).toContain("float4(1.0, 0.0, 0.0, 1.0)");
  });

  it("重给的次数用完了还没过：结果连同问题一起显示", async () => {
    createMessage.mockResolvedValue(reply(BAD));
    const { view, result } = recorder();
    await translateToUnity(job(), view);
    expect(createMessage).toHaveBeenCalledTimes(DEFAULT_SETTINGS.aiPatchRetries + 1);
    expect(result()!.problems.join()).toContain("vec2 / vec3 / vec4");
  });

  it("编辑器是空的、编译不过：不花调用；显卡重置了：不做编译预检，照常翻译", async () => {
    const empty = recorder();
    await translateToUnity(job({ source: "  " }), empty.view);
    expect(empty.calls).toEqual([{ kind: "fail", args: ["编辑器是空的，没有可以翻译的代码"] }]);

    const broken = recorder();
    await translateToUnity(job({ compileErrors: () => ["ERROR: 0:2: 'x' : undeclared identifier"] }), broken.view);
    expect(broken.calls[0].args[0]).toContain("代码现在编译不过，先修好再翻译。第一个错误：ERROR: 0:2");
    expect(createMessage).not.toHaveBeenCalled();

    createMessage.mockResolvedValueOnce(reply(GOOD));
    const lost = recorder();
    const compileErrors = vi.fn(() => ["不该编译"]);
    await translateToUnity(job({ gpuLost: () => true, compileErrors }), lost.view);
    expect(compileErrors).not.toHaveBeenCalled();
    expect(lost.calls[0]).toEqual({ kind: "note", args: ["显卡重置了，没法先确认代码能编译，照常翻译", "warn"] });
    expect(lost.result()).not.toBeNull();
  });

  it("用大模型再试：用升级模型；调用之前停下（比如 AI 助手关了）：写明原因，可以再试，按钮恢复", async () => {
    createMessage.mockResolvedValueOnce(reply(GOOD));
    const upgraded = recorder();
    await translateToUnity(job({ upgrade: true }), upgraded.view);
    expect(createMessage.mock.calls[0][0].model).toBe(DEFAULT_SETTINGS.aiUpgradeModel);
    expect(upgraded.calls[0]).toEqual({ kind: "note", args: [`用 ${DEFAULT_SETTINGS.aiUpgradeModel} 再试`] });

    const stopped = recorder();
    const j = job({ stopped: () => "AI 助手已关闭，后面的请求没有发" });
    await translateToUnity(j, stopped.view);
    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(stopped.calls).toEqual([{ kind: "fail", args: ["AI 助手已关闭，后面的请求没有发", j.retry] }]);
    expect(vi.mocked(j.onBusy).mock.calls).toEqual([[true], [false]]);
  });

  it("请求失败（没设密钥、网络错误）：Rust 给的字符串原样显示", async () => {
    createMessage.mockRejectedValueOnce("还没有设置 API 密钥");
    const { view, calls } = recorder();
    await translateToUnity(job(), view);
    expect(calls.at(-1)).toMatchObject({ kind: "fail", args: ["还没有设置 API 密钥", expect.any(Function)] });
  });

  it("课页：消息里写明例外，检查按课程的来，文件头带出处和许可，提醒和用法按这一节写，保存的默认文件名是课名", async () => {
    const course: CourseTranslation = {
      name: "受击闪白",
      origin: "第 7 级「2D 游戏常用招式」第 1 节「受击闪白」",
      notice: ["//", "// 许可"],
      alpha: true,
      role: "sprite",
      dataChannels: [],
    };
    // 先给一份 alpha 固定成 1、还用着 _iChannel0 的，课程的检查打回；第二份按例外写好
    const sprite = GOOD.replace("ZWrite Off", "ZWrite Off\n        Blend SrcAlpha OneMinusSrcAlpha")
      .replace("return float4(color.rgb, 1.0);", "return float4(color.rgb, saturate(color.a));")
      .replace("void mainImage", "TEXTURE2D(_MainTex);\n            SAMPLER(sampler_MainTex);\n\n            void mainImage");
    createMessage.mockResolvedValueOnce(reply(GOOD)).mockResolvedValueOnce(reply(sprite));
    const { view, result } = recorder();
    const j = job({ shaderPath: null, canvas: { width: 256, height: 256 }, course });
    await translateToUnity(j, view);

    const first = JSON.stringify(createMessage.mock.calls[0][0].messages);
    expect(first).toContain("Shader 路径：ShaderMind/受击闪白");
    expect(first).toContain("这道挑战的判定尺寸是 256×256 像素");
    expect(first).toContain("- 保留透明度\\n- iChannel0 代替精灵");
    expect(JSON.stringify(createMessage.mock.calls[1][0].messages[2])).toContain("要换成 _MainTex");

    const info = result()!;
    expect(info.problems).toEqual([]);
    expect(info.code.split("\n").slice(0, 3)).toEqual([
      "// 由 ShaderMind 从 课程第 7 级「2D 游戏常用招式」第 1 节「受击闪白」的从零挑战 翻译（贴物体，URP 12 的写法）。未经 Unity 编译验证。",
      "//",
      "// 许可",
    ]);
    expect(info.notes[0]).toContain("线性色彩空间的工程里");
    expect(info.notes[1]).toContain("iChannel0（精灵）");
    expect(info.howTo).toContain("Full Rect");
    await info.save();
    expect(j.save).toHaveBeenCalledWith("受击闪白.shader", info.code);
  });
});

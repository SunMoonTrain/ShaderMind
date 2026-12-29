import { describe, expect, it } from "vitest";
import { AI_BACKUP_TIMES_MAX, DEFAULT_SETTINGS, parseTimes, retryModelFor, sanitizeSettings } from "./settings";

describe("预检备用时间点", () => {
  it("手填的文字：逗号（含中文逗号）、空格都能分隔，填错的和超出范围的丢掉", () => {
    expect(parseTimes("0.37, 1.73 3.19，5、abc,-1,9999")).toEqual([0.37, 1.73, 3.19, 5]);
  });

  it("留空：不看备用时间点", () => {
    expect(parseTimes("  ")).toEqual([]);
  });

  it("最多留 AI_BACKUP_TIMES_MAX 个", () => {
    expect(parseTimes("1 2 3 4 5 6 7 8 9 10")).toHaveLength(AI_BACKUP_TIMES_MAX);
  });

  it("配置里没有（旧配置）或者格式不对：用默认值；留空的列表保留", () => {
    expect(sanitizeSettings({}).aiCaptureBackupTimes).toEqual(DEFAULT_SETTINGS.aiCaptureBackupTimes);
    expect(sanitizeSettings({ aiCaptureBackupTimes: "1.5" }).aiCaptureBackupTimes).toEqual(DEFAULT_SETTINGS.aiCaptureBackupTimes);
    expect(sanitizeSettings({ aiCaptureBackupTimes: [] }).aiCaptureBackupTimes).toEqual([]);
    expect(sanitizeSettings({ aiCaptureBackupTimes: [2, "x", null, -1, 1000, 0] }).aiCaptureBackupTimes).toEqual([2, 0]);
  });
});

describe("模型", () => {
  it("思考强度：默认 high；只认这几档（空 = 不传），旧配置或乱填的值回到 high", () => {
    expect(sanitizeSettings({}).aiEffort).toBe("high");
    expect(sanitizeSettings({ aiEffort: "xhigh" }).aiEffort).toBe("xhigh");
    expect(sanitizeSettings({ aiEffort: "extreme" }).aiEffort).toBe("high");
    expect(sanitizeSettings({ aiEffort: "" }).aiEffort).toBe("");
    expect(sanitizeSettings({ aiEffort: 3 }).aiEffort).toBe("high");
  });

  it("默认值和方案文档一致（旧配置里没有升级模型时也是默认值）", () => {
    expect(sanitizeSettings({}).aiModel).toBe("claude-sonnet-5-6");
    expect(sanitizeSettings({}).aiUpgradeModel).toBe("claude-opus-5-6");
  });

  it("配置里存过的旧模型保持不变，新的默认值只对没存过的配置生效", () => {
    const saved = sanitizeSettings({ aiModel: "claude-sonnet-5-5", aiUpgradeModel: "claude-opus-5-5" });
    expect([saved.aiModel, saved.aiUpgradeModel]).toEqual(["claude-sonnet-5-5", "claude-opus-5-5"]);
  });

  it("手填的名字去掉首尾空白；留空或者类型不对时用默认值", () => {
    expect(sanitizeSettings({ aiUpgradeModel: "  claude-x  " }).aiUpgradeModel).toBe("claude-x");
    expect(sanitizeSettings({ aiUpgradeModel: "   " }).aiUpgradeModel).toBe("claude-opus-5-6");
    expect(sanitizeSettings({ aiUpgradeModel: 5 }).aiUpgradeModel).toBe("claude-opus-5-6");
  });
});

describe("提示词缓存开关", () => {
  it("默认开（旧配置里没有这一项时也是开）；关掉后保持关", () => {
    expect(sanitizeSettings({}).aiPromptCache).toBe(true);
    expect(sanitizeSettings({ aiPromptCache: false }).aiPromptCache).toBe(false);
    expect(sanitizeSettings({ aiPromptCache: "否" }).aiPromptCache).toBe(true);
  });
});

describe("公式视图开关", () => {
  it("默认关（旧配置里没有这一项时也是关）；打开后保持开，类型不对时算关", () => {
    expect(DEFAULT_SETTINGS.formulaView).toBe(false);
    expect(sanitizeSettings({}).formulaView).toBe(false);
    expect(sanitizeSettings({ formulaView: true }).formulaView).toBe(true);
    expect(sanitizeSettings({ formulaView: "是" }).formulaView).toBe(false);
  });

  it("让 Claude 连进来默认关，配置里不是布尔值时也按关", () => {
    expect(DEFAULT_SETTINGS.mcpEnabled).toBe(false);
    expect(sanitizeSettings({}).mcpEnabled).toBe(false);
    expect(sanitizeSettings({ mcpEnabled: true }).mcpEnabled).toBe(true);
    expect(sanitizeSettings({ mcpEnabled: 1 }).mcpEnabled).toBe(false);
    expect(sanitizeSettings({}).autoCheckUpdates).toBe(true);
    expect(sanitizeSettings({ autoCheckUpdates: false }).autoCheckUpdates).toBe(false);
  });
});

describe("截帧自检的默认值", () => {
  it("截帧时间点、轮数、阈值和方案文档的起始值一致，打回次数限制在范围内", () => {
    const d = sanitizeSettings({});
    expect(d.aiCaptureTime).toBe(1.3);
    expect(d.aiSelfCheckRounds).toBe(1);
    expect(d.aiFlatThreshold).toBe(0.001);
    expect(d.aiPrecheckRetries).toBe(1);
    expect(sanitizeSettings({ aiPrecheckRetries: 99 }).aiPrecheckRetries).toBe(3);
    expect(sanitizeSettings({ aiPrecheckRetries: -1 }).aiPrecheckRetries).toBe(0);
  });

  it("配置里存过的截帧时间点保持不变，新的默认值只对没存过的配置生效", () => {
    expect(sanitizeSettings({ aiCaptureTime: 1 }).aiCaptureTime).toBe(1);
  });
});

describe("用大模型再试的模型", () => {
  const pick = (aiModel: string, aiUpgradeModel = "claude-opus-5-6") => retryModelFor({ aiModel, aiUpgradeModel });

  it("升级模型比主模型强：用升级模型，旧版也照设置用", () => {
    expect(pick("claude-sonnet-5-6")).toBe("claude-opus-5-6");
    expect(pick("claude-sonnet-5-6", "claude-fable-5-2")).toBe("claude-fable-5-2");
    expect(pick("claude-sonnet-5-5", "claude-opus-5-5")).toBe("claude-opus-5-5");
    expect(pick("claude-opus-5-5")).toBe("claude-opus-5-6");
  });

  it("升级模型不比主模型强：用强一档的预设，跳过旧版", () => {
    expect(pick("claude-opus-5-6")).toBe("claude-fable-5-2");
    expect(pick("claude-opus-5-5", "claude-opus-5-5")).toBe("claude-opus-5-6");
    expect(pick("claude-sonnet-5-6", "claude-haiku-5-5")).toBe("claude-opus-5-6");
    expect(pick("claude-haiku-5-5", "claude-haiku-5-5")).toBe("claude-sonnet-5-6");
  });

  it("主模型已经最强：用主模型再试", () => {
    expect(pick("claude-fable-5-2")).toBe("claude-fable-5-2");
  });

  it("主模型不在预设里：照设置用升级模型", () => {
    expect(pick("claude-x")).toBe("claude-opus-5-6");
  });
});

describe("单次回复上限", () => {
  it("最大能设到 128000，超出的夹到 128000", () => {
    expect(sanitizeSettings({ aiMaxTokens: 128000 }).aiMaxTokens).toBe(128000);
    expect(sanitizeSettings({ aiMaxTokens: 200000 }).aiMaxTokens).toBe(128000);
  });
});

describe("任务预算开关", () => {
  it("默认关，旧配置里没有这一项时也是关", () => {
    expect(sanitizeSettings({}).aiTaskBudget).toBe(false);
    expect(sanitizeSettings({ aiTaskBudget: true }).aiTaskBudget).toBe(true);
  });
});

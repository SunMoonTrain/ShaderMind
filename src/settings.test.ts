import { describe, expect, it } from "vitest";
import { AI_BACKUP_TIMES_MAX, DEFAULT_SETTINGS, parseTimes, sanitizeSettings } from "./settings";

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
    expect(sanitizeSettings({}).aiModel).toBe("claude-sonnet-5-5");
    expect(sanitizeSettings({}).aiUpgradeModel).toBe("claude-opus-5-5");
  });

  it("手填的名字去掉首尾空白；留空或者类型不对时用默认值", () => {
    expect(sanitizeSettings({ aiUpgradeModel: "  claude-x  " }).aiUpgradeModel).toBe("claude-x");
    expect(sanitizeSettings({ aiUpgradeModel: "   " }).aiUpgradeModel).toBe("claude-opus-5-5");
    expect(sanitizeSettings({ aiUpgradeModel: 5 }).aiUpgradeModel).toBe("claude-opus-5-5");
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

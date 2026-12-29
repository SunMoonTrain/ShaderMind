import { DEFAULT_THEME_ID, THEMES } from "./editor/themes";

export interface EditorSettings {
  theme: string;
  /** 字体名（预设 id 或用户自填的任意字体名） */
  fontFamily: string;
  fontSize: number;
  /** 界面字号（px）：整个界面的文字和图标按它等比例缩放（theme.css 的 --fs-ui），和代码字号 fontSize 互不影响 */
  uiFontSize: number;
  /** 标题栏渐变：顶栏左边叠一层当前文件的代表色 */
  titleGradient: boolean;
  lineHeight: number;
  /** 连字：让 <= != -> 等显示成一个字形（需要字体支持） */
  ligatures: boolean;
  tabSize: number;
  wordWrap: boolean;
  lineNumbers: boolean;
  highlightActiveLine: boolean;
  bracketColors: boolean;
  indentGuides: boolean;
  colorSwatches: boolean;
  /** 单击数字弹出滑条、单击 vec2 弹出二维调节板 */
  valueSliders: boolean;
  autocomplete: boolean;
  /** 保存时格式化：大括号另起一行、运算符两边加空格、重算缩进（Rider 风格，见 editor/format.ts） */
  formatOnSave: boolean;
  /** 停止输入后多久重新编译（毫秒） */
  compileDelay: number;

  // ---- AI 助手（API 密钥由系统凭据存储保存）
  /** 总开关：关闭时不显示助手面板、不发任何网络请求，其余行为和没有这个功能时一样 */
  aiEnabled: boolean;
  /** 主模型：修改、修复、自检都用它 */
  aiModel: string;
  /** 升级模型：点「用大模型再试」时，这次请求的修改、修复、自检都用它；不比主模型强时改用强一档的（retryModelFor） */
  aiUpgradeModel: string;
  /** 思考强度（output_config.effort），默认 high：Sonnet 5.6、Opus 5.5 / 5.6 和 Haiku 5.5 自己的默认是 medium，Sonnet 5.5 和 Fable 5.2 是 high，指定了换模型时才一致。空 = 不传，用模型自己的默认 */
  aiEffort: AiEffort;
  /** 单次回复的 max_tokens */
  aiMaxTokens: number;
  /** 任务预算：告诉模型能用多少 token，它会收着用、保证写出代码；代价是想得少一些（用户实测效果变差），默认关 */
  aiTaskBudget: boolean;
  /** 上下文里保留最近几轮对话（只存「用户说了什么 + 一句话说明」，不存旧代码） */
  aiHistoryTurns: number;
  /** 修改块对不上时，回传原因让模型重给的次数 */
  aiPatchRetries: number;
  /** 改完编译不过时，把报错回传给模型自动修的最多次数；0 = 不自动修 */
  aiFixAttempts: number;
  /** 单次用户请求里调用模型的总次数上限（修改 + 重给 + 修复 + 自检加起来），防止循环烧额度 */
  aiMaxCalls: number;
  /** 提示词缓存：工具定义和系统提示词每次都一样，缓存后重复的部分便宜很多 */
  aiPromptCache: boolean;
  /** 截帧自检轮数：通过编译后按固定时间截一帧，本地预检 + 模型自检，不符合就再改一轮；0 = 关闭 */
  aiSelfCheckRounds: number;
  /** 截帧自检时把 iTime 固定在这个秒数，同一份代码每次截出的画面相同 */
  aiCaptureTime: number;
  /** 截帧时间点的画面判为单色时，再依次看这些时间点（秒，不花额度）：有一个不是单色就用那一帧继续，都是才算不通过 */
  aiCaptureBackupTimes: number[];
  /** 本地预检：截帧的颜色方差（R、G、B 里最大的那个）低于这个值就算单色（几乎全黑 / 全白 / 一种颜色） */
  aiFlatThreshold: number;
  /** 本地预检不通过时，把「画面几乎全黑」回传给模型重改的最多次数（不算自检轮数）；0 = 不打回，只提示 */
  aiPrecheckRetries: number;
  /** 发给模型的截图宽度（像素），高度按预览比例；画布比它窄时不放大 */
  aiCaptureWidth: number;
  /** 截图压成 JPEG 的质量（0..1） */
  aiCaptureQuality: number;

  /** 公式视图：工具栏多一个按钮，点它打开公式浮窗。关闭时没有这个按钮，也不加载解析器和 KaTeX，其余行为和没有这个功能时一样 */
  formulaView: boolean;

  /** 课程模式：工具栏多一个「课程」按钮。关闭时没有入口，也不扫描课程文件夹，其余行为和没有这个功能时一样 */
  courseMode: boolean;
  /** 课程文件夹（里面有 course.json）；空的时候进课程模式先让你选 */
  courseDir: string;
  /** shader 库文件夹：课页的「存进 shader 库」存到这里；空的时候第一次存时让你选 */
  shaderLibraryDir: string;

  /** 让 Claude 连进来：监听本机端口（见 src/mcp/）。关闭时不监听、不写端口文件，也不加载那部分代码 */
  mcpEnabled: boolean;

  /** 启动后和之后每天问一次 GitHub 有没有新版；关掉后只有点「检查更新」才问 */
  autoCheckUpdates: boolean;
}

export interface FontPreset {
  id: string;
  /** 实际写进 font-family 的名字 */
  css: string;
  /** 随应用内置，任何机器上都可用 */
  bundled?: boolean;
  ligatures: boolean;
}

export const FONT_PRESETS: FontPreset[] = [
  { id: "JetBrains Mono", css: '"JetBrains Mono Variable", "JetBrains Mono"', bundled: true, ligatures: true },
  { id: "Cascadia Code", css: '"Cascadia Code"', ligatures: true },
  { id: "Cascadia Mono", css: '"Cascadia Mono"', ligatures: false },
  { id: "Fira Code", css: '"Fira Code"', ligatures: true },
  { id: "Source Code Pro", css: '"Source Code Pro"', ligatures: false },
  { id: "Consolas", css: "Consolas", ligatures: false },
  { id: "Sarasa Mono SC", css: '"Sarasa Mono SC", "等距更纱黑体 SC"', ligatures: true },
  { id: "Maple Mono", css: '"Maple Mono", "Maple Mono NF CN"', ligatures: true },
];

export const DEFAULT_SETTINGS: EditorSettings = {
  theme: DEFAULT_THEME_ID,
  fontFamily: "JetBrains Mono",
  fontSize: 14,
  uiFontSize: 14,
  titleGradient: true,
  lineHeight: 1.7,
  ligatures: true,
  tabSize: 4,
  /** 默认不折行：长行出现横向滚动条；打开时续行和原行的缩进对齐（decorations.ts 的 wrapIndent） */
  wordWrap: false,
  lineNumbers: true,
  highlightActiveLine: true,
  bracketColors: true,
  indentGuides: true,
  colorSwatches: true,
  valueSliders: true,
  autocomplete: true,
  formatOnSave: true,
  compileDelay: 300,
  aiEnabled: false,
  aiModel: "claude-sonnet-5-6",
  aiUpgradeModel: "claude-opus-5-6",
  aiEffort: "high",
  aiMaxTokens: 32000,
  aiTaskBudget: false,
  aiHistoryTurns: 6,
  aiPatchRetries: 1,
  aiFixAttempts: 3,
  aiMaxCalls: 6,
  aiPromptCache: true,
  aiSelfCheckRounds: 1,
  // 截帧时间点和备用时间点都避开整数秒和 0.5 秒的倍数：周期效果常在这些时刻回到起点，每秒一轮的圆环在第 1 秒只剩中心一个点（实测）
  aiCaptureTime: 1.3,
  // 备用时间点前后都有：一次性的效果可能很快结束，也可能很晚才出现
  aiCaptureBackupTimes: [0.37, 1.73, 3.19],
  aiFlatThreshold: 0.001,
  aiPrecheckRetries: 1,
  aiCaptureWidth: 512,
  aiCaptureQuality: 0.85,
  formulaView: false,
  courseMode: false,
  courseDir: "",
  shaderLibraryDir: "",
  mcpEnabled: false,
  autoCheckUpdates: true,
};

export const FONT_SIZE_RANGE = { min: 9, max: 32 };
export const UI_FONT_SIZE_RANGE = { min: 12, max: 18, default: 14 };

/** 思考强度：空字符串表示不传，用模型的默认值 */
export const AI_EFFORTS = ["", "low", "medium", "high", "xhigh", "max"] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];
export const AI_EFFORT_LABELS: Record<AiEffort, string> = {
  "": "默认",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "很高",
  max: "最高",
};

/** 助手面板里可以直接切换的模型；设置里填了别的模型名时也会出现在列表里 */
export const AI_MODEL_PRESETS: { id: string; label: string; hint: string }[] = [
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6", hint: "速度和效果平衡，日常改代码够用" },
  { id: "claude-opus-5-6", label: "Opus 5.6", hint: "更强，单价是 Sonnet 的 2 倍；API 账号要允许保留数据 30 天，否则会报错" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", hint: "最快最便宜，适合简单的小改动" },
  { id: "claude-fable-5-2", label: "Fable 5.2", hint: "最强也最贵，单价是 Sonnet 的 4 倍，复杂效果再用" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", hint: "上一版 Sonnet，单价和 5.6 一样" },
  { id: "claude-opus-5-5", label: "Opus 5.5", hint: "上一版 Opus，单价和 5.6 一样，不要求保留数据 30 天" },
];

/** 预设里的显示名；不在预设里的原样显示 */
export const modelLabel = (id: string) => AI_MODEL_PRESETS.find((p) => p.id === id)?.label ?? id;

/**
 * 「用大模型再试」用哪个模型。预设按从弱到强排（Haiku < Sonnet < Opus < Fable，同一系列里旧版排在新版前面）：
 * 设置里的升级模型比主模型强就用它；不比主模型强（比如主模型已经换成 Opus 或 Fable 5.2）就用比主模型强一档的预设（跳过旧版）；
 * 主模型已经是最强的，就用主模型再试一次。主模型不在预设里，比不出强弱，照设置用升级模型。
 */
export function retryModelFor(settings: Pick<EditorSettings, "aiModel" | "aiUpgradeModel">): string {
  const rank = (id: string) => RETRY_ORDER.indexOf(id);
  const main = rank(settings.aiModel);
  if (main < 0 || rank(settings.aiUpgradeModel) > main) return settings.aiUpgradeModel;
  return RETRY_ORDER.slice(main + 1).find((id) => !OLD_MODELS.includes(id)) ?? settings.aiModel;
}

const RETRY_ORDER = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-5-6", "claude-opus-5-5", "claude-opus-5-6", "claude-fable-5-2"];
/** 有同价新版的旧模型：可以手动选，自动升级时不选 */
const OLD_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5"];
/** 上限是这一代模型的最大输出（128K）。请求不是流式的，写满要等很久，Rust 侧的超时按 max_tokens 放宽（128000 对应 1 小时） */
export const AI_MAX_TOKENS_RANGE = { min: 1024, max: 128000 };
export const AI_HISTORY_RANGE = { min: 0, max: 20 };
export const AI_PATCH_RETRY_RANGE = { min: 0, max: 3 };
export const AI_FIX_RANGE = { min: 0, max: 5 };
export const AI_MAX_CALLS_RANGE = { min: 1, max: 12 };
export const AI_SELF_CHECK_RANGE = { min: 0, max: 3 };
export const AI_CAPTURE_TIME_RANGE = { min: 0, max: 600 };
/** 备用时间点最多几个：每个都要多画一帧 */
export const AI_BACKUP_TIMES_MAX = 8;
export const AI_FLAT_THRESHOLD_RANGE = { min: 0, max: 0.05 };
export const AI_PRECHECK_RETRY_RANGE = { min: 0, max: 3 };
export const AI_CAPTURE_WIDTH_RANGE = { min: 128, max: 1568 };
export const AI_CAPTURE_QUALITY_RANGE = { min: 0.5, max: 0.95 };
/** AI 助手面板占编辑区高度的比例（拖动面板上沿调整，和分栏比例一样存在配置里） */
export const AI_PANEL_RATIO = { min: 0.15, max: 0.7, default: 0.38 };
/**
 * 公式浮窗（像素）。拖动时不能小于 minWidth × minHeight；没拖过时贴着主窗口底边，左、右、下各留 margin，
 * 高度是主窗口的 heightRatio，但不小于 defaultMinHeight。宽度不到 sideBySide 时，依赖图的内容面板从右边放到图的下面
 */
export const FORMULA_WINDOW = { minWidth: 300, minHeight: 280, margin: 24, heightRatio: 0.4, defaultMinHeight: 360, sideBySide: 640 };

/** 公式浮窗的位置和大小（像素，相对主窗口左上角） */
export interface FormulaRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 依赖图里内容面板的大小：在图的右边时是宽度（像素），放到图的下面时是占的高度比例。没有拖过的是 null */
export interface FormulaDetail {
  width: number | null;
  ratio: number | null;
}

/** 公式浮窗的页签：依赖图是主视图，逐行是调试视图 */
export type FormulaTab = "graph" | "rows";

/** 中文注释用的回退字体放在最后，保证等宽英文 + 清晰的中文。 */
const FALLBACK_STACK = '"Cascadia Mono", Consolas, "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", monospace';

export function fontStack(family: string): string {
  const preset = FONT_PRESETS.find((p) => p.id === family);
  const primary = preset ? preset.css : family.includes(",") ? family : `"${family.replace(/"/g, "")}"`;
  return `${primary}, ${FALLBACK_STACK}`;
}

/**
 * 判断系统里是否装了某个字体：分别用 "目标字体, 基准字体" 和纯基准字体量同一段文字，
 * 宽度不同说明目标字体生效了。内置字体直接视为可用。
 */
export function isFontAvailable(family: string): boolean {
  const preset = FONT_PRESETS.find((p) => p.id === family);
  if (preset?.bundled) return true;
  const names = (preset ? preset.css : `"${family}"`).split(",").map((s) => s.trim());
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return true;
  const sample = "mmmmmmmmmmlli10OO@#==>";
  return ["monospace", "serif", "sans-serif"].some((base) => {
    ctx.font = `72px ${base}`;
    const baseline = ctx.measureText(sample).width;
    return names.some((name) => {
      ctx.font = `72px ${name}, ${base}`;
      return ctx.measureText(sample).width !== baseline;
    });
  });
}

const clampNum = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(v, min), max) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** 备用时间点：丢掉不是数字、超出范围的，最多留 AI_BACKUP_TIMES_MAX 个 */
const cleanTimes = (times: unknown[]) =>
  times
    .filter((t): t is number => typeof t === "number" && t >= AI_CAPTURE_TIME_RANGE.min && t <= AI_CAPTURE_TIME_RANGE.max)
    .slice(0, AI_BACKUP_TIMES_MAX);

/** 设置面板里手填的备用时间点：逗号或空格分隔的秒数，填错的丢掉 */
export const parseTimes = (text: string) =>
  cleanTimes(
    text
      .split(/[\s,，、]+/)
      .filter(Boolean)
      .map(Number),
  );

export function sanitizeSettings(value: unknown): EditorSettings {
  const d = DEFAULT_SETTINGS;
  if (!value || typeof value !== "object") return { ...d };
  const r = value as Record<string, unknown>;
  return {
    theme: typeof r.theme === "string" && THEMES.some((t) => t.id === r.theme) ? r.theme : d.theme,
    fontFamily: typeof r.fontFamily === "string" && r.fontFamily.trim() ? r.fontFamily.trim() : d.fontFamily,
    fontSize: Math.round(clampNum(r.fontSize, FONT_SIZE_RANGE.min, FONT_SIZE_RANGE.max, d.fontSize)),
    uiFontSize: Math.round(clampNum(r.uiFontSize, UI_FONT_SIZE_RANGE.min, UI_FONT_SIZE_RANGE.max, d.uiFontSize)),
    titleGradient: bool(r.titleGradient, d.titleGradient),
    lineHeight: Math.round(clampNum(r.lineHeight, 1.1, 2.4, d.lineHeight) * 10) / 10,
    ligatures: bool(r.ligatures, d.ligatures),
    tabSize: [2, 4, 8].includes(r.tabSize as number) ? (r.tabSize as number) : d.tabSize,
    wordWrap: bool(r.wordWrap, d.wordWrap),
    lineNumbers: bool(r.lineNumbers, d.lineNumbers),
    highlightActiveLine: bool(r.highlightActiveLine, d.highlightActiveLine),
    bracketColors: bool(r.bracketColors, d.bracketColors),
    indentGuides: bool(r.indentGuides, d.indentGuides),
    colorSwatches: bool(r.colorSwatches, d.colorSwatches),
    valueSliders: bool(r.valueSliders, d.valueSliders),
    autocomplete: bool(r.autocomplete, d.autocomplete),
    formatOnSave: bool(r.formatOnSave, d.formatOnSave),
    compileDelay: Math.round(clampNum(r.compileDelay, 50, 3000, d.compileDelay)),
    aiEnabled: bool(r.aiEnabled, d.aiEnabled),
    aiModel: typeof r.aiModel === "string" && r.aiModel.trim() ? r.aiModel.trim() : d.aiModel,
    aiUpgradeModel: typeof r.aiUpgradeModel === "string" && r.aiUpgradeModel.trim() ? r.aiUpgradeModel.trim() : d.aiUpgradeModel,
    aiEffort: AI_EFFORTS.includes(r.aiEffort as AiEffort) ? (r.aiEffort as AiEffort) : d.aiEffort,
    aiMaxTokens: Math.round(clampNum(r.aiMaxTokens, AI_MAX_TOKENS_RANGE.min, AI_MAX_TOKENS_RANGE.max, d.aiMaxTokens)),
    aiTaskBudget: bool(r.aiTaskBudget, d.aiTaskBudget),
    aiHistoryTurns: Math.round(clampNum(r.aiHistoryTurns, AI_HISTORY_RANGE.min, AI_HISTORY_RANGE.max, d.aiHistoryTurns)),
    aiPatchRetries: Math.round(clampNum(r.aiPatchRetries, AI_PATCH_RETRY_RANGE.min, AI_PATCH_RETRY_RANGE.max, d.aiPatchRetries)),
    aiFixAttempts: Math.round(clampNum(r.aiFixAttempts, AI_FIX_RANGE.min, AI_FIX_RANGE.max, d.aiFixAttempts)),
    aiMaxCalls: Math.round(clampNum(r.aiMaxCalls, AI_MAX_CALLS_RANGE.min, AI_MAX_CALLS_RANGE.max, d.aiMaxCalls)),
    aiPromptCache: bool(r.aiPromptCache, d.aiPromptCache),
    aiSelfCheckRounds: Math.round(clampNum(r.aiSelfCheckRounds, AI_SELF_CHECK_RANGE.min, AI_SELF_CHECK_RANGE.max, d.aiSelfCheckRounds)),
    aiCaptureTime: clampNum(r.aiCaptureTime, AI_CAPTURE_TIME_RANGE.min, AI_CAPTURE_TIME_RANGE.max, d.aiCaptureTime),
    aiCaptureBackupTimes: Array.isArray(r.aiCaptureBackupTimes) ? cleanTimes(r.aiCaptureBackupTimes) : d.aiCaptureBackupTimes,
    aiFlatThreshold: clampNum(r.aiFlatThreshold, AI_FLAT_THRESHOLD_RANGE.min, AI_FLAT_THRESHOLD_RANGE.max, d.aiFlatThreshold),
    aiPrecheckRetries: Math.round(clampNum(r.aiPrecheckRetries, AI_PRECHECK_RETRY_RANGE.min, AI_PRECHECK_RETRY_RANGE.max, d.aiPrecheckRetries)),
    aiCaptureWidth: Math.round(clampNum(r.aiCaptureWidth, AI_CAPTURE_WIDTH_RANGE.min, AI_CAPTURE_WIDTH_RANGE.max, d.aiCaptureWidth)),
    aiCaptureQuality:
      Math.round(clampNum(r.aiCaptureQuality, AI_CAPTURE_QUALITY_RANGE.min, AI_CAPTURE_QUALITY_RANGE.max, d.aiCaptureQuality) * 100) / 100,
    formulaView: bool(r.formulaView, d.formulaView),
    courseMode: bool(r.courseMode, d.courseMode),
    mcpEnabled: bool(r.mcpEnabled, d.mcpEnabled),
    autoCheckUpdates: bool(r.autoCheckUpdates, d.autoCheckUpdates),
    courseDir: typeof r.courseDir === "string" ? r.courseDir.trim() : d.courseDir,
    shaderLibraryDir: typeof r.shaderLibraryDir === "string" ? r.shaderLibraryDir.trim() : d.shaderLibraryDir,
  };
}

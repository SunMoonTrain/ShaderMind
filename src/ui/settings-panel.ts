import { open } from "../dialogs";
import { deleteKey, keyStatus, saveKey } from "../ai/api";
import { THEMES, applyUiFontSize } from "../editor/themes";
import {
  AI_BACKUP_TIMES_MAX,
  AI_EFFORTS,
  AI_EFFORT_LABELS,
  type AiEffort,
  AI_CAPTURE_QUALITY_RANGE,
  AI_CAPTURE_WIDTH_RANGE,
  AI_CAPTURE_TIME_RANGE,
  AI_FIX_RANGE,
  AI_FLAT_THRESHOLD_RANGE,
  AI_HISTORY_RANGE,
  AI_MAX_CALLS_RANGE,
  AI_PRECHECK_RETRY_RANGE,
  AI_SELF_CHECK_RANGE,
  AI_MAX_TOKENS_RANGE,
  AI_PATCH_RETRY_RANGE,
  DEFAULT_SETTINGS,
  FONT_PRESETS,
  FONT_SIZE_RANGE,
  fontStack,
  isFontAvailable,
  parseTimes,
  UI_FONT_SIZE_RANGE,
  type EditorSettings,
} from "../settings";
import { openReleasePage, updateText, type UpdateChecker } from "../updates";
import { icon } from "./icons";

type Change = Partial<EditorSettings>;

/** 设置面板左侧的页签：按功能分组，每页一屏左右 */
export type SettingsTab = "appearance" | "editor" | "ai" | "features" | "shortcuts" | "about";

export const SETTINGS_TABS: { id: SettingsTab; label: string; icon: string }[] = [
  { id: "appearance", label: "外观", icon: "appearance" },
  { id: "editor", label: "编辑器", icon: "edit" },
  { id: "ai", label: "AI 助手", icon: "ai" },
  { id: "features", label: "功能", icon: "features" },
  { id: "shortcuts", label: "快捷键", icon: "keyboard" },
  { id: "about", label: "关于", icon: "about" },
];

const TOGGLES: { key: keyof EditorSettings; label: string; hint: string }[] = [
  { key: "autocomplete", label: "自动补全", hint: "输入时提示内置函数、uniform、代码片段和你自己定义的函数" },
  {
    key: "formatOnSave",
    label: "保存时格式化",
    hint: "Ctrl+S 保存前整理代码：大括号另起一行、运算符两边加空格、重算缩进（Rider 风格）。只改空白，Ctrl+Z 可撤销；Shift+Alt+F 随时手动格式化。课程模式里只整理 TODO 区",
  },
  { key: "lineNumbers", label: "行号", hint: "在左侧显示行号" },
  { key: "highlightActiveLine", label: "高亮当前行", hint: "给光标所在行加一层底色" },
  { key: "bracketColors", label: "括号配对着色", hint: "按嵌套层级给括号上不同颜色" },
  { key: "indentGuides", label: "缩进参考线", hint: "显示每层缩进的竖线" },
  { key: "colorSwatches", label: "颜色色块", hint: "在分量全在 0..1 之内的 vec3(…) / vec4(…) 前显示色块，点击可取色" },
  { key: "valueSliders", label: "数值滑条", hint: "单击数字弹出滑条（直接打字还是改数字），单击 vec2(…) 弹出二维调节板，单击颜色 vec3 / vec4 弹出取色板，拖动时画面实时更新" },
];

export const SHORTCUTS: [string, string][] = [
  ["Ctrl+Shift+P / F1", "命令面板"],
  ["Ctrl+,", "设置"],
  ["Ctrl+S / Ctrl+Shift+S", "保存 / 另存为"],
  ["Ctrl+Z", "撤销"],
  ["Ctrl+Y / Ctrl+Shift+Z", "重做"],
  ["Ctrl+O", "打开文件"],
  ["Ctrl+D", "选中下一个相同内容（多光标）"],
  ["Ctrl+Shift+L", "选中所有相同内容"],
  ["Alt+单击", "添加光标"],
  ["Ctrl+Alt+↑ / ↓", "在上 / 下一行添加光标"],
  ["Shift+Alt+拖动", "列选择"],
  ["Alt+拖动数字", "左右拖动调整数值（再按 Shift 精调）"],
  ["Alt+↑ / ↓", "上下移动行"],
  ["Shift+Alt+↑ / ↓", "向上 / 下复制行"],
  ["Ctrl+Shift+K", "删除行"],
  ["Ctrl+/", "切换注释"],
  ["Shift+Alt+F / Ctrl+Alt+L", "格式化代码"],
  ["Ctrl+] / Ctrl+[", "增加 / 减少缩进"],
  ["Ctrl+F / Ctrl+H", "查找 / 替换"],
  ["Ctrl+G", "跳转到行"],
  ["Ctrl+Shift+[ / ]", "折叠 / 展开代码块"],
  ["Ctrl+Space", "手动触发补全"],
  ["Ctrl+= / Ctrl+- / Ctrl+0", "放大 / 缩小 / 重置代码字号（也可 Ctrl+滚轮）"],
  ["Ctrl+Alt+= / Ctrl+Alt+- / Ctrl+Alt+0", "放大 / 缩小 / 恢复默认界面字号"],
  ["F8", "跳到下一个错误"],
  ["空格（焦点不在编辑器）", "暂停 / 继续时间"],
  ["Ctrl+R", "时间归零"],
];

const PREVIEW = `// 字体预览：连字 != >= -> 与中文注释
float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * 设置面板：所有修改即时生效（通过 onChange 回调），无需"应用"按钮。
 */
export class SettingsPanel {
  private root: HTMLElement | null = null;
  private settings: EditorSettings = { ...DEFAULT_SETTINGS };
  private fontAvailability = new Map<string, boolean>();
  private restoreFocus: HTMLElement | null = null;
  /** 系统凭据存储里有没有密钥，只在 AI 助手开启时去查 */
  private keyState: { saved: boolean | null; error: string } = { saved: null, error: "" };
  /** 当前页签；关掉再打开时停在上次看的那页 */
  private tab: SettingsTab = "appearance";

  constructor(
    private readonly onChange: (change: Change) => void,
    /** 「让 Claude 连进来」现在的状态，写在开关旁边 */
    private readonly mcpStatus: () => string,
    private readonly updates: UpdateChecker | null,
  ) {}

  get isOpen(): boolean {
    return this.root !== null;
  }

  get currentTab(): SettingsTab {
    return this.tab;
  }

  /** tab 不传就停在上次的页签 */
  open(settings: EditorSettings, tab?: SettingsTab): void {
    this.settings = { ...settings };
    if (settings.aiEnabled) void this.refreshKeyState();
    if (tab && tab !== this.tab) {
      this.tab = tab;
      this.root?.querySelector(".settings-body")?.scrollTo(0, 0);
    }
    if (this.root) return this.render();
    this.restoreFocus = document.activeElement as HTMLElement | null;

    const root = el("div", "overlay settings-overlay");
    root.addEventListener("mousedown", (e) => {
      if (e.target === root) this.close();
    });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
    document.body.appendChild(root);
    this.root = root;
    this.render();
    root.querySelector<HTMLElement>(".settings")?.focus();
  }

  /** 外部（比如 Ctrl+= 缩放字号）改了设置时同步面板显示 */
  sync(settings: EditorSettings): void {
    this.settings = { ...settings };
    if (this.root) this.render();
  }

  /** 有人连进来过、开不起来：只换那行小字，不重绘面板 */
  refreshMcpStatus(): void {
    const line = this.root?.querySelector("#mcp-status");
    if (line) line.textContent = this.mcpStatus();
  }

  /** 查更新的状态变了：只换那一行，不重绘面板 */
  refreshUpdates(): void {
    this.root?.querySelector("#update-row")?.replaceWith(this.updateRow());
  }

  close(): void {
    this.root?.remove();
    this.root = null;
    this.restoreFocus?.focus?.();
  }

  private change(change: Change): void {
    Object.assign(this.settings, change);
    this.onChange(change);
    this.render();
  }

  /** 拖滑块时每一下都生效，但不重绘面板（重绘会把正在拖的滑块换掉）；松手时 change 再重绘一次 */
  private live(change: Change): void {
    Object.assign(this.settings, change);
    this.onChange(change);
  }

  private fontOk(id: string): boolean {
    if (!this.fontAvailability.has(id)) this.fontAvailability.set(id, isFontAvailable(id));
    return this.fontAvailability.get(id)!;
  }

  private render(): void {
    const root = this.root!;
    const scrollTop = root.querySelector(".settings-body")?.scrollTop ?? 0;
    const s = this.settings;
    root.innerHTML = "";

    const panel = el("div", "settings");
    panel.tabIndex = -1;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "设置");

    const header = el("div", "settings-header");
    header.append(el("h2", "", "设置"));
    const closeBtn = el("button", "icon-btn");
    closeBtn.title = "关闭 (Esc)";
    closeBtn.innerHTML = icon("close");
    closeBtn.addEventListener("click", () => this.close());
    header.append(closeBtn);

    const main = el("div", "settings-main");
    const body = el("div", "settings-body");
    body.id = "settings-tabpanel";
    body.setAttribute("role", "tabpanel");
    body.setAttribute("aria-labelledby", `settings-tab-${this.tab}`);
    body.tabIndex = -1;
    body.append(...this.tabSections(s));
    main.append(this.tabNav(), body);

    const footer = el("div", "settings-footer");
    const reset = el("button", "btn", "恢复默认设置");
    reset.addEventListener("click", () => this.change({ ...DEFAULT_SETTINGS }));
    const done = el("button", "btn primary", "完成");
    done.addEventListener("click", () => this.close());
    footer.append(el("span", "settings-note", "修改即时生效并自动保存"), reset, done);

    panel.append(header, main, footer);
    root.append(panel);
    body.scrollTop = scrollTop;
  }

  private tabSections(s: EditorSettings): HTMLElement[] {
    switch (this.tab) {
      case "appearance":
        return [this.themeSection(s), this.interfaceSection(s), this.fontSection(s)];
      case "editor":
        return [this.editingSection(s), this.compileSection(s)];
      case "ai":
        return this.aiSections(s);
      case "features":
        return [this.formulaSection(s), this.courseSection(s), this.mcpSection(s)];
      case "shortcuts":
        return [this.shortcutSection()];
      case "about":
        return [this.aboutSection(s)];
    }
  }

  private setTab(tab: SettingsTab, focus = false): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.root!.querySelector(".settings-body")!.scrollTop = 0;
    this.render();
    if (focus) this.root!.querySelector<HTMLElement>(`#settings-tab-${tab}`)?.focus();
  }

  /** 左侧竖排页签：上下方向键 / Home / End 切换（WAI-ARIA 的 tablist 键盘约定） */
  private tabNav(): HTMLElement {
    const nav = el("nav", "settings-nav");
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-orientation", "vertical");
    nav.setAttribute("aria-label", "设置分类");
    for (const t of SETTINGS_TABS) {
      const on = t.id === this.tab;
      const btn = el("button", "settings-nav-item" + (on ? " on" : ""));
      btn.id = `settings-tab-${t.id}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(on));
      btn.setAttribute("aria-controls", "settings-tabpanel");
      btn.tabIndex = on ? 0 : -1;
      btn.innerHTML = icon(t.icon);
      btn.append(el("span", "", t.label));
      btn.addEventListener("click", () => this.setTab(t.id));
      nav.append(btn);
    }
    nav.addEventListener("keydown", (e) => {
      const i = SETTINGS_TABS.findIndex((t) => t.id === this.tab);
      const n = SETTINGS_TABS.length;
      const next =
        e.key === "ArrowDown" ? (i + 1) % n
        : e.key === "ArrowUp" ? (i - 1 + n) % n
        : e.key === "Home" ? 0
        : e.key === "End" ? n - 1
        : -1;
      if (next < 0) return;
      e.preventDefault();
      this.setTab(SETTINGS_TABS[next].id, true);
    });
    return nav;
  }

  private section(title: string): HTMLElement {
    const sec = el("section", "settings-section");
    sec.append(el("h3", "", title));
    return sec;
  }

  private row(label: string, hint: string | null, control: HTMLElement): HTMLElement {
    const row = el("div", "settings-row");
    const text = el("div", "settings-label");
    text.append(el("div", "settings-title", label));
    if (hint) text.append(el("div", "settings-hint", hint));
    row.append(text, control);
    return row;
  }

  private toggle(value: boolean, onToggle: (v: boolean) => void, disabled = false): HTMLElement {
    const btn = el("button", "switch" + (value ? " on" : ""));
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-checked", String(value));
    btn.disabled = disabled;
    btn.append(el("span", "switch-knob"));
    btn.addEventListener("click", () => onToggle(!value));
    return btn;
  }

  /** onInput 在松手（change）时提交；onLive 在拖动的每一下调用（不重绘面板，滑块不会被换掉） */
  private slider(
    value: number,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
    onInput: (v: number) => void,
    onLive?: (v: number) => void,
  ): HTMLElement {
    const wrap = el("div", "slider");
    const range = el("input") as HTMLInputElement;
    range.type = "range";
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(value);
    const out = el("span", "slider-value", fmt(value));
    range.addEventListener("input", () => {
      out.textContent = fmt(Number(range.value));
      range.style.setProperty("--p", `${((Number(range.value) - min) / (max - min)) * 100}%`);
      onLive?.(Number(range.value));
    });
    range.addEventListener("change", () => onInput(Number(range.value)));
    range.style.setProperty("--p", `${((value - min) / (max - min)) * 100}%`);
    wrap.append(range, out);
    return wrap;
  }

  private themeSection(s: EditorSettings): HTMLElement {
    const sec = this.section("配色主题");
    const grid = el("div", "theme-grid");
    for (const theme of THEMES) {
      const card = el("button", "theme-card" + (theme.id === s.theme ? " selected" : ""));
      const prev = el("div", "theme-preview");
      // 预览卡带上主题 id：卡片里的变量就是那套主题的颜色（见 theme.css），色条引用语法高亮的变量
      prev.dataset.theme = theme.id;
      const lines: [string, number][][] = [
        [["keyword", 22], ["type", 26], ["function", 30]],
        [["qualifier", 18], ["variable", 34], ["number", 14]],
        [["comment", 60]],
        [["builtin-fn", 26], ["uniform", 22], ["string", 18]],
      ];
      lines.forEach((segs, i) => {
        const line = el("div", "tp-line");
        if (i % 2) line.classList.add("indent");
        for (const [token, w] of segs) {
          const bar = el("span");
          bar.style.background = `var(--syn-${token})`;
          bar.style.width = `${w}%`;
          line.append(bar);
        }
        prev.append(line);
      });
      const name = el("div", "theme-name");
      name.append(el("span", "", theme.name));
      if (theme.id === s.theme) name.insertAdjacentHTML("beforeend", icon("check", 14));
      card.append(prev, name);
      card.addEventListener("click", () => this.change({ theme: theme.id }));
      grid.append(card);
    }
    sec.append(grid);
    return sec;
  }

  private interfaceSection(s: EditorSettings): HTMLElement {
    const sec = this.section("界面");
    const r = UI_FONT_SIZE_RANGE;
    sec.append(
      this.row(
        "界面字号",
        "界面文字和图标一起缩放，和代码字号互不影响。快捷键 Ctrl+Alt+= / - / 0",
        this.slider(
          s.uiFontSize,
          r.min,
          r.max,
          1,
          (v) => `${v}px`,
          (v) => this.change({ uiFontSize: v }),
          (v) => {
            applyUiFontSize(v);
            this.live({ uiFontSize: v });
          },
        ),
      ),
    );
    sec.append(
      this.row(
        "标题栏渐变",
        "顶栏左边叠一层当前文件的代表色（取自缩略图），换文件时跟着变",
        this.toggle(s.titleGradient, (v) => this.change({ titleGradient: v })),
      ),
    );
    return sec;
  }

  private fontSection(s: EditorSettings): HTMLElement {
    const sec = this.section("代码字体");

    // 字体选择：预设 + 自定义
    const isPreset = FONT_PRESETS.some((p) => p.id === s.fontFamily);
    const fontBox = el("div", "font-picker");
    const select = el("select", "select") as HTMLSelectElement;
    for (const p of FONT_PRESETS) {
      const ok = this.fontOk(p.id);
      const opt = el("option", "", p.id + (p.bundled ? "（内置）" : ok ? "" : "（未安装）")) as HTMLOptionElement;
      opt.value = p.id;
      opt.selected = p.id === s.fontFamily;
      select.append(opt);
    }
    const custom = el("option", "", "自定义…") as HTMLOptionElement;
    custom.value = "__custom";
    custom.selected = !isPreset;
    select.append(custom);
    fontBox.append(select);

    const customInput = el("input", "text-input") as HTMLInputElement;
    customInput.placeholder = "输入字体名，如 Monaspace Neon";
    customInput.value = isPreset ? "" : s.fontFamily;
    customInput.hidden = isPreset;
    customInput.addEventListener("change", () => {
      const v = customInput.value.trim();
      if (v) this.change({ fontFamily: v });
    });
    fontBox.append(customInput);

    select.addEventListener("change", () => {
      if (select.value === "__custom") {
        customInput.hidden = false;
        customInput.focus();
      } else {
        const preset = FONT_PRESETS.find((p) => p.id === select.value)!;
        // 换到不带连字的字体时顺手关掉连字开关的意义不大，保留用户选择
        this.change({ fontFamily: preset.id });
      }
    });

    const status = el("div", "settings-hint");
    const ok = this.fontOk(s.fontFamily);
    status.textContent = ok ? "" : `系统里没有找到「${s.fontFamily}」，正在使用回退字体。`;
    status.classList.toggle("warn", !ok);
    fontBox.append(status);
    sec.append(this.row("字体", "中文会自动回退到微软雅黑", fontBox));

    // 字号：和界面字号一样是滑动条，拖动时编辑器和下面的字体预览即时跟着变
    sec.append(
      this.row(
        "代码字号",
        "也可以用 Ctrl+滚轮 或 Ctrl+= / - / 0",
        this.slider(
          s.fontSize,
          FONT_SIZE_RANGE.min,
          FONT_SIZE_RANGE.max,
          1,
          (v) => `${v}px`,
          (v) => this.change({ fontSize: v }),
          (v) => {
            this.live({ fontSize: v });
            const preview = this.root?.querySelector<HTMLElement>(".font-preview");
            if (preview) preview.style.fontSize = `${v}px`;
          },
        ),
      ),
    );

    // 长行怎么显示：折下来（续行和这一行的缩进对齐）还是不折、出横向滚动条
    const wrapSeg = el("div", "segmented segmented-text");
    for (const [wrap, label] of [[true, "折行"], [false, "横向滚动"]] as const) {
      const b = el("button", wrap === s.wordWrap ? "on" : "", label);
      b.setAttribute("aria-pressed", String(wrap === s.wordWrap));
      b.addEventListener("click", () => this.change({ wordWrap: wrap }));
      wrapSeg.append(b);
    }
    sec.append(this.row("长行", s.wordWrap ? "在编辑区宽度处折下来，续行和这一行的缩进对齐" : "不折行，超出编辑区宽度时出现横向滚动条", wrapSeg));

    sec.append(
      this.row(
        "行高",
        null,
        this.slider(s.lineHeight, 1.1, 2.4, 0.1, (v) => v.toFixed(1), (v) => this.change({ lineHeight: Math.round(v * 10) / 10 })),
      ),
    );

    const preset = FONT_PRESETS.find((p) => p.id === s.fontFamily);
    sec.append(
      this.row(
        "连字",
        preset && !preset.ligatures ? "当前字体不含连字字形，开了也没有效果" : "把 != >= -> 等组合显示为一个字形",
        this.toggle(s.ligatures, (v) => this.change({ ligatures: v })),
      ),
    );

    const preview = el("pre", "font-preview", PREVIEW);
    preview.style.fontFamily = fontStack(s.fontFamily);
    preview.style.fontSize = `${s.fontSize}px`;
    preview.style.lineHeight = String(s.lineHeight);
    preview.style.fontFeatureSettings = s.ligatures ? '"calt" 1, "liga" 1' : '"calt" 0, "liga" 0';
    sec.append(preview);
    return sec;
  }

  private editingSection(s: EditorSettings): HTMLElement {
    const sec = this.section("编辑");
    const seg = el("div", "segmented");
    for (const n of [2, 4, 8]) {
      const b = el("button", n === s.tabSize ? "on" : "", String(n));
      b.addEventListener("click", () => this.change({ tabSize: n }));
      seg.append(b);
    }
    sec.append(this.row("缩进宽度", "按 Tab 时插入的空格数", seg));
    for (const t of TOGGLES) {
      sec.append(this.row(t.label, t.hint, this.toggle(s[t.key] as boolean, (v) => this.change({ [t.key]: v }))));
    }
    return sec;
  }

  private compileSection(s: EditorSettings): HTMLElement {
    const sec = this.section("编译");
    sec.append(
      this.row(
        "自动编译延迟",
        "停止输入多久之后重新编译",
        this.slider(s.compileDelay, 50, 2000, 50, (v) => `${v} ms`, (v) => this.change({ compileDelay: v })),
      ),
    );
    return sec;
  }

  /** 数字输入框：失焦或回车时提交，超出范围的值由 sanitizeSettings 收敛 */
  private numberField(value: number, min: number, max: number, step: number, onCommit: (v: number) => void): HTMLElement {
    const input = el("input", "text-input num-input") as HTMLInputElement;
    input.type = "number";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.addEventListener("change", () => {
      const v = Number(input.value);
      if (Number.isFinite(v) && input.value.trim()) onCommit(v);
      else input.value = String(value);
    });
    return input;
  }

  private async refreshKeyState(): Promise<void> {
    try {
      this.keyState = { saved: await keyStatus(), error: "" };
    } catch (err) {
      this.keyState = { saved: null, error: `无法访问系统凭据存储：${String(err)}` };
    }
    if (this.root) this.render();
  }

  private keyControl(): HTMLElement {
    const box = el("div", "key-box");
    const { saved, error } = this.keyState;

    const status = el("div", "settings-hint");
    status.textContent = error || (saved === null ? "正在读取…" : saved ? "已保存" : "还没有设置");
    status.classList.toggle("warn", !!error || saved === false);

    const row = el("div", "key-row");
    const input = el("input", "text-input") as HTMLInputElement;
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = saved ? "输入新密钥可替换" : "sk-ant-…";
    const save = el("button", "btn", "保存");
    const remove = el("button", "btn", "删除");
    remove.disabled = !saved;

    const run = async (action: () => Promise<void>) => {
      save.disabled = remove.disabled = true;
      try {
        await action();
        await this.refreshKeyState();
      } catch (err) {
        this.keyState = { ...this.keyState, error: String(err) };
        this.render();
      }
    };
    const commit = () => {
      const key = input.value.trim();
      if (key) void run(() => saveKey(key));
    };
    save.addEventListener("click", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") commit();
    });
    remove.addEventListener("click", () => void run(deleteKey));

    row.append(input, save, remove);
    box.append(row, status);
    return box;
  }

  /** AI 页：开关和模型 / 调用与重试 / 截帧自检 三组；关掉助手时只剩开关 */
  private aiSections(s: EditorSettings): HTMLElement[] {
    const sec = this.section("助手与模型");
    sec.append(
      this.row(
        "启用 AI 助手",
        "在编辑区下方显示助手面板，用一句话让 Claude 改代码。关闭时不显示面板，也不会联系 Claude",
        this.toggle(s.aiEnabled, (v) => {
          if (v) void this.refreshKeyState();
          this.change({ aiEnabled: v });
        }),
      ),
    );
    if (!s.aiEnabled) return [sec];

    sec.append(
      this.row(
        "API 密钥",
        "保存在系统凭据存储（Windows 凭据管理器或 macOS 钥匙串），保存后不再显示",
        this.keyControl(),
      ),
    );

    const modelField = (value: string, commit: (v: string) => void) => {
      const model = el("input", "text-input") as HTMLInputElement;
      model.value = value;
      model.spellcheck = false;
      model.addEventListener("change", () => {
        const v = model.value.trim();
        if (v) commit(v);
        else model.value = value;
      });
      return model;
    };
    sec.append(this.row("主模型", "修改、修复、自检都用这个模型", modelField(s.aiModel, (v) => this.change({ aiModel: v }))));
    sec.append(
      this.row(
        "升级模型",
        "点「用大模型再试」时用的模型（这次请求的修改、修复、自检都用它），只有手动点才用。它不比主模型强时（比如主模型也是 Opus 5.6），改用比主模型强一档的模型；主模型已经是 Fable 5.2 时就用主模型再试",
        modelField(s.aiUpgradeModel, (v) => this.change({ aiUpgradeModel: v })),
      ),
    );

    const effort = el("select", "select") as HTMLSelectElement;
    for (const value of AI_EFFORTS) {
      const option = el("option", "", AI_EFFORT_LABELS[value]) as HTMLOptionElement;
      option.value = value;
      option.selected = value === s.aiEffort;
      effort.append(option);
    }
    effort.addEventListener("change", () => this.change({ aiEffort: effort.value as AiEffort }));
    sec.append(
      this.row(
        "思考强度",
        "越高想得越久、越费 token，复杂效果更容易一次做对。「默认」不指定，用模型自己的默认值（Fable 5.2 和 Sonnet 5.5 是高，其余是中）。助手面板标题栏里也能切换；换了以后对话的缓存要重新写一次",
        effort,
      ),
    );
    sec.append(
      this.row(
        "提示词缓存",
        "工具定义、系统提示词和之前的对话缓存在服务器上：5 分钟内再用只算输入价的一小部分（Sonnet、Opus 约 0.05 倍），写入那一次算 1.25 倍。效果看面板里的「缓存读 / 写」和命中率",
        this.toggle(s.aiPromptCache, (v) => this.change({ aiPromptCache: v })),
      ),
    );

    const calls = this.section("调用与重试");
    calls.append(
      this.row(
        "单次回复上限",
        "每次调用的 max_tokens（含思考），最大 128000。只是上限，用不到的部分不花钱；回复被截断时调大。回复写完才一次性返回，上限调得很高时一次可能要等十几分钟，可以随时点「停止」",
        this.numberField(s.aiMaxTokens, AI_MAX_TOKENS_RANGE.min, AI_MAX_TOKENS_RANGE.max, 1000, (v) => this.change({ aiMaxTokens: v })),
      ),
    );
    calls.append(
      this.row(
        "任务预算",
        "把单次回复上限的 90% 作为预算告诉模型，它看得到还剩多少，会收着用、保证在上限内写出代码。适合思考强度开到「最高」时光思考就用完上限、什么都没写出来的情况；代价是想得少一些，效果可能变差。对 Fable、Opus、Haiku 和 Sonnet 5.6 生效，Sonnet 5.5 不生效",
        this.toggle(s.aiTaskBudget, (v) => this.change({ aiTaskBudget: v })),
      ),
    );
    calls.append(
      this.row(
        "保留对话轮数",
        "最多带这么多轮，只带每轮的要求和一句话说明，不带旧代码；满了一次去掉前面一半（开头不变，对话的缓存才读得到）。0 = 每次都不带历史",
        this.slider(s.aiHistoryTurns, AI_HISTORY_RANGE.min, AI_HISTORY_RANGE.max, 1, (v) => `${v} 轮`, (v) => this.change({ aiHistoryTurns: v })),
      ),
    );
    calls.append(
      this.row(
        "修改块对不上时重给",
        "模型给的修改块在代码里找不到或不唯一，或者写到一半超过单次回复上限时，整次修改都不应用，把原因回传给模型重给的次数；翻译结果没过本地检查时也按这个次数重给。0 = 不重给",
        this.slider(s.aiPatchRetries, AI_PATCH_RETRY_RANGE.min, AI_PATCH_RETRY_RANGE.max, 1, (v) => `${v} 次`, (v) => this.change({ aiPatchRetries: v })),
      ),
    );
    calls.append(
      this.row(
        "编译自动修复上限",
        "改完编译不过时，把报错回传给模型修的最多次数；还不行就停下，预览停在上一个能编译的版本。0 = 不自动修",
        this.slider(s.aiFixAttempts, AI_FIX_RANGE.min, AI_FIX_RANGE.max, 1, (v) => `${v} 次`, (v) => this.change({ aiFixAttempts: v })),
      ),
    );
    calls.append(
      this.row(
        "单次请求调用总上限",
        "一次请求里调用模型的总次数（修改、重给、修复、自检加起来）；到了上限就停下，代码保留在最后一版",
        this.slider(s.aiMaxCalls, AI_MAX_CALLS_RANGE.min, AI_MAX_CALLS_RANGE.max, 1, (v) => `${v} 次`, (v) => this.change({ aiMaxCalls: v })),
      ),
    );
    const frame = this.section("截帧自检");
    frame.append(
      this.row(
        "截帧自检轮数",
        "通过编译后按固定时间截一帧：先本地看是不是几乎全黑 / 全白 / 单色，再让模型对照要求自检，不符合就再改一轮。只动了注释和空白时不查（画面不会变）。0 = 关闭（本地预检也不做）",
        this.slider(s.aiSelfCheckRounds, AI_SELF_CHECK_RANGE.min, AI_SELF_CHECK_RANGE.max, 1, (v) => `${v} 轮`, (v) => this.change({ aiSelfCheckRounds: v })),
      ),
    );
    frame.append(
      this.row(
        "截帧时间点",
        "自检截帧时把 iTime 固定在这个秒数（鼠标当作没点过，日期也固定），同一份代码每次截出的画面相同。默认避开整数秒：周期效果常在整数秒回到起点",
        this.numberField(s.aiCaptureTime, AI_CAPTURE_TIME_RANGE.min, AI_CAPTURE_TIME_RANGE.max, 0.1, (v) => this.change({ aiCaptureTime: v })),
      ),
    );
    const backupTimes = el("input", "text-input") as HTMLInputElement;
    backupTimes.value = s.aiCaptureBackupTimes.join(", ");
    backupTimes.spellcheck = false;
    backupTimes.addEventListener("change", () => this.change({ aiCaptureBackupTimes: parseTimes(backupTimes.value) }));
    frame.append(
      this.row(
        "预检备用时间点",
        `上面这个时间点判为单色时，再依次看这些秒数（逗号分隔，最多 ${AI_BACKUP_TIMES_MAX} 个），不花额度：有一个不是单色就用那一帧继续，都是才算没通过。周期效果可能正好在一轮的开头，一次性的效果可能已经结束。留空 = 不看`,
        backupTimes,
      ),
    );
    frame.append(
      this.row(
        "本地预检阈值",
        "截帧的颜色方差（R、G、B 里最大的那个）低于它就判为单色（几乎全黑 / 全白 / 一种颜色），不用调用模型；每张自检截图下面都写着这个数，误判时对照调整",
        this.numberField(s.aiFlatThreshold, AI_FLAT_THRESHOLD_RANGE.min, AI_FLAT_THRESHOLD_RANGE.max, 0.0005, (v) => this.change({ aiFlatThreshold: v })),
      ),
    );
    frame.append(
      this.row(
        "本地预检打回次数",
        "所有时间点都判为单色时，把这句话回传给模型重改的最多次数（每次算一次调用，不占自检轮数）；还不行就停下。0 = 不打回，只提示",
        this.slider(s.aiPrecheckRetries, AI_PRECHECK_RETRY_RANGE.min, AI_PRECHECK_RETRY_RANGE.max, 1, (v) => `${v} 次`, (v) => this.change({ aiPrecheckRetries: v })),
      ),
    );
    frame.append(
      this.row(
        "截帧宽度",
        "发给模型的截图宽度（像素，「附上当前画面」和截帧自检都用它），高度按预览比例；画布比它窄时不放大",
        this.numberField(s.aiCaptureWidth, AI_CAPTURE_WIDTH_RANGE.min, AI_CAPTURE_WIDTH_RANGE.max, 64, (v) => this.change({ aiCaptureWidth: v })),
      ),
    );
    frame.append(
      this.row(
        "截帧 JPEG 质量",
        "截图压成 JPEG 发送，越低越省额度、细节越糊",
        this.slider(
          Math.round(s.aiCaptureQuality * 100),
          AI_CAPTURE_QUALITY_RANGE.min * 100,
          AI_CAPTURE_QUALITY_RANGE.max * 100,
          5,
          (v) => `${v}%`,
          (v) => this.change({ aiCaptureQuality: v / 100 }),
        ),
      ),
    );
    return [sec, calls, frame];
  }

  private formulaSection(s: EditorSettings): HTMLElement {
    const sec = this.section("公式视图");
    sec.append(
      this.row(
        "启用公式视图",
        "工具栏多一个「公式」按钮，点它打开公式浮窗：依赖图看像素颜色由哪几部分组成，逐行页签里光标停在哪条赋值，哪行公式就亮，点「探针」把这个量画到预览里。关闭时没有这个按钮，也不加载解析器",
        this.toggle(s.formulaView, (v) => this.change({ formulaView: v })),
      ),
    );
    return sec;
  }

  private courseSection(s: EditorSettings): HTMLElement {
    const sec = this.section("课程模式");
    sec.append(
      this.row(
        "启用课程模式",
        "工具栏多一个「课程」按钮：一套台阶式的 shader 课程，每节有讲解、填空和从零挑战，判定在本地完成，不调用 AI。关闭时没有入口，也不扫描课程文件夹",
        this.toggle(s.courseMode, (v) => this.change({ courseMode: v })),
      ),
    );
    if (!s.courseMode) return sec;

    sec.append(
      this.row(
        "课程文件夹",
        "里面有 course.json 的文件夹（仓库里的 course/）。进度存在配置文件旁边的 progress.json，换文件夹不会丢",
        this.folderPicker(s.courseDir, "还没有选，进课程模式时也会问", "选择课程文件夹", (dir) => this.change({ courseDir: dir })),
      ),
      this.row(
        "shader 库文件夹",
        "课页挑战过了以后点「存进 shader 库」，代码存成 课名.glsl，用到的图复制进旁边同名的文件夹；重名时加序号，不覆盖已有的文件",
        this.folderPicker(s.shaderLibraryDir, "还没有选，第一次存时会问", "选择 shader 库文件夹", (dir) => this.change({ shaderLibraryDir: dir })),
      ),
    );
    return sec;
  }

  private mcpSection(s: EditorSettings): HTMLElement {
    const sec = this.section("Claude");
    const row = this.row(
      "让 Claude 连进来",
      "Claude 能看到开着的标签和代码、拍几帧画面，把它写的着色器放进新标签；不改你的标签、文件、纹理槽和设置。只在本机，还要在 Claude 那边配置一次，见 README",
      this.toggle(s.mcpEnabled, (v) => this.change({ mcpEnabled: v })),
    );
    const status = el("div", "settings-hint", this.mcpStatus());
    status.id = "mcp-status";
    row.querySelector(".settings-label")!.append(status);
    sec.append(row);
    return sec;
  }

  /** 只读的路径框加「选择…」按钮，选了文件夹就交给 onPick */
  private folderPicker(value: string, placeholder: string, what: string, onPick: (dir: string) => void): HTMLElement {
    const box = el("div", "key-box");
    const row = el("div", "key-row");
    const path = el("input", "text-input") as HTMLInputElement;
    path.readOnly = true;
    path.value = value;
    path.placeholder = placeholder;
    path.title = value;
    const pick = el("button", "btn", "选择…");
    pick.addEventListener("click", () => {
      open({ directory: true, multiple: false, defaultPath: value || undefined })
        .then((chosen) => {
          if (typeof chosen === "string") onPick(chosen);
        })
        .catch((err) => console.warn(`${what}失败`, err));
    });
    row.append(path, pick);
    box.append(row);
    return box;
  }

  private aboutSection(s: EditorSettings): HTMLElement {
    const sec = this.section("关于 ShaderMind");
    sec.append(
      this.row("版本", null, el("span", "settings-version", this.updates?.current ?? "网页预览，没有版本号")),
      this.updateRow(),
      this.row(
        "自动检查更新",
        "启动后和之后每天问一次 GitHub 有没有新版，有的话在底栏提示。只提示，不会自己下载安装",
        this.toggle(s.autoCheckUpdates, (v) => this.change({ autoCheckUpdates: v })),
      ),
    );
    return sec;
  }

  private updateRow(): HTMLElement {
    const { updates } = this;
    const state = updates?.state ?? { kind: "idle" as const };
    const buttons = el("div", "update-buttons");
    const check = el("button", "btn", "检查更新");
    check.disabled = !updates || state.kind === "checking";
    check.addEventListener("click", () => void updates?.check());
    buttons.append(check);
    if (state.kind === "available") {
      const get = el("button", "btn primary", "去下载");
      get.title = "在浏览器里打开这一版的发布页";
      get.addEventListener("click", () => openReleasePage(state.version).catch((err) => console.warn("打开发布页失败", err)));
      buttons.append(get);
    }
    const row = this.row("更新", updateText(state), buttons);
    row.id = "update-row";
    row.querySelector(".settings-hint")!.classList.toggle("warn", state.kind === "failed");
    row.querySelector(".settings-hint")!.setAttribute("role", "status");
    return row;
  }

  private shortcutSection(): HTMLElement {
    const sec = this.section("键盘快捷键");
    const table = el("div", "shortcut-table");
    for (const [keys, desc] of SHORTCUTS) {
      const k = el("div", "shortcut-keys");
      keys.split(" / ").forEach((combo, i) => {
        if (i) k.append(el("span", "shortcut-sep", "/"));
        combo.split("+").forEach((part, j) => {
          if (j) k.append(el("span", "shortcut-plus", "+"));
          k.append(el("kbd", "", part));
        });
      });
      table.append(k, el("div", "shortcut-desc", desc));
    }
    sec.append(table);
    return sec;
  }
}

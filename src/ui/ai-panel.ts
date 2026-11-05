import type { Usage } from "../ai/api";
import type { DiffResult } from "../ai/diff";
import { AI_PANEL_RATIO } from "../settings";
import { icon } from "./icons";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-US");

/** 一次调用的 token 用量，写成「输入 1,234（缓存读 800 / 写 0）· 输出 567 · 缓存命中 65%」；没读到缓存时不写命中率。 */
export function describeUsage(usage: Usage): string {
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const input = usage.input_tokens + cacheRead + cacheWrite;
  const hit = cacheRead ? ` · 缓存命中 ${Math.round((cacheRead / input) * 100)}%` : "";
  return `输入 ${fmt(input)}（缓存读 ${fmt(cacheRead)} / 写 ${fmt(cacheWrite)}）· 输出 ${fmt(usage.output_tokens)}${hit}`;
}

function sumUsage(list: Usage[]): Usage {
  const total = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  for (const u of list) {
    total.input_tokens += u.input_tokens;
    total.output_tokens += u.output_tokens;
    total.cache_read_input_tokens += u.cache_read_input_tokens ?? 0;
    total.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0;
  }
  return total as Usage;
}

/** 应用了的一次修改：说明、每块改了什么、差异，以及一键撤销 / 重新应用 */
export interface AppliedInfo {
  summary: string;
  explains: { line: number; explain: string }[];
  diff: DiffResult;
  /** 改动已经应用、但最后没成功（比如自动修复后还是编译不过）时的原因 */
  failed?: string;
  /** 看差异之前要先知道的一句话（整段重写后代码和数值变没变） */
  notice?: { text: string; warn: boolean };
  /** 返回 null 表示撤销成功，否则是不能撤销的原因 */
  undo(): string | null;
  /** 撤销之后重新应用；返回值同上 */
  redo(): string | null;
}

function renderDiff(diff: DiffResult): HTMLElement {
  const box = el("div", "ai-diff");
  diff.hunks.forEach((hunk, i) => {
    if (i > 0) box.append(el("div", "ai-dsep", "⋯"));
    for (const line of hunk) {
      const row = el("div", `ai-dl ${line.kind}`);
      row.append(
        el("span", "ai-ln", line.oldLine === null ? "" : String(line.oldLine)),
        el("span", "ai-ln", line.newLine === null ? "" : String(line.newLine)),
        el("span", "ai-dt", `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "} ${line.text}`),
      );
      box.append(row);
    }
  });
  return box;
}

/**
 * 日志里的一次请求：用户的原话、进行中的状态、结果或错误、token 用量。
 */
export class RequestView {
  private readonly statusEl: HTMLElement;
  private readonly usageEl: HTMLElement;
  private readonly started = performance.now();
  private statusText = "";
  private timer = 0;
  private ended = false;
  private usageTotal = "";

  /** onChange：内容变了，参数是结束后的结果那一行；还在进行中时是 null */
  constructor(private readonly root: HTMLElement, private readonly onChange: (result: HTMLElement | null) => void) {
    this.statusEl = el("div", "ai-line ai-status");
    this.usageEl = el("div", "ai-line ai-usage");
    this.usageEl.hidden = true;
    root.append(this.statusEl, this.usageEl);
    this.timer = window.setInterval(() => this.renderStatus(), 1000);
  }

  private changed(): void {
    this.onChange(this.ended ? this.statusEl : null);
  }

  private renderStatus(): void {
    const secs = Math.floor((performance.now() - this.started) / 1000);
    this.statusEl.textContent = `${this.statusText}　${secs}s`;
  }

  status(text: string): void {
    this.statusText = text;
    this.renderStatus();
    this.changed();
  }

  /** 每次调用的用量和本次请求的合计；max 是这次请求的调用总上限 */
  usage(calls: Usage[], max: number): void {
    const lines = calls.map((u, i) => `第 ${i + 1}/${max} 次调用：${describeUsage(u)}`);
    if (calls.length > 1) lines.push(`合计：${describeUsage(sumUsage(calls))}`);
    this.usageEl.textContent = lines.join("\n");
    this.usageEl.hidden = calls.length === 0;
    this.usageTotal = calls.length ? `共 ${calls.length} 次调用 · ${describeUsage(sumUsage(calls))}` : "";
    this.changed();
  }

  note(text: string, kind: "info" | "warn" = "info"): void {
    this.root.insertBefore(el("div", `ai-line ai-note ${kind}`, text), this.statusEl);
    this.changed();
  }

  /** 这次请求附上的画面：缩略图，点一下看原尺寸 */
  attachment(dataUrl: string, caption: string): void {
    const figure = el("button", "ai-thumb");
    figure.title = `${caption}（点击查看原尺寸）`;
    const img = el("img");
    img.src = dataUrl;
    img.alt = caption;
    img.addEventListener("load", () => this.changed(), { once: true });
    figure.append(img, el("span", "ai-thumb-caption", caption));
    figure.addEventListener("click", () => figure.classList.toggle("expanded"));
    this.root.insertBefore(figure, this.statusEl);
    this.changed();
  }

  private end(cls: string, text: string): void {
    clearInterval(this.timer);
    this.ended = true;
    const secs = ((performance.now() - this.started) / 1000).toFixed(1);
    this.statusEl.className = `ai-line ${cls}`;
    this.statusEl.textContent = text;
    this.statusEl.title = `用时 ${secs}s`;
    this.changed();
  }

  done(summary: string): void {
    this.end("ai-reply", summary);
  }

  fail(message: string): void {
    this.end("ai-error", message);
  }

  /** 改动已应用：列出每块的说明、差异和撤销按钮；没成功时在说明下面标出原因 */
  applied(info: AppliedInfo): void {
    this.end(info.failed ? "ai-reply partial" : "ai-reply", info.summary);
    if (info.failed) this.statusEl.after(el("div", "ai-line ai-error", info.failed));
    const details = el("div", "ai-details");

    // 和结果挨着：差异放不下时日志从结果这一行开始显示，写在 note 里会被滚到上面去
    if (info.notice) details.append(el("div", `ai-line ai-note ${info.notice.warn ? "warn" : "info"}`, info.notice.text));
    // 每次调用的明细在差异下面，这里先写一行合计：不用滚动就能看到这次花了多少
    if (this.usageTotal) details.append(el("div", "ai-line ai-usage", this.usageTotal));
    for (const { line, explain } of info.explains) {
      details.append(el("div", "ai-line ai-explain", `行 ${line}：${explain}`));
    }

    const bar = el("div", "ai-diff-bar");
    const stats = info.explains.length ? `改动 ${info.explains.length} 处 · ` : "";
    bar.append(el("span", "ai-diff-stat", `${stats}+${info.diff.added} −${info.diff.removed} 行`));
    const toggle = el("button", "ai-link", "收起差异");
    toggle.addEventListener("click", () => {
      const collapsed = this.root.classList.toggle("diff-collapsed");
      toggle.textContent = collapsed ? "显示差异" : "收起差异";
      this.changed();
    });
    // 同一个按钮在「撤销这次修改」和「重新应用」之间切换
    const undo = el("button", "ai-link");
    let undone = false;
    const syncUndo = () => {
      undo.textContent = undone ? "重新应用" : "撤销这次修改";
      undo.title = undone
        ? "把这次修改重新应用上（撤销之后没有再改过代码时才可以）"
        : "回到这次修改之前的代码（这之后没有再改过代码时才可以）";
      this.root.classList.toggle("undone", undone);
    };
    syncUndo();
    undo.addEventListener("click", () => {
      const problem = undone ? info.redo() : info.undo();
      details.querySelector(".ai-undo-note")?.remove();
      if (problem) {
        bar.after(el("div", "ai-line ai-note warn ai-undo-note", problem));
        return this.changed();
      }
      undone = !undone;
      if (undone) {
        this.root.classList.add("diff-collapsed");
        toggle.textContent = "显示差异";
      }
      syncUndo();
      this.changed();
    });
    bar.append(toggle, undo);
    details.append(bar, renderDiff(info.diff));

    this.root.insertBefore(details, this.usageEl);
    this.changed();
  }
}

export interface AiPanelOptions {
  parent: HTMLElement;
  /** 面板占 parent 高度的比例 */
  height: number;
  /** 「附上当前画面」一开始勾没勾 */
  attach: boolean;
  /** 拖动上沿调整高度后调用（松手时） */
  onResize(height: number): void;
  onAttachChange(on: boolean): void;
  /** attach：勾了「附上当前画面」 */
  onSend(text: string, attach: boolean): void;
  onClear(): void;
}

/**
 * 编辑区下方的助手面板：上面是对话日志，下面是输入框。
 * 只在 AI 助手开启时创建，关闭时整个移除。
 */
export class AiPanel {
  private readonly root: HTMLElement;
  private readonly log: HTMLElement;
  private readonly input: HTMLTextAreaElement;
  private readonly sendBtn: HTMLButtonElement;
  private readonly attach: HTMLInputElement;
  private readonly modelEl: HTMLElement;
  private busy = false;
  private height = AI_PANEL_RATIO.default;

  constructor(private readonly options: AiPanelOptions) {
    const root = el("div", "ai-panel");
    this.root = root;
    this.setHeight(options.height);

    // 上沿的拖动条：和左右分隔条一样，拖动调整高度，双击恢复默认
    const resizer = el("div", "ai-resizer");
    resizer.title = "拖动调整高度，双击恢复默认";
    resizer.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      resizer.classList.add("dragging");
      const onMove = (move: PointerEvent) => {
        const rect = options.parent.getBoundingClientRect();
        this.setHeight((rect.bottom - move.clientY) / Math.max(rect.height, 1));
      };
      const onUp = () => {
        resizer.classList.remove("dragging");
        resizer.removeEventListener("pointermove", onMove);
        resizer.removeEventListener("pointerup", onUp);
        options.onResize(this.height);
      };
      resizer.addEventListener("pointermove", onMove);
      resizer.addEventListener("pointerup", onUp);
    });
    resizer.addEventListener("dblclick", () => {
      this.setHeight(AI_PANEL_RATIO.default);
      options.onResize(this.height);
    });

    const header = el("div", "ai-header");
    header.append(el("span", "ai-title", "AI 助手"));
    this.modelEl = el("span", "ai-model");
    header.append(this.modelEl, el("span", "ai-fill"));
    const clear = el("button", "icon-btn");
    clear.title = "清空对话（之后的请求不再带上之前的几轮）";
    clear.innerHTML = icon("reset", 14);
    clear.addEventListener("click", () => {
      this.log.innerHTML = "";
      this.renderEmpty();
      options.onClear();
    });
    header.append(clear);

    this.log = el("div", "ai-log");

    const compose = el("div", "ai-compose");
    this.input = el("textarea", "ai-input");
    this.input.rows = 2;
    this.input.placeholder = "描述想要的效果或修改，Enter 发送，Shift+Enter 换行";
    this.input.spellcheck = false;
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.submit();
      }
    });
    this.sendBtn = el("button", "btn primary ai-send", "发送");
    this.sendBtn.addEventListener("click", () => this.submit());
    compose.append(this.input, this.sendBtn);

    // 输入框下面：附上当前画面（勾上后一直保留，直到手动取消；记在配置里，重开也还在）
    const tools = el("div", "ai-compose-tools");
    const attachLabel = el("label", "ai-attach");
    attachLabel.title = "发送时截一张当前预览画面一起发给模型，可以说「中间这块太亮」这样的指代；会多花一些输入 token";
    this.attach = el("input");
    this.attach.type = "checkbox";
    this.attach.checked = options.attach;
    this.attach.addEventListener("change", () => options.onAttachChange(this.attach.checked));
    attachLabel.append(this.attach, el("span", "", "附上当前画面"));
    tools.append(attachLabel);

    root.append(resizer, header, this.log, compose, tools);
    options.parent.append(root);
    this.renderEmpty();
  }

  private setHeight(ratio: number): void {
    this.height = Math.min(Math.max(ratio, AI_PANEL_RATIO.min), AI_PANEL_RATIO.max);
    this.root.style.height = `${this.height * 100}%`;
  }

  private renderEmpty(): void {
    this.log.append(
      el(
        "div",
        "ai-empty",
        "说一句想要的效果，比如「从中心向外扩散的白色圆环，每秒扩散一次」。已有代码时只改需要改的几行；每次改动都可以一键撤销，也可以用 Ctrl+Z。",
      ),
    );
  }

  private submit(): void {
    const text = this.input.value.trim();
    if (!text || this.busy) return;
    this.input.value = "";
    this.options.onSend(text, this.attach.checked);
  }

  /**
   * 进行中（result 为空）：滚到底，看得到最新的状态和用量。
   * 结束后：整条放得下就让它对齐日志顶部（最后一条会停在底部，点旧条目上的按钮也不会跳走）；
   * 放不下（带着截图和差异）就让结果对齐顶部，先看到说明和差异，上面的过程往回滚能看到。
   */
  private reveal(entry: HTMLElement, result: HTMLElement | null): void {
    if (!result) {
      this.log.scrollTop = this.log.scrollHeight;
      return;
    }
    const target = entry.offsetHeight <= this.log.clientHeight ? entry : result;
    this.log.scrollTop += target.getBoundingClientRect().top - this.log.getBoundingClientRect().top;
  }

  setModel(model: string): void {
    this.modelEl.textContent = model;
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    this.sendBtn.disabled = busy;
  }

  focus(): void {
    this.input.focus();
  }

  /** 日志里开一条新请求；之前各条的差异收起来，只展开最新的 */
  begin(request: string): RequestView {
    this.log.querySelector(".ai-empty")?.remove();
    this.log.querySelectorAll(".ai-entry:not(.diff-collapsed)").forEach((entry) => {
      entry.classList.add("diff-collapsed");
      entry.querySelectorAll<HTMLButtonElement>(".ai-diff-bar .ai-link").forEach((b) => {
        if (b.textContent === "收起差异") b.textContent = "显示差异";
      });
    });
    const entry = el("div", "ai-entry");
    entry.append(el("div", "ai-line ai-request", request));
    this.log.append(entry);
    return new RequestView(entry, (result) => this.reveal(entry, result));
  }

  destroy(): void {
    this.root.remove();
  }
}

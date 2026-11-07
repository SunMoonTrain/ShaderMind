import "katex/dist/katex.min.css";

import katex from "katex";

import type { ShaderDiagnostic } from "../glsl";
import type { FormulaTab } from "../settings";
import { FormulaPanel } from "../ui/formula-panel";
import { findRowAt, probeKey, rowLabel, type AssignRow, type ParseOutcome, type Skeleton } from "./model";
import { buildProbeSource } from "./probe";

/** 公式视图需要从 ShaderMind 拿到 / 交还的东西。 */
export interface FormulaHost {
  /** .workspace：面板占它的一列 */
  workspace: HTMLElement;
  /** 分隔条：面板插在它前面 */
  splitter: HTMLElement;
  /** 预览区：探针角标放在这里 */
  canvasWrap: HTMLElement;
  getSource(): string;
  /** 主光标的位置 */
  cursor(): number;
  /** 编译探针版代码，成功就显示它；失败时返回诊断，画面不变 */
  compileProbe(code: string): ShaderDiagnostic[];
  /** 退回原画面 */
  clearProbe(): void;
  panelWidth: number;
  panelCollapsed: boolean;
  panelTab: FormulaTab;
  setPanelWidth(width: number): void;
  setPanelCollapsed(collapsed: boolean): void;
  setPanelTab(tab: FormulaTab): void;
}

/** KaTeX 把模板缓存下来：改一行代码时其余几十行不用重新排版 */
const TEX_CACHE_LIMIT = 1000;

/**
 * 公式视图：把编辑器里的代码交给后台线程解析，结果显示在面板上；光标移动时高亮对应的行；点探针时编译探针版代码。
 * 只在开关打开时才加载（main.ts 动态 import），关闭时不加载解析器和 KaTeX。
 */
export class FormulaView {
  private readonly worker: Worker;
  private readonly panel: FormulaPanel;
  private readonly badge: HTMLElement;
  private readonly badgeLabel: HTMLElement;
  private readonly badgeError: HTMLElement;
  private readonly texCache = new Map<string, HTMLElement>();

  /** 上一次解析成功的结果（source 是它对应的代码）。解析失败时沿用它，所以 skeleton 为空只有两种情况：还没成功过、没有 mainImage */
  private current: { source: string; skeleton: Skeleton | null } | null = null;
  /** 解析失败期间行号对不上，不高亮、不能开探针 */
  private stale = false;
  /** 正在解析的代码和排队等着解析的最新代码：后台线程一次只解析一份，打字快的时候中间的版本直接跳过 */
  private inFlight: string | null = null;
  private queued: string | null = null;
  private lastRequested: string | null = null;

  /** 正在看的探针。code 是编译成功的探针版代码；error 不为空时显示的是原画面 */
  private probe: { key: string; label: string; code: string | null; error: string | null } | null = null;

  constructor(private readonly host: FormulaHost) {
    this.panel = new FormulaPanel({
      parent: host.workspace,
      before: host.splitter,
      width: host.panelWidth,
      collapsed: host.panelCollapsed,
      tab: host.panelTab,
      renderTex: (target, tex) => this.renderTex(target, tex),
      onResize: (width) => host.setPanelWidth(width),
      onCollapse: (collapsed) => host.setPanelCollapsed(collapsed),
      onTab: (tab) => host.setPanelTab(tab),
      onProbe: (row) => this.toggleProbe(row),
    });

    this.badge = document.createElement("div");
    this.badge.className = "probe-badge";
    this.badge.hidden = true;
    this.badgeLabel = document.createElement("div");
    this.badgeError = document.createElement("div");
    this.badgeError.className = "probe-badge-error";
    this.badgeError.hidden = true;
    this.badge.append(this.badgeLabel, this.badgeError);
    host.canvasWrap.append(this.badge);

    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<ParseOutcome>) => this.onParsed(event.data));
    this.worker.addEventListener("error", (event) => {
      this.panel.setStale(true, `解析器启动失败：${event.message}`);
    });
    this.update();
  }

  // ------------------------------------------------------------ 解析

  /** 代码变了（main.ts 在每次编译时调用）：排队解析 */
  update(): void {
    const source = this.host.getSource();
    if (source === this.lastRequested) return;
    this.lastRequested = source;
    this.queued = source;
    this.pump();
  }

  private pump(): void {
    if (this.inFlight !== null || this.queued === null) return;
    this.inFlight = this.queued;
    this.queued = null;
    this.worker.postMessage(this.inFlight);
  }

  private onParsed(outcome: ParseOutcome): void {
    const source = this.inFlight!;
    this.inFlight = null;
    this.pump();

    if (!outcome.ok) {
      this.stale = true;
      const where = outcome.line ? `第 ${outcome.line} 行` : "";
      this.panel.setStale(true, `解析失败${where ? `（${where}）` : ""}，显示的是上一次的结果`, outcome.message);
      this.panel.setActive(null);
      return;
    }

    this.stale = false;
    this.current = { source, skeleton: outcome.skeleton };
    this.panel.setRows(outcome.skeleton?.rows ?? []);
    this.panel.setGraph(outcome.skeleton?.graph ?? null, outcome.skeleton?.graphError);
    this.panel.setStale(false, outcome.skeleton ? "" : "这份代码没有 mainImage，公式视图只解析 mainImage");
    this.syncHighlight();
    this.refreshProbe();
  }

  private renderTex(target: HTMLElement, tex: string): void {
    let template = this.texCache.get(tex);
    if (!template) {
      template = document.createElement("span");
      // 公式全是程序生成的，不需要 trust；万一写错了就地显示成红字，不要影响其他行
      katex.render(tex, template, { throwOnError: false, output: "html", strict: "ignore" });
      if (this.texCache.size >= TEX_CACHE_LIMIT) this.texCache.clear();
      this.texCache.set(tex, template);
    }
    target.append(template.cloneNode(true));
  }

  // ------------------------------------------------------------ 代码 → 公式

  cursorMoved(): void {
    this.syncHighlight();
  }

  private syncHighlight(): void {
    const current = this.current;
    // 代码刚改过、还没解析完时，位置对不上：等解析完再说
    if (!current?.skeleton || this.stale || current.source !== this.host.getSource()) return;
    const row = findRowAt(current.skeleton.rows, current.source, this.host.cursor());
    this.panel.setActive(row?.id ?? null);
  }

  // ------------------------------------------------------------ 探针

  private findTarget(key: string): AssignRow | undefined {
    return this.current?.skeleton?.rows.find((row): row is AssignRow => row.kind === "assign" && probeKey(row) === key);
  }

  private toggleProbe(row: AssignRow): void {
    const key = probeKey(row);
    if (this.probe?.key === key) {
      this.exitProbe();
      return;
    }
    this.probe = { key, label: rowLabel(row), code: null, error: null };
    this.compileProbe(row);
  }

  /** 代码改了：同一个变量的同一个版本还在就重新生成探针版，不在了就退出 */
  private refreshProbe(): void {
    if (!this.probe) return;
    const row = this.findTarget(this.probe.key);
    if (!row?.site) {
      const label = this.probe.label;
      this.exitProbe();
      this.panel.hint(`探针目标 ${label} 已经不在了，已退出探针`);
      return;
    }
    this.probe.label = rowLabel(row);
    this.compileProbe(row);
  }

  private compileProbe(row: AssignRow): void {
    const probe = this.probe!;
    const { source, skeleton } = this.current!;
    const code = buildProbeSource(source, skeleton!, row);
    if (code !== probe.code) {
      const errors = this.host.compileProbe(code).filter((d) => d.severity === "error");
      if (errors.length) {
        this.host.clearProbe();
        const first = errors[0];
        probe.code = null;
        probe.error = `${first.line === null ? "" : `行 ${first.line}：`}${first.message}`;
      } else {
        probe.code = code;
        probe.error = null;
      }
    }
    this.renderProbe();
  }

  private renderProbe(): void {
    const probe = this.probe;
    this.badge.hidden = !probe;
    this.badge.classList.toggle("failed", !!probe?.error);
    this.badgeLabel.textContent = probe ? `探针：${probe.label}${probe.error ? " 编译失败，显示的是原画面" : ""}` : "";
    this.badgeError.hidden = !probe?.error;
    this.badgeError.textContent = probe?.error ?? "";
    this.panel.setProbe(probe?.key ?? null, !!probe?.error);
  }

  /** 退出探针，回到原画面。没有在探针状态时返回 false，按键继续交给别的功能 */
  exitProbe(): boolean {
    if (!this.probe) return false;
    this.probe = null;
    this.host.clearProbe();
    this.renderProbe();
    return true;
  }

  destroy(): void {
    this.exitProbe();
    this.worker.terminate();
    this.badge.remove();
    this.panel.destroy();
  }
}

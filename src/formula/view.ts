import "katex/dist/katex.min.css";

import katex from "katex";

import type { ShaderDiagnostic } from "../glsl";
import type { FormulaRect, FormulaTab } from "../settings";
import { FormulaPanel } from "../ui/formula-panel";
import { findProbe, findRowAt, type GraphNode, type ParseOutcome, type ProbeTarget, type Skeleton } from "./model";
import { buildProbeSource } from "./probe";

/**
 * 公式视图看着的那份代码：自由模式的编辑器和预览，或者课程模式课页上的编辑器和预览（只看编辑器里的，不看目标窗口的参考答案）。
 * 进出课程模式、课页和地图之间切换时由 main.ts 换（setTarget）
 */
export interface FormulaTarget {
  getSource(): string;
  /** 主光标的位置 */
  cursor(): number;
  /** 编译探针版代码，成功就显示它；失败时返回诊断，画面不变 */
  compileProbe(code: string): ShaderDiagnostic[];
  /** 退回原画面 */
  clearProbe(): void;
  /** 预览区：探针角标放在这里 */
  canvasWrap: HTMLElement;
}

/** 公式视图需要从 ShaderMind 拿到 / 交还的东西。 */
export interface FormulaHost {
  /** 浮窗挂在这里 */
  parent: HTMLElement;
  /** 工具栏：浮窗不盖住它 */
  toolbar: HTMLElement;
  /** 浮窗没拖过时的默认位置靠着它（在它左边）：自由模式是分隔条，课页是讲解右边那一块 */
  splitter: HTMLElement;
  /** 一开始看着的代码 */
  target: FormulaTarget;
  panelRect: FormulaRect | null;
  panelTab: FormulaTab;
  setPanelRect(rect: FormulaRect): void;
  setPanelTab(tab: FormulaTab): void;
  /** 点了浮窗右上角的叉 */
  closePanel(): void;
}

/** KaTeX 把模板缓存下来：改一行代码时其余几十行不用重新排版 */
const TEX_CACHE_LIMIT = 1000;

/**
 * 公式视图：把编辑器里的代码交给后台线程解析，结果显示在浮窗上；光标移动时高亮对应的行；点探针时编译探针版代码。
 * 第一次打开浮窗时才加载（main.ts 动态 import），没打开过就不加载解析器和 KaTeX。浮窗关着的时候不解析。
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
  private visible = true;
  private target: FormulaTarget;

  constructor(host: FormulaHost) {
    this.target = host.target;
    this.panel = new FormulaPanel({
      parent: host.parent,
      toolbar: host.toolbar,
      splitter: host.splitter,
      rect: host.panelRect,
      tab: host.panelTab,
      renderTex: (target, tex) => this.renderTex(target, tex),
      onRect: (rect) => host.setPanelRect(rect),
      onClose: () => host.closePanel(),
      onTab: (tab) => host.setPanelTab(tab),
      onProbe: (target) => this.toggleProbe(target),
      onPick: (node) => this.followProbe(node),
    });

    this.badge = document.createElement("div");
    this.badge.className = "probe-badge";
    this.badge.hidden = true;
    this.badgeLabel = document.createElement("div");
    this.badgeError = document.createElement("div");
    this.badgeError.className = "probe-badge-error";
    this.badgeError.hidden = true;
    this.badge.append(this.badgeLabel, this.badgeError);
    this.target.canvasWrap.append(this.badge);

    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<ParseOutcome>) => this.onParsed(event.data));
    this.worker.addEventListener("error", (event) => {
      this.panel.setStale(true, `解析器启动失败：${event.message}`);
    });
    this.update();
  }

  // ------------------------------------------------------------ 解析

  /**
   * 打开、关上浮窗。关上时退出探针：浮窗关了，就没有按钮能告诉你预览里画的不是原画面了。
   * 关着的时候代码怎么改都不解析，打开时才解析最新的。
   */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) this.exitProbe();
    this.panel.setVisible(visible);
    if (visible) {
      this.update();
      this.syncHighlight();
    }
  }

  /**
   * 换一份代码看（进出课程模式、打开一节课时）：先在原来的预览上退出探针，角标挪到新的预览上，
   * 新的代码重新解析。正在解析的旧代码回来以后对不上新代码，不会高亮，接着就被新的结果换掉
   */
  setTarget(target: FormulaTarget): void {
    if (target === this.target) return;
    this.exitProbe();
    this.target = target;
    target.canvasWrap.append(this.badge);
    this.current = null;
    this.stale = false;
    this.lastRequested = null;
    this.panel.setActive(null);
    this.update();
  }

  /** 代码变了（main.ts 在每次编译时调用，课页的编译也通知它）：排队解析 */
  update(): void {
    if (!this.visible) return;
    const source = this.target.getSource();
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
    if (this.visible) this.syncHighlight();
  }

  private syncHighlight(): void {
    const current = this.current;
    // 代码刚改过、还没解析完时，位置对不上：等解析完再说
    if (!current?.skeleton || this.stale || current.source !== this.target.getSource()) return;
    const row = findRowAt(current.skeleton.rows, current.source, this.target.cursor());
    this.panel.setActive(row?.id ?? null);
  }

  // ------------------------------------------------------------ 探针

  private toggleProbe(target: ProbeTarget): void {
    if (this.probe?.key === target.key) {
      this.exitProbe();
      return;
    }
    this.startProbe(target);
  }

  private startProbe(target: ProbeTarget): void {
    this.probe = { key: target.key, label: target.label, code: null, error: null };
    this.compileProbe(target);
  }

  /** 探针开着时点了别的盒子：探针跟过去，点一路看一路。这个盒子探不了（函数、vec2）就留在原来的 */
  private followProbe(node: GraphNode): void {
    if (this.probe && !this.stale && node.probe?.site && node.probe.key !== this.probe.key) this.startProbe(node.probe);
  }

  /** 代码改了：同一个变量的同一个版本还在就重新生成探针版，不在了就退出 */
  private refreshProbe(): void {
    if (!this.probe) return;
    const skeleton = this.current?.skeleton;
    const target = skeleton ? findProbe(skeleton, this.probe.key) : undefined;
    if (!target?.site) {
      const label = this.probe.label;
      this.exitProbe();
      this.panel.hint(`探针目标 ${label} 已经不在了，已退出探针`);
      return;
    }
    this.probe.label = target.label;
    this.compileProbe(target);
  }

  private compileProbe(target: ProbeTarget): void {
    const probe = this.probe!;
    const { source, skeleton } = this.current!;
    const code = buildProbeSource(source, skeleton!, target);
    if (code !== probe.code) {
      const errors = this.target.compileProbe(code).filter((d) => d.severity === "error");
      if (errors.length) {
        this.target.clearProbe();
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
    this.target.clearProbe();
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

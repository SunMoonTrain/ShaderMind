import "katex/dist/katex.min.css";

import katex from "katex";

import { entryOf, MODEL_UNSUPPORTED, modelOnly, shaderMode } from "../glsl";
import { cameraPosition } from "../model/orbit";
import type { Renderer } from "../renderer";
import type { FormulaDetail, FormulaRect, FormulaTab } from "../settings";
import { LatestJob } from "../latest-job";
import { FormulaPanel } from "../ui/formula-panel";
import { findProbe, findRowAt, OUTPUT_KEY, previewOf, type GraphNode, type ParseOutcome, type ProbeTarget, type Skeleton } from "./model";
import { paintUniform, sameText, type Paint, type PreviewType } from "./paint";
import { Previews, type PreviewFrame, type PreviewRequest } from "./previews";
import { buildProbeSource } from "./probe";

/**
 * 公式视图看着的那份代码：自由模式的编辑器和预览，或者课程模式课页上的编辑器和预览（只看编辑器里的，不看目标窗口的参考答案）。
 * 进出课程模式、课页和地图之间切换时由 main.ts 换（setTarget）
 */
export interface FormulaTarget {
  getSource(): string;
  /** 主光标的位置 */
  cursor(): number;
  /** 大预览：探针画在它上面，节点预览也用它的显卡上下文、时间、鼠标和纹理 */
  renderer: Renderer;
  /** 预览区：探针角标放在这里 */
  canvasWrap: HTMLElement;
}

/** 公式视图需要从 ShaderMind 拿到 / 交还的东西。 */
export interface FormulaHost {
  /** 浮窗挂在这里 */
  parent: HTMLElement;
  /** 工具栏：浮窗不盖住它 */
  toolbar: HTMLElement;
  /** 一开始看着的代码 */
  target: FormulaTarget;
  panelRect: FormulaRect | null;
  panelDetail: FormulaDetail;
  panelTab: FormulaTab;
  setPanelRect(rect: FormulaRect): void;
  setPanelDetail(detail: FormulaDetail): void;
  setPanelTab(tab: FormulaTab): void;
  /** 点了浮窗右上角的叉 */
  closePanel(): void;
}

/** KaTeX 把模板缓存下来：改一行代码时其余几十行不用重新排版 */
const TEX_CACHE_LIMIT = 1000;

/** 正在探的量没有别处在画时（逐行页签、拖出视野），按这么大算范围（像素） */
const PROBE_CELL = { width: 144, height: 90 };

/** 探针编得比这久，角标上才写「正在编译」（毫秒） */
const COMPILING_DELAY = 300;

const OUTPUT_LABEL = "输出（原画面）";

/** 范围还没算出来时探针先这么画：float 和 vec2 按 −1 到 1 */
const FALLBACK_PAINT: Record<PreviewType, Paint> = {
  float: { mode: "diverging", a: 1, b: 0 },
  vec2: { mode: "direction", a: 1, b: 0 },
  vec3: { mode: "color", a: 0, b: 1 },
  vec4: { mode: "color", a: 0, b: 1 },
  output: { mode: "color", a: 0, b: 1 },
};

interface Probe {
  key: string;
  label: string;
  type: PreviewType;
  code: string | null;
  error: string | null;
  value: string | null;
  compiling: boolean;
  slow: boolean;
}

const newProbe = (key: string, label: string, type: PreviewType): Probe => ({
  key,
  label,
  type,
  code: null,
  error: null,
  value: null,
  compiling: false,
  slow: false,
});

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

  private readonly previews: Previews;

  /**
   * 正在看的探针。code 是编译成功的探针版代码；error 不为空时显示的是原画面。key 是 OUTPUT_KEY 时看的是输出，
   * 也就是原画面，但探针还算开着，再点别的盒子就跟过去。value：整个画面是同一个数时，这个数。
   * compiling：还在后台编，预览画的是之前的内容；slow 表示已经编了一会儿，角标上要写明
   */
  private probe: Probe | null = null;
  private readonly probeJob = new LatestJob((wanted) => this.compileProbe(wanted));
  private visible = true;
  private target: FormulaTarget;

  constructor(host: FormulaHost) {
    this.target = host.target;
    this.panel = new FormulaPanel({
      parent: host.parent,
      toolbar: host.toolbar,
      rect: host.panelRect,
      detail: host.panelDetail,
      tab: host.panelTab,
      renderTex: (target, tex) => this.renderTex(target, tex),
      onRect: (rect) => host.setPanelRect(rect),
      onDetail: (detail) => host.setPanelDetail(detail),
      onClose: () => host.closePanel(),
      onTab: (tab) => host.setPanelTab(tab),
      onProbe: (target) => this.toggleProbe(target),
      onPick: (node) => this.followProbe(node),
      previewSize: () => this.target.renderer.size,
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

    this.previews = new Previews(this.target.renderer, {
      getSource: () => this.target.getSource(),
      requests: () => this.previewRequests(),
      onFrame: (frame) => this.onPreview(frame),
      onState: (fresh, problem) => {
        this.panel.setPreviewState(fresh, problem);
        // 编好了才知道正在探的量画不画得出来
        if (this.probe) this.renderProbe();
      },
      onClock: (time, width, height) => {
        this.panel.setClock(time, width, height);
        const view = this.target.renderer.modelView;
        this.panel.setView(cameraPosition(view), view.light);
      },
    });
    this.previews.setRunning(true);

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
    this.previews.setRunning(visible);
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
    this.previews.setRenderer(target.renderer);
    this.panel.setActive(null);
    this.update();
  }

  /** 代码变了（main.ts 在每次编译开始和编完时调用，课页的编译也通知它）：排队解析 */
  update(): void {
    if (!this.visible) return;
    const source = this.target.getSource();
    if (source === this.lastRequested) return;
    // 平面和模型之间换：探针画的是上一份代码，不退出会盖住它。同一种之间换照旧跟着同名的变量走
    const [next, last] = [shaderMode(source), shaderMode(this.lastRequested ?? "")];
    if (next.model !== last.model || (next.surface && !last.surface)) this.exitProbe();
    this.lastRequested = source;
    if (this.unsupported(source)) return this.showUnsupported(source);
    this.queued = source;
    this.pump();
  }

  /** 课程模式不支持 mainSurface */
  private unsupported(source: string): boolean {
    return !this.target.renderer.models && modelOnly(source);
  }

  /** 看不了的代码不解析 */
  private showUnsupported(source: string): void {
    this.queued = null;
    this.exitProbe();
    this.stale = false;
    this.current = { source, skeleton: null };
    this.previews.setSource(null);
    this.panel.setRows([]);
    this.panel.setGraph(null, undefined, MODEL_UNSUPPORTED);
    this.panel.setStale(false, MODEL_UNSUPPORTED);
    this.panel.setActive(null);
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
    // 解析期间换成了看不了的代码
    if (this.unsupported(this.lastRequested ?? "")) return;

    if (!outcome.ok) {
      this.stale = true;
      const where = outcome.line ? `第 ${outcome.line} 行` : "";
      this.previews.setSource(null);
      this.panel.setStale(true, `解析失败${where ? `（${where}）` : ""}，显示的是上一次的结果`, outcome.message);
      this.panel.setActive(null);
      return;
    }

    this.stale = false;
    this.current = { source, skeleton: outcome.skeleton };
    this.previews.setSource(outcome.skeleton && { source, skeleton: outcome.skeleton });
    this.panel.setRows(outcome.skeleton?.rows ?? [], outcome.skeleton?.model);
    const entry = entryOf(source);
    this.panel.setGraph(outcome.skeleton?.graph ?? null, outcome.skeleton?.graphError, `没有 ${entry}，画不出依赖图`);
    this.panel.setStale(false, outcome.skeleton ? "" : `这份代码没有 ${entry}，公式视图只解析 ${entry}`);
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
    this.probe = newProbe(target.key, target.label, target.type as PreviewType);
    this.renderProbe();
    // 换了一个量看：上一个还在编的不等了
    this.probeJob.start();
  }

  /** 探针开着时点了别的盒子：探针跟过去，点一路看一路。点输出回到原画面。这个盒子探不了（函数）就留在原来的 */
  private followProbe(node: GraphNode): void {
    if (!this.probe || this.stale) return;
    const key = previewOf(node)?.key;
    if (!key || key === this.probe.key) return;
    if (key !== OUTPUT_KEY) return this.startProbe(node.probe!);
    this.probeJob.cancel();
    this.target.renderer.clearProbe();
    this.probe = newProbe(key, OUTPUT_LABEL, "output");
    this.renderProbe();
  }

  /** 代码改了：同一个变量的同一个版本还在就重新生成探针版，不在了就退出 */
  private refreshProbe(): void {
    if (!this.probe) return;
    const skeleton = this.current?.skeleton;
    if (skeleton && this.probe.key === OUTPUT_KEY) return;
    const target = skeleton ? findProbe(skeleton, this.probe.key) : undefined;
    if (!target?.site) {
      const label = this.probe.label;
      this.exitProbe();
      this.panel.hint(`探针目标 ${label} 已经不在了，已退出探针`);
      return;
    }
    this.probe.label = target.label;
    this.probe.type = target.type as PreviewType;
    this.probeJob.request();
  }

  /** 照现在的代码在后台编译正在看的探针，编好之前预览画的还是之前的内容 */
  private async compileProbe(wanted: () => boolean): Promise<void> {
    const { probe, current } = this;
    const target = probe && current?.skeleton ? findProbe(current.skeleton, probe.key) : undefined;
    if (!probe || !current?.skeleton || !target?.site) return;
    const { code, uniform } = buildProbeSource(current.source, current.skeleton, target);
    if (code !== probe.code) {
      const { renderer } = this.target;
      probe.compiling = true;
      const timer = window.setTimeout(() => {
        probe.slow = true;
        this.renderProbe();
      }, COMPILING_DELAY);
      const diagnostics = await renderer.compileProbe(code, uniform);
      clearTimeout(timer);
      probe.compiling = false;
      probe.slow = false;
      if (!wanted() || !diagnostics) return;
      const errors = diagnostics.filter((d) => d.severity === "error");
      if (errors.length) {
        renderer.clearProbe();
        const first = errors[0];
        probe.code = null;
        probe.error = `${first.line === null ? "" : `行 ${first.line}：`}${first.message}`;
      } else {
        probe.code = code;
        probe.error = null;
      }
    }
    this.syncPaint(this.previews.paintOf(probe.key));
    this.renderProbe();
  }

  /** 大预览的探针和小图用同一个配色、同一个范围；还没算出来就先用固定的。还在编的时候画的是上一个探针，不动它的配色 */
  private syncPaint(paint: Paint | null): void {
    if (this.probe && !this.probe.compiling) this.target.renderer.setProbePaint(paintUniform(paint ?? FALLBACK_PAINT[this.probe.type]));
  }

  // ------------------------------------------------------------ 节点预览

  /** 正在探的排在最前面：大预览的配色靠它，切到逐行页签、节点拖出视野时也接着算 */
  private previewRequests(): PreviewRequest[] {
    const requests = this.panel.previewRequests();
    const key = this.probe?.key;
    if (!key || key === OUTPUT_KEY || this.stale) return requests;
    const own = requests.find((request) => request.key === key && !request.value);
    return [own ?? { key, ...PROBE_CELL }, ...requests.filter((request) => request.key !== key)];
  }

  private onPreview(frame: PreviewFrame): void {
    this.panel.showPreview(frame);
    if (this.probe?.key !== frame.key || frame.type === "output" || !frame.image) return;
    this.syncPaint(frame.paint);
    const value = sameText(frame.stats, frame.paint);
    if (value === this.probe.value) return;
    this.probe.value = value;
    this.renderProbe();
  }

  private renderProbe(): void {
    const probe = this.probe;
    this.badge.hidden = !probe;
    this.badge.classList.toggle("failed", !!probe?.error);
    this.badgeLabel.textContent = probe ? `探针：${probe.label}${probe.error ? " 编译失败，显示的是原画面" : probe.slow ? "，正在编译…" : probe.value !== null ? ` = ${probe.value}` : ""}` : "";
    this.badgeError.hidden = !probe?.error;
    this.badgeError.textContent = probe?.error ?? "";
    const problem = !probe || this.previews.canDraw(probe.key) ? null : probe.error ? `编译失败：${probe.error}` : "在这里画不出来，请看预览";
    this.panel.setProbe(probe && { key: probe.key, label: probe.label, problem }, !!probe?.error);
  }

  /** 退出探针，回到原画面。没有在探针状态时返回 false，按键继续交给别的功能 */
  exitProbe(): boolean {
    if (!this.probe) return false;
    this.probe = null;
    this.probeJob.cancel();
    this.target.renderer.clearProbe();
    this.renderProbe();
    return true;
  }

  destroy(): void {
    this.exitProbe();
    this.previews.dispose();
    this.worker.terminate();
    this.badge.remove();
    this.panel.destroy();
  }
}

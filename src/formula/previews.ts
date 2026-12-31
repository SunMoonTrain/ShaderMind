import type { PreviewJob, PreviewSlot, PreviewTicket, Renderer } from "../renderer";
import { OUTPUT_KEY, probeTargets, type ProbeTarget, type Skeleton } from "./model";
import { colorize, isBackdrop, measure, RangeTracker, type FrameStats, type Paint, type PreviewType } from "./paint";
import { Pace } from "./pace";
import { alphaIndex, buildPreviewSource, OUTPUT_INDEX, takePasses, targetLines } from "./probe";

/** 停手这么久才编译预览版：打字时不和大预览抢 */
const SETTLE_MS = 500;
/** iTime 这类灰标签多久换一次数：再快看不清 */
const CLOCK_MS = 100;
/** 输入不变以后还接着画这么久：范围收窄要时间，停在半路颜色就不对 */
const RANGE_SETTLE_MS = 1200;
/** 一次更新里配色范围动得不到范围的这么多，就算收完了 */
const RANGE_STILL = 1e-3;
/** 小图一共最多占大预览多少像素量：没有余量时、余量最多时。大预览还流畅时，每帧至少这么多张，但放大看的时候一张很大，总量另有上限 */
const PIXEL_SHARE = [0.08, 0.16];
const SMOOTH_CELLS = 4;
const SMOOTH_PIXELS = [52_000, 104_000];
/**
 * 灰标签整个画面都是同一个数，本来一个像素就够；但它可能写在 if 里，只有一部分像素走得到，
 * 所以撒这么多乘这么多个点，哪个走到了就用哪个
 */
const VALUE_GRID = 16;
/** 一张小图至少按这么多像素算：再小也要画一次 */
const MIN_COST = 400;
/** 同时在路上的批数：读回要等两三帧，只放一批的话会空等。没有余量时、有余量时 */
const MAX_IN_FLIGHT = [3, 4];
/** 同一个量同时在路上的张数：有余量时放两张，等上一张回来再画的话一秒到不了 30 次 */
const MAX_SAME = [1, 2];
/** 每帧花在统计和上色上的时间（毫秒） */
const PAINT_BUDGET_MS = 4;
/** 剔掉编译不过的量以后重编，最多几轮 */
const MAX_ROUNDS = 4;

/** 要画的一个量。按大预览的宽高比放进 width × height 的框里（像素）；value 表示只要一个数（灰标签），不管框多大 */
export interface PreviewRequest {
  key: string;
  width: number;
  height: number;
  value?: boolean;
  /** 界面上还不是这个量的图：输入没变、以前画过，也要再画一次 */
  redraw?: boolean;
  /** 正盯着看的那一张：大预览掉帧时最后才降它 */
  focus?: boolean;
}

/** 画好的一帧 */
export interface PreviewFrame {
  key: string;
  type: PreviewType;
  stats: FrameStats;
  paint: Paint;
  /** 上好色的图；value 的没有 */
  image: ImageData | null;
  /** value 的：这个量现在的值（分量数和类型一样）；没走到是 null */
  value: number[] | null;
  /** 这一帧里循环最多转了几圈；不是循环里的量是 null */
  passes: number | null;
  /** 画的是 3D 模型：图里有背景，说明文字也不一样 */
  model: boolean;
}

export interface PreviewsOptions {
  /** 编辑器里现在的代码：和解析过的对不上，说明还在改 */
  getSource(): string;
  /** 现在要画哪些：看得见的节点、正在探的那一个。越靠前越先画 */
  requests(): PreviewRequest[];
  onFrame(frame: PreviewFrame): void;
  /** fresh：图对应的是现在的代码；为 false 时旧图留着、变淡。problem：预览版编译失败的原因 */
  onState(fresh: boolean, problem: string | null): void;
  /** 时间和画布大小，大约每 CLOCK_MS 一次：iTime、iResolution 的灰标签显示它们 */
  onClock?(time: number, width: number, height: number): void;
  /**
   * 只画这一个量（双击变量弹出的悬浮窗）：不等停手、不等大预览编好，马上编译，和公式视图各用各的程序。
   * 不给就画代码里所有的量
   */
  single?: ProbeTarget;
  /** single 在循环里时，看第几圈的值；0 是末次 */
  pass?(): number;
}

interface State {
  tracker: RangeTracker;
  type: PreviewType;
  drawnAt: number;
  /** 上次画的时候输入是什么样、画多大 */
  inputs: string;
  inFlight: number;
  /** 循环里的量：配色还在收。换一圈范围可能差上千倍，RANGE_SETTLE_MS 不够 */
  settling: boolean;
}

interface Batch {
  ticket: PreviewTicket;
  items: { key: string; state: State; width: number; height: number; value: boolean }[];
  /** vec4 的灰标签多画一张，拿第四个分量：第几张图 */
  jobs: number[];
  done: number;
}

const COMPONENTS: Record<PreviewType, number> = { float: 1, vec2: 2, vec3: 3, vec4: 4, output: 3 };

/** 按宽高比放进框里，至少 1 像素 */
export function fitInside(aspect: number, width: number, height: number): [number, number] {
  const w = Math.min(width, height * aspect);
  return [Math.max(1, Math.round(w)), Math.max(1, Math.round(w / aspect))];
}

/**
 * 节点预览的调度：停手后在后台编译一份装下所有量的代码，按大预览的时间、鼠标、纹理轮流画看得见的节点，
 * 异步读回真实的数值，算范围、上色，交给界面。用的是大预览自己的渲染器和显卡上下文，所以时间和纹理天然一致。
 */
export class Previews {
  private renderer: Renderer;
  private readonly slot: PreviewSlot;
  private running = false;
  private raf = 0;

  /** 现在的代码和解析结果；解析失败、没有 mainImage 时是 null */
  private wanted: { source: string; skeleton: Skeleton; since: number } | null = null;
  private compiling: { source: string } | null = null;
  /** 编不出来的代码：不反复试 */
  private failed: { source: string; problem: string } | null = null;
  /** 正在用的程序：每个量的编号和类型 */
  private program: { source: string; looped: boolean; model: boolean; targets: Map<string, { index: number; type: PreviewType }> } | null = null;

  private readonly states = new Map<string, State>();
  private batches: Batch[] = [];
  private inputs = "";
  private inputsChangedAt = 0;
  private tokens = 0;
  private readonly pace = new Pace();
  private clockAt = 0;
  private reported = "";

  constructor(
    renderer: Renderer,
    private readonly options: PreviewsOptions,
  ) {
    this.renderer = renderer;
    this.slot = options.single ? "peek" : "graph";
  }

  /** 换一个大预览看（进出课程模式）：原来那边的显卡资源还回去 */
  setRenderer(renderer: Renderer): void {
    if (renderer === this.renderer) return;
    this.release();
    this.renderer = renderer;
    this.failed = null;
    this.wanted = null;
  }

  /** 新的解析结果。解析失败时传 null：停下，等改好 */
  setSource(parsed: { source: string; skeleton: Skeleton } | null): void {
    if (parsed && this.wanted?.source === parsed.source) return;
    this.wanted = parsed && { ...parsed, since: performance.now() };
    this.report();
  }

  /** 浮窗关着时完全停下 */
  setRunning(running: boolean): void {
    if (running === this.running) return;
    this.running = running;
    this.pace.restart();
    if (running) this.raf = requestAnimationFrame(this.tick);
    else {
      cancelAnimationFrame(this.raf);
      this.dropBatches();
    }
  }

  /** 这个量现在的配色和范围；还没画过是 null */
  paintOf(key: string): Paint | null {
    const state = this.fresh ? this.states.get(key) : undefined;
    return state && state.drawnAt > 0 ? state.tracker.paint : null;
  }

  /** 这个量画不画得出来：编好的代码里没有它（编不过被剔掉了）、整份都编不出来时是 false；还在编的时候先当画得出来 */
  canDraw(key: string): boolean {
    if (this.fresh) return this.program!.targets.has(key);
    return !this.failed || this.failed.source !== this.wanted?.source;
  }

  dispose(): void {
    this.setRunning(false);
    this.release();
  }

  /** 图对应的是不是现在的代码 */
  private get fresh(): boolean {
    return this.program !== null && this.program.source === this.wanted?.source;
  }

  private release(): void {
    this.dropBatches();
    this.renderer.clearPreview(this.slot);
    this.compiling = null;
    this.program = null;
    this.states.clear();
    this.report();
  }

  private dropBatches(): void {
    for (const batch of this.batches) {
      batch.ticket.dispose();
      for (const item of batch.items.slice(batch.done)) item.state.inFlight--;
    }
    this.batches = [];
  }

  private report(): void {
    const problem = this.failed && this.failed.source === this.wanted?.source ? this.failed.problem : null;
    const state = `${this.fresh} ${problem}`;
    if (state === this.reported) return;
    this.reported = state;
    this.options.onState(this.fresh, problem);
  }

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    this.pace.frame(now);
    if (this.renderer.isContextLost()) return;
    // 显卡上下文丢过：程序没了，重新编译
    if (this.program && !this.renderer.hasPreview(this.slot)) {
      this.dropBatches();
      this.program = null;
      this.report();
    }
    const started = performance.now();
    this.collect(now);
    this.compileIfSettled(now);
    this.draw(now);
    this.pace.work(performance.now() - started);
  };

  // ------------------------------------------------------------ 编译

  /** 大预览已经编好同一份代码、并且停手半秒以后才编译 */
  private compileIfSettled(now: number): void {
    const { wanted, renderer } = this;
    if (!wanted || this.fresh) return;
    if (this.compiling?.source === wanted.source || this.failed?.source === wanted.source) return;
    if (this.options.single) return void this.compile(wanted.source, wanted.skeleton);
    if (now - wanted.since < SETTLE_MS || renderer.compiled?.source !== wanted.source) return;
    // 大预览编得久的时候，编完时早就过了半秒，但可能还在打字、拖滑条
    if (this.options.getSource() !== wanted.source) return;
    void this.compile(wanted.source, wanted.skeleton);
  }

  private async compile(source: string, skeleton: Skeleton): Promise<void> {
    const { renderer } = this;
    const job = { source };
    this.compiling = job;
    const fail = (problem: string) => {
      this.compiling = null;
      this.failed = { source, problem };
      this.report();
    };
    if (!renderer.canPreview) return fail("显卡不支持浮点渲染，画不出中间的值");

    const { single } = this.options;
    let targets = single ? [single] : probeTargets(skeleton);
    let looped = false;
    let model = false;
    for (let round = 1; ; round++) {
      const code = buildPreviewSource(source, skeleton, targets, renderer.compiled?.alpha ?? "opaque");
      const diagnostics = await renderer.compilePreview(this.slot, code.code, code.uniform, code.pass, code.model);
      looped = code.pass !== undefined;
      model = code.model ?? false;
      if (this.compiling !== job) return;
      // 显卡上下文丢了：恢复后重来
      if (!diagnostics) return void (this.compiling = null);
      const errors = diagnostics.filter((d) => d.severity === "error");
      if (!errors.length) break;
      if (!targets.length) return fail(single ? `代码编译不过，改好以后再双击。${errors[0].message}` : `节点预览编译失败：${errors[0].message}`);
      targets = round < MAX_ROUNDS ? withoutBroken(source, targets, errors.map((d) => d.line)) : [];
    }
    this.compiling = null;
    this.dropBatches();
    this.states.clear();
    this.inputs = "";
    this.program = {
      source,
      looped,
      model,
      targets: new Map([
        [OUTPUT_KEY, { index: OUTPUT_INDEX, type: "output" as const }],
        ...targets.map((target, index) => [target.key, { index, type: target.type as PreviewType }] as const),
      ]),
    };
    this.report();
  }

  // ------------------------------------------------------------ 画

  private draw(now: number): void {
    const { renderer, program } = this;
    if (now - this.clockAt >= CLOCK_MS) {
      this.clockAt = now;
      const { width, height } = renderer.size;
      this.options.onClock?.(renderer.getTime(), width, height);
    }
    if (!program || !this.fresh) return;
    const pass = program.looped ? (this.options.pass?.() ?? 0) : 0;
    // 换一圈也算输入变了：暂停时也接着画，直到范围收完
    const inputs = renderer.previewInputs(this.slot) + (program.looped ? ` ${pass}` : "");
    if (inputs !== this.inputs) {
      this.inputs = inputs;
      this.inputsChangedAt = now;
    }

    const { width, height } = renderer.size;
    const requests = this.options.requests().filter((request) => program.targets.has(request.key));
    const cell = requests.find((request) => !request.value);
    const cellPixels = cell ? cell.width * cell.height : 0;
    const { smooth, spare } = this.pace;
    const between = ([low, high]: number[]) => low + (high - low) * spare;
    const income = Math.max(width * height * between(PIXEL_SHARE), smooth ? Math.min(SMOOTH_CELLS * (1 + spare) * cellPixels, between(SMOOTH_PIXELS)) : 0);
    this.tokens = Math.min(this.tokens + income, income);
    const roomy = spare > 0 ? 1 : 0;
    if (this.tokens <= 0 || this.batches.length >= MAX_IN_FLIGHT[roomy]) return;

    const due: { request: PreviewRequest; state: State; signature: string }[] = [];
    for (const request of requests) {
      const { type } = program.targets.get(request.key)!;
      let state = this.states.get(request.key);
      if (!state) this.states.set(request.key, (state = { tracker: new RangeTracker(type, program.model), type, drawnAt: 0, inputs: "", inFlight: 0, settling: false }));
      if (state.inFlight >= MAX_SAME[roomy] || (state.drawnAt && !this.pace.due(now - state.drawnAt, !!request.focus))) continue;
      const signature = `${request.width}x${request.height} ${inputs}`;
      if (!request.redraw && state.inputs === signature && !state.settling && state.drawnAt > this.inputsChangedAt + RANGE_SETTLE_MS) continue;
      due.push({ request, state, signature });
    }
    // 等得最久的先画，看得见的太多时就是轮流；第一个（正在探的）总是先画，大预览的配色靠它
    const first = requests[0]?.key;
    due.sort((a, b) => Number(b.request.key === first) - Number(a.request.key === first) || a.state.drawnAt - b.state.drawnAt);

    const jobs: PreviewJob[] = [];
    const batch: Omit<Batch, "ticket"> = { items: [], jobs: [], done: 0 };
    for (const { request, state, signature } of due) {
      if (this.tokens <= 0) break;
      const [w, h] = request.value ? [VALUE_GRID, VALUE_GRID] : fitInside(width / height, request.width, request.height);
      const { index } = program.targets.get(request.key)!;
      batch.jobs.push(jobs.length);
      batch.items.push({ key: request.key, state, width: w, height: h, value: !!request.value });
      jobs.push({ index, width: w, height: h, ...(state.type === "output" ? { output: true } : {}) });
      if (request.value && state.type === "vec4") jobs.push({ index: alphaIndex(index), width: w, height: h });
      this.tokens -= Math.max(w * h, MIN_COST);
      state.drawnAt = now;
      state.inputs = signature;
      state.inFlight++;
    }
    if (!jobs.length) return;
    const ticket = renderer.drawPreviews(this.slot, jobs, pass);
    if (ticket) this.batches.push({ ...batch, ticket });
    else for (const { state } of batch.items) state.inFlight--;
  }

  /** 读回来的数值：算范围、上色，交给界面。这一帧时间用完了就下一帧接着 */
  private collect(now: number): void {
    const started = performance.now();
    while (this.batches.length) {
      const batch = this.batches[0];
      const cells = batch.ticket.read();
      if (cells === undefined) return;
      while (cells && batch.done < batch.items.length) {
        if (performance.now() - started > PAINT_BUDGET_MS) return;
        const item = batch.items[batch.done];
        const values = cells[batch.jobs[batch.done]];
        batch.done++;
        item.state.inFlight--;
        const { tracker, type } = item.state;
        const model = this.program?.model ?? false;
        const passes = this.program?.looped ? takePasses(values, model) : null;
        const stats = measure(values, type);
        let value: number[] | null = null;
        let image: ImageData | null = null;
        if (item.value) {
          const at = firstReached(values);
          if (at >= 0) {
            value = Array.from(values.subarray(at, at + Math.min(COMPONENTS[type], 3)));
            if (type === "vec4") value.push(cells[batch.jobs[batch.done - 1] + 1][at]);
          }
        } else {
          const before = tracker.paint;
          if (type !== "output") tracker.update(stats, now / 1000);
          item.state.settling = passes !== null && moved(before, tracker.paint);
          image = new ImageData(item.width, item.height);
          colorize(values, item.width, item.height, type, tracker.paint, image.data);
        }
        this.options.onFrame({ key: item.key, type, stats, paint: tracker.paint, image, value, passes, model });
      }
      for (const { state } of batch.items.slice(batch.done)) state.inFlight--;
      this.batches.shift();
    }
  }
}

/** 配色的范围还在明显地动 */
function moved(from: Paint, to: Paint): boolean {
  const span = to.mode === "gray" ? to.b - to.a : Math.max(to.a, to.b);
  return Math.abs(to.a - from.a) + Math.abs(to.b - from.b) > span * RANGE_STILL;
}

/** 第一个走到了的像素从哪开始；没有是 -1 */
function firstReached(values: Float32Array): number {
  for (let i = 0; i < values.length; i += 4) if (values[i + 3] !== 0 && !isBackdrop(values[i + 3])) return i;
  return -1;
}

/** 按报错的行号剔掉插在那几行的量；一个都对不上时全剔掉，只留原画面 */
export function withoutBroken(source: string, targets: ProbeTarget[], lines: (number | null)[]): ProbeTarget[] {
  const bad = new Set(lines);
  const rest = targets.filter((target) => !targetLines(source, target).some((line) => bad.has(line)));
  return rest.length < targets.length ? rest : [];
}

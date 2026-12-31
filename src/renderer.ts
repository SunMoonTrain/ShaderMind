import { packAtlas, type Atlas } from "./atlas";
import {
  MODEL_MODE,
  MODEL_VERTEX_SHADER,
  VERTEX_SHADER,
  buildFragmentSource,
  headerLines,
  parseShaderLog,
  shaderMode,
  type AlphaMode,
  type ShaderDiagnostic,
  type ShaderMode,
} from "./glsl";
import { KNOB_UNIFORM } from "./knob";
import { DEFAULT_VIEW, cameraPosition, viewProjection, type ModelView } from "./model/orbit";
import { BACKGROUND, ModelPainter } from "./model/painter";
import { buildVertexSource } from "./model/vertex";

export type WrapMode = "repeat" | "clamp";
export type FilterMode = "linear" | "nearest";

export interface ChannelParams {
  wrap: WrapMode;
  filter: FilterMode;
}

export interface FrameStats {
  time: number;
  fps: number;
  width: number;
  height: number;
  /** 这一帧画的是 3D 模型 */
  model: boolean;
}

interface Channel {
  /** 显卡上下文丢了、还没重建时为 null */
  texture: WebGLTexture | null;
  /** 槽里的图，空槽为 null：显卡上下文恢复后照它重新上传 */
  image: TexImageSource | null;
  width: number;
  height: number;
  params: ChannelParams;
}

interface Uniforms {
  iResolution: WebGLUniformLocation | null;
  iTime: WebGLUniformLocation | null;
  iTimeDelta: WebGLUniformLocation | null;
  iFrameRate: WebGLUniformLocation | null;
  iFrame: WebGLUniformLocation | null;
  iChannelTime: WebGLUniformLocation | null;
  iChannelResolution: WebGLUniformLocation | null;
  iMouse: WebGLUniformLocation | null;
  iDate: WebGLUniformLocation | null;
  iSampleRate: WebGLUniformLocation | null;
  iChannel: (WebGLUniformLocation | null)[];
  /** 从这里起只有代码里出现 mainSurface 时才有 */
  iCameraPos: WebGLUniformLocation | null;
  iLightDir: WebGLUniformLocation | null;
  viewProjection: WebGLUniformLocation | null;
  /** 只有模型的小图有，见 glsl.ts 的 GENERATED_INPUTS */
  cell: WebGLUniformLocation | null;
  backdrop: WebGLUniformLocation | null;
}

interface LinkedProgram {
  program: WebGLProgram;
  uniforms: Uniforms;
  /** 画成 3D 模型 */
  model: boolean;
  /** 代码写了 mainVertex：模型要分得细 */
  dense: boolean;
  /** 公式视图另外加的 uniform（见 ProgramSource.extra） */
  extra: WebGLUniformLocation | null;
}

/** 已经发起、还没取结果的一次编译链接（见 startLink / finishLink） */
interface PendingLink {
  program: WebGLProgram;
  stage: WebGLShader;
  /** 代码写了 mainVertex 时，它自己的顶点着色器 */
  vertex: WebGLShader | null;
  userLines: number;
  mode: ShaderMode;
}

/** 一个 program 是照哪段代码、哪种 alpha 处理编的：显卡上下文恢复后照着重新编译 */
interface ProgramSource {
  source: string;
  alpha: AlphaMode;
  /** 公式视图在代码里加的 uniform 叫什么：探针是配色（vec3），节点预览是「画第几个」（int） */
  extra?: string;
  /** 模型模式的探针：代码自带 main()，看代码会当成平面，所以由用户原来的代码判定，记在这里 */
  model?: boolean;
}

interface RenderOptions {
  /** 按这个时间画（截帧自检用），同一份代码每次画得一样，见 render */
  fixedTime?: number;
  /** 按固定时间画时鼠标按在哪，见 renderToPixels */
  fixedMouse?: readonly [number, number];
  /** 为 false 时不管探针、也不管正在拖的数，画用户的代码（截帧给 AI 助手用） */
  asShown?: boolean;
  /** 画模型时用哪个视角，不给就用现在的 */
  view?: ModelView;
  /** 画到哪里，null 是画布 */
  target?: WebGLFramebuffer | null;
}

/** 节点预览各用各的程序和纹理：公式视图的依赖图，双击变量弹出的悬浮窗。两边能同时开着 */
export type PreviewSlot = "graph" | "peek";

interface PreviewState {
  program: LinkedProgram | null;
  /** 选看循环第几圈的 uniform；代码里没有时是 null */
  pass: WebGLUniformLocation | null;
  generation: number;
  texture: WebGLTexture | null;
  framebuffer: WebGLFramebuffer | null;
  size: [number, number];
  /** 画模型才有的深度缓冲，和纹理一样大 */
  depth: WebGLRenderbuffer | null;
  /** 用完了、下一批还能用的读回缓冲 */
  buffers: WebGLBuffer[];
}

const newPreviewState = (generation = 0): PreviewState => ({ program: null, pass: null, generation, texture: null, framebuffer: null, size: [0, 0], depth: null, buffers: [] });

/** 节点预览要画的一张小图：画第几个量，多大 */
export interface PreviewJob {
  index: number;
  width: number;
  height: number;
  /** 画的是原画面（不是某个量） */
  output?: boolean;
}

/** 已经画了、像素还在从显卡往回传的一批小图 */
export interface PreviewTicket {
  /** 还没好是 undefined；好了是 RGBA 浮点像素，每张图接着上一张，第一行是最下面一行；显卡上下文丢了是 null。拿到以后再问还是同一份 */
  read(): Float32Array[] | null | undefined;
  /** 不要了：显卡上的缓冲收回来 */
  dispose(): void;
}

export const CHANNEL_COUNT = 4;

/**
 * 时间和帧序号。默认每个渲染器自己一个；课程模式的预览和目标窗口共用一个，暂停、归零一起动。
 * 共用时两个渲染器各跑各的 rAF，同一帧拿到的时间戳相同：按时间戳去重，一帧只推进一次。
 */
export class Clock {
  elapsed = 0;
  frameIndex = 0;
  paused = false;
  private lastTick = 0;
  private lastDt = 0;
  private counted = -1;

  /** 渲染循环开始时调用：下一帧的耗时从现在算起 */
  restart(now: number): void {
    this.lastTick = now;
  }

  /** 推进到这一帧，返回上一帧耗时（秒）；同一个时间戳只推进一次 */
  advance(now: number): number {
    if (now !== this.lastTick) {
      this.lastDt = Math.min((now - this.lastTick) / 1000, 0.25);
      this.lastTick = now;
      if (!this.paused) this.elapsed += this.lastDt;
    }
    return this.lastDt;
  }

  /** 这一帧画成功了：帧序号加一（暂停时不加）；同一个时间戳只加一次 */
  countFrame(now: number): void {
    if (now === this.counted) return;
    this.counted = now;
    if (!this.paused) this.frameIndex++;
  }

  reset(): void {
    this.elapsed = 0;
    this.frameIndex = 0;
  }
}

/**
 * 只负责画面：编译片段着色器、维护 4 个纹理槽、驱动 rAF 循环。
 *
 * 编译失败时不会替换 program，因此画面停留在上一次成功的着色器上，不会黑屏。
 *
 * 显卡上下文可能会丢：显卡重置（循环太重或停不下来时 Windows 会把显卡重启）、驱动更新等。丢了以后编译、画、
 * 读回都不碰 GL，也不抛错；浏览器恢复上下文后自己重建，照丢之前最后一次编译成功的代码接着画。见 onContextChange。
 */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  /** 内置的顶点着色器；显卡上下文丢了、还没重建时为 null */
  private vertexShader: WebGLShader | null = null;
  /** 模型模式的顶点着色器，第一次编 mainSurface 时才建 */
  private modelVertexShader: WebGLShader | null = null;
  /** 画平面时绑的空 VAO */
  private flatVertices: WebGLVertexArrayObject | null = null;
  /** 画模型用的缓冲，第一次画时才建；显卡上下文丢了就没了 */
  private painter: ModelPainter | null = null;
  /** 现在的模型、视角、光 */
  private view: ModelView = { ...DEFAULT_VIEW };
  /** 上一帧画的是模型 */
  private drewModel = false;
  /** KHR_parallel_shader_compile：有它才能在后台编译（compileAsync），没有就退回同步编译 */
  private parallel: { readonly COMPLETION_STATUS_KHR: number } | null = null;
  /** 每发起一次编译加一：后台编译编完时号对不上，说明后面又编过别的，结果作废 */
  private compileGeneration = 0;
  /** 第几个显卡上下文：后台编译到一半上下文丢了，旧对象不再碰 */
  private contextEpoch = 0;
  private readonly channels: Channel[] = [];

  private program: LinkedProgram | null = null;
  /** 公式视图的探针版着色器：有它时预览显示它，program 还是用户的代码 */
  private probe: LinkedProgram | null = null;
  /** program 和 probe 是照什么编的：显卡上下文恢复后照着重新编译 */
  private programSource: ProgramSource | null = null;
  private probeSource: ProgramSource | null = null;
  private probeGeneration = 0;
  /** 探针的配色，见 formula/paint.ts 的 paintUniform */
  private probePaint: [number, number, number] = [0, 0, 1];
  /** 正在拖的数换成 uniform 的那份（knob.ts）：拖的时候画面显示它，只传数值，不重新编译。上下文丢了就没了 */
  private knob: LinkedProgram | null = null;
  /** 刚编好、还没 setKnob 过的那份：这之前画面可能还显示着上一个拖的数的 */
  private nextKnob: LinkedProgram | null = null;
  private knobGeneration = 0;
  private knobValues: [number, number, number, number] = [0, 0, 0, 0];
  /** 画面现在显示的是不是它 */
  private knobShown = false;
  /** 数值每变一次加一：编译期间又拖过的话，编好的代码已经旧了，画面留在 knob 上 */
  private knobVersion = 0;
  /** 公式视图的节点预览：另一份程序，画进自己的浮点纹理，不影响画布。上下文丢了就没了，由公式视图重新编译 */
  private readonly previews: Record<PreviewSlot, PreviewState> = { graph: newPreviewState(), peek: newPreviewState() };
  /** 纹理或采样方式每变一次加一 */
  private channelVersion = 0;
  private lastDt = 0;
  /** dispose 过了：上下文是主动还回去的，丢了不提示，也不恢复 */
  private disposed = false;
  /** mainImage 写出的 alpha 怎么处理；只有课程里保留透明度的节会改，改完要重新 compile 才生效 */
  private alphaMode: AlphaMode = "opaque";

  private channelResolution = new Float32Array(CHANNEL_COUNT * 3).fill(1);
  private channelTime = new Float32Array(CHANNEL_COUNT);

  /** 和 Shadertoy 一样：xy 只在按住时更新，zw 是点击位置；单位为画布像素，原点在左下角。 */
  private mouse = new Float32Array(4);
  private mouseDown = false;
  /** 刚按下的那一帧 iMouse.w 为正，之后变负。 */
  private mouseClicked = false;

  private readonly clock: Clock;
  private rafId = 0;

  private frameCount = 0;
  private fpsWindowStart = 0;
  private fps = 0;

  /** 每帧结束后回调，用于刷新工具栏上的读数。 */
  onStats: ((stats: FrameStats) => void) | null = null;

  /**
   * 显卡上下文丢了（lost 为 true）或恢复了（false）时回调，界面用它提示。恢复时渲染器已经重建好、
   * 照丢之前的代码编好了；丢的时候宿主那边改过的代码，要宿主自己再 compile 一遍。dispose 主动还回去的不回调。
   */
  onContextChange: ((lost: boolean) => void) | null = null;

  /**
   * clock：和别的渲染器共用的时钟（课程模式的预览和目标窗口）；不给就自己建一个。
   * models：支不支持 mainSurface。课程模式按节改：没写用哪个模型的节不支持，改完下一次编译起生效
   */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    clock?: Clock,
    public models = true,
  ) {
    this.clock = clock ?? new Clock();
    // 建不了时浏览器会说原因（比如显卡重置过以后这一页不让再用 WebGL），写进报错
    let reason = "";
    const onCreationError = (event: Event) => {
      reason = (event as WebGLContextEvent).statusMessage;
    };
    canvas.addEventListener("webglcontextcreationerror", onCreationError);
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    canvas.removeEventListener("webglcontextcreationerror", onCreationError);
    if (!gl) throw new Error(reason ? `建不了 WebGL2 上下文：${reason}` : "当前环境不支持 WebGL2");
    this.gl = gl;

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      this.channels.push({ texture: null, image: null, width: 1, height: 1, params: { wrap: "repeat", filter: "linear" } });
    }
    const error = this.setup();
    if (error) throw new Error(error);

    canvas.addEventListener("webglcontextlost", (event) => {
      if (this.disposed) return;
      // 不 preventDefault 的话浏览器不会恢复它
      event.preventDefault();
      this.forget();
      // 丢了上下文的画布浏览器画成一片白：先藏起来，露出后面的底色，恢复后再显示
      canvas.style.visibility = "hidden";
      this.onContextChange?.(true);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      // dispose 之前就丢了、之后才恢复的：再还一次
      if (this.disposed) this.gl.getExtension("WEBGL_lose_context")?.loseContext();
      else this.restore();
    });
  }

  /**
   * 建内置顶点着色器、空 VAO 和四个纹理（槽里有图的照原样上传）。构造时和显卡上下文恢复后各调一次。
   * 内置顶点着色器编不过时返回报错；上下文又丢了时什么也不建，等下一次恢复。
   */
  private setup(): string | null {
    const gl = this.gl;
    const vs = this.compileStage(gl.VERTEX_SHADER, VERTEX_SHADER);
    if (vs === null) return null;
    if (typeof vs === "string") return "内置顶点着色器编译失败：" + vs;
    this.vertexShader = vs;
    // 扩展对象跟着上下文走，恢复后要重新拿
    this.parallel = gl.getExtension("KHR_parallel_shader_compile");

    // 绑定一个空 VAO；顶点数据完全由 gl_VertexID 生成，不需要任何属性。
    this.flatVertices = gl.createVertexArray();
    gl.bindVertexArray(this.flatVertices);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      this.channels[i].texture = gl.createTexture();
      this.upload(i);
    }
    return null;
  }

  /** 显卡上下文丢了：旧的 GL 对象跟着没了，不再用，也不再删（删别的上下文建的对象会报错） */
  private forget(): void {
    this.contextEpoch++;
    this.compileGeneration++;
    this.vertexShader = null;
    this.modelVertexShader = null;
    this.flatVertices = null;
    this.painter = null;
    this.parallel = null;
    this.program = null;
    this.probe = null;
    this.knob = null;
    this.nextKnob = null;
    this.knobShown = false;
    // 正在编的也作废：号要接着往上数
    for (const slot of ["graph", "peek"] as const) this.previews[slot] = newPreviewState(this.previews[slot].generation + 1);
    for (const channel of this.channels) channel.texture = null;
  }

  /** 显卡上下文恢复了：从头建一遍，照丢之前的代码重新编译用户的 program 和探针 */
  private restore(): void {
    this.forget();
    const error = this.setup();
    if (error) console.warn(error);
    // 内置顶点着色器编不过，或者又丢了：提示留着
    if (!this.vertexShader) return;
    const user = this.programSource && this.link(this.programSource.source, this.programSource.alpha);
    const probe = this.probeSource && this.link(this.probeSource.source, this.probeSource.alpha, this.probeSource.extra, this.probeSource.model);
    // 编到一半又丢了：记下的代码留着，等下一次恢复
    if (this.gl.isContextLost()) return;
    if (user && !Array.isArray(user)) this.program = user;
    else this.programSource = null;
    if (probe && !Array.isArray(probe)) this.probe = probe;
    else this.probeSource = null;
    this.canvas.style.visibility = "";
    this.onContextChange?.(false);
  }

  /** 显卡上下文现在是不是丢了：丢了以后什么也不画，也编译不了（见 onContextChange） */
  isContextLost(): boolean {
    return this.gl.isContextLost();
  }

  // ---------------------------------------------------------------- 着色器

  /** 成功返回 shader，编不过返回日志；显卡上下文丢了（建不了，或者编到一半丢了）返回 null */
  private compileStage(type: number, source: string): WebGLShader | string | null {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "";
      gl.deleteShader(shader);
      return gl.isContextLost() ? null : log;
    }
    return shader;
  }

  /**
   * 编译并启用新的片段着色器。
   * 返回空数组表示成功；否则返回带编辑器行号的诊断信息，且画面保持不变。
   * 显卡上下文丢了时什么也不做、返回空数组：画面和记下的代码都不动，宿主等 onContextChange 恢复后再编一遍。
   */
  compile(userSource: string): ShaderDiagnostic[] {
    this.compileGeneration++;
    const alpha = this.alphaMode;
    return this.adopt(this.link(userSource, alpha), userSource, alpha, this.knobVersion);
  }

  /**
   * 和 compile 一样，但在后台编译：编译期间界面不卡，画面先照旧画上一份代码，编完再换上。
   * 编完之前又 compile / compileAsync 过（或者显卡上下文丢了、渲染器拆了），这一次作废，返回 null，调用方什么也别做。
   * 不支持 KHR_parallel_shader_compile 时退回同步编译。
   */
  compileAsync(userSource: string): Promise<ShaderDiagnostic[] | null> {
    if (!this.parallel || !this.vertexShader || this.gl.isContextLost()) return Promise.resolve(this.compile(userSource));
    const generation = ++this.compileGeneration;
    const alpha = this.alphaMode;
    const knobVersion = this.knobVersion;
    const pending = this.startLink(userSource, alpha);
    if (!pending) return Promise.resolve([]);
    return this.whenLinked(pending, () => generation === this.compileGeneration).then((current) =>
      current ? this.adopt(this.finishLink(pending), userSource, alpha, knobVersion) : null,
    );
  }

  /**
   * 等后台编译编完。编完之前不要了（wanted 变成 false，或者渲染器拆了）马上返回 false，但程序等编完再删：
   * Direct3D 上删一个正在编的程序会等它编完，画面跟着停住
   */
  private whenLinked(pending: PendingLink, wanted: () => boolean): Promise<boolean> {
    const gl = this.gl;
    const epoch = this.contextEpoch;
    return new Promise((resolve) => {
      const started = performance.now();
      let dropped = false;
      const poll = () => {
        // 上下文丢了，程序跟着没了
        const gone = this.disposed || epoch !== this.contextEpoch || gl.isContextLost();
        if (gone || !wanted()) {
          dropped = true;
          resolve(false);
          if (gone) return;
        }
        // 用 setTimeout 不用 rAF：窗口最小化时 rAF 停了，编完的结果也要能接上
        if (this.parallel && !gl.getProgramParameter(pending.program, this.parallel.COMPLETION_STATUS_KHR)) {
          // 头 0.1 秒问得勤：拖滑条时简单的着色器一帧就编完，等 16 毫秒画面就慢一拍
          setTimeout(poll, performance.now() - started < 100 ? 4 : 16);
          return;
        }
        if (!dropped) return resolve(true);
        gl.deleteShader(pending.stage);
        gl.deleteShader(pending.vertex);
        gl.deleteProgram(pending.program);
      };
      poll();
    });
  }

  /** 编出来的 program 换上去；编不过原样返回诊断，上下文丢了（null）返回空数组 */
  private adopt(
    linked: LinkedProgram | ShaderDiagnostic[] | null,
    userSource: string,
    alpha: AlphaMode,
    knobVersion: number,
  ): ShaderDiagnostic[] {
    if (!linked) return [];
    if (Array.isArray(linked)) return linked;
    if (this.program) this.gl.deleteProgram(this.program.program);
    this.program = linked;
    if (!linked.model) this.painter?.release();
    this.programSource = { source: userSource, alpha };
    if (knobVersion === this.knobVersion) this.knobShown = false;
    return [];
  }

  /** 换 alpha 的处理方式（见 glsl.ts 的 AlphaMode）：下一次 compile 起生效 */
  setAlphaMode(mode: AlphaMode): void {
    this.alphaMode = mode;
  }

  /**
   * 在后台编译探针版代码，编好就让预览显示它；用户的 program 不动，编好之前显示的内容不变。编不过返回诊断，显示的内容也不变。
   * paintUniform：代码里管配色的 uniform 叫什么，值由 setProbePaint 给。model：用户的代码是模型模式。
   * 编完之前又编过别的探针、clearProbe 过，或者渲染器拆了，返回 null，调用方什么也别做。
   * 显卡上下文丢了时先记下、返回空数组，恢复后再编（编不过就不显示探针）。
   */
  async compileProbe(probeSource: string, paintUniform?: string, model = false): Promise<ShaderDiagnostic[] | null> {
    const generation = ++this.probeGeneration;
    const epoch = this.contextEpoch;
    const alpha = this.alphaMode;
    const pending = this.startLink(probeSource, alpha, model);
    if (pending && !(await this.whenLinked(pending, () => generation === this.probeGeneration && epoch === this.contextEpoch))) {
      if (generation !== this.probeGeneration || this.disposed) return null;
      // 编到一半上下文丢了：重来一遍，还没恢复的话就只记下代码
      return this.compileProbe(probeSource, paintUniform, model);
    }
    const linked = pending && this.finishLink(pending, paintUniform);
    if (Array.isArray(linked)) return linked;
    this.clearProbe();
    // linked 为 null 是上下文丢了：只记下代码
    this.probe = linked;
    this.probeSource = { source: probeSource, alpha, extra: paintUniform, model };
    return [];
  }

  /** 探针怎么上色，下一帧起生效 */
  setProbePaint(paint: [number, number, number]): void {
    this.probePaint = paint;
  }

  /** 退出探针，预览回到用户的代码；正在编的探针也不要了 */
  clearProbe(): void {
    this.probeGeneration++;
    this.probeSource = null;
    if (!this.probe) return;
    this.gl.deleteProgram(this.probe.program);
    this.probe = null;
  }

  /**
   * 在后台编译把正在拖的数换成 uniform 的代码（knob.ts 的 knobSource）。编好返回 true，画面先不变，等 setKnob。
   * 编不过、没法在后台编译、显卡上下文丢了返回 false；编完之前又发起过一次返回 null。
   */
  async compileKnob(source: string): Promise<boolean | null> {
    const generation = ++this.knobGeneration;
    if (!this.parallel) return false;
    const pending = this.startLink(source, this.alphaMode);
    if (!pending) return false;
    if (!(await this.whenLinked(pending, () => generation === this.knobGeneration))) return generation === this.knobGeneration ? false : null;
    const linked = this.finishLink(pending, KNOB_UNIFORM);
    if (!linked || Array.isArray(linked)) return false;
    if (this.nextKnob) this.gl.deleteProgram(this.nextKnob.program);
    this.nextKnob = linked;
    return true;
  }

  /**
   * 拖到了新的数值：从下一帧起画 compileKnob 编的那份，直到在这之后发起的 compile / compileAsync 编好，画面换回真正的代码。
   * 没有编好的返回 false（显卡上下文丢过）。
   */
  setKnob(values: readonly number[]): boolean {
    if (this.nextKnob) {
      if (this.knob) this.gl.deleteProgram(this.knob.program);
      this.knob = this.nextKnob;
      this.nextKnob = null;
    }
    if (!this.knob) return false;
    values.forEach((value, i) => (this.knobValues[i] = value));
    this.knobShown = true;
    this.knobVersion++;
    return true;
  }

  /** 编译、链接一份用户代码。编不过返回诊断；显卡上下文丢了（之前就丢了，或者编到一半丢了）返回 null */
  private link(userSource: string, alpha: AlphaMode, extra?: string, model = false): LinkedProgram | ShaderDiagnostic[] | null {
    const pending = this.startLink(userSource, alpha, model);
    return pending && this.finishLink(pending, extra);
  }

  /**
   * 发起编译和链接，不等结果：中间不查任何状态，开着 KHR_parallel_shader_compile 时驱动就能在后台编。
   * 显卡上下文丢了返回 null。model：一定画成模型，不看代码（公式视图生成的代码，见 ProgramSource.model）。
   */
  private startLink(userSource: string, alpha: AlphaMode, model = false): PendingLink | null {
    const gl = this.gl;
    if (!this.vertexShader || gl.isContextLost()) return null;
    const mode = model ? MODEL_MODE : shaderMode(userSource, this.models);
    const vertexSource = mode.model ? buildVertexSource(userSource) : null;
    const vertex = vertexSource === null ? null : gl.createShader(gl.VERTEX_SHADER);
    const vertexShader = vertexSource !== null ? vertex : mode.model ? this.modelVertices() : this.vertexShader;
    if (!vertexShader) return null;
    const stage = gl.createShader(gl.FRAGMENT_SHADER);
    if (!stage) return null;
    if (vertex) {
      gl.shaderSource(vertex, vertexSource!);
      gl.compileShader(vertex);
    }
    gl.shaderSource(stage, buildFragmentSource(userSource, alpha, mode));
    gl.compileShader(stage);
    // 上下文丢了时旧版浏览器会返回 null
    const program: WebGLProgram | null = gl.createProgram();
    if (!program) {
      gl.deleteShader(stage);
      gl.deleteShader(vertex);
      return null;
    }
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, stage);
    gl.linkProgram(program);
    return { program, stage, vertex, userLines: userSource.split("\n").length, mode };
  }

  /** 模型模式的顶点着色器；显卡上下文丢了返回 null */
  private modelVertices(): WebGLShader | null {
    if (!this.modelVertexShader) {
      const shader = this.compileStage(this.gl.VERTEX_SHADER, MODEL_VERTEX_SHADER);
      if (typeof shader === "string") throw new Error("模型的顶点着色器编译失败：" + shader);
      this.modelVertexShader = shader;
    }
    return this.modelVertexShader;
  }

  /** 取编译、链接的结果（还没编完的话会等）。编不过返回诊断；显卡上下文丢了返回 null */
  private finishLink({ program, stage, vertex, userLines, mode }: PendingLink, extra?: string): LinkedProgram | ShaderDiagnostic[] | null {
    const gl = this.gl;
    const skipped = headerLines(mode);
    if (!gl.getShaderParameter(stage, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(stage) ?? "";
      gl.deleteShader(stage);
      gl.deleteShader(vertex);
      gl.deleteProgram(program);
      if (gl.isContextLost()) return null;
      const diagnostics = parseShaderLog(log, skipped, userLines);
      return diagnostics.length
        ? diagnostics
        : [
            {
              severity: "error",
              line: null,
              message: "片段着色器编译失败（驱动未给出原因）",
              raw: log,
            },
          ];
    }
    gl.deleteShader(stage);
    // 片段着色器编得过、顶点着色器编不过：mainVertex 或它用到的函数写了顶点着色器里没有的东西
    if (vertex && !gl.getShaderParameter(vertex, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(vertex) ?? "";
      gl.deleteShader(vertex);
      gl.deleteProgram(program);
      if (gl.isContextLost()) return null;
      const diagnostics = parseShaderLog(log, skipped, userLines);
      if (!diagnostics.length) return [{ severity: "error", line: null, message: "mainVertex 编译失败（驱动未给出原因）", raw: log }];
      return diagnostics.map((d) => ({ ...d, message: `mainVertex：${d.message}` }));
    }
    gl.deleteShader(vertex);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? "";
      gl.deleteProgram(program);
      if (gl.isContextLost()) return null;
      const diagnostics = parseShaderLog(log, skipped, userLines);
      return diagnostics.length
        ? diagnostics
        : [{ severity: "error", line: null, message: "着色器链接失败", raw: log }];
    }

    // 数组 uniform 在部分驱动上只认 "name[0]"
    const arrayLocation = (name: string) =>
      gl.getUniformLocation(program, name + "[0]") ?? gl.getUniformLocation(program, name);
    const uniforms: Uniforms = {
      iResolution: gl.getUniformLocation(program, "iResolution"),
      iTime: gl.getUniformLocation(program, "iTime"),
      iTimeDelta: gl.getUniformLocation(program, "iTimeDelta"),
      iFrameRate: gl.getUniformLocation(program, "iFrameRate"),
      iFrame: gl.getUniformLocation(program, "iFrame"),
      iChannelTime: arrayLocation("iChannelTime"),
      iChannelResolution: arrayLocation("iChannelResolution"),
      iMouse: gl.getUniformLocation(program, "iMouse"),
      iDate: gl.getUniformLocation(program, "iDate"),
      iSampleRate: gl.getUniformLocation(program, "iSampleRate"),
      iChannel: Array.from({ length: CHANNEL_COUNT }, (_, i) =>
        gl.getUniformLocation(program, "iChannel" + i),
      ),
      iCameraPos: mode.surface ? gl.getUniformLocation(program, "iCameraPos") : null,
      iLightDir: mode.surface ? gl.getUniformLocation(program, "iLightDir") : null,
      viewProjection: mode.model ? gl.getUniformLocation(program, "sm_viewProjection") : null,
      cell: mode.model ? gl.getUniformLocation(program, "sm_cell") : null,
      backdrop: mode.model ? gl.getUniformLocation(program, "sm_backdrop") : null,
    };
    return { program, uniforms, model: mode.model, dense: vertex !== null, extra: extra ? gl.getUniformLocation(program, extra) : null };
  }

  // ---------------------------------------------------------------- 节点预览（公式视图）

  /** 画面现在是照哪份代码、哪种 alpha 处理画的；还没有编译成功过是 null */
  get compiled(): { source: string; alpha: AlphaMode } | null {
    return this.programSource;
  }

  /** 画布现在的像素尺寸，也就是 iResolution */
  get size(): { width: number; height: number } {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /** 能不能画节点预览：要能画进浮点纹理 */
  get canPreview(): boolean {
    return this.gl.isContextLost() || this.gl.getExtension("EXT_color_buffer_float") !== null;
  }

  /** 编译好的节点预览还在不在：显卡上下文丢过就没了，要重新编译 */
  hasPreview(slot: PreviewSlot): boolean {
    return this.previews[slot].program !== null;
  }

  /**
   * 在后台编译节点预览用的代码（见 formula/probe.ts 的 buildPreviewSource），编好就换上。返回诊断，空的是成功；
   * 编完之前又发起一次、clearPreview 过或者显卡上下文丢了，返回 null。passUniform：选看循环第几圈的 uniform。model：用户的代码是模型模式
   */
  async compilePreview(slot: PreviewSlot, source: string, indexUniform: string, passUniform?: string, model = false): Promise<ShaderDiagnostic[] | null> {
    const generation = ++this.previews[slot].generation;
    const pending = this.startLink(source, "opaque", model);
    if (!pending || !(await this.whenLinked(pending, () => generation === this.previews[slot].generation))) return null;
    const linked = this.finishLink(pending, indexUniform);
    if (!linked || Array.isArray(linked)) return linked;
    const preview = this.previews[slot];
    if (preview.program) this.gl.deleteProgram(preview.program.program);
    preview.program = linked;
    preview.pass = passUniform ? this.gl.getUniformLocation(linked.program, passUniform) : null;
    return [];
  }

  /** 不要节点预览了：程序、纹理、缓冲都还给显卡 */
  clearPreview(slot: PreviewSlot): void {
    const gl = this.gl;
    const { program, framebuffer, texture, depth, buffers, generation } = this.previews[slot];
    if (program) gl.deleteProgram(program.program);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    gl.deleteRenderbuffer(depth);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    this.previews[slot] = newPreviewState(generation + 1);
  }

  /**
   * 节点预览用到的输入现在是什么样：没变就不用重画。只看代码真的用到的，不随时间变的 shader 播放时也不会白画
   */
  previewInputs(slot: PreviewSlot): string {
    const program = this.previews[slot].program;
    if (!program) return "";
    const u = program.uniforms;
    const { shape, yaw, pitch, zoom, light } = this.view;
    const { elapsed, frameIndex, paused } = this.clock;
    return [
      this.canvas.width,
      this.canvas.height,
      this.channelVersion,
      u.iTime || u.iChannelTime ? elapsed : 0,
      u.iFrame ? frameIndex : 0,
      (u.iTimeDelta || u.iFrameRate) && !paused ? elapsed : 0,
      u.iMouse ? [...this.mouse, this.mouseDown] : 0,
      u.iDate ? Date.now() : 0,
      ...(program.model ? [shape, yaw, pitch, zoom, u.iLightDir ? light : 0] : []),
    ].join();
  }

  /**
   * 按大预览现在的尺寸、时间、鼠标、纹理画一批小图，发起读回，不等显卡。没编译好、画不了时返回 null。
   * 小图排在一张浮点纹理里（见 atlas.ts），一次读回：Direct3D 上一个缓冲里分几次读，后一次会等前一次读完。
   * pass：看循环第几圈，0 是末次。代码是模型模式时，每张都是现在视角下的模型
   */
  drawPreviews(slot: PreviewSlot, jobs: PreviewJob[], pass = 0): PreviewTicket | null {
    const gl = this.gl;
    const preview = this.previews[slot];
    const { program } = preview;
    if (!program || !jobs.length || gl.isContextLost()) return null;
    const atlas = packAtlas(jobs);
    const { places, width, height } = atlas;
    if (!this.previewReserve(preview, width, height, program.model)) return null;

    gl.bindFramebuffer(gl.FRAMEBUFFER, preview.framebuffer);
    if (!program.model) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.useProgram(program.program);
    this.bindInputs(program, this.canvas.width, this.canvas.height, this.lastDt);
    if (preview.pass) gl.uniform1i(preview.pass, pass);
    if (program.model) this.drawModelCells(program, jobs, places);
    else {
      jobs.forEach((job, i) => {
        gl.viewport(places[i].x, places[i].y, job.width, job.height);
        gl.uniform1i(program.extra, job.index);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
    }

    const buffer = preview.buffers.pop() ?? gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 16, gl.STREAM_READ);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return this.previewTicket(preview, jobs, atlas, buffer, fence);
  }

  /** 模型的小图，各画在图集的 places 里 */
  private drawModelCells({ uniforms: u, extra, dense }: LinkedProgram, jobs: PreviewJob[], places: Atlas["places"]): void {
    const gl = this.gl;
    const blend = gl.getExtension("EXT_float_blend") !== null;
    const cells = jobs.map(({ width, height, output = false }, i) => ({ ...places[i], width, height, output }));
    gl.uniform4f(u.backdrop, ...BACKGROUND, blend ? 0 : 1);
    const prepare = (i: number) => {
      gl.uniform1i(extra, jobs[i].index);
      gl.uniform4f(u.cell, cells[i].x, cells[i].y, cells[i].width, cells[i].height);
    };
    this.painter ??= new ModelPainter(gl);
    this.painter.drawCells(this.view.shape, dense, cells, blend, prepare, this.flatVertices);
  }

  /** 准备好至少这么大的浮点纹理；画模型时再带上一样大的深度缓冲 */
  private previewReserve(preview: PreviewState, width: number, height: number, model: boolean): boolean {
    const gl = this.gl;
    const [w, h] = preview.size;
    if (preview.framebuffer && w >= width && h >= height && (preview.depth || !model)) return true;
    if (!gl.getExtension("EXT_color_buffer_float")) return false;
    gl.deleteTexture(preview.texture);
    preview.framebuffer ??= gl.createFramebuffer();
    preview.texture = gl.createTexture();
    preview.size = [Math.max(w, width), Math.max(h, height)];
    gl.bindTexture(gl.TEXTURE_2D, preview.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ...preview.size);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, preview.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, preview.texture, 0);
    if (preview.depth || model) {
      // 小的那张不能还挂着：能画的范围按最小的那个附件算
      gl.deleteRenderbuffer(preview.depth);
      preview.depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, preview.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, ...preview.size);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, preview.depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  private previewTicket(preview: PreviewState, jobs: PreviewJob[], { places, width, height }: Atlas, buffer: WebGLBuffer | null, fence: WebGLSync | null): PreviewTicket {
    const gl = this.gl;
    const epoch = this.contextEpoch;
    const alive = () => epoch === this.contextEpoch && !gl.isContextLost();
    let result: Float32Array[] | null | undefined;
    let open = true;
    const release = () => {
      if (open && alive()) {
        gl.deleteSync(fence);
        // 预览拆掉以后才读完的，缓冲不留着
        if (Object.values(this.previews).includes(preview)) preview.buffers.push(buffer!);
        else gl.deleteBuffer(buffer);
      }
      open = false;
    };
    return {
      read: () => {
        if (!open) return result;
        if (!alive() || !buffer || !fence) {
          open = false;
          return (result = null);
        }
        if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return undefined;
        const all = new Float32Array(width * height * 4);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, all);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        release();
        result = jobs.map((job, i) => {
          const { x, y } = places[i];
          const start = (y * width + x) * 4;
          if (job.width === width) return all.subarray(start, start + job.height * width * 4);
          const own = new Float32Array(job.width * job.height * 4);
          for (let row = 0; row < job.height; row++) {
            const from = start + row * width * 4;
            own.set(all.subarray(from, from + job.width * 4), row * job.width * 4);
          }
          return own;
        });
        return result;
      },
      dispose: release,
    };
  }

  // ---------------------------------------------------------------- 纹理

  private applyParams(index: number): void {
    const gl = this.gl;
    const channel = this.channels[index];
    this.channelVersion++;
    if (!channel.texture || gl.isContextLost()) return;
    const wrap = channel.params.wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const filter = channel.params.filter === "linear" ? gl.LINEAR : gl.NEAREST;

    gl.bindTexture(gl.TEXTURE_2D, channel.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** 把槽里的图传进纹理（空槽传 1×1 黑色），再设好采样方式。显卡上下文丢了时什么也不做，恢复后 setup 再传 */
  private upload(index: number): void {
    const gl = this.gl;
    const channel = this.channels[index];
    if (!channel.texture || gl.isContextLost()) return;

    gl.bindTexture(gl.TEXTURE_2D, channel.texture);
    if (channel.image) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, channel.image);
    } else {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 255]),
      );
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.applyParams(index);
  }

  setChannelImage(index: number, image: TexImageSource, params?: Partial<ChannelParams>): void {
    const channel = this.channels[index];
    Object.assign(channel.params, params);

    const width = (image as HTMLImageElement).naturalWidth || (image as ImageBitmap).width || 1;
    const height = (image as HTMLImageElement).naturalHeight || (image as ImageBitmap).height || 1;
    channel.image = image;
    channel.width = width;
    channel.height = height;
    this.channelResolution[index * 3] = width;
    this.channelResolution[index * 3 + 1] = height;
    this.upload(index);
  }

  /** 槽位置空：绑定 1×1 黑色纹理，保证采样它的着色器依然能正常运行。 */
  clearChannel(index: number): void {
    const channel = this.channels[index];
    channel.image = null;
    channel.width = 1;
    channel.height = 1;
    this.channelResolution[index * 3] = 1;
    this.channelResolution[index * 3 + 1] = 1;
    this.upload(index);
  }

  setChannelParams(index: number, params: Partial<ChannelParams>): void {
    Object.assign(this.channels[index].params, params);
    this.applyParams(index);
  }

  // ---------------------------------------------------------------- 时间 / 输入

  /** 参数是画布内的归一化坐标 [0,1]，原点在左下角；这里换算成像素。 */
  pointerDown(x: number, y: number): void {
    const px = x * this.canvas.width;
    const py = y * this.canvas.height;
    this.mouse.set([px, py, px, py]);
    this.mouseDown = true;
    this.mouseClicked = true;
  }

  pointerMove(x: number, y: number): void {
    if (!this.mouseDown) return;
    this.mouse[0] = x * this.canvas.width;
    this.mouse[1] = y * this.canvas.height;
  }

  pointerUp(): void {
    this.mouseDown = false;
  }

  /** 画面上现在是不是 3D 模型：上一帧画的是什么，编译期间、编译不过时和编辑器里的代码可能不一样 */
  get showsModel(): boolean {
    return this.drewModel;
  }

  /** 现在的模型、视角、光 */
  get modelView(): ModelView {
    return this.view;
  }

  /** 换模型、视角、光，下一帧起生效 */
  setModelView(view: ModelView): void {
    this.view = view;
  }

  setPaused(paused: boolean): void {
    this.clock.paused = paused;
  }

  isPaused(): boolean {
    return this.clock.paused;
  }

  resetTime(): void {
    this.clock.reset();
  }

  getTime(): number {
    return this.clock.elapsed;
  }

  // ---------------------------------------------------------------- 循环

  start(): void {
    if (this.rafId) return;
    this.fpsWindowStart = performance.now();
    this.clock.restart(this.fpsWindowStart);
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (!this.rafId) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /**
   * 不再用了（课程模式的开关关掉）：停掉循环，删掉 GL 对象，把上下文还给浏览器。
   * 一页能同时活着的 WebGL 上下文有上限，超了浏览器会丢掉最早建的那个，也就是自由模式的预览。之后不能再用这个渲染器。
   * 主动还回去的不提示、不恢复；上下文已经丢了的（显卡重置以后），浏览器之后恢复它时再还一次。
   */
  dispose(): void {
    this.disposed = true;
    this.stop();
    const gl = this.gl;
    if (this.program) gl.deleteProgram(this.program.program);
    if (this.probe) gl.deleteProgram(this.probe.program);
    if (this.knob) gl.deleteProgram(this.knob.program);
    if (this.nextKnob) gl.deleteProgram(this.nextKnob.program);
    this.clearPreview("graph");
    this.clearPreview("peek");
    this.program = null;
    this.probe = null;
    this.knob = null;
    this.nextKnob = null;
    this.programSource = null;
    this.probeSource = null;
    this.painter?.release();
    gl.deleteShader(this.vertexShader);
    gl.deleteShader(this.modelVertexShader);
    for (const channel of this.channels) {
      gl.deleteTexture(channel.texture);
      channel.texture = null;
      channel.image = null;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private resize(): [number, number] {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    return [width, height];
  }

  /**
   * 用当前的时间、输入和纹理画一帧到画布上；不推进时间和帧序号。没有可用的着色器时返回 false。
   * 给了 fixedTime 时画面和用户怎么操作、什么时候截无关：
   * 帧序号、帧耗时、帧率按 60 fps 换算成固定值，鼠标当作没点过，日期固定成 2000 年 1 月 1 日 0 点过 fixedTime 秒。
   */
  private render(width: number, height: number, dt: number, options: RenderOptions = {}): boolean {
    const gl = this.gl;
    const { asShown = true, view = this.view, target = null } = options;
    const probe = asShown ? this.probe : null;
    const knob = asShown && !probe && this.knobShown ? this.knob : null;
    const shown = probe ?? knob ?? this.program;
    if (!shown) return false;
    gl.useProgram(shown.program);
    if (probe?.extra) gl.uniform3f(probe.extra, ...this.probePaint);
    if (knob?.extra) gl.uniform4f(knob.extra, ...this.knobValues);
    this.bindInputs(shown, width, height, dt, { ...options, view });
    if (shown.model) {
      this.painter ??= new ModelPainter(gl);
      this.painter.draw(view.shape, shown.dense, width, height, target, this.flatVertices);
    } else gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (asShown) this.drewModel = shown.model;
    return true;
  }

  /** 把时间、输入、纹理传给正在用的 program。width、height 是 iResolution */
  private bindInputs(
    { uniforms: u, model }: LinkedProgram,
    width: number,
    height: number,
    dt: number,
    { fixedTime, fixedMouse, view = this.view }: RenderOptions = {},
  ): void {
    const gl = this.gl;
    const [mx, my, cx, cy] = this.mouse;
    const date = new Date();
    const daySeconds =
      date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000;
    const fixed = fixedTime !== undefined;
    const time = fixed ? fixedTime : this.clock.elapsed;
    this.channelTime.fill(time);

    if (u.iResolution) gl.uniform3f(u.iResolution, width, height, 1);
    if (u.iTime) gl.uniform1f(u.iTime, time);
    if (u.iTimeDelta) gl.uniform1f(u.iTimeDelta, fixed ? 1 / 60 : this.clock.paused ? 0 : dt);
    if (u.iFrameRate) gl.uniform1f(u.iFrameRate, fixed ? 60 : this.fps);
    if (u.iFrame) gl.uniform1i(u.iFrame, fixed ? Math.round(time * 60) : this.clock.frameIndex);
    if (u.iChannelTime) gl.uniform1fv(u.iChannelTime, this.channelTime);
    if (u.iChannelResolution) gl.uniform3fv(u.iChannelResolution, this.channelResolution);
    if (u.iCameraPos) gl.uniform3f(u.iCameraPos, ...cameraPosition(view));
    if (u.iLightDir) gl.uniform3f(u.iLightDir, ...view.light);
    if (u.viewProjection) gl.uniformMatrix4fv(u.viewProjection, false, viewProjection(view, width, height));
    if (u.iMouse) {
      // 画模型时鼠标用来转视角
      if (model) gl.uniform4f(u.iMouse, 0, 0, 0, 0);
      else if (fixed && fixedMouse) {
        // 在这个位置按下以后一直按着
        const [x, y] = [fixedMouse[0] * width, fixedMouse[1] * height];
        gl.uniform4f(u.iMouse, x, y, x, -y);
      } else if (fixed) gl.uniform4f(u.iMouse, 0, 0, 0, 0);
      // z 为正表示按住，w 只在按下的那一帧为正
      else gl.uniform4f(u.iMouse, mx, my, this.mouseDown ? cx : -cx, this.mouseClicked ? cy : -cy);
    }
    if (u.iDate) {
      if (fixed) gl.uniform4f(u.iDate, 2000, 0, 1, time);
      else gl.uniform4f(u.iDate, date.getFullYear(), date.getMonth(), date.getDate(), daySeconds);
    }
    if (u.iSampleRate) gl.uniform1f(u.iSampleRate, 44100);

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.channels[i].texture);
      const loc = u.iChannel[i];
      if (loc) gl.uniform1i(loc, i);
    }
  }

  /**
   * 截一帧：立刻重画一帧，趁绘制缓冲还没被合成清掉（同一个任务里），缩到 maxWidth 宽（比画布窄时不放大）
   * 画进 2D 画布，导出 JPEG，同时返回缩小后的像素（本地预检用）。没有可用的着色器、显卡上下文丢了时返回 null。
   *
   * fixedTime 为空时截的是当前画面（当前时间和输入）；给了就按这个时间画。按固定时间截完会在同一个任务里
   * 按当前时间再画一帧，屏幕上看到的始终是正常的画面，不会闪一下。
   * 截的永远是用户代码的画面，探针打开时也一样（探针同样在同一个任务里画回去）。
   *
   * 画的是 3D 模型时 view 是用的模型和视角，否则是 null：当前画面用现在的；按固定时间截的用现在的模型、默认的视角和光。
   */
  capture(
    maxWidth: number,
    quality: number,
    fixedTime?: number,
  ): { dataUrl: string; width: number; height: number; time: number; pixels: Uint8ClampedArray; view: ModelView | null } | null {
    if (this.gl.isContextLost()) return null;
    const [width, height] = this.resize();
    const view = fixedTime === undefined ? this.view : { ...DEFAULT_VIEW, shape: this.view.shape };
    if (!this.render(width, height, 0, { fixedTime, asShown: false, view })) return null;

    const scale = Math.min(1, maxWidth / width);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(width * scale));
    out.height = Math.max(1, Math.round(height * scale));
    const ctx = out.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.canvas, 0, 0, out.width, out.height);
    // 画的时候上下文丢了：截到的不是这份代码的画面
    if (this.gl.isContextLost()) return null;
    if (fixedTime !== undefined || this.probe || this.knobShown) this.render(width, height, 0);
    return {
      dataUrl: out.toDataURL("image/jpeg", quality),
      width: out.width,
      height: out.height,
      time: fixedTime ?? this.clock.elapsed,
      pixels: ctx.getImageData(0, 0, out.width, out.height).data,
      view: this.program?.model ? view : null,
    };
  }

  /**
   * 课程模式的判定和示意图用：按固定时间（uniform 的约定和截帧自检一样，见 render）把用户代码画进一张
   * width×height 的 8 位纹理，读回 RGBA 像素。和屏幕上看到的一样，超出 0..1 的部分被截断。
   * 第一行是画面最下面一行（和 gl_FragCoord 一样）。没有能画的着色器时返回 null；不碰画布和探针。
   * 显卡上下文丢了（之前就丢了，或者画的时候丢了）也返回 null，不会把没画出来的缓冲当成画面。
   * mouse：鼠标按在画面的哪里（0..1，左下角是原点）；不给就当作没点过（判定都不给）。
   * 画模型时鼠标不起作用；view 是用哪个模型、从哪边看，不给就是球和默认视角。
   */
  renderToPixels(width: number, height: number, time: number, mouse?: readonly [number, number], view: ModelView = DEFAULT_VIEW): Uint8Array | null {
    const gl = this.gl;
    if (!this.program || gl.isContextLost()) return null;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);

    let pixels: Uint8Array | null = null;
    if (this.render(width, height, 0, { fixedTime: time, fixedMouse: mouse, asShown: false, view, target: framebuffer })) {
      pixels = new Uint8Array(width * height * 4);
      // 先填上 0、1、2……255 循环的图样：画的时候上下文丢了、isContextLost 还没变过来时，readPixels 一个字节也不写，
      // 读回的还是这个图样，着色器画不出它
      for (let i = 0; i < pixels.length; i++) pixels[i] = i;
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.isContextLost() || pixels.every((v, i) => v === (i & 255))) pixels = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    return pixels;
  }

  private frame(now: number): void {
    const gl = this.gl;
    // 显卡上下文丢了：什么也不画，时钟也不走，恢复后接着画
    if (gl.isContextLost()) return;

    const dt = this.clock.advance(now);
    this.lastDt = dt;

    const [width, height] = this.resize();

    if (this.render(width, height, dt)) {
      this.mouseClicked = false;
      this.clock.countFrame(now);
    } else {
      this.drewModel = false;
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    this.frameCount++;
    if (now - this.fpsWindowStart >= 500) {
      this.fps = (this.frameCount * 1000) / (now - this.fpsWindowStart);
      this.frameCount = 0;
      this.fpsWindowStart = now;
    }
    this.onStats?.({ time: this.clock.elapsed, fps: this.fps, width, height, model: this.drewModel });
  }
}

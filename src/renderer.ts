import {
  VERTEX_SHADER,
  buildFragmentSource,
  HEADER_LINES,
  parseShaderLog,
  type AlphaMode,
  type ShaderDiagnostic,
} from "./glsl";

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
}

interface Channel {
  texture: WebGLTexture;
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
}

interface LinkedProgram {
  program: WebGLProgram;
  uniforms: Uniforms;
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
 */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly vertexShader: WebGLShader;
  private readonly channels: Channel[] = [];

  private program: WebGLProgram | null = null;
  private uniforms: Uniforms | null = null;
  /** 公式视图的探针版着色器：有它时预览显示它，program 还是用户的代码 */
  private probe: LinkedProgram | null = null;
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

  /** clock：和别的渲染器共用的时钟（课程模式的预览和目标窗口）；不给就自己建一个 */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    clock?: Clock,
  ) {
    this.clock = clock ?? new Clock();
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("当前环境不支持 WebGL2");
    this.gl = gl;

    const vs = this.compileStage(gl.VERTEX_SHADER, VERTEX_SHADER);
    if (typeof vs === "string") throw new Error("内置顶点着色器编译失败：" + vs);
    this.vertexShader = vs;

    // 绑定一个空 VAO；顶点数据完全由 gl_VertexID 生成，不需要任何属性。
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      this.channels.push({
        texture: gl.createTexture()!,
        width: 1,
        height: 1,
        params: { wrap: "repeat", filter: "linear" },
      });
      this.clearChannel(i);
    }
  }

  // ---------------------------------------------------------------- 着色器

  private compileStage(type: number, source: string): WebGLShader | string {
    const gl = this.gl;
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "";
      gl.deleteShader(shader);
      return log;
    }
    return shader;
  }

  /**
   * 编译并启用新的片段着色器。
   * 返回空数组表示成功；否则返回带编辑器行号的诊断信息，且画面保持不变。
   */
  compile(userSource: string): ShaderDiagnostic[] {
    const linked = this.link(userSource);
    if (Array.isArray(linked)) return linked;
    if (this.program) this.gl.deleteProgram(this.program);
    this.program = linked.program;
    this.uniforms = linked.uniforms;
    return [];
  }

  /** 换 alpha 的处理方式（见 glsl.ts 的 AlphaMode）：下一次 compile 起生效 */
  setAlphaMode(mode: AlphaMode): void {
    this.alphaMode = mode;
  }

  /** 编译探针版代码，成功就让预览显示它；用户的 program 不动。失败时返回诊断，显示的内容不变 */
  compileProbe(probeSource: string): ShaderDiagnostic[] {
    const linked = this.link(probeSource);
    if (Array.isArray(linked)) return linked;
    this.clearProbe();
    this.probe = linked;
    return [];
  }

  /** 退出探针，预览回到用户的代码 */
  clearProbe(): void {
    if (!this.probe) return;
    this.gl.deleteProgram(this.probe.program);
    this.probe = null;
  }

  private link(userSource: string): LinkedProgram | ShaderDiagnostic[] {
    const gl = this.gl;
    const userLines = userSource.split("\n").length;
    const stage = this.compileStage(gl.FRAGMENT_SHADER, buildFragmentSource(userSource, this.alphaMode));

    if (typeof stage === "string") {
      const diagnostics = parseShaderLog(stage, HEADER_LINES, userLines);
      return diagnostics.length
        ? diagnostics
        : [
            {
              severity: "error",
              line: null,
              message: "片段着色器编译失败（驱动未给出原因）",
              raw: stage,
            },
          ];
    }

    const program = gl.createProgram()!;
    gl.attachShader(program, this.vertexShader);
    gl.attachShader(program, stage);
    gl.linkProgram(program);
    gl.deleteShader(stage);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? "";
      gl.deleteProgram(program);
      const diagnostics = parseShaderLog(log, HEADER_LINES, userLines);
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
    };
    return { program, uniforms };
  }

  // ---------------------------------------------------------------- 纹理

  private applyParams(index: number): void {
    const gl = this.gl;
    const channel = this.channels[index];
    const wrap = channel.params.wrap === "repeat" ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    const filter = channel.params.filter === "linear" ? gl.LINEAR : gl.NEAREST;

    gl.bindTexture(gl.TEXTURE_2D, channel.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  setChannelImage(index: number, image: TexImageSource, params?: Partial<ChannelParams>): void {
    const gl = this.gl;
    const channel = this.channels[index];
    Object.assign(channel.params, params);

    gl.bindTexture(gl.TEXTURE_2D, channel.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.bindTexture(gl.TEXTURE_2D, null);

    const width = (image as HTMLImageElement).naturalWidth || (image as ImageBitmap).width || 1;
    const height = (image as HTMLImageElement).naturalHeight || (image as ImageBitmap).height || 1;
    channel.width = width;
    channel.height = height;
    this.channelResolution[index * 3] = width;
    this.channelResolution[index * 3 + 1] = height;
    this.applyParams(index);
  }

  /** 槽位置空：绑定 1×1 黑色纹理，保证采样它的着色器依然能正常运行。 */
  clearChannel(index: number): void {
    const gl = this.gl;
    const channel = this.channels[index];

    gl.bindTexture(gl.TEXTURE_2D, channel.texture);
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
    gl.bindTexture(gl.TEXTURE_2D, null);

    channel.width = 1;
    channel.height = 1;
    this.channelResolution[index * 3] = 1;
    this.channelResolution[index * 3 + 1] = 1;
    this.applyParams(index);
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
   */
  dispose(): void {
    this.stop();
    const gl = this.gl;
    if (this.program) gl.deleteProgram(this.program);
    if (this.probe) gl.deleteProgram(this.probe.program);
    this.program = null;
    this.uniforms = null;
    this.probe = null;
    gl.deleteShader(this.vertexShader);
    for (const channel of this.channels) gl.deleteTexture(channel.texture);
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
   * fixedTime：按这个时间画（截帧自检用），同一份代码每次画得一样，和用户怎么操作、什么时候截无关：
   * 帧序号、帧耗时、帧率按 60 fps 换算成固定值，鼠标当作没点过，日期固定成 2000 年 1 月 1 日 0 点过 fixedTime 秒。
   * useProbe 为 false 时不管探针，画用户的代码（截帧给 AI 助手用）。
   */
  private render(width: number, height: number, dt: number, fixedTime?: number, useProbe = true): boolean {
    const gl = this.gl;
    const probe = useProbe ? this.probe : null;
    const program = probe ? probe.program : this.program;
    const u = probe ? probe.uniforms : this.uniforms;
    if (!program || !u) return false;
    gl.useProgram(program);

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
    if (u.iMouse) {
      if (fixed) gl.uniform4f(u.iMouse, 0, 0, 0, 0);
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

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /**
   * 截一帧：立刻重画一帧，趁绘制缓冲还没被合成清掉（同一个任务里），缩到 maxWidth 宽（比画布窄时不放大）
   * 画进 2D 画布，导出 JPEG，同时返回缩小后的像素（本地预检用）。没有可用的着色器时返回 null。
   *
   * fixedTime 为空时截的是当前画面（当前时间和输入）；给了就按这个时间画。按固定时间截完会在同一个任务里
   * 按当前时间再画一帧，屏幕上看到的始终是正常的画面，不会闪一下。
   * 截的永远是用户代码的画面，探针打开时也一样（探针同样在同一个任务里画回去）。
   */
  capture(
    maxWidth: number,
    quality: number,
    fixedTime?: number,
  ): { dataUrl: string; width: number; height: number; time: number; pixels: Uint8ClampedArray } | null {
    const [width, height] = this.resize();
    if (!this.render(width, height, 0, fixedTime, false)) return null;

    const scale = Math.min(1, maxWidth / width);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(width * scale));
    out.height = Math.max(1, Math.round(height * scale));
    const ctx = out.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.canvas, 0, 0, out.width, out.height);
    if (fixedTime !== undefined || this.probe) this.render(width, height, 0);
    return {
      dataUrl: out.toDataURL("image/jpeg", quality),
      width: out.width,
      height: out.height,
      time: fixedTime ?? this.clock.elapsed,
      pixels: ctx.getImageData(0, 0, out.width, out.height).data,
    };
  }

  /**
   * 课程模式的判定和示意图用：按固定时间（uniform 的约定和截帧自检一样，见 render）把用户代码画进一张
   * width×height 的 8 位纹理，读回 RGBA 像素。和屏幕上看到的一样，超出 0..1 的部分被截断。
   * 第一行是画面最下面一行（和 gl_FragCoord 一样）。没有能画的着色器时返回 null；不碰画布和探针。
   */
  renderToPixels(width: number, height: number, time: number): Uint8Array | null {
    const gl = this.gl;
    if (!this.program) return null;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);

    let pixels: Uint8Array | null = null;
    if (this.render(width, height, 0, time, false)) {
      pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    return pixels;
  }

  private frame(now: number): void {
    const gl = this.gl;

    const dt = this.clock.advance(now);

    const [width, height] = this.resize();

    if (this.render(width, height, dt)) {
      this.mouseClicked = false;
      this.clock.countFrame(now);
    } else {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    this.frameCount++;
    if (now - this.fpsWindowStart >= 500) {
      this.fps = (this.frameCount * 1000) / (now - this.fpsWindowStart);
      this.frameCount = 0;
      this.fpsWindowStart = now;
    }
    this.onStats?.({ time: this.clock.elapsed, fps: this.fps, width, height });
  }
}

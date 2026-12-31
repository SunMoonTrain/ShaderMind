/**
 * 测试用的假 WebGL2 上下文和画布（renderer.test.ts、course/judge.test.ts 用）：只实现渲染器用到的调用，记下状态，
 * 能模拟显卡上下文丢失和恢复。和浏览器一样：丢了以后 isContextLost 为 true、create* 返回 null、别的调用什么也不做；
 * 要非空对象的参数传了 null 会抛 TypeError；恢复以后旧上下文建的对象都作废，再用就记进 misuse。
 */

/** 着色器源码里有这个记号就编不过 */
export const FAIL_MARK = "FAKE_COMPILE_ERROR";

interface FakeObject {
  generation: number;
  deleted: boolean;
}

interface FakeShader extends FakeObject {
  type: number;
  source: string;
  compiled: boolean;
}

interface FakeProgram extends FakeObject {
  shaders: FakeShader[];
  linked: boolean;
  /** 后台编译还要再问几次 COMPLETION_STATUS_KHR 才算编完 */
  pollsLeft: number;
}

export interface FakeTexture extends FakeObject {
  /** texImage2D 传进来的图；按尺寸传的（空槽的 1×1 黑色、读回用的纹理）为 null */
  image: unknown;
  width: number;
  height: number;
  /** 上传时 UNPACK_FLIP_Y_WEBGL 开没开 */
  flipY: boolean;
  params: Record<number, number>;
}

export class FakeGL {
  readonly VERTEX_SHADER = 0x8b31;
  readonly FRAGMENT_SHADER = 0x8b30;
  readonly COMPILE_STATUS = 0x8b81;
  readonly COMPLETION_STATUS_KHR = 0x91b1;
  readonly LINK_STATUS = 0x8b82;
  readonly TEXTURE_2D = 0x0de1;
  readonly TEXTURE0 = 0x84c0;
  readonly TEXTURE_WRAP_S = 0x2802;
  readonly TEXTURE_WRAP_T = 0x2803;
  readonly TEXTURE_MIN_FILTER = 0x2801;
  readonly TEXTURE_MAG_FILTER = 0x2800;
  readonly REPEAT = 0x2901;
  readonly CLAMP_TO_EDGE = 0x812f;
  readonly LINEAR = 0x2601;
  readonly NEAREST = 0x2600;
  readonly RGBA = 0x1908;
  readonly UNSIGNED_BYTE = 0x1401;
  readonly UNPACK_FLIP_Y_WEBGL = 0x9240;
  readonly FRAMEBUFFER = 0x8d40;
  readonly COLOR_ATTACHMENT0 = 0x8ce0;
  readonly READ_FRAMEBUFFER = 0x8ca8;
  readonly DRAW_FRAMEBUFFER = 0x8ca9;
  readonly DEPTH_ATTACHMENT = 0x8d00;
  readonly RENDERBUFFER = 0x8d41;
  readonly RGBA8 = 0x8058;
  readonly DEPTH_COMPONENT24 = 0x81a6;
  readonly DEPTH_BUFFER_BIT = 0x0100;
  readonly DEPTH_TEST = 0x0b71;
  readonly CULL_FACE = 0x0b44;
  readonly BLEND = 0x0be2;
  readonly SCISSOR_TEST = 0x0c11;
  readonly COLOR = 0x1800;
  readonly DEPTH = 0x1801;
  readonly FRONT = 0x0404;
  readonly BACK = 0x0405;
  readonly ZERO = 0;
  readonly ONE = 1;
  readonly SRC_ALPHA = 0x0302;
  readonly ONE_MINUS_SRC_ALPHA = 0x0303;
  readonly ARRAY_BUFFER = 0x8892;
  readonly ELEMENT_ARRAY_BUFFER = 0x8893;
  readonly STATIC_DRAW = 0x88e4;
  readonly UNSIGNED_SHORT = 0x1403;
  readonly TRIANGLES = 0x0004;
  readonly COLOR_BUFFER_BIT = 0x4000;
  readonly RGBA32F = 0x8814;
  readonly FLOAT = 0x1406;
  readonly PIXEL_PACK_BUFFER = 0x88eb;
  readonly STREAM_READ = 0x88e1;
  readonly SYNC_GPU_COMMANDS_COMPLETE = 0x9117;
  readonly SYNC_STATUS = 0x9114;
  readonly SIGNALED = 0x9119;
  readonly UNSIGNALED = 0x9118;

  lost = false;
  /** 第几个上下文：每恢复一次加一，之前建的对象都作废 */
  generation = 0;
  /** 用错的地方（用了作废的对象、画的时候没绑 VAO 之类），正常应该一直是空的 */
  readonly misuse: string[] = [];
  /** 每次 drawArrays 画的片段着色器源码 */
  readonly draws: string[] = [];
  /** 每次 drawElements（画模型）画的片段着色器源码 */
  readonly modelDraws: string[] = [];
  /** enable 过、还没 disable 的；画平面时应该一个都没有 */
  readonly enabled = new Set<number>();
  /** 画平面用的是第一个建的 VAO */
  private flatVao: FakeObject | null = null;
  /** 建过的所有纹理，按建的先后 */
  readonly textures: FakeTexture[] = [];
  /** readPixels 往缓冲里写的值 */
  readback = 7;
  /** 模拟「画的时候上下文丢了、isContextLost 还没变过来」：readPixels 一个字节也不写 */
  dropReadback = false;
  flipY = false;
  /** 打开后提供 KHR_parallel_shader_compile：链接后要问 parallelPolls 次 COMPLETION_STATUS_KHR 才编完 */
  parallel = false;
  parallelPolls = 3;
  vao: FakeObject | null = null;
  /** 有没有 EXT_color_buffer_float */
  floatBuffers = true;
  /** 有没有 EXT_float_blend */
  floatBlend = true;
  /** 显卡画完了没有：fenceSync 的状态 */
  signaled = false;
  /** 建过的缓冲、帧缓冲、fence、program，查有没有漏删 */
  readonly objects: FakeObject[] = [];

  private packBuffer: FakeObject | null = null;
  private boundTexture: FakeTexture | null = null;
  private current: FakeProgram | null = null;
  private lostEvent: Event | null = null;

  constructor(private readonly canvas: EventTarget) {}

  // ---------------------------------------------------------------- 模拟丢失和恢复

  /** WEBGL_lose_context 的 loseContext：马上算丢了，然后发丢失事件（浏览器里事件晚一点才到） */
  loseContext(): void {
    if (this.lost) return;
    this.lost = true;
    this.lostEvent = new Event("webglcontextlost", { cancelable: true });
    this.canvas.dispatchEvent(this.lostEvent);
  }

  /** WEBGL_lose_context 的 restoreContext：丢失事件被 preventDefault 过才能恢复；返回恢复了没有 */
  restoreContext(): boolean {
    if (!this.lost || !this.lostEvent?.defaultPrevented) return false;
    this.lost = false;
    this.generation++;
    this.flipY = false;
    this.vao = null;
    this.flatVao = null;
    this.enabled.clear();
    this.boundTexture = null;
    this.packBuffer = null;
    this.current = null;
    this.canvas.dispatchEvent(new Event("webglcontextrestored"));
    return true;
  }

  /** 现在这个上下文里还活着的纹理，按建的先后 */
  liveTextures(): FakeTexture[] {
    return this.textures.filter((t) => t.generation === this.generation && !t.deleted);
  }

  isContextLost(): boolean {
    return this.lost;
  }

  getExtension(name: string): object | null {
    if (this.lost) return null;
    if (name === "KHR_parallel_shader_compile") return this.parallel ? { COMPLETION_STATUS_KHR: this.COMPLETION_STATUS_KHR } : null;
    if (name === "EXT_color_buffer_float") return this.floatBuffers ? {} : null;
    if (name === "EXT_float_blend") return this.floatBlend ? {} : null;
    if (name !== "WEBGL_lose_context") return null;
    return { loseContext: () => this.loseContext(), restoreContext: () => this.restoreContext() };
  }

  // ---------------------------------------------------------------- 对象

  private create<T extends FakeObject>(fields: Omit<T, keyof FakeObject>): T | null {
    if (this.lost) return null;
    const object = { ...fields, generation: this.generation, deleted: false } as T;
    this.objects.push(object);
    return object;
  }

  /** 参数能不能用：null 且不许为空时抛 TypeError（和浏览器一样）；丢了时不用；作废的对象记进 misuse */
  private usable(object: FakeObject | null, call: string, nullable = false): object is FakeObject {
    if (object === null) {
      if (!nullable) throw new TypeError(`${call}: 参数不能是 null`);
      return false;
    }
    if (this.lost) return false;
    if (object.generation !== this.generation) {
      this.misuse.push(`${call}: 用了旧上下文建的对象`);
      return false;
    }
    if (object.deleted) {
      this.misuse.push(`${call}: 用了删掉的对象`);
      return false;
    }
    return true;
  }

  createShader(type: number): FakeShader | null {
    return this.create<FakeShader>({ type, source: "", compiled: false });
  }

  shaderSource(shader: FakeShader | null, source: string): void {
    if (this.usable(shader, "shaderSource")) shader.source = source;
  }

  compileShader(shader: FakeShader | null): void {
    if (this.usable(shader, "compileShader")) shader.compiled = !shader.source.includes(FAIL_MARK);
  }

  getShaderParameter(shader: FakeShader | null, _pname: number): boolean | null {
    return this.usable(shader, "getShaderParameter") ? shader.compiled : null;
  }

  getShaderInfoLog(shader: FakeShader | null): string | null {
    return this.usable(shader, "getShaderInfoLog") ? "" : null;
  }

  deleteShader(shader: FakeShader | null): void {
    if (this.usable(shader, "deleteShader", true)) shader.deleted = true;
  }

  createProgram(): FakeProgram | null {
    return this.create<FakeProgram>({ shaders: [], linked: false, pollsLeft: 0 });
  }

  attachShader(program: FakeProgram | null, shader: FakeShader | null): void {
    if (this.usable(program, "attachShader") && this.usable(shader, "attachShader")) program.shaders.push(shader);
  }

  linkProgram(program: FakeProgram | null): void {
    if (!this.usable(program, "linkProgram")) return;
    program.linked = program.shaders.length === 2 && program.shaders.every((s) => s.compiled);
    program.pollsLeft = this.parallel ? this.parallelPolls : 0;
  }

  getProgramParameter(program: FakeProgram | null, pname: number): boolean | null {
    if (!this.usable(program, "getProgramParameter")) return pname === this.COMPLETION_STATUS_KHR ? true : null;
    if (pname === this.COMPLETION_STATUS_KHR) return program.pollsLeft-- <= 0;
    return program.linked;
  }

  getProgramInfoLog(program: FakeProgram | null): string | null {
    return this.usable(program, "getProgramInfoLog") ? "" : null;
  }

  deleteProgram(program: FakeProgram | null): void {
    if (this.usable(program, "deleteProgram", true)) program.deleted = true;
  }

  getUniformLocation(program: FakeProgram | null, name: string): { name: string } | null {
    return this.usable(program, "getUniformLocation") ? { name } : null;
  }

  useProgram(program: FakeProgram | null): void {
    if (program === null) this.current = null;
    else if (this.usable(program, "useProgram", true)) this.current = program;
  }

  uniform1f(): void {}
  uniform1i(): void {}
  uniform3f(): void {}
  uniform4f(..._args: unknown[]): void {}
  uniform1fv(): void {}
  uniform3fv(): void {}
  uniformMatrix4fv(): void {}

  createTexture(): FakeTexture | null {
    const texture = this.create<FakeTexture>({ image: null, width: 0, height: 0, flipY: false, params: {} });
    if (texture) this.textures.push(texture);
    return texture;
  }

  bindTexture(_target: number, texture: FakeTexture | null): void {
    if (texture === null) this.boundTexture = null;
    else if (this.usable(texture, "bindTexture", true)) this.boundTexture = texture;
  }

  /** 两种写法：(target, level, internalformat, format, type, 图) 和 (target, level, internalformat, 宽, 高, border, format, type, 像素) */
  texImage2D(...args: unknown[]): void {
    if (this.lost) return;
    const texture = this.boundTexture;
    if (!texture) return void this.misuse.push("texImage2D: 没绑纹理");
    texture.flipY = this.flipY;
    if (args.length === 6) {
      const image = args[5] as { naturalWidth?: number; naturalHeight?: number };
      texture.image = image;
      texture.width = image.naturalWidth ?? 0;
      texture.height = image.naturalHeight ?? 0;
    } else {
      texture.image = null;
      texture.width = args[3] as number;
      texture.height = args[4] as number;
    }
  }

  texParameteri(_target: number, pname: number, value: number): void {
    if (this.lost) return;
    if (this.boundTexture) this.boundTexture.params[pname] = value;
    else this.misuse.push("texParameteri: 没绑纹理");
  }

  texStorage2D(_target: number, _levels: number, _format: number, width: number, height: number): void {
    if (this.lost) return;
    if (!this.boundTexture) return void this.misuse.push("texStorage2D: 没绑纹理");
    this.boundTexture.width = width;
    this.boundTexture.height = height;
  }

  createBuffer(): FakeObject | null {
    return this.create<FakeObject>({});
  }

  bindBuffer(_target: number, buffer: FakeObject | null): void {
    if (buffer === null) this.packBuffer = null;
    else if (this.usable(buffer, "bindBuffer", true)) this.packBuffer = buffer;
  }

  bufferData(): void {
    if (!this.lost && !this.packBuffer) this.misuse.push("bufferData: 没绑缓冲");
  }

  /** 第 i 个数写成 i，看得出每张图取的是哪一段 */
  getBufferSubData(_target: number, _offset: number, out: Float32Array): void {
    if (this.lost) return;
    if (!this.packBuffer) return void this.misuse.push("getBufferSubData: 没绑缓冲");
    for (let i = 0; i < out.length; i++) out[i] = i;
  }

  deleteBuffer(buffer: FakeObject | null): void {
    if (this.usable(buffer, "deleteBuffer", true)) buffer.deleted = true;
  }

  fenceSync(): FakeObject | null {
    return this.create<FakeObject>({});
  }

  getSyncParameter(sync: FakeObject | null): number {
    return this.usable(sync, "getSyncParameter") && this.signaled ? this.SIGNALED : this.UNSIGNALED;
  }

  deleteSync(sync: FakeObject | null): void {
    if (this.usable(sync, "deleteSync", true)) sync.deleted = true;
  }

  flush(): void {}

  deleteTexture(texture: FakeTexture | null): void {
    if (this.usable(texture, "deleteTexture", true)) texture.deleted = true;
  }

  activeTexture(): void {}

  createVertexArray(): FakeObject | null {
    const vao = this.create<FakeObject>({});
    this.flatVao ??= vao;
    return vao;
  }

  enableVertexAttribArray(): void {}
  vertexAttribPointer(): void {}

  cullFace(): void {}
  blendFuncSeparate(): void {}

  enable(cap: number): void {
    if (!this.lost) this.enabled.add(cap);
  }

  disable(cap: number): void {
    this.enabled.delete(cap);
  }

  bindVertexArray(vao: FakeObject | null): void {
    if (vao === null) this.vao = null;
    else if (this.usable(vao, "bindVertexArray", true)) this.vao = vao;
  }

  pixelStorei(pname: number, value: boolean): void {
    if (!this.lost && pname === this.UNPACK_FLIP_Y_WEBGL) this.flipY = value;
  }

  // ---------------------------------------------------------------- 画

  viewport(): void {}
  clearColor(): void {}
  clear(): void {}
  clearBufferfv(): void {}
  scissor(): void {}

  drawArrays(): void {
    if (this.lost) return;
    if (!this.vao) this.misuse.push("drawArrays: 没绑 VAO");
    else if (this.vao !== this.flatVao) this.misuse.push("drawArrays: 绑的是模型的 VAO");
    if (this.enabled.size) this.misuse.push("drawArrays: 深度、剔除或混合没关");
    this.record("drawArrays", this.draws);
  }

  drawElements(): void {
    if (this.lost) return;
    if (!this.vao || this.vao === this.flatVao) this.misuse.push("drawElements: 没绑模型的 VAO");
    this.record("drawElements", this.modelDraws);
  }

  private record(call: string, draws: string[]): void {
    const program = this.current;
    if (!program?.linked) return void this.misuse.push(`${call}: 没有能用的 program`);
    draws.push(program.shaders.find((s) => s.type === this.FRAGMENT_SHADER)?.source ?? "");
  }

  createRenderbuffer(): FakeObject | null {
    return this.create<FakeObject>({});
  }

  bindRenderbuffer(_target: number, buffer: FakeObject | null): void {
    if (buffer !== null) this.usable(buffer, "bindRenderbuffer", true);
  }

  renderbufferStorageMultisample(): void {}
  renderbufferStorage(): void {}

  framebufferRenderbuffer(_target: number, _attachment: number, _kind: number, buffer: FakeObject | null): void {
    if (buffer !== null) this.usable(buffer, "framebufferRenderbuffer", true);
  }

  deleteRenderbuffer(buffer: FakeObject | null): void {
    if (this.usable(buffer, "deleteRenderbuffer", true)) buffer.deleted = true;
  }

  blitFramebuffer(): void {}

  createFramebuffer(): FakeObject | null {
    return this.create<FakeObject>({});
  }

  bindFramebuffer(_target: number, framebuffer: FakeObject | null): void {
    if (framebuffer !== null) this.usable(framebuffer, "bindFramebuffer", true);
  }

  framebufferTexture2D(_target: number, _attachment: number, _textarget: number, texture: FakeTexture | null): void {
    if (texture !== null) this.usable(texture, "framebufferTexture2D", true);
  }

  deleteFramebuffer(framebuffer: FakeObject | null): void {
    if (this.usable(framebuffer, "deleteFramebuffer", true)) framebuffer.deleted = true;
  }

  readPixels(_x: number, _y: number, _width: number, _height: number, _format: number, _type: number, pixels: Uint8Array | number): void {
    if (this.lost || this.dropReadback) return;
    // 往绑着的缓冲里读时传的是偏移，往数组里读时不能绑着缓冲
    if ((typeof pixels === "number") !== (this.packBuffer !== null)) return void this.misuse.push("readPixels: 目标和绑着的缓冲对不上");
    if (typeof pixels !== "number") pixels.fill(this.readback);
  }
}

/** 假画布：getContext("webgl2") 给 FakeGL，丢失、恢复事件也发在它上面 */
export class FakeCanvas extends EventTarget {
  width = 300;
  height = 150;
  clientWidth = 32;
  clientHeight = 16;
  readonly style = { visibility: "" };
  readonly gl = new FakeGL(this);

  getContext(type: string): FakeGL | null {
    return type === "webgl2" ? this.gl : null;
  }
}

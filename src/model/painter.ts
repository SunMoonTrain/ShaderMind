/** 模型模式的绘制：顶点缓冲、抗锯齿的缓冲，和画完以后恢复 WebGL 状态 */
import { buildMesh, VERTEX_FLOATS, type Shape } from "./mesh";

/** 背景 */
export const BACKGROUND = [0.11, 0.11, 0.12] as const;
/** 抗锯齿：每个像素采样几次。WebGL2 保证至少支持 4 */
const SAMPLES = 4;

/** 读回的小图里，a 小于 BACKDROP_LIMIT 的是背景：模型没盖住的像素。循环变量的 a 是圈数，离它很远 */
const BACKDROP_ALPHA = -1_000_000;
export const BACKDROP_LIMIT = -100_000;

/** 小图图集里的一格 */
export interface Cell {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 画原画面：先填背景色，再把颜色混上去；别的只留最近的表面，值原样写进去 */
  output: boolean;
}

interface Buffers {
  vao: WebGLVertexArrayObject | null;
  count: number;
}

/**
 * 画布建的时候没开深度和抗锯齿，以后也改不了，所以先画进自己的多重采样缓冲，合成一张单采样的纹理，再搬到画布上。
 * 中间那张纹理不能省：多重采样缓冲直接搬到画布会报 INVALID_OPERATION，画面全黑。
 * 显卡上下文丢了时直接扔掉，恢复后重新建一个；不用再删里面的对象。
 */
export class ModelPainter {
  private readonly shapes = new Map<string, Buffers>();
  private size: [number, number] = [0, 0];
  private framebuffer: WebGLFramebuffer | null = null;
  private color: WebGLRenderbuffer | null = null;
  private depth: WebGLRenderbuffer | null = null;
  private resolved: WebGLFramebuffer | null = null;
  private texture: WebGLTexture | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /**
   * 画一个模型到 target（null 是画布）。dense：代码要变形顶点，用分得细的那份。program 和 uniform 已经设好了；vao 是画平面时绑的那个，画完绑回去。
   */
  draw(shape: Shape, dense: boolean, width: number, height: number, target: WebGLFramebuffer | null, vao: WebGLVertexArrayObject | null): void {
    const gl = this.gl;
    this.reserve(width, height);
    const mesh = this.meshOf(shape, dense);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(...BACKGROUND, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(mesh.vao);
    this.blended(mesh);
    this.restore(vao);
    const copy = (from: WebGLFramebuffer | null, to: WebGLFramebuffer | null) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    };
    copy(this.framebuffer, this.resolved);
    copy(this.resolved, target);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  }

  /**
   * 把一批小图画进现在绑着的浮点图集（要带深度缓冲）。program 和公用的 uniform 已经设好了，prepare 设第 i 张自己的。
   * blend：显卡能不能往浮点纹理里混合；不能时原画面也只留最近的表面，由着色器混到背景上
   */
  drawCells(shape: Shape, dense: boolean, cells: Cell[], blend: boolean, prepare: (i: number) => void, vao: WebGLVertexArrayObject | null): void {
    const gl = this.gl;
    const mesh = this.meshOf(shape, dense);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, BACKDROP_ALPHA]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(mesh.vao);
    cells.forEach(({ x, y, width, height, output }, i) => {
      gl.viewport(x, y, width, height);
      prepare(i);
      if (output) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x, y, width, height);
        gl.clearBufferfv(gl.COLOR, 0, [...BACKGROUND, 1]);
        gl.disable(gl.SCISSOR_TEST);
      }
      if (output && blend) {
        this.blended(mesh);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
      } else gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    });
    this.restore(vao);
  }

  /** 混合着画：半透明要从远到近，先画背面，再画正面 */
  private blended(mesh: Buffers): void {
    const gl = this.gl;
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    // 背景的 alpha 是 1，一直留着：画布不透明
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (const hidden of [gl.FRONT, gl.BACK]) {
      gl.cullFace(hidden);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  /** 画平面、读回小图都当这些没动过 */
  private restore(vao: WebGLVertexArrayObject | null): void {
    const gl = this.gl;
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
  }

  /** 不画模型了：和画布一样大的缓冲还给显卡，顶点留着 */
  release(): void {
    const gl = this.gl;
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.color);
    gl.deleteRenderbuffer(this.depth);
    gl.deleteFramebuffer(this.resolved);
    gl.deleteTexture(this.texture);
    this.framebuffer = this.color = this.depth = this.resolved = this.texture = null;
    this.size = [0, 0];
  }

  private reserve(width: number, height: number): void {
    if (this.framebuffer && this.size[0] === width && this.size[1] === height) return;
    this.release();
    const gl = this.gl;
    this.size = [width, height];
    this.framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    this.color = this.attach(gl.COLOR_ATTACHMENT0, gl.RGBA8);
    this.depth = this.attach(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.resolved = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.resolved);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
  }

  private attach(attachment: number, format: number): WebGLRenderbuffer | null {
    const gl = this.gl;
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, format, ...this.size);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
    return buffer;
  }

  /** 第一次画这个模型时才建 */
  private meshOf(shape: Shape, dense: boolean): Buffers {
    const key = `${shape} ${dense}`;
    const known = this.shapes.get(key);
    if (known) return known;
    const gl = this.gl;
    const { vertices, indices } = buildMesh(shape, dense);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    // 位置、法线、uv，编号和 MODEL_VERTEX_SHADER 里的 location 一致
    let offset = 0;
    [3, 3, 2].forEach((size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, VERTEX_FLOATS * 4, offset * 4);
      offset += size;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    const buffers = { vao, count: indices.length };
    this.shapes.set(key, buffers);
    return buffers;
  }
}

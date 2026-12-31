/** 模型模式的绘制：顶点缓冲、带深度的画布，和画完以后恢复 WebGL 状态 */
import { buildMesh, VERTEX_FLOATS, type Shape } from "./mesh";

/** 背景 */
const BACKGROUND = [0.11, 0.11, 0.12] as const;

interface Buffers {
  vao: WebGLVertexArrayObject | null;
  count: number;
}

/**
 * 画布建的时候没开深度，以后也改不了，所以先画进自己的缓冲，再搬到画布上。
 * 显卡上下文丢了时直接扔掉，恢复后重新建一个；不用再删里面的对象。
 */
export class ModelPainter {
  private readonly shapes = new Map<Shape, Buffers>();
  private size: [number, number] = [0, 0];
  private framebuffer: WebGLFramebuffer | null = null;
  private color: WebGLRenderbuffer | null = null;
  private depth: WebGLRenderbuffer | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /**
   * 画一个模型到 target（null 是画布）。program 和 uniform 已经设好了；vao 是画平面时绑的那个，画完绑回去。
   */
  draw(shape: Shape, width: number, height: number, target: WebGLFramebuffer | null, vao: WebGLVertexArrayObject | null): void {
    const gl = this.gl;
    this.reserve(width, height);
    const mesh = this.meshOf(shape);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(...BACKGROUND, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);

    // 画平面、读回小图都当这些没动过
    gl.bindVertexArray(vao);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  }

  /** 不画模型了：和画布一样大的缓冲还给显卡，顶点留着 */
  release(): void {
    const gl = this.gl;
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.color);
    gl.deleteRenderbuffer(this.depth);
    this.framebuffer = this.color = this.depth = null;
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
  }

  private attach(attachment: number, format: number): WebGLRenderbuffer | null {
    const gl = this.gl;
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, format, ...this.size);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
    return buffer;
  }

  /** 第一次画这个模型时才建 */
  private meshOf(shape: Shape): Buffers {
    const known = this.shapes.get(shape);
    if (known) return known;
    const gl = this.gl;
    const { vertices, indices } = buildMesh(shape);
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
    this.shapes.set(shape, buffers);
    return buffers;
  }
}

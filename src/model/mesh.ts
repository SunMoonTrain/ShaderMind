/**
 * 模型模式的模型：用代码生成顶点。纯函数，不碰 WebGL。
 * 左手系，正面朝 −z（见 orbit.ts）。三角形从外侧看是逆时针，gl_FrontFacing 才对得上。
 */
type Vec3 = [number, number, number];

export type Shape = "sphere";

export const SHAPES: readonly { id: Shape; name: string }[] = [{ id: "sphere", name: "球" }];

export const shapeName = (shape: Shape): string => SHAPES.find((s) => s.id === shape)!.name;

/** 每个顶点几个数：位置 3 个、法线 3 个、uv 2 个 */
export const VERTEX_FLOATS = 8;

export interface Mesh {
  /** 一个顶点接一个顶点：位置、外法线（单位长度）、uv */
  vertices: Float32Array;
  indices: Uint16Array;
}

/** 外接球的半径，球心在原点 */
export function boundingRadius(_shape: Shape): number {
  return 0.5;
}

/** 按 uv 铺一张 columns×rows 的网格。从外侧看，u 向右、v 向上（或者整个转过一个角度） */
function grid(columns: number, rows: number, at: (u: number, v: number) => { position: Vec3; normal: Vec3 }): Mesh {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const [u, v] = [i / columns, j / rows];
      const { position, normal } = at(u, v);
      vertices.push(...position, ...normal, u, v);
      if (i === columns || j === rows) continue;
      const here = j * (columns + 1) + i;
      const above = here + columns + 1;
      indices.push(here, here + 1, above + 1, here, above + 1, above);
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

/** 正面中心的 uv 是 (0.5, 0.5)，接缝在背面 */
function sphere(): Mesh {
  return grid(128, 64, (u, v) => {
    const [around, height] = [(u - 0.5) * 2 * Math.PI, (v - 0.5) * Math.PI];
    const normal: Vec3 = [Math.sin(around) * Math.cos(height), Math.sin(height), -Math.cos(around) * Math.cos(height)];
    return { position: normal.map((n) => n * 0.5) as Vec3, normal };
  });
}

export function buildMesh(_shape: Shape): Mesh {
  return sphere();
}

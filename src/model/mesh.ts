/**
 * 模型模式的模型：用代码生成顶点。纯函数，不碰 WebGL。
 * 左手系，正面朝 −z（见 orbit.ts）。三角形从外侧看是逆时针，gl_FrontFacing 才对得上。
 */
type Vec3 = [number, number, number];

export type Shape = "sphere" | "cube" | "plane" | "torus";

export const SHAPES: readonly { id: Shape; name: string }[] = [
  { id: "sphere", name: "球" },
  { id: "cube", name: "方块" },
  { id: "plane", name: "平面" },
  { id: "torus", name: "圆环" },
];

export const shapeName = (shape: Shape): string => SHAPES.find((s) => s.id === shape)!.name;

/** 每个顶点几个数：位置 3 个、法线 3 个、uv 2 个 */
export const VERTEX_FLOATS = 8;

export interface Mesh {
  /** 一个顶点接一个顶点：位置、外法线（单位长度）、uv */
  vertices: Float32Array;
  indices: Uint16Array;
}

/** 球的半径、圆环的外半径；方块、平面边长的一半 */
const HALF = 0.5;
/** 圆环的管半径 */
const TUBE = 0.15;

/** 外接球的半径，球心在原点 */
export function boundingRadius(shape: Shape): number {
  if (shape === "cube") return HALF * Math.sqrt(3);
  if (shape === "plane") return HALF * Math.sqrt(2);
  return HALF;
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
    return { position: normal.map((n) => n * HALF) as Vec3, normal };
  });
}

/** 环孔朝 −z。u 沿大圈，从最低点开始，从正面看是顺时针；v 绕管，0.5 朝正面，0.75 是外缘，接缝在背面 */
function torus(): Mesh {
  return grid(128, 48, (u, v) => {
    const [around, tube] = [u * 2 * Math.PI, (v - 0.5) * 2 * Math.PI];
    const [x, y] = [-Math.sin(around), -Math.cos(around)];
    const normal: Vec3 = [x * Math.sin(tube), y * Math.sin(tube), -Math.cos(tube)];
    const ring = HALF - TUBE;
    return { position: [x * ring + normal[0] * TUBE, y * ring + normal[1] * TUBE, normal[2] * TUBE], normal };
  });
}

/** 边长 1 的正方形，中心在 normal × depth；从外侧看 right 向右、up 向上。cells：每边分几格 */
function square(normal: Vec3, right: Vec3, up: Vec3, depth: number, cells: number): Mesh {
  return grid(cells, cells, (u, v) => ({
    position: [0, 1, 2].map((i) => normal[i] * depth + right[i] * (u - 0.5) + up[i] * (v - 0.5)) as Vec3,
    normal,
  }));
}

/** 六个面各用各的顶点，棱是硬的。顶面的下边、底面的上边和正面相接 */
function cube(cells: number): Mesh {
  const faces: [normal: Vec3, right: Vec3, up: Vec3][] = [
    [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 0, 1], [-1, 0, 0], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
  ];
  const squares = faces.map(([normal, right, up]) => square(normal, right, up, HALF, cells));
  return {
    vertices: new Float32Array(squares.flatMap(({ vertices }) => [...vertices])),
    indices: new Uint16Array(squares.flatMap(({ vertices, indices }, i) => [...indices].map((at) => at + (i * vertices.length) / VERTEX_FLOATS))),
  };
}

/** dense：代码要变形顶点（mainVertex），方块和平面分细，不然没有顶点可动 */
export function buildMesh(shape: Shape, dense = false): Mesh {
  switch (shape) {
    case "sphere":
      return sphere();
    case "cube":
      return cube(dense ? 48 : 1);
    case "plane":
      return square([0, 0, -1], [1, 0, 0], [0, 1, 0], 0, dense ? 128 : 1);
    case "torus":
      return torus();
  }
}

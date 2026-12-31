import { describe, expect, it } from "vitest";
import { SHAPES, VERTEX_FLOATS, boundingRadius, buildMesh, type Mesh } from "./mesh";
import { cross, dot, normalize, type Vec3 } from "./orbit";

interface Vertex {
  position: Vec3;
  normal: Vec3;
  uv: [number, number];
}

function vertices({ vertices: v }: Mesh): Vertex[] {
  return Array.from({ length: v.length / VERTEX_FLOATS }, (_, i) => {
    const at = v.subarray(i * VERTEX_FLOATS, (i + 1) * VERTEX_FLOATS);
    return { position: [at[0], at[1], at[2]], normal: [at[3], at[4], at[5]], uv: [at[6], at[7]] };
  });
}

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const near = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);

describe.each(SHAPES.flatMap(({ id }) => [[id, false], [id, true]] as const))("%s，分细：%s", (shape, dense) => {
  const mesh = buildMesh(shape, dense);

  it("编号放得进 16 位；分细时每个面都有很多顶点", () => {
    expect(vertices(mesh).length).toBeLessThan(65536);
    if (dense) expect(vertices(mesh).length).toBeGreaterThan(5000);
  });

  const all = vertices(mesh);

  it("法线是单位长度，uv 在 0 到 1 之间，顶点都在外接球里、最远的正好在球面上", () => {
    for (const { normal, uv } of all) {
      expect(Math.hypot(...normal)).toBeCloseTo(1, 5);
      for (const v of uv) expect(v >= 0 && v <= 1).toBe(true);
    }
    expect(Math.max(...all.map(({ position }) => Math.hypot(...position)))).toBeCloseTo(boundingRadius(shape), 5);
  });

  it("三角形从外侧看是逆时针（左手系）", () => {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => all[mesh.indices[i + k]]);
      const facing = cross(minus(b.position, a.position), minus(c.position, a.position));
      // 球的两极有缩成一条线的三角形
      if (Math.hypot(...facing) < 1e-9) continue;
      const outward = normalize([0, 1, 2].map((k) => a.normal[k] + b.normal[k] + c.normal[k]) as Vec3);
      expect(dot(facing, outward)).toBeLessThan(0);
    }
  });
});

const uvAt = (mesh: Mesh, position: Vec3) => vertices(mesh).filter((v) => near(v.position, position)).map((v) => v.uv);

it("方块：每个面左下 (0, 0)、右下 (1, 0)、左上 (0, 1)；顶面下边、底面上边和正面相接", () => {
  const face = (normal: Vec3) =>
    new Map(vertices(buildMesh("cube")).filter((v) => near(v.normal, normal)).map((v) => [v.uv.join(), v.position]));
  const h = 0.5;
  const corners: [Vec3, Vec3, Vec3, Vec3][] = [
    [[0, 0, -1], [-h, -h, -h], [h, -h, -h], [-h, h, -h]],
    [[1, 0, 0], [h, -h, -h], [h, -h, h], [h, h, -h]],
    [[0, 0, 1], [h, -h, h], [-h, -h, h], [h, h, h]],
    [[-1, 0, 0], [-h, -h, h], [-h, -h, -h], [-h, h, h]],
    [[0, 1, 0], [-h, h, -h], [h, h, -h], [-h, h, h]],
    [[0, -1, 0], [-h, -h, h], [h, -h, h], [-h, -h, -h]],
  ];
  for (const [normal, bottomLeft, bottomRight, topLeft] of corners) {
    const at = face(normal);
    expect(at.size).toBe(4);
    expect([at.get("0,0"), at.get("1,0"), at.get("0,1")]).toEqual([bottomLeft, bottomRight, topLeft]);
  }
});

it("平面：1×1，在 z = 0，法线朝 −z", () => {
  const plane = vertices(buildMesh("plane"));
  expect(plane).toHaveLength(4);
  for (const { position, normal, uv } of plane) {
    expect(near(position, [uv[0] - 0.5, uv[1] - 0.5, 0])).toBe(true);
    expect(near(normal, [0, 0, -1])).toBe(true);
  }
});

it("圆环：uv.x 从最低点顺时针，uv.y 0.5 朝正面、0.75 是外缘、接缝在背面", () => {
  const ring = buildMesh("torus");
  expect(uvAt(ring, [-0.35, 0, -0.15])).toEqual([[0.25, 0.5]]);
  expect(uvAt(ring, [0, 0.35, -0.15])).toEqual([[0.5, 0.5]]);
  expect(uvAt(ring, [0.35, 0, -0.15])).toEqual([[0.75, 0.5]]);
  expect(uvAt(ring, [0, -0.35, -0.15]).map(([u]) => u)).toEqual([0, 1]);
  expect(uvAt(ring, [0.5, 0, 0])).toEqual([[0.75, 0.75]]);
  expect(uvAt(ring, [0.2, 0, 0])).toEqual([[0.75, 0.25]]);
  expect(uvAt(ring, [0.35, 0, 0.15]).map(([, v]) => v)).toEqual([0, 1]);
});

it("球：正面中心是 (0.5, 0.5)，往右 uv.x 变大，往上 uv.y 变大，接缝在背面", () => {
  const ball = buildMesh("sphere");
  expect(uvAt(ball, [0, 0, -0.5])).toEqual([[0.5, 0.5]]);
  expect(uvAt(ball, [0.5, 0, 0])).toEqual([[0.75, 0.5]]);
  expect(uvAt(ball, [0, 0, 0.5]).map(([u]) => u).sort()).toEqual([0, 1]);
  expect(uvAt(ball, [0, 0.5, 0]).every(([, v]) => v === 1)).toBe(true);
});

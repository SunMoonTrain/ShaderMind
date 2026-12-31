import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, ZOOM_RANGE, cameraPosition, orbit, resetView, startDistance, viewProjection, zoomBy, type ModelView, type Vec3 } from "./orbit";

const front: ModelView = { ...DEFAULT_VIEW, yaw: 0, pitch: 0 };

/** 模型空间的一点落在画面哪里（−1 到 1）和深度 */
function project(view: ModelView, [x, y, z]: Vec3, width = 100, height = 100): Vec3 {
  const m = viewProjection(view, width, height);
  const row = (r: number) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  return [row(0) / row(3), row(1) / row(3), row(2) / row(3)];
}
const round = (v: readonly number[]) => v.map((n) => Math.round(n * 1000) / 1000 + 0);

describe("相机", () => {
  it("从正面看：相机在 −z，x 向右，y 向上，近的深度小", () => {
    expect(round(cameraPosition(front))).toEqual([0, 0, -2.044]);
    expect(round(project(front, [0, 0, 0]))).toEqual([0, 0, expect.any(Number)]);
    expect(project(front, [0.3, 0, 0])[0]).toBeGreaterThan(0);
    expect(project(front, [0, 0.3, 0])[1]).toBeGreaterThan(0);
    expect(project(front, [0, 0, -0.5])[2]).toBeLessThan(project(front, [0, 0, 0.5])[2]);
  });

  it("默认视角在左前上方", () => {
    const [x, y, z] = cameraPosition(DEFAULT_VIEW);
    expect(x < 0 && y > 0 && z < 0).toBe(true);
    expect(round(project(DEFAULT_VIEW, [0, 0, 0])).slice(0, 2)).toEqual([0, 0]);
  });

  it("起始距离：外接球占短边八成；横竖画布都按短边，相机不动", () => {
    expect(startDistance("sphere")).toBeCloseTo(2.04, 2);
    // 球的轮廓在切点上：离球心 r²/d，半径 r·√(1 − r²/d²)
    const [r, d] = [0.5, startDistance("sphere")];
    const edge: Vec3 = [r * Math.sqrt(1 - (r / d) ** 2), 0, (-r * r) / d];
    expect(project(front, edge)[0]).toBeCloseTo(0.8, 5);
    expect(project(front, edge, 200, 100)[0]).toBeCloseTo(0.4, 5);
    expect(project(front, edge, 100, 200)[0]).toBeCloseTo(0.8, 5);
    expect(project(front, [0, edge[0], edge[2]], 100, 200)[1]).toBeCloseTo(0.4, 5);
  });

  it("模型在最近、最远时都不会被切掉", () => {
    for (const zoom of [ZOOM_RANGE.min, 1, ZOOM_RANGE.max]) {
      expect(project({ ...front, zoom }, [0, 0, -0.5])[2]).toBeGreaterThan(-1);
      expect(project({ ...front, zoom }, [0, 0, 0.5])[2]).toBeLessThan(1);
    }
  });
});

describe("操作", () => {
  it("往右拖，正面的点跟着往右；往下拖，跟着往下", () => {
    expect(project(orbit(front, 50, 0), [0, 0, -0.5])[0]).toBeGreaterThan(0);
    expect(project(orbit(front, 0, 50), [0, 0, -0.5])[1]).toBeLessThan(0);
  });

  it("俯仰停在 ±89 度，水平转多少圈都收在 ±180 度里", () => {
    expect(orbit(front, 0, 9999).pitch).toBe(89);
    expect(orbit(front, 0, -9999).pitch).toBe(-89);
    expect(Math.abs(orbit(front, 12345, 0).yaw)).toBeLessThanOrEqual(180);
  });

  it("滚轮往上拉近、往下拉远，限 0.4 到 4 倍；双击回到默认", () => {
    expect(zoomBy(front, -100).zoom).toBeLessThan(1);
    expect(zoomBy(front, 100).zoom).toBeGreaterThan(1);
    expect(zoomBy(front, -99999).zoom).toBe(0.4);
    expect(zoomBy(front, 99999).zoom).toBe(4);
    expect(resetView(zoomBy(orbit(front, 5, 5), 100))).toEqual(DEFAULT_VIEW);
  });
});

/** 图集最宽多少：超过了就加高，叠成几层。WebGL2 保证至少支持 2048，实际的显卡都有 16384 */
const MAX_WIDTH = 4096;

export interface Atlas {
  /** 每张小图左下角的位置，和传进来的次序一样 */
  places: { x: number; y: number }[];
  width: number;
  height: number;
}

/**
 * 把一批小图排进一张图集：从高到矮一列一列叠，每列不超过最高的那张。
 * 读回的耗时看图集的面积，大小混在一起时全叠成一列，窄的旁边都是空的。
 */
export function packAtlas(sizes: { width: number; height: number }[]): Atlas {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].height - sizes[a].height || sizes[b].width - sizes[a].width);
  const widest = Math.max(...sizes.map((size) => size.width));
  for (let limit = sizes[order[0]].height; ; limit *= 2) {
    const places: Atlas["places"] = [];
    let [left, column, y, height] = [0, 0, 0, 0];
    for (const i of order) {
      const size = sizes[i];
      if (y + size.height > limit) {
        left += column;
        column = y = 0;
      }
      places[i] = { x: left, y };
      y += size.height;
      column = Math.max(column, size.width);
      height = Math.max(height, y);
    }
    const width = left + column;
    if (width <= Math.max(MAX_WIDTH, widest)) return { places, width, height };
  }
}

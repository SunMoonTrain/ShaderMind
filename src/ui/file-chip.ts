/**
 * 文件图标的后备样子：缩略图还没生成好、或者这个着色器编译不过时，显示「彩色方块 + 首字」。
 * 颜色从主题的 6 个图标色里按文件名哈希挑一个，同一个名字永远是同一个颜色。
 * 这里只有纯函数；颜色的值在 theme.css 里（--icon-blue 等），这里只出是哪一个。
 */

/** 主题里的 6 个图标色（theme.css 的 --icon-<名字>） */
export const ICON_COLORS = ["blue", "green", "orange", "purple", "red", "cyan"] as const;
export type IconColor = (typeof ICON_COLORS)[number];

/** 方块里的字：名字的第一个字母或数字（大写）；一个都没有时放问号 */
export function chipLetter(name: string): string {
  const first = [...name.trim()].find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return first ? first.toUpperCase() : "?";
}

/** 方块的颜色：文件名的 FNV-1a 哈希对 6 取余。大小写不同算同一个文件（Windows 上就是同一个） */
export function chipColor(name: string): IconColor {
  let h = 0x811c9dc5;
  for (const ch of name.trim().toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ICON_COLORS[h % ICON_COLORS.length];
}

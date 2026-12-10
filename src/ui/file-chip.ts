/**
 * 顶栏文件小部件里的彩色方块：文件名前两个字母，颜色由文件名哈希出来，同一个名字永远是同一个颜色。
 * 这里只有纯函数；颜色的饱和度和亮度在 theme.css 里（--file-chip-bg），这里只出色相。
 */

/** 去掉扩展名（".glsl"）；点开头的名字（".env"）和没有扩展名的原样 */
function stem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** 方块里的字：前两个字母（大写）；开头是中文这类宽字符时只放一个，两个放不下 */
export function chipLetters(name: string): string {
  const chars = [...stem(name.trim())].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  if (!chars.length) return "?";
  const narrow = (ch: string) => ch.charCodeAt(0) < 0x2e80;
  if (!narrow(chars[0])) return chars[0];
  return chars.slice(0, 2).filter(narrow).join("").toUpperCase();
}

/** 色相（0～359）：文件名的 FNV-1a 哈希对 360 取余。大小写不同算同一个文件（Windows 上就是同一个） */
export function chipHue(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.trim().toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 360;
}

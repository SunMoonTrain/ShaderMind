import { CHANNEL_COUNT } from "./renderer";

/** 去掉 // 和 /* *\/ 注释（换成空格，不改行号），注释里写的 iChannel1 不算用到 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
}

/**
 * 代码里用到了哪几个 iChannelN（从小到大、不重复）。只认整个词：iChannelResolution、iChannelTime 不算。
 * 纹理槽用它判断「代码用到了、但还没绑定纹理」。
 */
export function usedChannels(source: string): number[] {
  const used = new Set<number>();
  for (const m of stripComments(source).matchAll(/\biChannel(\d+)\b/g)) {
    const n = Number(m[1]);
    if (n < CHANNEL_COUNT) used.add(n);
  }
  return [...used].sort((a, b) => a - b);
}

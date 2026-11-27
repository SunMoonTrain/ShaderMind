/**
 * 只在浏览器里打开 dev server（没有 Tauri）时用：给文件浏览侧边栏一棵假的目录树，方便看布局。
 * main.ts 用 import.meta.env.DEV 挡着动态加载，正式打包里没有这个文件。
 */
import type { DirEntry } from "../explorer";

export const DEMO_ROOT = "C:\\Users\\demo\\shaders";

const TREE: Record<string, DirEntry[]> = {
  "C:\\Users\\demo": [
    { name: "shaders", dir: true },
    { name: "Documents", dir: true },
    { name: ".config", dir: true },
  ],
  [DEMO_ROOT]: [
    { name: "noise", dir: true },
    { name: "textures", dir: true },
    { name: ".git", dir: true },
    { name: "aurora.glsl", dir: false },
    { name: "wave10.frag", dir: false },
    { name: "wave2.frag", dir: false },
    { name: "plasma.fsh", dir: false },
    { name: "README.md", dir: false },
    { name: "notes.txt", dir: false },
    { name: "preview.png", dir: false },
  ],
  [`${DEMO_ROOT}\\noise`]: [
    { name: "fbm.glsl", dir: false },
    { name: "value-noise.glsl", dir: false },
    { name: "voronoi.frag", dir: false },
  ],
  [`${DEMO_ROOT}\\textures`]: [],
};

export async function demoListDir(path: string): Promise<DirEntry[]> {
  const key = Object.keys(TREE).find((k) => k.toLowerCase() === path.replace(/[\\/]+$/, "").toLowerCase());
  if (key) return TREE[key];
  if (/^[a-z]:\\?$/i.test(path)) return [{ name: "Users", dir: true }];
  if (/^c:\\users$/i.test(path)) return [{ name: "demo", dir: true }];
  throw new Error("（浏览器预览）没有这个文件夹");
}

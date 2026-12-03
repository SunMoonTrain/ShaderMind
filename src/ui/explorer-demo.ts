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

const findKey = (path: string) => Object.keys(TREE).find((k) => k.toLowerCase() === path.replace(/[\\/]+$/, "").toLowerCase());
const split = (path: string) => {
  const cut = path.lastIndexOf("\\");
  return [path.slice(0, cut), path.slice(cut + 1)] as const;
};

/** 假目录树里的改名、移动（试侧边栏的改名和拖放用）；目标已经在了就失败，和 Rust 侧一样 */
export async function demoRename(from: string, to: string, overwrite = false): Promise<void> {
  const [fromDir, fromName] = split(from);
  const [toDir, toName] = split(to);
  const src = TREE[findKey(fromDir) ?? ""];
  const dst = TREE[findKey(toDir) ?? ""];
  const entry = src?.find((e) => e.name.toLowerCase() === fromName.toLowerCase());
  if (!src || !dst || !entry) throw new Error(`（浏览器预览）找不到 ${from}`);
  const clash = dst.find((e) => e !== entry && e.name.toLowerCase() === toName.toLowerCase());
  if (clash) {
    if (!overwrite) throw new Error(`「${toName}」已经在了，没有覆盖`);
    if (clash.dir || entry.dir) throw new Error(`「${toName}」是文件夹（或要移过去的是文件夹），不能替换`);
    dst.splice(dst.indexOf(clash), 1);
  }
  src.splice(src.indexOf(entry), 1);
  dst.push({ ...entry, name: toName });
  // 文件夹：底下的子树跟着换前缀
  for (const key of Object.keys(TREE)) {
    if (key.toLowerCase() === from.toLowerCase() || key.toLowerCase().startsWith(from.toLowerCase() + "\\")) {
      TREE[to + key.slice(from.length)] = TREE[key];
      delete TREE[key];
    }
  }
}

/** 假目录树里的删除（试侧边栏的删除用） */
export async function demoDelete(path: string): Promise<void> {
  const [dir, name] = split(path);
  const list = TREE[findKey(dir) ?? ""];
  const entry = list?.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!list || !entry) throw new Error(`（浏览器预览）${path} 已经不在了`);
  list.splice(list.indexOf(entry), 1);
  for (const key of Object.keys(TREE)) {
    if (key.toLowerCase() === path.toLowerCase() || key.toLowerCase().startsWith(path.toLowerCase() + "\\")) delete TREE[key];
  }
}

export async function demoListDir(path: string): Promise<DirEntry[]> {
  const key = Object.keys(TREE).find((k) => k.toLowerCase() === path.replace(/[\\/]+$/, "").toLowerCase());
  if (key) return TREE[key];
  if (/^[a-z]:\\?$/i.test(path)) return [{ name: "Users", dir: true }];
  if (/^c:\\users$/i.test(path)) return [{ name: "demo", dir: true }];
  throw new Error("（浏览器预览）没有这个文件夹");
}

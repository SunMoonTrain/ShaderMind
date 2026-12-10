/**
 * 只在浏览器里打开 dev server（没有 Tauri）时用：给文件浏览侧边栏一棵假的目录树，方便看布局。
 * 树里的着色器文件有内容（在内存里），能打开、能保存，文件缩略图也就能在浏览器里看。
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
    { name: "流动岩浆与冷却玄武岩裂纹 · 一个名字特别长的着色器文件.glsl", dir: false },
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

/** 假文件的内容：一个画面一种样子，缩略图才分得开。notes.txt 不是着色器，编译不过，用来看「彩色方块 + 首字」 */
const shader = (body: string) => `void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n    vec2 uv = fragCoord / iResolution.xy;\n${body}\n}\n`;
const FILES = new Map<string, string>(
  Object.entries({
    "aurora.glsl": shader("    float band = sin(uv.x * 6.0 + iTime) * 0.15 + 0.55;\n    vec3 col = mix(vec3(0.02, 0.05, 0.12), vec3(0.20, 0.95, 0.60), smoothstep(0.25, 0.0, abs(uv.y - band)));\n    fragColor = vec4(col + vec3(0.25, 0.0, 0.35) * uv.y, 1.0);"),
    "wave10.frag": shader("    float w = sin(uv.x * 62.8 + iTime * 2.0) * 0.5 + 0.5;\n    fragColor = vec4(mix(vec3(0.05, 0.10, 0.35), vec3(0.30, 0.75, 1.00), w * uv.y + 0.2), 1.0);"),
    "wave2.frag": shader("    float w = smoothstep(0.02, 0.0, abs(uv.y - 0.5 - 0.25 * sin(uv.x * 12.6 + iTime)));\n    fragColor = vec4(vec3(0.95, 0.55, 0.15) * w + vec3(0.10, 0.04, 0.02), 1.0);"),
    "plasma.fsh": shader("    float v = sin(uv.x * 10.0 + iTime) + sin(uv.y * 10.0 + iTime * 1.3) + sin((uv.x + uv.y) * 10.0);\n    fragColor = vec4(0.5 + 0.5 * cos(v + vec3(0.0, 2.1, 4.2)), 1.0);"),
    "流动岩浆与冷却玄武岩裂纹 · 一个名字特别长的着色器文件.glsl": shader("    float crack = smoothstep(0.48, 0.5, abs(fract(uv.x * 4.0 + sin(uv.y * 9.0) * 0.2) - 0.5));\n    fragColor = vec4(mix(vec3(1.0, 0.35, 0.05), vec3(0.12, 0.10, 0.10), crack), 1.0);"),
    "notes.txt": "这是一份笔记，不是着色器：\n- 极光的带子再窄一点\n- plasma 换一组颜色\n",
    "noise\\fbm.glsl": shader("    float n = fract(sin(dot(floor(uv * 12.0), vec2(12.9898, 78.233))) * 43758.5453);\n    fragColor = vec4(vec3(n) * vec3(0.9, 0.8, 0.6), 1.0);"),
    "noise\\value-noise.glsl": shader("    float n = fract(sin(dot(floor(uv * 6.0), vec2(127.1, 311.7))) * 43758.5453);\n    fragColor = vec4(vec3(n * 0.6 + 0.2), 1.0);"),
    "noise\\voronoi.frag": shader("    vec2 g = fract(uv * 5.0) - 0.5;\n    fragColor = vec4(vec3(0.2, 0.6, 0.9) * (1.0 - length(g) * 1.6), 1.0);"),
  }).map(([rel, text]) => [`${DEMO_ROOT}\\${rel}`.toLowerCase(), text]),
);

/** 读假文件的内容；没有内容的（不是着色器的那几个）和 Rust 侧一样抛错 */
export async function demoReadFile(path: string): Promise<string> {
  const text = FILES.get(path.replace(/\//g, "\\").toLowerCase());
  if (text === undefined) throw new Error(`（浏览器预览）读不出 ${path}`);
  return text;
}

/** 保存到假文件（只在内存里）：试保存、试「保存时截缩略图」用 */
export async function demoWriteFile(path: string, contents: string): Promise<void> {
  FILES.set(path.replace(/\//g, "\\").toLowerCase(), contents);
}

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
  // 文件的内容跟着走（文件夹改名时，底下的文件也是）
  for (const [key, text] of [...FILES]) {
    if (key === from.toLowerCase() || key.startsWith(from.toLowerCase() + "\\")) {
      FILES.delete(key);
      FILES.set(to.toLowerCase() + key.slice(from.length), text);
    }
  }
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

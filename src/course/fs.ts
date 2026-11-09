/**
 * 课程文件和进度的读写。在 Tauri 里走 Rust 命令；直接用浏览器打开开发服务器（npm run dev）预览时没有 Rust，
 * 课程文件改从开发服务器读仓库里的 course/，进度存在浏览器里，只给开发时预览用。
 */
import { invoke } from "@tauri-apps/api/core";
import { loadImageDataUrl, readTextFile } from "../config";
import { folderName, parseCourseIndex } from "./model";
import { emptyProgress, isNewerProgress, sanitizeProgress, type CourseProgress } from "./progress";

export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface CourseSource {
  /** 给人看的位置 */
  label: string;
  /** 读课程文件夹里的文本文件（相对路径，/ 分隔），换行统一成 \n；文件不存在时抛错 */
  read(path: string): Promise<string>;
  /** 读课程文件夹里的图片，解码好再交出来（可以直接送进纹理槽）；文件不存在或不是图片时抛错 */
  image(path: string): Promise<HTMLImageElement>;
  /** 课程文件夹里的子文件夹名 */
  folders(): Promise<string[]>;
  /** 课程文件夹里文件的完整路径（存进 shader 库时复制图片用）；开发服务器上没有路径，为 null */
  filePath(path: string): string | null;
}

const normalize = (text: string) => text.replace(/\r\n?/g, "\n");

async function decodeImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export function tauriSource(dir: string): CourseSource {
  const root = dir.replace(/[\\/]+$/, "");
  return {
    label: root,
    read: async (path) => normalize(await readTextFile(`${root}/${path}`)),
    // 和自由模式的纹理槽一样，Rust 读成 data: 地址
    image: async (path) => decodeImage(await loadImageDataUrl(`${root}/${path}`)),
    folders: async () =>
      (await invoke<{ name: string; dir: boolean }[]>("list_dir", { path: root })).filter((e) => e.dir).map((e) => e.name),
    filePath: (path) => `${root}/${path}`,
  };
}

/** 开发服务器上的 course/：列不了目录，按 course.json 和文件夹的命名规则（校验脚本保证两者一致）推出文件夹名 */
export function devSource(): CourseSource {
  const read = async (path: string) => {
    const response = await fetch(`/course/${path}`);
    // 开发服务器找不到文件时可能回一个 index.html
    if (!response.ok || (response.headers.get("content-type") ?? "").includes("text/html")) throw new Error(`找不到 ${path}`);
    return normalize(await response.text());
  };
  return {
    label: "开发服务器上的 course/",
    read,
    image: async (path) => {
      const response = await fetch(`/course/${path}`);
      if (!response.ok || !(response.headers.get("content-type") ?? "").startsWith("image/")) throw new Error(`找不到 ${path}`);
      const url = URL.createObjectURL(await response.blob());
      try {
        return await decodeImage(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    folders: async () => {
      const { index } = parseCourseIndex(await read("course.json"));
      return index ? index.levels.flatMap((level, li) => level.lessons.map((id, i) => folderName(li + 1, i + 1, id))) : [];
    },
    filePath: () => null,
  };
}

const PROGRESS_KEY = "shadermind.course.progress";

/** 读进度的结果：writable 为 false 时这次不往磁盘写，读不了的文件不会被空进度覆盖；notice 是地图上要显示的话 */
export interface LoadedProgress {
  progress: CourseProgress;
  writable: boolean;
  notice: string | null;
}

export async function loadProgress(): Promise<LoadedProgress> {
  try {
    if (inTauri()) {
      // backup：progress.json 解析不了时，Rust 把它改名留着，这里是新名字
      const file = await invoke<{ progress: unknown; backup: string | null }>("load_progress");
      const notice = file.backup ? `进度文件坏了，读不出来：原来的文件改名成 ${file.backup} 留着，进度从头记。` : null;
      return fromStored(file.progress, notice);
    }
    return fromStored(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null"), null);
  } catch (err) {
    console.warn("读取课程进度失败", err);
    return { progress: emptyProgress(), writable: false, notice: `读不了课程进度（${String(err)}），这次做的题不会保存。关掉应用再打开试试。` };
  }
}

function fromStored(value: unknown, notice: string | null): LoadedProgress {
  if (isNewerProgress(value)) {
    const newer = "进度文件是更新版本的 ShaderMind 写的，这个版本认不出来。这次做的题不会保存，免得把它覆盖掉。";
    return { progress: emptyProgress(), writable: false, notice: newer };
  }
  return { progress: sanitizeProgress(value), writable: true, notice };
}

export async function saveProgress(progress: CourseProgress): Promise<void> {
  try {
    if (inTauri()) await invoke("save_progress", { progress });
    else localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch (err) {
    console.warn("写入课程进度失败", err);
  }
}

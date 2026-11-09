/**
 * 课程文件和进度的读写。在 Tauri 里走 Rust 命令；直接用浏览器打开开发服务器（npm run dev）预览时没有 Rust，
 * 课程文件改从开发服务器读仓库里的 course/，进度存在浏览器里，只给开发时预览用。
 */
import { invoke } from "@tauri-apps/api/core";
import { loadImageDataUrl, readTextFile } from "../config";
import { folderName, parseCourseIndex } from "./model";
import { emptyProgress, sanitizeProgress, type CourseProgress } from "./progress";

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
  };
}

const PROGRESS_KEY = "shadermind.course.progress";

export async function loadProgress(): Promise<CourseProgress> {
  try {
    if (inTauri()) return sanitizeProgress(await invoke<unknown>("load_progress"));
    return sanitizeProgress(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null"));
  } catch (err) {
    console.warn("读取课程进度失败，从头开始", err);
    return emptyProgress();
  }
}

export async function saveProgress(progress: CourseProgress): Promise<void> {
  try {
    if (inTauri()) await invoke("save_progress", { progress });
    else localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch (err) {
    console.warn("写入课程进度失败", err);
  }
}

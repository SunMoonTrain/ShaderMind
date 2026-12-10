import { invoke } from "@tauri-apps/api/core";

/**
 * 行号旁的改动标记、文件树和标签页的文件名上色要的 Git 信息（Rust 侧见 src-tauri/src/git.rs，只读）。
 * 不在仓库里、没被跟踪、本机没有 git、读取失败，一律当成没有信息：不画、不上色、不报错。
 */

/** 和 HEAD 比有改动 / Git 没跟踪的新文件；没改动的文件不在表里 */
export type GitFileStatus = "modified" | "untracked";

/** 这个文件在 HEAD 里的内容；没有时是 null */
export async function gitHeadText(path: string): Promise<string | null> {
  try {
    return await invoke<string | null>("git_head_text", { path });
  } catch {
    return null;
  }
}

/** dir 里（含子文件夹）改过的和没被跟踪的文件 */
export async function gitStatus(dir: string): Promise<{ path: string; status: GitFileStatus }[]> {
  try {
    return await invoke<{ path: string; status: GitFileStatus }[]>("git_status", { dir });
  } catch {
    return [];
  }
}

/** 比较路径用的键：Windows 的路径不分大小写，斜杠正反都行（和 tabs.ts 的 samePath 一样） */
export function pathKey(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

/**
 * 文件的 Git 状态表：按文件夹整块刷新（一个文件夹查一次，结果含子文件夹），查过的文件夹之外的文件没有状态。
 * load 从外面给（浏览器预览里没有 Tauri 时可以换成假的）。
 */
export class GitStatusStore {
  private readonly map = new Map<string, GitFileStatus>();
  /** 状态变了：重新给文件名上色 */
  onChange: (() => void) | null = null;

  constructor(private readonly load: (dir: string) => Promise<{ path: string; status: GitFileStatus }[]> = gitStatus) {}

  get(path: string | null): GitFileStatus | null {
    return path ? (this.map.get(pathKey(path)) ?? null) : null;
  }

  /** 重新查这几个文件夹（去重；同一个文件夹查一次就把它下面的全换掉） */
  async refresh(dirs: string[]): Promise<void> {
    const unique = [...new Map(dirs.map((d) => [pathKey(d), d])).values()];
    const results = await Promise.all(unique.map(async (dir) => [dir, await this.load(dir)] as const));
    let changed = false;
    for (const [dir, entries] of results) {
      const prefix = pathKey(dir) + "\\";
      const next = new Map(entries.map((e) => [pathKey(e.path), e.status]));
      for (const [key, status] of [...this.map]) {
        if (!key.startsWith(prefix)) continue;
        if (next.get(key) !== status) changed = true;
        if (!next.has(key)) this.map.delete(key);
      }
      for (const [key, status] of next) {
        if (!key.startsWith(prefix)) continue;
        if (this.map.get(key) !== status) changed = true;
        this.map.set(key, status);
      }
    }
    if (changed) this.onChange?.();
  }
}

/** 文件所在的文件夹 */
export function parentDir(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i > 0 ? path.slice(0, i) : path;
}

/**
 * 双击着色器文件打开：接 Rust 侧（src-tauri/src/file_open.rs）转来的文件路径。
 * 冷启动带的、前端加载期间收到的路径在 Rust 侧排着队，这里注册好监听后调 take_pending_opens 一次取走；
 * 之后（应用开着又双击了文件）的路径走 open-files 事件。
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** 和 Rust 侧 OPEN_FILES_EVENT 一致 */
export const OPEN_FILES_EVENT = "open-files";

/** 和后端打交道的两步，单测时换成假的 */
export interface FileOpenBridge {
  listen(handler: (paths: unknown) => void): Promise<unknown>;
  takePending(): Promise<unknown>;
}

export const tauriFileOpenBridge: FileOpenBridge = {
  listen: (handler) => listen<unknown>(OPEN_FILES_EVENT, (event) => handler(event.payload)),
  takePending: () => invoke<unknown>("take_pending_opens"),
};

function toPaths(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((p): p is string => typeof p === "string" && p.length > 0) : [];
}

/**
 * 接上后：先注册监听再取队列，顺序反了的话两步之间到的路径会丢（Rust 侧取队列的同时切到发事件）。
 * 打开文件是异步的，上一批还没开完下一批又来时排在后面依次开，免得同一个文件开出两个标签。
 * 返回的 idle() 等现在排着的都开完（单测用）。
 */
export async function connectFileOpens(
  bridge: FileOpenBridge,
  open: (paths: string[]) => Promise<void>,
): Promise<{ idle: () => Promise<void> }> {
  let chain = Promise.resolve();
  const enqueue = (value: unknown) => {
    const paths = toPaths(value);
    if (paths.length === 0) return;
    chain = chain.then(() => open(paths)).catch((err) => console.warn("打开文件失败", err));
  };
  await bridge.listen(enqueue);
  enqueue(await bridge.takePending());
  return { idle: () => chain };
}

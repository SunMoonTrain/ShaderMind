/**
 * 系统对话框都从这里走，好知道现在有没有开着的：对话框开着时主窗口没有输入焦点，
 * 但用户还在用 ShaderMind，Claude 这时放东西不能换标签（main.ts 的 busyReason）。
 */
import * as dialog from "@tauri-apps/plugin-dialog";

let showing = 0;

export const dialogShowing = (): boolean => showing > 0;

const counted =
  <A extends unknown[], R>(show: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    showing++;
    try {
      return await show(...args);
    } finally {
      showing--;
    }
  };

export const ask = counted(dialog.ask);
export const message = counted(dialog.message);
export const save = counted(dialog.save);
export const open = <T extends dialog.OpenDialogOptions>(options: T): Promise<dialog.OpenDialogReturn<T>> =>
  counted(dialog.open<T>)(options);

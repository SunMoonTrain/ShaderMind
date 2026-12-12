/**
 * 配色主题的清单。颜色本身都在 src/theme.css 里（每套主题一组 CSS 变量，挂在 [data-theme="id"] 上），
 * 这里只负责把主题 id 写到 <html> 上 —— 切换主题只是换一个属性，不必重建编辑器。
 * 加一套主题：这里加一行，theme.css 里加一组同名的变量。
 */

export interface ThemeDef {
  id: string;
  name: string;
  dark: boolean;
}

export const THEMES: ThemeDef[] = [
  { id: "dark-modern", name: "Dark Modern", dark: true },
  { id: "one-dark-pro", name: "One Dark Pro", dark: true },
  { id: "tokyo-night", name: "Tokyo Night", dark: true },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", dark: true },
  { id: "light-modern", name: "Light Modern", dark: false },
];

export const DEFAULT_THEME_ID = "dark-modern";

export function findTheme(id: string): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/** 换上一套主题：把 id 写到 root 上，theme.css 里对应的那组变量就生效了。 */
export function applyTheme(theme: ThemeDef, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme.id;
  root.dataset.themeKind = theme.dark ? "dark" : "light";
}

/** 界面字号：写到 root 的 --fs-ui 上，theme.css 里所有字号、图标大小都由它按比例算出来（拖滑块时每一下都调这里，即时生效） */
export function applyUiFontSize(px: number, root: HTMLElement = document.documentElement): void {
  root.style.setProperty("--fs-ui", String(px));
}

/** 读一个设计变量现在的值（比如窗口底色要交给 Tauri，只能给具体的颜色）。 */
export function themeValue(name: string, root: HTMLElement = document.documentElement): string {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

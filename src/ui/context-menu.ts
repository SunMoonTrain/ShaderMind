/**
 * 右键菜单（标签、文件浏览侧边栏用），顶栏文件小部件的下拉菜单也是它。同一时间只开一个：点别处、按 Esc、窗口失焦、滚动时关掉。
 * 上下键选、回车执行，和系统菜单一样。
 */

/** 「在资源管理器中显示」：macOS 上叫访达 */
export const REVEAL_LABEL = /Mac/.test(navigator.platform || navigator.userAgent) ? "在访达中显示" : "在资源管理器中显示";

/** 把路径复制到剪贴板；复制不了只记日志 */
export function copyPath(path: string): void {
  navigator.clipboard.writeText(path).catch((err) => console.warn("复制路径失败", err));
}

export interface MenuItem {
  label: string;
  /** 右边灰色的快捷键提示 */
  keys?: string;
  disabled?: boolean;
  run: () => void;
}

/** "-" 是分隔线 */
export type MenuEntry = MenuItem | "-";

let current: { el: HTMLElement; close: () => void } | null = null;

export function closeContextMenu(): void {
  current?.close();
}

/** 在 (x, y) 处打开菜单（视口坐标）；放不下时往左、往上挪。onClose：菜单关掉时调一次（下拉按钮用来还原自己的状态） */
export function showContextMenu(x: number, y: number, entries: MenuEntry[], onClose?: () => void): void {
  closeContextMenu();
  const previousFocus = document.activeElement as HTMLElement | null;
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;

  const buttons: HTMLButtonElement[] = [];
  for (const entry of entries) {
    if (entry === "-") {
      const sep = document.createElement("div");
      sep.className = "context-menu-sep";
      sep.setAttribute("role", "separator");
      menu.append(sep);
      continue;
    }
    const button = document.createElement("button");
    button.className = "context-menu-item";
    button.setAttribute("role", "menuitem");
    button.disabled = !!entry.disabled;
    const label = document.createElement("span");
    label.textContent = entry.label;
    button.append(label);
    if (entry.keys) {
      const keys = document.createElement("span");
      keys.className = "context-menu-keys";
      keys.textContent = entry.keys;
      button.append(keys);
    }
    // mousedown 不抢焦点：执行的命令要把焦点给到别处（比如重命名输入框）时不被菜单关闭时的还原焦点覆盖
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      close(false);
      entry.run();
    });
    button.addEventListener("mouseenter", () => {
      if (!button.disabled) button.focus();
    });
    menu.append(button);
    if (!button.disabled) buttons.push(button);
  }

  const onPointerDown = (event: Event) => {
    if (!menu.contains(event.target as Node)) close(false);
  };
  const onKey = (event: KeyboardEvent) => {
    // 菜单开着时键都归它：不让编辑器、空格暂停这些接到
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close(true);
      return;
    }
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if ((event.key === "Enter" || event.key === " ") && at >= 0) {
      event.preventDefault();
      buttons[at].click();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (!buttons.length) return;
      const n = buttons.length;
      let next: number;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = n - 1;
      else if (at < 0) next = event.key === "ArrowDown" ? 0 : n - 1;
      else next = (at + (event.key === "ArrowDown" ? 1 : n - 1)) % n;
      buttons[next].focus();
    }
  };
  const onDismiss = () => close(false);

  function close(restoreFocus: boolean): void {
    if (current?.el !== menu) return;
    current = null;
    menu.remove();
    window.removeEventListener("mousedown", onPointerDown, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onDismiss);
    window.removeEventListener("resize", onDismiss);
    window.removeEventListener("wheel", onDismiss, true);
    onClose?.();
    if (restoreFocus) previousFocus?.focus?.();
  }

  current = { el: menu, close: () => close(false) };
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
  const top = y + rect.height + 4 > window.innerHeight ? Math.max(4, y - rect.height) : y;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.focus();

  window.addEventListener("mousedown", onPointerDown, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onDismiss);
  window.addEventListener("resize", onDismiss);
  window.addEventListener("wheel", onDismiss, true);
}

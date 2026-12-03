import type { EditorView } from "@codemirror/view";

import type { Usage } from "./definition";

/**
 * 在定义处按 F12 / Ctrl+单击 时弹出的「用法」列表（像 Rider 的 Show Usages）：
 * 上下键选、回车或单击跳过去，Esc 或点别处关掉。只有一处用法时调用方直接跳，不弹这个。
 */

let current: { close: (refocus: boolean) => void } | null = null;

export function closeUsages(): void {
  current?.close(false);
}

/** 标题是 name，列表贴在 anchor（定义处的名字）下面；jump 跳到选中的用法 */
export function showUsages(view: EditorView, name: string, anchor: number, usages: Usage[], jump: (usage: Usage) => void): void {
  closeUsages();
  const panel = document.createElement("div");
  panel.className = "usages-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", `${name} 的用法`);
  // 代码行用编辑器的字体（字体是设置里选的，挂在编辑器的主题上，不是全局 CSS 变量）
  panel.style.setProperty("--usages-code-font", getComputedStyle(view.contentDOM).fontFamily);

  const header = document.createElement("div");
  header.className = "usages-header";
  const title = document.createElement("span");
  title.className = "usages-title";
  title.textContent = `'${name}' 的用法`;
  const count = document.createElement("span");
  count.className = "usages-count";
  count.textContent = usages.length ? `${usages.length} 个用法` : "";
  header.append(title, count);

  const list = document.createElement("div");
  list.className = "usages-list";
  list.setAttribute("role", "listbox");
  list.tabIndex = 0;
  const rows = usages.map((usage, i) => {
    const row = document.createElement("div");
    row.className = "usages-row";
    row.setAttribute("role", "option");
    row.id = `usages-row-${i}`;
    const pos = document.createElement("span");
    pos.className = "usages-pos";
    pos.textContent = `(${usage.line}: ${usage.col})`;
    // 去掉行首缩进，名字加粗
    const indent = usage.lineText.length - usage.lineText.trimStart().length;
    const start = usage.col - 1 - indent;
    const text = usage.lineText.slice(indent);
    const code = document.createElement("span");
    code.className = "usages-code";
    const strong = document.createElement("b");
    strong.textContent = text.slice(start, start + name.length);
    code.append(text.slice(0, start), strong, text.slice(start + name.length));
    row.append(pos, code);
    row.addEventListener("mousemove", () => select(i));
    row.addEventListener("mousedown", (event) => event.preventDefault());
    row.addEventListener("click", () => choose(i));
    list.append(row);
    return row;
  });
  if (!usages.length) {
    const empty = document.createElement("div");
    empty.className = "usages-empty";
    empty.textContent = "没有找到用法";
    list.append(empty);
  }
  panel.append(header, list);

  let selected = -1;
  function select(i: number): void {
    if (i === selected || !rows[i]) return;
    rows[selected]?.classList.remove("selected");
    rows[selected]?.setAttribute("aria-selected", "false");
    selected = i;
    rows[i].classList.add("selected");
    rows[i].setAttribute("aria-selected", "true");
    list.setAttribute("aria-activedescendant", rows[i].id);
    rows[i].scrollIntoView({ block: "nearest" });
  }
  function choose(i: number): void {
    close(false);
    jump(usages[i]);
    view.focus();
  }

  const onKey = (event: KeyboardEvent) => {
    // 列表开着时键都归它：不让编辑器、全局快捷键接到
    event.stopPropagation();
    const page = Math.max(1, Math.floor(list.clientHeight / (rows[0]?.offsetHeight || 22)) - 1);
    const moves: Record<string, number> = {
      ArrowDown: selected + 1,
      ArrowUp: selected - 1,
      PageDown: selected + page,
      PageUp: selected - page,
      Home: 0,
      End: rows.length - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      if (rows.length) select(Math.min(Math.max(moves[event.key], 0), rows.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (selected >= 0) choose(selected);
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close(true);
    }
  };
  const onPointerDown = (event: Event) => {
    if (!panel.contains(event.target as Node)) close(false);
  };
  const onDismiss = () => close(false);

  function close(refocus: boolean): void {
    if (!current || current.close !== close) return;
    current = null;
    panel.remove();
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("mousedown", onPointerDown, true);
    window.removeEventListener("blur", onDismiss);
    window.removeEventListener("resize", onDismiss);
    view.scrollDOM.removeEventListener("scroll", onDismiss);
    if (refocus) view.focus();
  }
  current = { close };

  // 贴在名字下面；下面放不下就放上面，左右不出窗口
  document.body.append(panel);
  const at = view.coordsAtPos(anchor) ?? { left: 40, top: 40, bottom: 60 };
  const rect = panel.getBoundingClientRect();
  const left = Math.max(4, Math.min(at.left - 12, window.innerWidth - rect.width - 4));
  const below = at.bottom + 4;
  const top = below + rect.height > window.innerHeight - 4 ? Math.max(4, at.top - rect.height - 4) : below;
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  list.focus();
  select(0);

  window.addEventListener("keydown", onKey, true);
  window.addEventListener("mousedown", onPointerDown, true);
  window.addEventListener("blur", onDismiss);
  window.addEventListener("resize", onDismiss);
  view.scrollDOM.addEventListener("scroll", onDismiss);
}

/**
 * 悬停提示。界面上的提示都写在元素的 title 里（"设置 (Ctrl+,)"），这里统一接管：
 * 鼠标移上去时把 title 收走（免得系统自带的提示再弹一次），过一会儿显示自己画的提示，
 * 末尾括号里的快捷键拆出来按键帽的样子显示。只有图标的按钮顺便补上 aria-label，读屏照样读得出名字。
 * 鼠标事件到不了的元素（禁用的按钮）title 还在，系统的提示照常出现。
 */

const SHOW_DELAY = 450;
/** 刚看过一个提示，挪到旁边的按钮上不用再等 */
const WARM_MS = 600;
const GAP = 6;
const EDGE = 4;

/** 括号里是不是快捷键：Ctrl+S、F12、空格、Alt+← 这些；「含子文件夹」这种说明不算 */
const KEY = String.raw`(?:Ctrl|Shift|Alt|Cmd|Win|Esc|Enter|Tab|Backspace|Delete|Space|空格|F\d{1,2}|PageUp|PageDown|Home|End|[←→↑↓]|[A-Za-z0-9,.\/=\-\\\[\];'\`])`;
const SHORTCUT = new RegExp(String.raw`^(.*?)\s*[（(](${KEY}(?:\s*\+\s*${KEY})*)[)）]$`, "s");

/** 把提示文字拆成名字和快捷键；没有快捷键时 keys 为空 */
export function splitTip(text: string): { label: string; keys: string[] } {
  const m = SHORTCUT.exec(text.trim());
  if (!m || !m[1]) return { label: text.trim(), keys: [] };
  return { label: m[1], keys: m[2].split("+").map((k) => k.trim()) };
}

export function installTooltips(): void {
  const tip = document.createElement("div");
  tip.className = "tooltip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);

  let target: HTMLElement | null = null;
  let timer = 0;
  let hiddenAt = 0;

  /** title 收进 data-tip；返回这个元素有没有提示 */
  function adopt(node: HTMLElement): boolean {
    const title = node.getAttribute("title");
    if (title !== null) {
      node.removeAttribute("title");
      if (title) node.dataset.tip = title;
      else delete node.dataset.tip;
      if (title && !node.getAttribute("aria-label") && !node.textContent?.trim()) node.setAttribute("aria-label", title);
    }
    return !!node.dataset.tip;
  }

  function show(): void {
    if (!target || !target.isConnected || !adopt(target)) return hide();
    const { label, keys } = splitTip(target.dataset.tip!);
    const text = document.createElement("span");
    text.className = "tooltip-text";
    text.textContent = label;
    tip.replaceChildren(text);
    if (keys.length) {
      const box = document.createElement("span");
      box.className = "tooltip-keys";
      for (const key of keys) {
        const kbd = document.createElement("kbd");
        kbd.textContent = key;
        box.append(kbd);
      }
      tip.append(box);
    }
    tip.hidden = false;
    // 默认放在元素正下方居中；下面放不下就放上面，左右不出窗口
    const rect = target.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const left = Math.min(Math.max(rect.left + rect.width / 2 - size.width / 2, EDGE), window.innerWidth - size.width - EDGE);
    const below = rect.bottom + GAP;
    const top = below + size.height + EDGE > window.innerHeight ? rect.top - GAP - size.height : below;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(Math.max(top, EDGE))}px`;
  }

  function hide(): void {
    clearTimeout(timer);
    if (!tip.hidden) hiddenAt = performance.now();
    tip.hidden = true;
    target = null;
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const node = (event.target as Element | null)?.closest?.<HTMLElement>("[title], [data-tip]") ?? null;
    if (node === target) {
      // 还在同一个元素上，但程序刚给它换了 title（比如「已复制」）：收走，提示开着的话跟着换
      if (node?.hasAttribute("title") && adopt(node) && !tip.hidden) show();
      return;
    }
    hide();
    if (!node || !adopt(node)) return;
    target = node;
    timer = window.setTimeout(show, performance.now() - hiddenAt < WARM_MS ? 0 : SHOW_DELAY);
  });
  document.addEventListener("pointerout", (event) => {
    if (!target) return;
    const to = event.relatedTarget as Node | null;
    if (!to || !target.contains(to)) hide();
  });
  // 点了、按了键、滚了、窗口失焦：提示收起
  for (const type of ["pointerdown", "keydown", "wheel"] as const) document.addEventListener(type, hide, true);
  window.addEventListener("blur", hide);
}

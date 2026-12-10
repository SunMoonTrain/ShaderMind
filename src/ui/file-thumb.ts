import { thumbKey, type ThumbStore } from "../thumbs";
import { chipColor, chipLetter } from "./file-chip";

/**
 * 文件图标（文件树的每个着色器、标签页、顶栏的文件小部件三处用同一个）：
 * 有缩略图就显示缩略图，没有就是「彩色方块 + 首字」。
 * 元素上记着是哪个文件（data-thumb），缩略图好了以后 repaintThumbs 把页面上这个文件的图标一起换掉，
 * 不用每个图标各自去订阅。
 */
export function fileThumb(store: ThumbStore | null, path: string | null, name: string): HTMLElement {
  const el = document.createElement("span");
  el.className = "file-thumb";
  el.setAttribute("aria-hidden", "true");
  setFileThumb(el, store, path, name);
  return el;
}

/** 换成另一个文件（标签改了名、另存为、换了标签）。path 为 null：还没保存的文件，或者不是文件（课页上的题），只有彩色方块 */
export function setFileThumb(el: HTMLElement, store: ThumbStore | null, path: string | null, name: string): void {
  if (path) el.dataset.thumb = thumbKey(path);
  else delete el.dataset.thumb;
  el.dataset.name = name;
  paint(el, path && store ? store.get(path) : null);
}

function paint(el: HTMLElement, url: string | null): void {
  const img = el.querySelector("img");
  if (url) {
    if (img?.getAttribute("src") === url) return;
    const next = img ?? document.createElement("img");
    next.alt = "";
    next.draggable = false;
    next.src = url;
    delete el.dataset.color;
    if (!img) el.replaceChildren(next);
    return;
  }
  const name = el.dataset.name ?? "";
  el.dataset.color = chipColor(name);
  el.textContent = chipLetter(name);
}

/** 这个文件的缩略图变了：页面上它的图标全部重画 */
export function repaintThumbs(store: ThumbStore, path: string, root: ParentNode = document): void {
  const key = thumbKey(path);
  for (const el of root.querySelectorAll<HTMLElement>(".file-thumb[data-thumb]")) {
    if (el.dataset.thumb === key) paint(el, store.get(path));
  }
}

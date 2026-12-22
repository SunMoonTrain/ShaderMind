import { open } from "@tauri-apps/plugin-dialog";
import { baseName, loadImageDataUrl, type ChannelConfig } from "./config";
import { CHANNEL_COUNT, type FilterMode, type Renderer, type WrapMode } from "./renderer";
import { icon } from "./ui/icons";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"];

interface SlotState {
  path: string | null;
  wrap: WrapMode;
  filter: FilterMode;
  width: number;
  height: number;
  /** 路径存在但这次加载失败（文件被删/移动）时的说明。 */
  error: string | null;
  /** 槽里现在的图：新接进来的渲染器（mirror）要补传一遍 */
  image: HTMLImageElement | null;
}

/** 一个槽现在是什么样（给 Claude 看和拍用，见 src/mcp/）。path 不为空而 image 为空：图读不出来 */
export type SlotInfo = Readonly<Pick<SlotState, "path" | "image" | "width" | "height" | "wrap" | "filter">>;

interface SlotDom {
  root: HTMLElement;
  thumb: HTMLElement;
  info: HTMLElement;
  wrapBtn: HTMLButtonElement;
  filterBtn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
}

/**
 * 纹理槽。负责 UI、拖放命中测试，以及把图片送进 Renderer。
 *
 * 入口是预览卡片标题栏里的「纹理」按钮（button，由外面放进标题栏）：绑了几个通道，按钮上就有几的数字角标；
 * 代码用到了没绑定的 iChannelN 时按钮变成警告色。点按钮弹出浮层（popover，由外面放进 #app）：
 * 顶上是「用到了但没绑定」的提示（点它给那个通道选图），下面是绑了的通道卡片，最后一个「＋」格子绑下一个空通道。
 * 图片拖到预览卡片（dropArea）上任意位置，绑到第一个空通道；浮层开着时拖到某张卡片上，换那张卡片的图。
 * 槽位「绑了」指 path 不为空：加载失败的也算（卡片上标红，好让人清空或换图）。
 */
export class ChannelPanel {
  private readonly slots: SlotState[] = [];
  private readonly dom: SlotDom[] = [];
  /** 拖放时高亮的那个元素（卡片、「＋」格子、警告或整张预览卡片） */
  private dragEl: HTMLElement | null = null;
  /** 槽里的图和采样方式要送到的渲染器：预览的那个，加上后来接进来的（mirror） */
  private readonly renderers: Renderer[];
  /** 代码里用到的通道（见 channel-usage.ts），由外面在每次编译后告诉这里 */
  private used: number[] = [];
  /** 标题栏里的「纹理」按钮和它的数字角标 */
  readonly button: HTMLButtonElement;
  private readonly badge: HTMLElement;
  /** 点按钮弹出的浮层 */
  readonly popover: HTMLElement;
  private readonly list: HTMLElement;
  /** 浮层顶上的警告 */
  private readonly warnings: HTMLElement;
  /** 卡片后面绑下一个空通道的「＋」格子 */
  private readonly addCell: HTMLButtonElement;
  /** 一个都没绑时，「＋」格子下面的一行小字 */
  private readonly hint: HTMLElement;

  constructor(
    renderer: Renderer,
    private readonly onChange: () => void,
    /** 图片拖到它上面任意位置都算（预览卡片） */
    private readonly dropArea: HTMLElement,
  ) {
    this.renderers = [renderer];

    this.button = document.createElement("button");
    this.button.className = "texture-btn";
    this.button.setAttribute("aria-haspopup", "dialog");
    this.button.setAttribute("aria-expanded", "false");
    this.button.innerHTML = icon("image", 15);
    this.button.append("纹理");
    this.badge = document.createElement("span");
    this.badge.className = "texture-badge";
    this.button.append(this.badge);
    // 不抢焦点：点完还能接着在编辑器里打字
    this.button.addEventListener("mousedown", (event) => event.preventDefault());
    this.button.addEventListener("click", () => this.toggle());

    this.popover = document.createElement("div");
    this.popover.className = "channel-popover";
    this.popover.setAttribute("role", "dialog");
    this.popover.setAttribute("aria-label", "纹理");
    this.popover.hidden = true;
    this.warnings = document.createElement("div");
    this.warnings.className = "channel-warnings";
    this.list = document.createElement("div");
    this.list.className = "channel-list";
    this.popover.append(this.warnings, this.list);

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      this.slots.push({ path: null, wrap: "repeat", filter: "linear", width: 1, height: 1, error: null, image: null });
      this.dom.push(this.buildSlot(i));
    }

    this.addCell = document.createElement("button");
    this.addCell.className = "channel-add";
    this.addCell.innerHTML = icon("plus", 14);
    const addText = document.createElement("span");
    addText.className = "channel-add-text";
    this.addCell.append(addText);
    this.addCell.addEventListener("click", () => void this.pickFree());
    this.hint = document.createElement("div");
    this.hint.className = "channel-hint";
    this.hint.textContent = "也可以把图片直接拖到预览上";
    this.list.append(this.addCell, this.hint);

    // 点浮层和按钮以外的地方、按 Esc：收起
    window.addEventListener(
      "mousedown",
      (event) => {
        if (this.popover.hidden) return;
        const target = event.target as Node;
        if (!this.popover.contains(target) && !this.button.contains(target)) this.close();
      },
      true,
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (this.popover.hidden || event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        this.close();
      },
      true,
    );
    window.addEventListener("resize", () => {
      if (!this.popover.hidden) this.place();
    });

    this.renderAll();
  }

  get isOpen(): boolean {
    return !this.popover.hidden;
  }

  open(): void {
    this.popover.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.button.classList.add("open");
    this.place();
  }

  close(): void {
    this.popover.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    this.button.classList.remove("open");
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** 浮层挂在按钮下面，右边和按钮对齐；窗口太窄时贴住左边，太矮时里面滚动 */
  private place(): void {
    const r = this.button.getBoundingClientRect();
    const margin = 8;
    const top = r.bottom + 6;
    this.popover.style.top = `${top}px`;
    this.popover.style.maxHeight = `${Math.max(120, window.innerHeight - top - margin)}px`;
    const width = this.popover.offsetWidth;
    this.popover.style.left = `${Math.max(margin, Math.min(r.right - width, window.innerWidth - width - margin))}px`;
  }

  private buildSlot(index: number): SlotDom {
    const root = document.createElement("div");
    root.className = "slot";
    root.dataset.index = String(index);
    root.innerHTML = `
      <div class="slot-thumb" title="点击换一张图片，或直接把图片拖进来">
        <span class="hint">点击或拖入<br>图片</span>
      </div>
      <div class="slot-body">
        <div class="slot-title">iChannel${index}</div>
        <div class="slot-info">空（1×1 黑色纹理）</div>
        <div class="slot-actions">
          <button data-act="wrap">repeat</button>
          <button data-act="filter">linear</button>
          <button data-act="clear" title="清空该槽位">清空</button>
        </div>
      </div>
    `;

    const dom: SlotDom = {
      root,
      thumb: root.querySelector(".slot-thumb")!,
      info: root.querySelector(".slot-info")!,
      wrapBtn: root.querySelector('[data-act="wrap"]')!,
      filterBtn: root.querySelector('[data-act="filter"]')!,
      clearBtn: root.querySelector('[data-act="clear"]')!,
    };

    dom.thumb.addEventListener("click", () => void this.pickImage(index));
    dom.wrapBtn.addEventListener("click", () => {
      const slot = this.slots[index];
      this.setParams(index, { wrap: slot.wrap === "repeat" ? "clamp" : "repeat" });
    });
    dom.filterBtn.addEventListener("click", () => {
      const slot = this.slots[index];
      this.setParams(index, { filter: slot.filter === "linear" ? "nearest" : "linear" });
    });
    dom.clearBtn.addEventListener("click", () => this.clear(index));

    this.list.appendChild(root);
    return dom;
  }

  /** 再接一个渲染器：四个槽现在的图和采样方式马上给它一份，以后的改动也同步过去（后台渲染缩略图用的那个） */
  mirror(renderer: Renderer): void {
    this.renderers.push(renderer);
    this.slots.forEach((slot, i) => {
      if (slot.image) renderer.setChannelImage(i, slot.image, { wrap: slot.wrap, filter: slot.filter });
      else renderer.setChannelParams(i, { wrap: slot.wrap, filter: slot.filter });
    });
  }

  // ---------------------------------------------------------------- 状态

  private setParams(index: number, params: Partial<Pick<SlotState, "wrap" | "filter">>): void {
    Object.assign(this.slots[index], params);
    for (const renderer of this.renderers) renderer.setChannelParams(index, params);
    this.renderSlot(index);
    this.onChange();
  }

  /** 第一个没绑的通道；都绑满了是 null */
  firstFree(): number | null {
    const i = this.slots.findIndex((slot) => slot.path === null);
    return i < 0 ? null : i;
  }

  private async pickFree(): Promise<void> {
    const free = this.firstFree();
    if (free !== null) await this.pickImage(free);
  }

  async pickImage(index: number): Promise<void> {
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "图片", extensions: IMAGE_EXTENSIONS }],
    });
    if (typeof selected === "string") await this.loadInto(index, selected);
  }

  /** 读取图片并上传到对应纹理单元。 */
  async loadInto(index: number, path: string): Promise<void> {
    const slot = this.slots[index];
    try {
      const dataUrl = await loadImageDataUrl(path);
      const image = new Image();
      image.src = dataUrl;
      await image.decode();

      for (const renderer of this.renderers) renderer.setChannelImage(index, image, { wrap: slot.wrap, filter: slot.filter });
      slot.image = image;
      slot.path = path;
      slot.width = image.naturalWidth;
      slot.height = image.naturalHeight;
      slot.error = null;
      this.dom[index].thumb.innerHTML = "";
      this.dom[index].thumb.appendChild(image);
    } catch (err) {
      slot.path = path;
      slot.error = String(err);
      slot.image = null;
      for (const renderer of this.renderers) renderer.clearChannel(index);
      this.dom[index].thumb.innerHTML = '<span class="hint">加载失败</span>';
    }
    this.renderSlot(index);
    this.onChange();
  }

  /**
   * 拖进来的几张图放到哪：落在已绑的卡片上，从那张开始依次往后填（和以前一样，会换掉后面的图）；
   * 落在预览卡片、「＋」格子或警告上（目标是空通道），从目标开始只填空着的通道，不动已经绑了的。
   */
  dropImages(index: number, paths: string[]): void {
    const targets = this.slots[index].path !== null
      ? Array.from({ length: CHANNEL_COUNT - index }, (_, i) => index + i)
      : [index, ...this.slots.map((s, i) => (s.path === null && i !== index ? i : -1)).filter((i) => i >= 0)];
    paths.slice(0, targets.length).forEach((path, i) => void this.loadInto(targets[i], path));
  }

  clear(index: number): void {
    const slot = this.slots[index];
    slot.path = null;
    slot.error = null;
    slot.width = 1;
    slot.height = 1;
    slot.image = null;
    for (const renderer of this.renderers) {
      renderer.clearChannel(index);
      renderer.setChannelParams(index, { wrap: slot.wrap, filter: slot.filter });
    }
    this.dom[index].thumb.innerHTML = '<span class="hint">点击或拖入<br>图片</span>';
    this.renderSlot(index);
    this.onChange();
  }

  /** 代码里用到了哪些通道（每次编译后调）：没绑的显示警告 */
  setUsedChannels(used: number[]): void {
    if (used.length === this.used.length && used.every((n, i) => n === this.used[i])) return;
    this.used = used;
    this.layout();
  }

  /** 启动时按配置恢复（逐个串行，失败的槽位只标红不影响其它槽）。 */
  async restore(configs: (ChannelConfig | null)[]): Promise<void> {
    for (let i = 0; i < CHANNEL_COUNT; i++) {
      const entry = configs[i];
      if (!entry) continue;
      this.slots[i].wrap = entry.wrap;
      this.slots[i].filter = entry.filter;
      for (const renderer of this.renderers) renderer.setChannelParams(i, { wrap: entry.wrap, filter: entry.filter });
      await this.loadInto(i, entry.path);
    }
    this.renderAll();
  }

  toConfig(): (ChannelConfig | null)[] {
    return this.slots.map((slot) =>
      slot.path ? { path: slot.path, wrap: slot.wrap, filter: slot.filter } : null,
    );
  }

  /** 四个槽现在的样子 */
  info(): SlotInfo[] {
    return this.slots.map(({ path, image, width, height, wrap, filter }) => ({ path, image, width, height, wrap, filter }));
  }

  // ---------------------------------------------------------------- 拖放

  /**
   * 根据窗口坐标找出拖进来的图要放进哪个通道，给 Tauri 的拖放事件用：
   * 浮层开着时，落在卡片上是那张卡片的通道，落在警告上是警告说的那个通道，落在浮层其它地方是第一个空通道；
   * 落在预览卡片上任意位置是第一个空通道（都绑满了是 null）。
   */
  slotIndexAt(clientX: number, clientY: number): number | null {
    const hit = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    };
    if (this.isOpen && hit(this.popover)) {
      for (let i = 0; i < this.dom.length; i++) {
        if (!this.dom[i].root.hidden && hit(this.dom[i].root)) return i;
      }
      for (const warn of this.popover.querySelectorAll<HTMLElement>(".channel-warn")) {
        if (hit(warn)) return Number(warn.dataset.index);
      }
      return this.firstFree();
    }
    return hit(this.dropArea) ? this.firstFree() : null;
  }

  setDragTarget(index: number | null): void {
    let el: HTMLElement | null = null;
    if (index !== null) {
      if (this.slots[index].path !== null) el = this.dom[index].root;
      else if (this.isOpen) el = this.popover.querySelector<HTMLElement>(`.channel-warn[data-index="${index}"]`) ?? this.addCell;
      else el = this.dropArea;
    }
    if (el === this.dragEl) return;
    this.dragEl?.classList.remove("dragover");
    el?.classList.add("dragover");
    this.dragEl = el;
  }

  static isImagePath(path: string): boolean {
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    return IMAGE_EXTENSIONS.includes(ext);
  }

  // ---------------------------------------------------------------- 渲染

  private renderAll(): void {
    for (let i = 0; i < CHANNEL_COUNT; i++) this.renderSlot(i, false);
    this.layout();
  }

  private renderSlot(index: number, relayout = true): void {
    const slot = this.slots[index];
    const dom = this.dom[index];

    dom.wrapBtn.textContent = slot.wrap;
    dom.filterBtn.textContent = slot.filter;
    dom.clearBtn.disabled = slot.path === null;

    dom.info.classList.toggle("bad", slot.error !== null);
    if (slot.error) {
      dom.info.textContent = `加载失败：${baseName(slot.path ?? "")}`;
      dom.info.title = `${slot.path}\n${slot.error}`;
    } else if (slot.path) {
      dom.info.textContent = `${baseName(slot.path)} · ${slot.width}×${slot.height}`;
      dom.info.title = slot.path;
    } else {
      dom.info.textContent = "空（1×1 黑色纹理）";
      dom.info.title = "";
    }
    if (relayout) this.layout();
  }

  /** 显示哪些卡片、「＋」格子和警告，按钮的角标和警告色：每次槽位或「用到的通道」变了都重排 */
  private layout(): void {
    const bound = this.slots.filter((slot) => slot.path !== null).length;
    this.dom.forEach((dom, i) => (dom.root.hidden = this.slots[i].path === null));

    const free = this.firstFree();
    this.addCell.hidden = free === null;
    if (free !== null) {
      this.addCell.querySelector(".channel-add-text")!.textContent = `添加到 iChannel${free}`;
      this.addCell.title = `选一张图片绑定到 iChannel${free}（也可以把图片拖到这里或预览上）`;
    }

    this.hint.hidden = bound > 0;

    const missing = this.used.filter((i) => this.slots[i].path === null);
    const warnings = missing.map((i) => {
      const warn = document.createElement("button");
      warn.className = "channel-warn";
      warn.dataset.index = String(i);
      warn.innerHTML = icon("warning", 14);
      const text = document.createElement("span");
      text.textContent = `代码用到了 iChannel${i}，但还没绑定纹理`;
      warn.append(text);
      warn.title = `点击给 iChannel${i} 选一张图片，也可以把图片拖到这里`;
      warn.addEventListener("click", () => void this.pickImage(i));
      return warn;
    });
    this.warnings.replaceChildren(...warnings);
    this.warnings.hidden = warnings.length === 0;

    this.badge.textContent = bound > 0 ? String(bound) : "";
    this.badge.hidden = bound === 0;
    this.button.classList.toggle("warn", missing.length > 0);
    this.button.title =
      missing.length > 0
        ? `纹理：代码用到了 ${missing.map((i) => `iChannel${i}`).join("、")}，但还没绑定`
        : bound > 0
          ? `纹理：绑了 ${bound} 个通道`
          : "纹理：还没绑定（也可以把图片拖到预览上）";
    if (this.isOpen) this.place();
    // 重排时拖放高亮的元素可能被换掉了，下一次 over 事件会重新设
    if (this.dragEl && !this.dragEl.isConnected) this.dragEl = null;
  }
}

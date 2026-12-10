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

interface SlotDom {
  root: HTMLElement;
  thumb: HTMLElement;
  info: HTMLElement;
  wrapBtn: HTMLButtonElement;
  filterBtn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
}

/**
 * 底部的纹理槽。负责 UI、拖放命中测试，以及把图片送进 Renderer。
 *
 * 按需显示：一个通道都没绑时整块收成一条细栏（「＋ 添加纹理」）；绑了以后只显示绑了的通道卡片，
 * 后面跟一个「＋」格子绑下一个空通道。代码用到了没绑定的 iChannelN 时，细栏或卡片后面多一条警告，点它给那个通道选图。
 * 槽位「绑了」指 path 不为空：加载失败的也算（卡片上标红，好让人清空或换图）。
 */
export class ChannelPanel {
  private readonly slots: SlotState[] = [];
  private readonly dom: SlotDom[] = [];
  /** 拖放时高亮的那个元素（卡片、细栏、「＋」格子或警告） */
  private dragEl: HTMLElement | null = null;
  /** 槽里的图和采样方式要送到的渲染器：预览的那个，加上后来接进来的（mirror） */
  private readonly renderers: Renderer[];
  /** 代码里用到的通道（见 channel-usage.ts），由外面在每次编译后告诉这里 */
  private used: number[] = [];
  /** 收起时的细栏 */
  private readonly bar: HTMLElement;
  private readonly barWarnings: HTMLElement;
  /** 卡片后面绑下一个空通道的「＋」格子 */
  private readonly addCell: HTMLButtonElement;
  /** 卡片区里的警告（收起时警告放进细栏） */
  private readonly cardWarnings: HTMLElement;

  constructor(
    private readonly container: HTMLElement,
    renderer: Renderer,
    private readonly onChange: () => void,
  ) {
    this.renderers = [renderer];

    this.bar = document.createElement("div");
    this.bar.className = "channel-bar";
    const add = document.createElement("button");
    add.className = "channel-bar-add";
    add.innerHTML = icon("plus", 14);
    add.append("添加纹理");
    add.title = "选一张图片绑定到 iChannel0";
    add.addEventListener("click", () => void this.pickFree());
    const hint = document.createElement("span");
    hint.className = "channel-bar-hint";
    hint.textContent = "也可以把图片拖到这里";
    this.barWarnings = document.createElement("div");
    this.barWarnings.className = "channel-warnings";
    this.bar.append(add, hint, this.barWarnings);
    this.container.append(this.bar);

    for (let i = 0; i < CHANNEL_COUNT; i++) {
      this.slots.push({ path: null, wrap: "repeat", filter: "linear", width: 1, height: 1, error: null, image: null });
      this.dom.push(this.buildSlot(i));
    }

    this.addCell = document.createElement("button");
    this.addCell.className = "channel-add";
    this.addCell.innerHTML = icon("plus");
    this.addCell.addEventListener("click", () => void this.pickFree());
    this.cardWarnings = document.createElement("div");
    this.cardWarnings.className = "channel-warnings";
    this.container.append(this.addCell, this.cardWarnings);

    this.renderAll();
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

    this.container.appendChild(root);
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
   * 落在细栏、「＋」格子或警告上（目标是空通道），从目标开始只填空着的通道，不动已经绑了的。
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

  // ---------------------------------------------------------------- 拖放

  /**
   * 根据窗口坐标找出拖进来的图要放进哪个通道，给 Tauri 的拖放事件用：
   * 落在卡片上是那张卡片的通道；落在警告上是警告说的那个通道；落在纹理区的其它地方（细栏、「＋」格子、空白）是第一个空通道。
   */
  slotIndexAt(clientX: number, clientY: number): number | null {
    const hit = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    };
    for (let i = 0; i < this.dom.length; i++) {
      if (!this.dom[i].root.hidden && hit(this.dom[i].root)) return i;
    }
    for (const warn of this.container.querySelectorAll<HTMLElement>(".channel-warn")) {
      if (hit(warn)) return Number(warn.dataset.index);
    }
    return hit(this.container) ? this.firstFree() : null;
  }

  setDragTarget(index: number | null): void {
    let el: HTMLElement | null = null;
    if (index !== null) {
      if (this.slots[index].path !== null) el = this.dom[index].root;
      else {
        el = this.container.querySelector<HTMLElement>(`.channel-warn[data-index="${index}"]`)
          ?? (this.container.classList.contains("collapsed") ? this.bar : this.addCell);
      }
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

  /** 收起 / 展开、显示哪些卡片、「＋」格子和警告：每次槽位或「用到的通道」变了都重排 */
  private layout(): void {
    const bound = this.slots.filter((slot) => slot.path !== null).length;
    const collapsed = bound === 0;
    this.container.classList.toggle("collapsed", collapsed);
    this.bar.hidden = !collapsed;
    this.dom.forEach((dom, i) => (dom.root.hidden = this.slots[i].path === null));

    const free = this.firstFree();
    this.addCell.hidden = collapsed || free === null;
    if (free !== null) this.addCell.title = `选一张图片绑定到 iChannel${free}（也可以把图片拖到这里）`;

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
    (collapsed ? this.barWarnings : this.cardWarnings).replaceChildren(...warnings);
    (collapsed ? this.cardWarnings : this.barWarnings).replaceChildren();
    this.cardWarnings.hidden = collapsed || warnings.length === 0;
    // 重排时拖放高亮的元素可能被换掉了，下一次 over 事件会重新设
    if (this.dragEl && !this.dragEl.isConnected) this.dragEl = null;
  }
}

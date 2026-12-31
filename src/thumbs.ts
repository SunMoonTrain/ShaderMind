/**
 * 文件缩略图：每个着色器文件用它自己渲染出来的画面当图标（文件树、标签页、顶栏的文件小部件三处用同一张）。
 *
 * - 图存在文件所在文件夹的 `.shadermind/thumbs/` 里，40×40 的 PNG。缓存的键是「文件路径 + 文件内容的哈希」：
 *   文件夹就是缓存所在的地方，文件名是「文件名的哈希-内容的哈希.png」。
 * - 什么时候有图：保存文件时截当前预览的一帧（saved）；没有图的文件在后台按 iTime = 2 秒离屏渲染一帧。
 *   画成 3D 模型的文件保存时也在后台渲染（refresh）：固定用球和默认视角，不跟着预览转。
 *   后台一次只处理一个文件，排着队来。
 * - 内容哈希按磁盘上的文件算：编辑器里改了还没保存，图不变。
 * - 编译不过的文件没有图（界面上显示彩色方块 + 首字）；内容变了才会再试。
 *
 * 这里只有排队和缓存的逻辑，读写磁盘、渲染都从外面给（ThumbBackend），测试里换成假的。
 */

/** 缓存里存的图的边长（像素）；界面上显示 18px，存 40 是为了高分屏上清楚 */
export const THUMB_SIZE = 40;
/** 后台渲染时的 iTime（秒） */
export const THUMB_TIME = 2;
/** 同一个文件多久之内不重复读盘核对（列表刷新得很勤：窗口每次拿到焦点都会刷一次） */
const RECHECK_MS = 3000;

export interface ThumbBackend {
  /** 这个文件夹的缓存里现有的图：缓存文件名 → 图（data URL）。还没有缓存文件夹时是空的 */
  load(dir: string): Promise<Record<string, string>>;
  /** 存一张图；同一个文件以前的图（名字以 prefix 开头的其它文件）一起删掉 */
  save(dir: string, name: string, dataUrl: string, prefix: string): Promise<void>;
  readText(path: string): Promise<string>;
  /** 后台渲染一帧：返回图（data URL）；"failed" 是编译不过；null 是现在画不了（显卡上下文丢了），过后再试 */
  render(source: string): Promise<string | "failed" | null>;
  /** 两个文件之间歇一下，把主线程让给界面；测试里可以不歇 */
  pause?(): Promise<void>;
  now?(): number;
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** 路径比较用：分隔符统一、不分大小写（和 tabs.ts 的 samePath 一个规则） */
export const thumbKey = (path: string) => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

function splitPath(path: string): [dir: string, name: string] {
  const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return cut < 0 ? ["", path] : [path.slice(0, cut) || path.slice(0, cut + 1), path.slice(cut + 1)];
}

/** 文件内容的哈希：长度 + FNV-1a。只用来发现内容变了，不用防碰撞 */
export const contentHash = (content: string) => `${content.length.toString(16)}-${fnv1a(content)}`;
/** 一个文件的所有缓存图共同的开头：文件名（不分大小写）的哈希 */
export const thumbPrefix = (path: string) => `${fnv1a(splitPath(path)[1].toLowerCase())}-`;
/** 缓存文件名：文件名的哈希-内容的哈希.png */
export const thumbName = (path: string, content: string) => `${thumbPrefix(path)}${contentHash(content)}.png`;

interface Entry {
  path: string;
  /** 现在显示的图；没有就是 null（界面显示彩色方块） */
  url: string | null;
  /** url 对应的内容哈希；是别的内容留下的旧图时和磁盘上的不一样 */
  hash: string | null;
  /** 编译不过的那份内容的哈希：内容没变就不再试 */
  failed: string | null;
  checkedAt: number;
  queued: boolean;
}

export class ThumbStore {
  private readonly entries = new Map<string, Entry>();
  /** 每个文件夹的缓存只读一次 */
  private readonly dirs = new Map<string, Promise<Map<string, string>>>();
  /** 等着核对的文件（读盘、对哈希、没有图就渲染），后要的排前面：刚打开的文件夹先出图 */
  private queue: Entry[] = [];
  private running = false;
  /** 排着的都处理完了（测试里等它） */
  private idle: Promise<void> = Promise.resolve();

  /** 某个文件的图变了（有了、换了、没了）：界面上这个文件的图标跟着换 */
  onChange: ((path: string) => void) | null = null;

  constructor(private readonly backend: ThumbBackend) {}

  /** 这个文件现在能用的图；还没有、或者编译不过，返回 null */
  get(path: string): string | null {
    return this.entries.get(thumbKey(path))?.url ?? null;
  }

  /** 界面上要显示这些文件的图标了：有缓存的读出来，没有的排队在后台渲染 */
  want(paths: readonly string[]): void {
    const now = this.backend.now?.() ?? Date.now();
    const fresh: Entry[] = [];
    for (const path of paths) {
      const entry = this.entry(path);
      if (entry.queued || now - entry.checkedAt < RECHECK_MS) continue;
      entry.queued = true;
      fresh.push(entry);
    }
    if (!fresh.length) return;
    this.queue.unshift(...fresh);
    this.run();
  }

  /**
   * 文件刚保存：content 是存下去的内容，image 是这时截的预览（data URL），"failed" 表示这份内容编译不过。
   * 截不到（不是当前标签、显卡上下文丢了）就别调这个，调 want 让后台去渲染。
   */
  async saved(path: string, content: string, image: string | "failed"): Promise<void> {
    const entry = this.entry(path);
    const hash = contentHash(content);
    entry.checkedAt = this.backend.now?.() ?? Date.now();
    if (image === "failed") {
      entry.failed = hash;
      this.show(entry, null, null);
      return;
    }
    entry.failed = null;
    this.show(entry, image, hash);
    await this.store(path, content, image);
  }

  /** 文件刚保存，不截预览：马上重新核对，内容变了就在后台渲染 */
  refresh(path: string): void {
    this.entry(path).checkedAt = -Infinity;
    this.want([path]);
  }

  /** 排着的都处理完时兑现 */
  whenIdle(): Promise<void> {
    return this.idle;
  }

  private entry(path: string): Entry {
    const key = thumbKey(path);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { path, url: null, hash: null, failed: null, checkedAt: -Infinity, queued: false };
      this.entries.set(key, entry);
    }
    // 改过大小写的名字：读盘用最新的写法
    entry.path = path;
    return entry;
  }

  private show(entry: Entry, url: string | null, hash: string | null): void {
    if (entry.url === url && entry.hash === hash) return;
    const changed = entry.url !== url;
    entry.url = url;
    entry.hash = hash;
    if (changed) this.onChange?.(entry.path);
  }

  private cache(dir: string): Promise<Map<string, string>> {
    const key = thumbKey(dir);
    let loading = this.dirs.get(key);
    if (!loading) {
      loading = this.backend.load(dir).then(
        (files) => new Map(Object.entries(files)),
        (err) => {
          console.warn("读缩略图缓存失败", dir, err);
          return new Map<string, string>();
        },
      );
      this.dirs.set(key, loading);
    }
    return loading;
  }

  private async store(path: string, content: string, image: string): Promise<void> {
    const [dir] = splitPath(path);
    const name = thumbName(path, content);
    const prefix = thumbPrefix(path);
    const cache = await this.cache(dir);
    for (const old of [...cache.keys()]) if (old.startsWith(prefix)) cache.delete(old);
    cache.set(name, image);
    try {
      await this.backend.save(dir, name, image, prefix);
    } catch (err) {
      // 存不了（只读的文件夹）：这次打开期间照样用内存里的这张
      console.warn("存缩略图失败", path, err);
    }
  }

  private run(): void {
    if (this.running) return;
    this.running = true;
    this.idle = (async () => {
      try {
        for (let entry = this.queue.shift(); entry; entry = this.queue.shift()) {
          entry.queued = false;
          try {
            await this.check(entry);
          } catch (err) {
            console.warn("生成缩略图失败", entry.path, err);
          }
          await this.backend.pause?.();
        }
      } finally {
        this.running = false;
      }
    })();
  }

  /** 核对一个文件：缓存里有这份内容的图就用；没有就先用旧图顶着，渲染一张新的 */
  private async check(entry: Entry): Promise<void> {
    const path = entry.path;
    const [dir] = splitPath(path);
    const cache = await this.cache(dir);
    let content: string;
    try {
      content = await this.backend.readText(path);
    } catch {
      // 文件读不出来（删了、挪走了）：图不动，下次再要时重试
      return;
    }
    entry.checkedAt = this.backend.now?.() ?? Date.now();
    const hash = contentHash(content);
    if (entry.hash === hash && entry.url) return;

    const cached = cache.get(thumbName(path, content));
    if (cached) {
      entry.failed = null;
      this.show(entry, cached, hash);
      return;
    }
    if (entry.failed === hash) {
      this.show(entry, null, null);
      return;
    }
    // 内容变了、新图还没好：先用这个文件以前的图
    if (!entry.url) {
      const prefix = thumbPrefix(path);
      for (const [name, url] of cache) {
        if (name.startsWith(prefix)) {
          this.show(entry, url, null);
          break;
        }
      }
    }

    const image = await this.backend.render(content);
    if (image === null) {
      // 现在画不了：不算核对过，下次要的时候再来
      entry.checkedAt = -Infinity;
      return;
    }
    if (image === "failed") {
      entry.failed = hash;
      this.show(entry, null, null);
      return;
    }
    entry.failed = null;
    this.show(entry, image, hash);
    await this.store(path, content, image);
  }
}

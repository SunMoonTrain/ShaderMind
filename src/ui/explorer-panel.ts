/**
 * 文件浏览侧边栏：显示一个文件夹里的文件和子文件夹，点文件夹进去，点着色器文件按标签打开；
 * 顶上的搜索框按名字搜当前文件夹和它的子文件夹。
 * 只管显示和交互；列目录、打开文件、存配置都交给 host（main.ts），浏览器预览时 host 换成假的列目录。
 */
import {
  SEARCH_LIMITS,
  SHADER_EXTENSIONS,
  dirLabel,
  dirOf,
  joinPath,
  parentDir,
  searchIndex,
  toItems,
  walkDir,
  type DirEntry,
  type ExplorerItem,
  type IndexEntry,
  type NameMatch,
} from "../explorer";
import { samePath } from "../tabs";
import { icon } from "./icons";

export interface ExplorerHost {
  listDir(path: string): Promise<DirEntry[]>;
  /** 按已有的多标签逻辑打开：已经开着的换过去 */
  openFile(path: string): void;
  /** 当前标签的文件，高亮用 */
  activePath(): string | null;
  /** 让用户挑一个文件夹（没有可浏览的文件夹时用）；取消返回 null */
  chooseDir(): Promise<string | null>;
  /** 当前文件夹变了（写进配置） */
  dirChanged(dir: string): void;
  /** 点了侧边栏上的折叠按钮 */
  collapse(): void;
  /** 搜索框里按 Esc（已经是空的时）：焦点还给编辑器 */
  focusEditor(): void;
}

const OTHER_TIP = `不是着色器文件，不能在这里打开（能打开的：${SHADER_EXTENSIONS.map((e) => "." + e).join(" ")}）`;
/** 打字时等这么久再搜，免得每个字母都重排一次 */
const SEARCH_DEBOUNCE_MS = 120;

interface RowSpec {
  name: string;
  kind: ExplorerItem["kind"];
  path: string;
  /** 搜索结果：所在的子文件夹（相对当前文件夹），当前文件夹里的是 "" */
  rel?: string;
  match?: NameMatch;
  tip?: string;
}

export class ExplorerPanel {
  private dir: string | null;
  /** 列表现在显示的是哪个文件夹的内容；和 dir 不同时说明还没列（折叠着）或正在列 */
  private shownDir: string | null = null;
  /** shownDir 里的条目：清空搜索词时直接拿它重画，不用再列一遍 */
  private items: ExplorerItem[] = [];
  /** 列目录是异步的：快速连点时只认最后一次 */
  private token = 0;
  private visible = false;
  /** 上次跟随的当前标签文件：同一个文件编辑、保存时不再跳回它的文件夹 */
  private followed: string | null = null;

  /** 搜索：搜索词、为哪个文件夹建的索引、建到哪一步了 */
  private query = "";
  private index: IndexEntry[] = [];
  private indexDir: string | null = null;
  private indexState: "walking" | "done" | "partial" | "error" = "done";
  private indexError = "";
  private searchToken = 0;
  private searchTimer = 0;
  private renderQueued = false;

  private readonly title: HTMLElement;
  private readonly upButton: HTMLButtonElement;
  private readonly searchInput: HTMLInputElement;
  private readonly clearButton: HTMLButtonElement;
  private readonly list: HTMLElement;
  private readonly status: HTMLElement;

  constructor(
    readonly root: HTMLElement,
    private readonly host: ExplorerHost,
    initialDir: string | null,
  ) {
    this.dir = initialDir;
    root.innerHTML = `
      <div class="explorer-header">
        <span class="explorer-title"></span>
        <button class="explorer-btn" data-act="up" title="上一级文件夹 (Backspace)">${icon("arrowUp", 15)}</button>
        <button class="explorer-btn" data-act="refresh" title="刷新">${icon("refresh", 15)}</button>
        <button class="explorer-btn" data-act="choose" title="选择文件夹…">${icon("folderOpen", 15)}</button>
        <button class="explorer-btn" data-act="collapse" title="收起侧边栏 (Ctrl+B)">${icon("sidebar", 15)}</button>
      </div>
      <div class="explorer-search">
        <span class="explorer-search-icon">${icon("search", 14)}</span>
        <input class="explorer-search-input" type="text" spellcheck="false" autocomplete="off"
          placeholder="搜索文件名（含子文件夹）" aria-label="在当前文件夹和子文件夹里按名字搜索"
          title="按名字搜当前文件夹和子文件夹，不分大小写；可以用 * 和 ?，比如 *.frag (Ctrl+Shift+F)" />
        <button class="explorer-search-clear" title="清空 (Esc)" hidden>${icon("close", 13)}</button>
      </div>
      <div class="explorer-list" role="list" tabindex="-1"></div>
      <div class="explorer-status" hidden></div>`;
    this.title = root.querySelector(".explorer-title")!;
    this.upButton = root.querySelector('[data-act="up"]')!;
    this.searchInput = root.querySelector(".explorer-search-input")!;
    this.clearButton = root.querySelector(".explorer-search-clear")!;
    this.list = root.querySelector(".explorer-list")!;
    this.status = root.querySelector(".explorer-status")!;

    root.querySelector(".explorer-header")!.addEventListener("click", (event) => {
      const act = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-act]")?.dataset.act;
      if (act === "up") this.goUp();
      else if (act === "refresh") this.reload();
      else if (act === "choose") void this.choose();
      else if (act === "collapse") host.collapse();
    });
    this.list.addEventListener("click", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
      if (row) this.activateRow(row);
    });
    this.list.addEventListener("keydown", (event) => this.onListKey(event));
    this.searchInput.addEventListener("input", () => this.onQueryInput());
    this.searchInput.addEventListener("keydown", (event) => this.onSearchKey(event));
    this.clearButton.addEventListener("click", () => {
      this.clearSearch();
      this.searchInput.focus();
    });
    this.renderHeader();
  }

  get currentDir(): string | null {
    return this.dir;
  }

  private get searching(): boolean {
    return this.query.trim() !== "";
  }

  /** 展开时才列目录；收起期间换了文件夹，展开时再列 */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) return;
    if (!this.dir) this.renderEmpty();
    else if (this.shownDir === null || !samePath(this.shownDir, this.dir)) void this.load();
  }

  /**
   * 当前标签变了（换了标签、保存成了新文件、改了名）：跳到它所在的文件夹。
   * 同一个文件只跟一次，用户自己点进别的文件夹后编辑当前文件不会被拽回来；没保存过的标签停在原地。
   */
  follow(path: string | null): void {
    if (path && !(this.followed && samePath(this.followed, path))) {
      this.followed = path;
      const dir = dirOf(path);
      if (dir && !(this.dir && samePath(this.dir, dir))) {
        this.navigate(dir);
        return;
      }
    }
    this.markActive();
  }

  /** 换文件夹。搜索词留着：在新文件夹里接着搜 */
  navigate(dir: string, select?: string): void {
    this.dir = dir;
    this.host.dirChanged(dir);
    this.renderHeader();
    if (this.visible) void this.load(select);
  }

  /**
   * 重新列一遍（窗口重新拿到焦点时：别的程序可能新建、删了文件）。
   * 搜索的索引留着不重建：每次切回窗口都把子文件夹重扫一遍、结果列表闪一下不值得；要最新的结果点刷新按钮
   */
  refresh(): void {
    if (this.visible && this.dir) void this.load();
  }

  focus(): void {
    (this.list.querySelector<HTMLElement>("button.explorer-row.active, button.explorer-row") ?? this.list).focus();
  }

  /** Ctrl+Shift+F：焦点给搜索框，已经输入的搜索词全选，直接打字就是换一个词 */
  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  private reload(): void {
    this.indexDir = null;
    void this.load();
  }

  private goUp(): void {
    const parent = this.dir ? parentDir(this.dir) : null;
    if (parent && this.dir) this.navigate(parent, dirLabel(this.dir));
  }

  private async choose(): Promise<void> {
    const dir = await this.host.chooseDir();
    if (dir) this.navigate(dir);
  }

  private renderHeader(): void {
    this.title.textContent = this.dir ? dirLabel(this.dir) : "文件";
    this.title.title = this.dir ?? "";
    this.upButton.disabled = !this.dir || parentDir(this.dir) === null;
    this.searchInput.disabled = !this.dir;
  }

  private async load(select?: string): Promise<void> {
    const dir = this.dir;
    if (!dir) return this.renderEmpty();
    const token = ++this.token;
    this.root.classList.add("loading");
    try {
      const entries = await this.host.listDir(dir);
      if (token !== this.token) return;
      this.items = toItems(entries);
      if (this.searching) {
        this.shownDir = dir;
        this.runSearch();
      } else {
        this.renderItems(dir, select);
      }
    } catch (err) {
      if (token !== this.token) return;
      this.renderError(dir, err);
    } finally {
      if (token === this.token) this.root.classList.remove("loading");
    }
  }

  // ------------------------------------------------------------ 搜索

  private onQueryInput(): void {
    this.query = this.searchInput.value;
    this.clearButton.hidden = this.searchInput.value === "";
    clearTimeout(this.searchTimer);
    // 清空时马上回到文件列表，不用等
    if (!this.searching) this.runSearch();
    else this.searchTimer = window.setTimeout(() => this.runSearch(), SEARCH_DEBOUNCE_MS);
  }

  private clearSearch(): void {
    this.searchInput.value = "";
    this.onQueryInput();
  }

  /** 按现在的搜索词刷新列表：空的时候显示文件夹内容，否则显示搜索结果（索引还没建就先建） */
  private runSearch(): void {
    clearTimeout(this.searchTimer);
    if (!this.searching) {
      // 不搜了：停掉还在跑的遍历，下次搜时重建（这期间文件可能变了）
      this.searchToken++;
      this.indexDir = null;
      this.status.hidden = true;
      if (this.dir && this.shownDir && samePath(this.shownDir, this.dir)) this.renderItems(this.dir);
      return;
    }
    if (!this.dir) return;
    if (!(this.indexDir && samePath(this.indexDir, this.dir))) this.buildIndex(this.dir);
    this.renderResults();
  }

  /** 从 dir 往下列一遍建索引，边列边刷新结果；换了文件夹、清空了搜索词时作废 */
  private buildIndex(dir: string): void {
    const token = ++this.searchToken;
    this.index = [];
    this.indexDir = dir;
    this.indexState = "walking";
    walkDir(dir, (path) => this.host.listDir(path), {
      onEntries: (entries) => {
        this.index.push(...entries);
        this.queueRender();
      },
      cancelled: () => token !== this.searchToken,
    })
      .then(({ complete }) => {
        if (token !== this.searchToken) return;
        this.indexState = complete ? "done" : "partial";
        this.renderResults();
      })
      .catch((err) => {
        if (token !== this.searchToken) return;
        this.indexState = "error";
        this.indexError = String(err);
        this.renderResults();
      });
  }

  /** 一个子文件夹列完就有新条目：合到下一帧一起重画，大文件夹里不会每列一个就重排一次 */
  private queueRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (this.searching) this.renderResults();
    });
  }

  private renderResults(): void {
    if (!this.searching || !this.dir) return;
    const hadFocus = this.list.contains(document.activeElement);
    const focusedPath = (document.activeElement as HTMLElement | null)?.dataset?.path;
    const { results, total } = searchIndex(this.index, this.query);
    const rows: HTMLElement[] = results.map((r) => this.row(r));
    if (results.length === 0 && this.indexState !== "walking") {
      const empty = document.createElement("div");
      empty.className = "explorer-empty";
      empty.textContent = this.indexState === "error" ? `读不出这个文件夹：${this.indexError}` : `没有名字里含「${this.query.trim()}」的文件`;
      rows.push(empty);
    }
    this.list.replaceChildren(...rows);
    this.markActive();
    // 边搜边刷新时焦点留在原来那一行上
    if (hadFocus) (rows.find((r) => r.dataset.path === focusedPath) ?? rows.find((r) => r.tagName === "BUTTON") ?? this.list).focus();

    const notes: string[] = [];
    if (this.indexState === "walking") notes.push(`正在搜索…已找到 ${total} 个`);
    else if (this.indexState !== "error") notes.push(`在「${dirLabel(this.dir)}」及子文件夹里找到 ${total} 个`);
    if (total > results.length) notes.push(`只显示前 ${results.length} 个`);
    if (this.indexState === "partial") notes.push(`子文件夹太多或太深（超过 ${SEARCH_LIMITS.maxDirs} 个或 ${SEARCH_LIMITS.maxDepth} 层），只搜了一部分`);
    this.status.textContent = notes.join("；");
    this.status.hidden = notes.length === 0;
    this.status.classList.toggle("warn", this.indexState === "partial");
  }

  private onSearchKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      if (this.searchInput.value) this.clearSearch();
      else this.host.focusEditor();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.list.querySelector<HTMLElement>("button.explorer-row")?.focus();
      return;
    }
    // 回车：打开排在第一个的结果（还在等防抖就先把这次搜完）
    if (event.key === "Enter" && this.searching) {
      event.preventDefault();
      this.runSearch();
      const first = this.list.querySelector<HTMLElement>("button.explorer-row");
      if (first) this.activateRow(first);
    }
  }

  // ------------------------------------------------------------ 列表

  private renderEmpty(): void {
    this.shownDir = null;
    this.items = [];
    this.status.hidden = true;
    this.list.replaceChildren(
      this.message("还没有要浏览的文件夹", "打开或保存一个着色器后，这里会显示它所在的文件夹。", "选择文件夹…", () => void this.choose()),
    );
  }

  private renderError(dir: string, err: unknown): void {
    this.shownDir = dir;
    this.items = [];
    this.status.hidden = true;
    const parent = parentDir(dir);
    this.list.replaceChildren(
      this.message("读不出这个文件夹", String(err), parent ? "回到上一级" : "选择文件夹…", () => (parent ? this.goUp() : void this.choose())),
    );
  }

  private message(title: string, detail: string, action: string, run: () => void): HTMLElement {
    const box = document.createElement("div");
    box.className = "explorer-message";
    const strong = document.createElement("div");
    strong.className = "explorer-message-title";
    strong.textContent = title;
    const text = document.createElement("div");
    text.className = "explorer-message-detail";
    text.textContent = detail;
    const button = document.createElement("button");
    button.className = "explorer-link";
    button.textContent = action;
    button.addEventListener("click", run);
    box.append(strong, text, button);
    return box;
  }

  private renderItems(dir: string, select?: string): void {
    // 换掉列表前记下焦点在不在里面：用键盘进出文件夹后焦点要留在列表里，不然下一个键落空
    const hadFocus = this.list.contains(document.activeElement);
    const sameDir = this.shownDir !== null && samePath(this.shownDir, dir);
    const scroll = sameDir ? this.list.scrollTop : 0;
    this.shownDir = dir;
    const rows: HTMLElement[] = [];
    const parent = parentDir(dir);
    if (parent) rows.push(this.row({ name: "..", kind: "dir", path: parent, tip: "上一级文件夹" }));
    for (const item of this.items) rows.push(this.row({ ...item, path: joinPath(dir, item.name) }));
    if (this.items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "explorer-empty";
      empty.textContent = "这个文件夹是空的";
      rows.push(empty);
    }
    this.list.replaceChildren(...rows);
    this.list.scrollTop = scroll;
    this.markActive();
    const target = select ? rows.find((r) => r.dataset.name === select && r.dataset.name !== "..") : undefined;
    target?.scrollIntoView({ block: "nearest" });
    if (hadFocus && !this.list.contains(document.activeElement)) {
      (target ?? this.list.querySelector<HTMLElement>("button.explorer-row:not([data-name='..'])") ?? this.list.querySelector<HTMLElement>("button.explorer-row") ?? this.list).focus();
    }
  }

  private row(spec: RowSpec): HTMLElement {
    const openable = spec.kind !== "other";
    const node = document.createElement(openable ? "button" : "div");
    node.className = `explorer-row ${spec.kind}`;
    node.setAttribute("role", "listitem");
    node.dataset.name = spec.name;
    node.dataset.kind = spec.kind;
    node.dataset.path = spec.path;
    const glyph = spec.name === ".." ? "arrowUp" : spec.kind === "dir" ? "folder" : spec.kind === "shader" ? "file" : "filePlain";
    node.innerHTML = `<span class="explorer-icon">${icon(glyph, 15)}</span><span class="explorer-name"></span>`;
    const name = node.querySelector(".explorer-name")!;
    const { match } = spec;
    if (match && match.end > match.start) {
      const mark = document.createElement("mark");
      mark.textContent = spec.name.slice(match.start, match.end);
      name.append(spec.name.slice(0, match.start), mark, spec.name.slice(match.end));
    } else {
      name.textContent = spec.name;
    }
    if (spec.rel !== undefined && spec.rel !== "") {
      const rel = document.createElement("span");
      rel.className = "explorer-rel";
      rel.textContent = spec.rel;
      node.append(rel);
    }
    node.title = spec.tip ?? (openable ? spec.path : `${spec.path}\n${OTHER_TIP}`);
    if (!openable) node.setAttribute("aria-disabled", "true");
    return node;
  }

  private activateRow(row: HTMLElement): void {
    const path = row.dataset.path;
    if (!path) return;
    if (row.dataset.name === ".." && !this.searching) return this.goUp();
    if (row.dataset.kind === "dir") {
      // 搜到文件夹点进去：就是要去那里，搜索词清掉，显示那个文件夹的内容
      if (this.searching) this.clearSearch();
      return this.navigate(path);
    }
    if (row.dataset.kind === "shader") this.host.openFile(path);
  }

  /** 当前标签的文件在列表里时高亮它（文件夹列表和搜索结果都是） */
  private markActive(): void {
    const active = this.host.activePath();
    for (const row of this.list.querySelectorAll<HTMLElement>(".explorer-row")) {
      const on = !!active && row.dataset.kind === "shader" && samePath(row.dataset.path!, active);
      row.classList.toggle("active", on);
      if (on) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
  }

  /** 上下键在能点的行之间移动（最上面再往上回到搜索框），Backspace / Alt+↑ 回上一级 */
  private onListKey(event: KeyboardEvent): void {
    if (event.key === "Backspace" || (event.altKey && event.key === "ArrowUp")) {
      event.preventDefault();
      this.goUp();
      return;
    }
    if (event.key === "Escape" && this.searching) {
      event.preventDefault();
      this.clearSearch();
      this.searchInput.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const rows = [...this.list.querySelectorAll<HTMLElement>("button.explorer-row")];
    if (rows.length === 0) return;
    event.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowUp" && at <= 0) {
      this.searchInput.focus();
      return;
    }
    const next =
      event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.min(Math.max(at + (event.key === "ArrowDown" ? 1 : -1), 0), rows.length - 1);
    rows[next].focus();
  }
}

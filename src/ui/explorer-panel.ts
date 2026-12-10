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
  moveError,
  parentDir,
  remapPath,
  searchIndex,
  toItems,
  uniqueName,
  walkDir,
  type DirEntry,
  type ExplorerItem,
  type IndexEntry,
  type NameMatch,
} from "../explorer";
import { fileNameError, renamedPath, samePath, stemSelection } from "../tabs";
import { REVEAL_LABEL, copyPath, showContextMenu, type MenuEntry } from "./context-menu";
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
  /**
   * 改名或移动文件、文件夹（from、to 都是完整路径）；打开着的标签路径跟着改。
   * 目标已经在了等原因失败时抛出给用户看的原因。
   */
  movePath(from: string, to: string, overwrite?: boolean): Promise<void>;
  /**
   * 拖进的文件夹里已经有同名的：问用户替换、保留两者还是取消。
   * canReplace 为 false（任一边是文件夹）时没有「替换」
   */
  askMoveConflict(name: string, dir: string, canReplace: boolean): Promise<"replace" | "keep" | "cancel">;
  /** 在资源管理器里显示并选中 */
  reveal(path: string): void;
  /**
   * 删除（移到回收站）：宿主先问用户，打开着的标签跟着处理。删了返回 true，用户取消返回 false；
   * 删不了时抛出原因。
   */
  deletePath(path: string, isDir: boolean): Promise<boolean>;
  /** 着色器文件的图标：它的缩略图（还没有图时是彩色方块 + 首字，见 ui/file-thumb.ts）。不给就用普通的文件图标 */
  thumb?(path: string, name: string): HTMLElement;
  /** 列表里现在显示着这些着色器文件：宿主去准备它们的缩略图 */
  showing?(paths: string[]): void;
  /** 文件和 Git HEAD 比的状态（文件名上色：改过的警告色、没跟踪的成功色）；没改动或不在仓库里是 null */
  gitStatus?(path: string): "modified" | "untracked" | null;
}

/** 按下后移动超过这么多像素才算开始拖，免得点一下手抖就成了拖动 */
const DRAG_THRESHOLD = 4;
/** 拖到列表上下边缘这么近时自动滚动 */
const DRAG_SCROLL_EDGE = 24;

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

  /** 拖完松手后浏览器还会补一个 click：吞掉它，不然落点那个文件夹会被点进去 */
  private suppressClick = false;
  /** 正在改名的那一行（换成了输入框）；收起时换回原来的行 */
  private renaming: { row: HTMLElement; edit: HTMLElement; input: HTMLInputElement; busy: boolean } | null = null;
  private statusTimer = 0;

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
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
      if (row && !row.classList.contains("renaming")) this.activateRow(row);
    });
    this.list.addEventListener("keydown", (event) => this.onListKey(event));
    this.list.addEventListener("contextmenu", (event) => this.onContextMenu(event));
    this.list.addEventListener("mousedown", (event) => this.onRowMouseDown(event));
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
    // 正在改名时不重列：列表一换输入框就没了
    if (this.visible && this.dir && !this.renaming) void this.load();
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
    this.reportShowing(rows);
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
    this.reportShowing(rows);
    const target = select ? rows.find((r) => r.dataset.name === select && r.dataset.name !== "..") : undefined;
    target?.scrollIntoView({ block: "nearest" });
    if (hadFocus && !this.list.contains(document.activeElement)) {
      (target ?? this.list.querySelector<HTMLElement>("button.explorer-row:not([data-name='..'])") ?? this.list.querySelector<HTMLElement>("button.explorer-row") ?? this.list).focus();
    }
  }

  /** 告诉宿主列表里现在有哪些着色器文件（准备缩略图用） */
  private reportShowing(rows: HTMLElement[]): void {
    this.host.showing?.(rows.filter((row) => row.dataset.kind === "shader").map((row) => row.dataset.path!));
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
    // 着色器文件的图标换成它自己的缩略图
    if (spec.kind === "shader" && this.host.thumb) node.querySelector(".explorer-icon")!.replaceChildren(this.host.thumb(spec.path, spec.name));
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
    this.paintGitRow(node);
    return node;
  }

  /** 文件名按 Git 状态上色（文件夹和「..」不上色） */
  private paintGitRow(row: HTMLElement): void {
    const kind = row.dataset.kind;
    const status = kind === "dir" || !row.dataset.path ? null : (this.host.gitStatus?.(row.dataset.path) ?? null);
    row.classList.toggle("git-modified", status === "modified");
    row.classList.toggle("git-untracked", status === "untracked");
  }

  /** Git 状态变了（保存了、从外面改了、提交了）：列表上现有的行重新上色，不重建列表 */
  repaintGit(): void {
    for (const row of this.list.querySelectorAll<HTMLElement>(".explorer-row")) this.paintGitRow(row);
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
    // 改名输入框里的键归输入框
    if ((event.target as HTMLElement).closest(".explorer-rename")) return;
    if (event.key === "F2") {
      const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
      if (row && this.canEdit(row)) {
        event.preventDefault();
        // 不让 main.ts 的 F2（重命名当前标签）也接到
        event.stopPropagation();
        this.startRename(row);
      }
      return;
    }
    if (event.key === "Delete" && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
      if (row && this.canEdit(row)) {
        event.preventDefault();
        event.stopPropagation();
        void this.deleteRow(row);
      }
      return;
    }
    if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && event.target instanceof HTMLElement) {
      const row = event.target.closest<HTMLElement>(".explorer-row");
      if (row) {
        event.preventDefault();
        const rect = row.getBoundingClientRect();
        this.openRowMenu(row, rect.left + 24, rect.bottom);
      }
      return;
    }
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

  // ------------------------------------------------------------ 右键菜单

  /** 能改名、能拖的行：「..」不行 */
  private canEdit(row: HTMLElement): boolean {
    return !!row.dataset.path && row.dataset.name !== "..";
  }

  private onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
    if (row?.classList.contains("renaming")) return;
    if (row && this.canEdit(row)) {
      this.openRowMenu(row, event.clientX, event.clientY);
      return;
    }
    // 空白处、「..」：对当前文件夹
    const dir = this.dir;
    if (!dir) return;
    showContextMenu(event.clientX, event.clientY, [
      { label: REVEAL_LABEL, run: () => this.host.reveal(dir) },
      { label: "复制文件夹路径", run: () => copyPath(dir) },
      "-",
      { label: "刷新", run: () => this.reload() },
    ]);
  }

  private openRowMenu(row: HTMLElement, x: number, y: number): void {
    const path = row.dataset.path!;
    const kind = row.dataset.kind;
    const entries: MenuEntry[] = [];
    if (kind === "shader") entries.push({ label: "打开", run: () => this.host.openFile(path) });
    else if (kind === "dir") entries.push({ label: "打开文件夹", run: () => this.activateRow(row) });
    entries.push(
      { label: "重命名…", keys: "F2", run: () => this.startRename(row) },
      "-",
      { label: REVEAL_LABEL, run: () => this.host.reveal(path) },
      { label: "复制路径", run: () => copyPath(path) },
      "-",
      { label: "删除", keys: "Delete", run: () => void this.deleteRow(row) },
    );
    showContextMenu(x, y, entries);
  }

  /** 删除（移到回收站），删完重列，焦点放在原来位置上的那一行 */
  private async deleteRow(row: HTMLElement): Promise<void> {
    const path = row.dataset.path!;
    const rows = [...this.list.querySelectorAll<HTMLElement>("button.explorer-row")];
    const at = rows.indexOf(row);
    const hadFocus = this.list.contains(document.activeElement);
    let deleted: boolean;
    try {
      deleted = await this.host.deletePath(path, row.dataset.kind === "dir");
    } catch (err) {
      this.flash(`没有删除：${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!deleted) {
      if (hadFocus) row.focus();
      return;
    }
    this.indexDir = null;
    await this.load();
    if (hadFocus) {
      const next = [...this.list.querySelectorAll<HTMLElement>("button.explorer-row")];
      (next[Math.min(at, next.length - 1)] ?? this.list).focus();
    }
  }

  /** 状态栏上临时显示一句（改名、移动失败的原因），几秒后换回原来的内容 */
  private flash(message: string): void {
    clearTimeout(this.statusTimer);
    this.status.textContent = message;
    this.status.hidden = false;
    this.status.classList.add("warn");
    this.statusTimer = window.setTimeout(() => {
      if (this.searching) this.renderResults();
      else this.status.hidden = true;
    }, 4000);
  }

  /**
   * 改名、移动，成功返回 null，失败返回原因。当前标签的「跟随」记录先换成新路径：
   * 宿主改完标签路径会叫 follow，不换的话侧边栏会被拽进当前文件新的文件夹
   */
  private async movePath(from: string, to: string, overwrite = false): Promise<string | null> {
    const followed = this.followed;
    if (followed) this.followed = remapPath(followed, from, to) ?? followed;
    try {
      await this.host.movePath(from, to, overwrite);
      return null;
    } catch (err) {
      this.followed = followed;
      // Rust 侧给的是字符串；前端自己抛的是 Error，去掉「Error: 」前缀
      return err instanceof Error ? err.message : String(err);
    }
  }

  // ------------------------------------------------------------ 改名

  /** 行里的名字换成输入框（文件默认选中扩展名前面那段）；回车确认，Esc 取消，点别处也算确认 */
  private startRename(row: HTMLElement): void {
    this.cancelRename();
    const path = row.dataset.path!;
    const name = row.dataset.name!;
    const isDir = row.dataset.kind === "dir";
    // 输入框不能放进 button 里（点、按空格会触发 button）：整行换成一个 div
    const edit = document.createElement("div");
    edit.className = `${row.className} renaming`;
    edit.setAttribute("role", "listitem");
    edit.dataset.path = path;
    edit.append(row.querySelector(".explorer-icon")!.cloneNode(true));
    const input = document.createElement("input");
    input.className = "explorer-rename";
    input.value = name;
    input.spellcheck = false;
    input.setAttribute("aria-label", "新名字");
    edit.append(input);
    row.replaceWith(edit);
    this.renaming = { row, edit, input, busy: false };
    input.focus();
    input.setSelectionRange(...(isDir ? ([0, name.length] as [number, number]) : stemSelection(name)));

    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        void this.commitRename(false);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.cancelRename(true);
      }
    });
    input.addEventListener("input", () => {
      input.classList.remove("invalid");
      input.title = "";
    });
    input.addEventListener("mousedown", (event) => event.stopPropagation());
    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("contextmenu", (event) => event.stopPropagation());
    input.addEventListener("blur", () => void this.commitRename(true));
  }

  /** 收起输入框，换回原来的行 */
  private cancelRename(focusRow = false): void {
    const current = this.renaming;
    if (!current) return;
    this.renaming = null;
    if (current.edit.isConnected) current.edit.replaceWith(current.row);
    if (focusRow) current.row.focus();
  }

  private async commitRename(fromBlur: boolean): Promise<void> {
    const current = this.renaming;
    if (!current || current.busy) return;
    const { row, input } = current;
    const from = row.dataset.path!;
    const newName = input.value;
    if (newName === row.dataset.name) return this.cancelRename(!fromBlur);

    const fail = (message: string) => {
      if (fromBlur) {
        this.cancelRename();
        this.flash(`没有重命名：${message}`);
      } else {
        input.classList.add("invalid");
        input.title = message;
        this.flash(message);
        input.focus();
      }
    };
    const invalid = fileNameError(newName);
    if (invalid) return fail(invalid);
    const parent = parentDir(from);
    if (!parent) return fail("不能重命名根目录");
    // 文件没写扩展名时沿用原来的（和标签改名一样）；文件夹照写的来
    const to = row.dataset.kind === "dir" ? joinPath(parent, newName) : renamedPath(from, newName);

    current.busy = true;
    const error = await this.movePath(from, to);
    if (error) {
      current.busy = false;
      if (this.renaming === current) fail(error);
      else this.flash(`没有重命名：${error}`);
      return;
    }
    if (this.renaming === current) this.renaming = null;
    // 新名字在列表里的位置可能变了：重列，滚到改好的那个
    this.indexDir = null;
    await this.load(to.slice(Math.max(to.lastIndexOf("\\"), to.lastIndexOf("/")) + 1));
    if (!fromBlur) this.list.querySelector<HTMLElement>(`button.explorer-row[data-path="${CSS.escape(to)}"]`)?.focus();
  }

  // ------------------------------------------------------------ 拖到文件夹里

  /** 把 from（名字 name）移进 dir。那里已经有同名的就问：替换、保留两者（改名成「name (2)」）还是取消 */
  private async dropInto(from: string, name: string, isDir: boolean, dir: string): Promise<void> {
    let entries: DirEntry[];
    try {
      entries = await this.host.listDir(dir);
    } catch (err) {
      this.flash(`没有移动：${String(err)}`);
      return;
    }
    let to = joinPath(dir, name);
    let overwrite = false;
    const clash = entries.find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (clash) {
      const choice = await this.host.askMoveConflict(name, dirLabel(dir), !isDir && !clash.dir);
      if (choice === "cancel") return;
      if (choice === "replace") overwrite = true;
      else to = joinPath(dir, uniqueName(name, entries.map((e) => e.name), isDir));
    }
    const error = await this.movePath(from, to, overwrite);
    if (error) this.flash(`没有移动：${error}`);
    else this.reload();
  }

  /**
   * 按住文件或文件夹拖到另一个文件夹（包括「..」）上松手：移进去。
   * 用鼠标事件自己做，不用 HTML5 拖放：Tauri 开着拖文件进窗口（dragDropEnabled）时，Windows 上页面里的 HTML5 拖放不触发。
   */
  private onRowMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const row = (event.target as HTMLElement).closest<HTMLElement>(".explorer-row");
    if (!row || !this.canEdit(row) || row.classList.contains("renaming")) return;
    const from = row.dataset.path!;
    const startX = event.clientX;
    const startY = event.clientY;
    let ghost: HTMLElement | null = null;
    let target: HTMLElement | null = null;

    const setTarget = (next: HTMLElement | null) => {
      if (next === target) return;
      target?.classList.remove("drop-target");
      target = next;
      target?.classList.add("drop-target");
    };
    const onMove = (e: MouseEvent) => {
      if (!ghost) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
        ghost = document.createElement("div");
        ghost.className = "explorer-drag-ghost";
        ghost.textContent = row.dataset.name!;
        document.body.append(ghost);
        this.list.classList.add("dragging-file");
      }
      ghost.style.left = `${e.clientX + 12}px`;
      ghost.style.top = `${e.clientY + 8}px`;
      const rect = this.list.getBoundingClientRect();
      if (e.clientY < rect.top + DRAG_SCROLL_EDGE) this.list.scrollTop -= 8;
      else if (e.clientY > rect.bottom - DRAG_SCROLL_EDGE) this.list.scrollTop += 8;
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("button.explorer-row");
      const ok = over && this.list.contains(over) && over !== row && over.dataset.kind === "dir" && !moveError(from, over.dataset.path!);
      setTarget(ok ? over : null);
    };
    const finish = (drop: boolean) => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      const dest = drop ? target?.dataset.path : undefined;
      setTarget(null);
      this.list.classList.remove("dragging-file");
      if (ghost) {
        ghost.remove();
        // 松手处的 click 不算点击
        this.suppressClick = true;
        setTimeout(() => (this.suppressClick = false), 0);
      }
      if (dest) void this.dropInto(from, row.dataset.name!, row.dataset.kind === "dir", dest);
    };
    const onUp = () => finish(true);
    const onBlur = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !ghost) return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("mouseup", onUp, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
  }
}

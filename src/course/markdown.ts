/**
 * lesson.md 的写法：只认下面这几样，其余都当普通文字（全部转义，不放行 HTML）。写法也记在 docs/course-plan.md 里。
 *
 * - 标题：`#`、`##`、`###`
 * - 段落：连续的几行是一段，空行分段
 * - 列表：`- ` 开头是无序列表，`1. ` 开头是有序列表
 * - 引用：`> ` 开头，显示成提示框
 * - 行内：`**加粗**`、`` `代码` ``、`$公式$`（KaTeX）
 * - 独占几行的公式：`$$` 单独一行开始、单独一行结束
 * - 代码块：```glsl … ```
 * - 示意图：```figure 宽x高 t=秒 … ```，里面是一段完整的 mainImage，程序在离屏画布上画成静态图片；
 *   尺寸默认 320x180，时间默认 0
 */

export interface LessonFigure {
  /** 第几张，从 0 起；html 里的占位是 data-figure="index" */
  index: number;
  source: string;
  width: number;
  height: number;
  time: number;
}

export interface RenderedLesson {
  html: string;
  figures: LessonFigure[];
  /** 示意图那一行写得不对的地方（照样用默认值画），校验脚本报出来 */
  problems: string[];
}

/** 公式怎么排：课页传 KaTeX 进来，测试里可以随便给一个 */
export type MathRenderer = (tex: string, display: boolean) => string;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

const NUM = String.raw`\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*`;
const COLOR_LITERAL = new RegExp(String.raw`^(vec[34])\(${NUM}(?:,${NUM},${NUM}(?:,${NUM})?)?\)$`);

/**
 * 行内代码是不是一个颜色：vec3(r, g, b)、vec3(灰度) 或 vec4(r, g, b, a)，分量都在 0～1 之间。
 * 是的话返回 0～1 的 RGBA，不是返回 null。
 */
export function colorOf(code: string): [number, number, number, number] | null {
  const m = COLOR_LITERAL.exec(code.trim());
  if (!m) return null;
  const nums = m.slice(2).filter((v) => v !== undefined).map(Number);
  const type = m[1];
  if (type === "vec3" && nums.length !== 1 && nums.length !== 3) return null;
  if (type === "vec4" && nums.length !== 4) return null;
  if (nums.some((v) => v < 0 || v > 1)) return null;
  const [r, g = r, b = r, a = 1] = nums;
  return [r, g, b, a];
}

/** 行内代码：颜色前面带一个色块，点一下把代码复制走（课页上用事件委托处理，见 course/view.ts） */
function inlineCode(code: string): string {
  const color = colorOf(code);
  if (!color) return `<code>${escapeHtml(code)}</code>`;
  const [r, g, b, a] = color.map((v, i) => (i < 3 ? Math.round(v * 255) : v));
  return (
    `<code class="lesson-color" role="button" tabindex="0" title="点击复制" data-copy="${escapeHtml(code)}">` +
    `<span class="lesson-swatch" style="background: rgba(${r}, ${g}, ${b}, ${a})"></span>${escapeHtml(code)}</code>`
  );
}

/** 行内：代码和公式先拿出来，其余转义后再处理加粗 */
function inline(text: string, math: MathRenderer): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(/`([^`]+)`|\$([^$\n]+)\$/g)) {
    out += plain(text.slice(last, m.index));
    out += m[1] !== undefined ? inlineCode(m[1]) : math(m[2], false);
    last = m.index + m[0].length;
  }
  return out + plain(text.slice(last));
}

const plain = (text: string) => escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

const CJK = /[　-〿㐀-鿿＀-￯]/;

/** 段落里的几行接起来：两边都是中文时直接接上，不然加一个空格 */
function joinLines(lines: string[]): string {
  return lines.reduce((acc, line) => {
    if (!acc) return line;
    return CJK.test(acc.at(-1)!) && CJK.test(line[0]) ? acc + line : `${acc} ${line}`;
  }, "");
}

const FIGURE_MIN = 16;
const FIGURE_MAX = 1024;

/** figure 后面写的尺寸和时间，比如 `320x180 t=1.5`；都可以不写。认不出的地方记成问题，照样用默认值 */
function parseFigureInfo(info: string): { width: number; height: number; time: number; problems: string[] } {
  const out = { width: 320, height: 180, time: 0, problems: [] as string[] };
  for (const token of info.trim().split(/\s+/).filter(Boolean)) {
    const size = /^(\d+)x(\d+)$/.exec(token);
    const time = /^t=(\d+(?:\.\d+)?)$/.exec(token);
    if (size) {
      const [width, height] = [Number(size[1]), Number(size[2])];
      if ([width, height].some((n) => n < FIGURE_MIN || n > FIGURE_MAX)) out.problems.push(`尺寸 ${token} 的宽和高要在 ${FIGURE_MIN} 到 ${FIGURE_MAX} 之间`);
      out.width = Math.min(Math.max(width, FIGURE_MIN), FIGURE_MAX);
      out.height = Math.min(Math.max(height, FIGURE_MIN), FIGURE_MAX);
    } else if (time) {
      out.time = Number(time[1]);
    } else {
      out.problems.push(`认不出「${token}」：尺寸写成 320x180，时间写成 t=1.5`);
    }
  }
  return out;
}

export function renderLessonMarkdown(md: string, math: MathRenderer): RenderedLesson {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  const figures: LessonFigure[] = [];
  const problems: string[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[][] } | null = null;
  let quote: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length) html.push(`<p>${inline(joinLines(paragraph), math)}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list) {
      const tag = list.ordered ? "ol" : "ul";
      html.push(`<${tag}>${list.items.map((item) => `<li>${inline(joinLines(item), math)}</li>`).join("")}</${tag}>`);
    }
    list = null;
  };
  const flushQuote = () => {
    if (quote) html.push(`<blockquote>${inline(joinLines(quote), math)}</blockquote>`);
    quote = null;
  };
  const flush = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const fence = /^```\s*(\w*)\s*(.*)$/.exec(trimmed);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && lines[i].trim() !== "```"; i++) body.push(lines[i]);
      if (fence[1] === "figure") {
        const { problems: infoProblems, ...info } = parseFigureInfo(fence[2]);
        const figure = { index: figures.length, source: body.join("\n"), ...info };
        for (const p of infoProblems) problems.push(`示意图 ${figure.index + 1}：${p}`);
        figures.push(figure);
        html.push(
          `<figure class="lesson-figure" data-figure="${figure.index}"><img alt="示意图 ${figure.index + 1}" width="${figure.width}" height="${figure.height}"></figure>`,
        );
      } else {
        html.push(`<pre class="lesson-code"><code>${escapeHtml(body.join("\n"))}</code></pre>`);
      }
      continue;
    }

    if (trimmed === "$$") {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && lines[i].trim() !== "$$"; i++) body.push(lines[i]);
      html.push(`<div class="lesson-math">${math(body.join("\n"), true)}</div>`);
      continue;
    }

    if (!trimmed) {
      flush();
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flush();
      const level = heading[1].length + 1;
      html.push(`<h${level}>${inline(heading[2], math)}</h${level}>`);
      continue;
    }

    const item = /^(?:([-*])|(\d+)\.)\s+(.*)$/.exec(trimmed);
    if (item) {
      flushParagraph();
      flushQuote();
      const ordered = item[2] !== undefined;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push([item[3]]);
      continue;
    }

    if (trimmed.startsWith(">")) {
      flushParagraph();
      flushList();
      (quote ??= []).push(trimmed.replace(/^>\s?/, ""));
      continue;
    }

    // 列表项的续行：缩进的行接在上一项后面
    if (list && /^\s+/.test(line)) {
      list.items.at(-1)!.push(trimmed);
      continue;
    }
    flushList();
    flushQuote();
    paragraph.push(trimmed);
  }
  flush();
  return { html: html.join("\n"), figures, problems };
}

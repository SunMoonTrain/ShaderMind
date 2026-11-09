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
}

/** 公式怎么排：课页传 KaTeX 进来，测试里可以随便给一个 */
export type MathRenderer = (tex: string, display: boolean) => string;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

/** 行内：代码和公式先拿出来，其余转义后再处理加粗 */
function inline(text: string, math: MathRenderer): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(/`([^`]+)`|\$([^$\n]+)\$/g)) {
    out += plain(text.slice(last, m.index));
    out += m[1] !== undefined ? `<code>${escapeHtml(m[1])}</code>` : math(m[2], false);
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

function parseFigureInfo(info: string): { width: number; height: number; time: number } {
  const size = /(\d+)\s*x\s*(\d+)/.exec(info);
  const time = /\bt\s*=\s*([\d.]+)/.exec(info);
  return {
    width: size ? Math.min(Math.max(Number(size[1]), 16), 1024) : 320,
    height: size ? Math.min(Math.max(Number(size[2]), 16), 1024) : 180,
    time: time ? Number(time[1]) : 0,
  };
}

export function renderLessonMarkdown(md: string, math: MathRenderer): RenderedLesson {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  const figures: LessonFigure[] = [];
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
        const figure = { index: figures.length, source: body.join("\n"), ...parseFigureInfo(fence[2]) };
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
  return { html: html.join("\n"), figures };
}

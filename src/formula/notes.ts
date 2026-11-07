/**
 * 源码里的注释：不调 AI 就能拿到的「这一段在做什么」。
 * 行尾的注释说的是这一条语句；整行的注释说的是它下面这一段，到空行或花括号为止。
 */

interface SourceLine {
  /** 去掉注释之后的代码 */
  code: string;
  comment: string;
  hasComment: boolean;
}

function scanLines(text: string): { lines: SourceLine[]; starts: number[] } {
  const newLine = (): SourceLine => ({ code: "", comment: "", hasComment: false });
  const lines = [newLine()];
  const starts = [0];
  let mode: "code" | "line" | "block" = "code";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const line = lines[lines.length - 1];
    if (c === "\n") {
      if (mode === "line") mode = "code";
      lines.push({ ...newLine(), hasComment: mode === "block" });
      starts.push(i + 1);
    } else if (mode === "code") {
      if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
        mode = text[i + 1] === "/" ? "line" : "block";
        line.hasComment = true;
        // 同一行两段注释之间分开
        line.comment += " // ";
        i++;
      } else line.code += c;
    } else if (mode === "block" && c === "*" && text[i + 1] === "/") {
      mode = "code";
      i++;
    } else line.comment += c;
  }
  return { lines, starts };
}

/** 被注释掉的代码：col += x;、col = x */
const looksLikeCode = (text: string) => /[;{}]$/.test(text) || /^[\x20-\x7e]*$/.test(text) && /^\w[\w.[\]]*\s*[-+*/]?=[^=]/.test(text);

/** 一行注释里真正的说明，没有时返回 null。// a; // 说明 这种连着写的要拆开看，网址里的 // 不算 */
function cleanComment(comment: string): string | null {
  const parts = comment
    .split(/(?<!:)\/\//)
    .map((part) => part.replace(/^[\s*\-=#~/]+|[\s*\-=#~/]+$/g, ""))
    .filter((part) => /[\p{L}\p{N}]/u.test(part) && !looksLikeCode(part));
  return parts.length ? parts.join(" ") : null;
}

const CJK = /[　-鿿＀-￯]/u;

/** 一段注释折成几行写的，接回一句：中文之间不加空格 */
function joinLines(parts: string[]): string {
  return parts.reduce((text, part) => (CJK.test(text.slice(-1)) || CJK.test(part[0]) ? `${text}${part}` : `${text} ${part}`));
}

export class SourceNotes {
  private readonly lines: SourceLine[];
  private readonly starts: number[];

  constructor(text: string) {
    ({ lines: this.lines, starts: this.starts } = scanLines(text));
  }

  private lineOf(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /**
   * from、to 这段代码的说明：先是这一段的（往上找最近的整行注释），再是它自己的（行尾）。
   * 两个都要：col = mix(col, fog, t); // 也可以用别的雾，行尾说的是细节，「混入一点雾」在上面。
   */
  at(from: number, to: number): string[] {
    const above = this.groupAbove(this.lineOf(from));
    const trailing = cleanComment(this.lines[this.lineOf(Math.max(from, to - 1))].comment);
    return [...(above ? [above] : []), ...(trailing ? [trailing] : [])];
  }

  /** 这一段里，第 line 行上面最近的一组整行注释。空行和花括号是段的边界 */
  private groupAbove(line: number): string | null {
    for (let i = line - 1; i >= 0; i--) {
      const { code, hasComment } = this.lines[i];
      const trimmed = code.trim();
      if (/[{}]/.test(trimmed) || (!trimmed && !hasComment)) return null;
      if (!trimmed) return this.groupEndingAt(i);
    }
    return null;
  }

  /** 第 end 行往上连着的整行注释 */
  private groupEndingAt(end: number): string | null {
    const parts: string[] = [];
    for (let i = end; i >= 0 && !this.lines[i].code.trim() && this.lines[i].hasComment; i--) {
      const part = cleanComment(this.lines[i].comment);
      if (part) parts.unshift(part);
    }
    return parts.length ? joinLines(parts) : null;
  }
}

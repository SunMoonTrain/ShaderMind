import { describe, expect, it } from "vitest";
import { renderLessonMarkdown } from "./markdown";

const math = (tex: string, display: boolean) => `[${display ? "D" : "I"}:${tex}]`;

describe("lesson.md 的写法", () => {
  it("标题、段落、加粗、行内代码和公式；中文的折行直接接上", () => {
    const { html } = renderLessonMarkdown("# uv 与渐变\n\n每个像素**只问**一件事：\n我在哪。用 `uv` 表示，$uv = x$。", math);
    expect(html).toBe("<h2>uv 与渐变</h2>\n<p>每个像素<strong>只问</strong>一件事：我在哪。用 <code>uv</code> 表示，[I:uv = x]。</p>");
  });

  it("HTML 一律转义，不放行", () => {
    const { html } = renderLessonMarkdown("a <b> & <script>x</script>", math);
    expect(html).toBe("<p>a &lt;b&gt; &amp; &lt;script&gt;x&lt;/script&gt;</p>");
  });

  it("列表、引用、独占几行的公式、代码块", () => {
    const { html } = renderLessonMarkdown("- 一\n- 二\n\n1. 甲\n2. 乙\n\n> 提示\n\n$$\nS(t) = t^2\n$$\n\n```glsl\nvec2 uv = a < b;\n```", math);
    expect(html).toContain("<ul><li>一</li><li>二</li></ul>");
    expect(html).toContain("<ol><li>甲</li><li>乙</li></ol>");
    expect(html).toContain("<blockquote>提示</blockquote>");
    expect(html).toContain('<div class="lesson-math">[D:S(t) = t^2]</div>');
    expect(html).toContain('<pre class="lesson-code"><code>vec2 uv = a &lt; b;</code></pre>');
  });

  it("示意图：尺寸和时间写在 figure 后面，默认 320x180、t = 0", () => {
    const { html, figures } = renderLessonMarkdown("```figure 256x128 t=1.5\nvoid mainImage(out vec4 c, in vec2 p) {}\n```\n\n```figure\nx\n```", math);
    expect(figures).toEqual([
      { index: 0, source: "void mainImage(out vec4 c, in vec2 p) {}", width: 256, height: 128, time: 1.5 },
      { index: 1, source: "x", width: 320, height: 180, time: 0 },
    ]);
    expect(html).toContain('data-figure="0"');
    expect(html).toContain('data-figure="1"');
  });

  it("示意图那一行写错了照样画（尺寸夹到范围里、认不出的不管），问题记下来", () => {
    const { figures, problems } = renderLessonMarkdown("```figure 2000x100 t=1.5 big\nx\n```", math);
    expect(figures[0]).toMatchObject({ width: 1024, height: 100, time: 1.5 });
    expect(problems).toEqual(["示意图 1：尺寸 2000x100 的宽和高要在 16 到 1024 之间", "示意图 1：认不出「big」：尺寸写成 320x180，时间写成 t=1.5"]);
    expect(renderLessonMarkdown("```figure 256x128 t=1.5\nx\n```", math).problems).toEqual([]);
  });
});

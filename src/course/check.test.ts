import { describe, expect, it } from "vitest";
import { checkCourse, topLevelFunctions, type CourseFiles } from "./check";

const LIB = `// 公共函数库
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}
`;

const SD = LIB.split("\n").slice(1, 4).join("\n");

const fillTemplate = (todo: string) => `${SD}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = (2.0 * fragCoord - iResolution.xy) / iResolution.y;
    // TODO 开始
${todo}
    // TODO 结束
    fragColor = vec4(vec3(v), 1.0);
}
`;

/** 一套能通过校验的最小课程，测试里在它上面改出各种问题 */
function course(): CourseFiles {
  const folder = "L1-01-circle";
  return {
    "course.json": JSON.stringify({ levels: [{ title: "坐标与颜色", lessons: ["circle", "second"] }] }),
    "common.glsl": LIB,
    [`${folder}/meta.json`]: JSON.stringify({ id: "circle", title: "圆", summary: "离圆心多远。", prerequisites: [] }),
    [`${folder}/lesson.md`]: "# 圆",
    [`${folder}/example.glsl`]: `${SD}\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = vec4(1.0); }`,
    [`${folder}/fill-1.glsl`]: fillTemplate("    float v = 0.5;"),
    [`${folder}/fill-1.answer.glsl`]: fillTemplate("    float v = step(sdCircle(p, 0.5), 0.0);"),
    [`${folder}/fill-2.glsl`]: fillTemplate("    float v = 0.5;"),
    [`${folder}/fill-2.answer.glsl`]: fillTemplate("    float v = smoothstep(0.01, -0.01, sdCircle(p, 0.5));"),
    [`${folder}/challenge.start.glsl`]: `${SD}\n\n// TODO 开始\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {\n}\n// TODO 结束\n`,
    [`${folder}/challenge.glsl`]: `${SD}\n\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {\n    fragColor = vec4(1.0);\n}\n`,
    [`${folder}/challenge.md`]: "画一个圆",
    "L1-02-second/meta.json": JSON.stringify({ id: "second", title: "第二节", summary: "……", prerequisites: ["circle"] }),
    "L1-02-second/lesson.md": "# 第二节",
    "L1-02-second/example.glsl": "void mainImage(out vec4 fragColor, in vec2 fragCoord) {}",
    "L1-02-second/fill-1.glsl": "// TODO 开始\nx\n// TODO 结束",
    "L1-02-second/fill-1.answer.glsl": "// TODO 开始\ny\n// TODO 结束",
    "L1-02-second/fill-2.glsl": "// TODO 开始\nx\n// TODO 结束",
    "L1-02-second/fill-2.answer.glsl": "// TODO 开始\nz\n// TODO 结束",
    "L1-02-second/challenge.start.glsl": "// TODO 开始\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {}\n// TODO 结束",
    "L1-02-second/challenge.glsl": "void mainImage(out vec4 fragColor, in vec2 fragCoord) {}",
    "L1-02-second/challenge.md": "……",
  };
}

const problemsAfter = (change: (files: CourseFiles) => void) => {
  const files = course();
  change(files);
  return checkCourse(files).join("\n");
};

describe("课程内容的校验", () => {
  it("一套正确的课程没有问题", () => {
    expect(checkCourse(course())).toEqual([]);
  });

  it("顶层函数：从返回类型到结尾的花括号，注释、结构体、全局变量不算", () => {
    const fns = topLevelFunctions(`// float fake(float x) { }\nstruct S { float a; };\nconst vec3 C = vec3(1.0);\nhighp float f(float x) { if (x > 0.0) { return x; } return 0.0; }\nvoid mainImage(out vec4 c, in vec2 p) {}`);
    expect(fns.map((f) => f.name)).toEqual(["f", "mainImage"]);
    expect(fns[0].text).toBe("highp float f(float x) { if (x > 0.0) { return x; } return 0.0; }");
  });

  it("库函数抄得和正本不一样、或者抄进了 TODO 区，都报出来", () => {
    expect(problemsAfter((f) => (f["L1-01-circle/example.glsl"] = f["L1-01-circle/example.glsl"].replace("- r", "-r")))).toMatch(/example\.glsl 的 sdCircle 和 common\.glsl 里的不一样/);
    expect(
      problemsAfter((f) => {
        f["L1-02-second/challenge.start.glsl"] = `// TODO 开始\n${SD}\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {}\n// TODO 结束`;
      }),
    ).toMatch(/sdCircle 在 TODO 区里/);
  });

  it("答案和题目在 TODO 区外不一样、TODO 区个数不一样，都报出来", () => {
    expect(problemsAfter((f) => (f["L1-01-circle/fill-1.answer.glsl"] = f["L1-01-circle/fill-1.answer.glsl"].replace("1.0);", "0.5);")))).toMatch(/TODO 区以外不一样/);
    expect(problemsAfter((f) => (f["L1-02-second/fill-1.answer.glsl"] = "// TODO 开始\ny\n// TODO 结束\n// TODO 开始\ny\n// TODO 结束"))).toMatch(/有 2 个 TODO 区/);
  });

  it("挑战骨架：TODO 区只能有一个，库函数要和参考答案用的是同一组", () => {
    expect(problemsAfter((f) => (f["L1-01-circle/challenge.start.glsl"] = "// TODO 开始\nvoid mainImage(out vec4 fragColor, in vec2 fragCoord) {}\n// TODO 结束"))).toMatch(/不是同一组/);
    expect(problemsAfter((f) => (f["L1-02-second/challenge.start.glsl"] = "void mainImage(out vec4 fragColor, in vec2 fragCoord) {}"))).toMatch(/正好有一个 TODO 区/);
  });

  it("纹理：写了的图要在 assets/ 里，assets/ 里不能有没写的、太大的图，用到的槽都要写", () => {
    const withTexture = (files: CourseFiles) => {
      const meta = JSON.parse(files["L1-01-circle/meta.json"]);
      meta.textures = { iChannel0: { file: "bricks.jpg", wrap: "repeat", filter: "linear", source: "Poly Haven（CC0）" } };
      files["L1-01-circle/meta.json"] = JSON.stringify(meta);
      files["L1-01-circle/example.glsl"] = files["L1-01-circle/example.glsl"].replace("vec4(1.0)", "texture(iChannel0, fragCoord / iResolution.xy)");
    };
    const ok = course();
    withTexture(ok);
    expect(checkCourse(ok, { "L1-01-circle/assets/bricks.jpg": 120 * 1024 })).toEqual([]);

    const missing = course();
    withTexture(missing);
    expect(checkCourse(missing).join("\n")).toMatch(/textures 写了 bricks\.jpg，但 assets\/ 里没有这张图/);

    const extra = checkCourse(ok, { "L1-01-circle/assets/bricks.jpg": 700 * 1024, "L1-01-circle/assets/old.png": 10 }).join("\n");
    expect(extra).toMatch(/bricks\.jpg 有 700 KB，每张图不超过 600 KB/);
    expect(extra).toMatch(/old\.png 没有写进 meta\.json 的 textures/);

    const undeclared = problemsAfter((f) => {
      f["L1-01-circle/fill-1.answer.glsl"] = f["L1-01-circle/fill-1.answer.glsl"].replace("vec3(v)", "texture(iChannel1, p).rgb * v");
      f["L1-01-circle/fill-1.glsl"] = f["L1-01-circle/fill-1.glsl"].replace("vec3(v)", "texture(iChannel1, p).rgb * v");
      f["L1-01-circle/lesson.md"] = "# 圆\n\n```figure\n// iChannel3 在注释里不算\nvoid mainImage(out vec4 c, in vec2 p) { c = texture(iChannel2, p); }\n```\n";
    });
    expect(undeclared).toMatch(/fill-1\.glsl 用了 iChannel1，但 meta\.json 的 textures 里没写这个槽/);
    expect(undeclared).toMatch(/lesson\.md 的示意图 1 用了 iChannel2/);
    expect(undeclared).not.toMatch(/iChannel3/);
  });

  it("结构：文件夹名和 course.json 对不上、前置节排在后面、缺文件、填空不成对", () => {
    expect(
      problemsAfter((f) => {
        for (const key of Object.keys(f).filter((k) => k.startsWith("L1-02-second/"))) {
          f[key.replace("L1-02-second", "L1-05-second")] = f[key];
          delete f[key];
        }
      }),
    ).toMatch(/文件夹名应该是 L1-02-second/);
    expect(problemsAfter((f) => (f["course.json"] = JSON.stringify({ levels: [{ title: "x", lessons: ["second", "circle"] }] })))).toMatch(/前置节 circle 要排在这一节前面/);
    expect(problemsAfter((f) => delete f["L1-01-circle/challenge.md"])).toMatch(/没有 challenge\.md/);
    expect(problemsAfter((f) => delete f["L1-01-circle/fill-2.answer.glsl"])).toMatch(/有 fill-2\.glsl 但没有 fill-2\.answer\.glsl/);
    expect(problemsAfter((f) => (f["L9-01-lost/meta.json"] = JSON.stringify({ id: "lost", title: "x", summary: "y" })))).toMatch(/L9-01-lost\/ 不在 course\.json 里/);
  });

  it("第 7、8 级要写 tags；role 要配 target，用精灵的要写 alpha，全屏的不写 alpha；前六级不写 tags 和 role", () => {
    const fish = { file: "fish.png", wrap: "clamp", filter: "linear", source: "s" };
    /** 把第二节挪到第 7 级（或者留在第 1 级），改它的 meta.json，带上那张图再校验 */
    const run = (level: 1 | 7, change: (meta: Record<string, unknown>) => void) => {
      const files = course();
      const folder = level === 7 ? "L7-01-second" : "L1-02-second";
      if (level === 7) {
        const empty = [2, 3, 4, 5, 6].map((n) => ({ title: `${n}`, lessons: [] }));
        files["course.json"] = JSON.stringify({ levels: [{ title: "1", lessons: ["circle"] }, ...empty, { title: "7", lessons: ["second"] }] });
        for (const key of Object.keys(files).filter((k) => k.startsWith("L1-02-second/"))) {
          files[key.replace("L1-02-second", folder)] = files[key];
          delete files[key];
        }
      }
      const meta = JSON.parse(files[`${folder}/meta.json`]);
      change(meta);
      files[`${folder}/meta.json`] = JSON.stringify(meta);
      return checkCourse(files, { [`${folder}/assets/fish.png`]: 1000 }).join("\n");
    };
    const sprite = (m: Record<string, unknown>) => (m.textures = { iChannel0: { ...fish, role: "sprite" } });
    expect(run(7, (m) => (sprite(m), (m.tags = { target: "object", use: ["game"] }), (m.alpha = true)))).toBe("");
    expect(run(7, (m) => sprite(m))).toMatch(/第 7 级起的节要写 tags/);
    expect(run(7, (m) => (sprite(m), (m.tags = { target: "fullscreen", use: ["game"] }), (m.alpha = true)))).toMatch(/role "sprite" 要配 target "object"/);
    expect(run(7, (m) => (sprite(m), (m.tags = { target: "object", use: ["game"] })))).toMatch(/用了精灵（role "sprite"）的节要写 "alpha": true/);
    expect(run(7, (m) => ((m.tags = { target: "fullscreen", use: ["ui"] }), (m.alpha = true)))).toMatch(/全屏的节不写 alpha/);
    expect(run(1, (m) => (m.tags = { target: "object", use: ["game"] }))).toMatch(/第 1 到 6 级不写 tags/);
    expect(run(1, (m) => (m.textures = { iChannel0: { ...fish, role: "screen" } }))).toMatch(/role 只用在第 7 级起/);
  });

  it("写了 model 的节入口用 mainSurface，没写的用 mainImage；写了 model 就不写 alpha", () => {
    const meta = (extra: object) => JSON.stringify({ id: "second", title: "第二节", summary: "……", prerequisites: ["circle"], ...extra });
    const surface = "void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv) {}";
    expect(problemsAfter((f) => (f["L1-02-second/example.glsl"] = surface))).toMatch(/入口是 mainSurface，这一节没写 model，要用 mainImage/);
    const model = problemsAfter((f) => (f["L1-02-second/meta.json"] = meta({ model: "cube", alpha: true })));
    expect(model).toMatch(/example\.glsl 的入口是 mainImage，这一节写了 model，要用 mainSurface/);
    expect(model).toMatch(/fill-1\.glsl 里没有 mainSurface/);
    expect(model).toMatch(/写了 model 的节不写 alpha/);
  });

  it("填空要连着编号；#define 里用的 iChannel 也算；示意图那一行写错要报", () => {
    const skipped = problemsAfter((f) => {
      for (const name of ["fill-2.glsl", "fill-2.answer.glsl"]) {
        f[`L1-01-circle/${name.replace("2", "3")}`] = f[`L1-01-circle/${name}`];
        delete f[`L1-01-circle/${name}`];
      }
    });
    expect(skipped).toMatch(/填空要从 fill-1 起连着编号/);
    const defined = problemsAfter((f) => (f["L1-01-circle/example.glsl"] = `#define TEX iChannel1\n${f["L1-01-circle/example.glsl"]}`));
    expect(defined).toMatch(/example\.glsl 用了 iChannel1/);
    const figure = problemsAfter((f) => (f["L1-01-circle/lesson.md"] = "# 圆\n\n```figure 320×180 t=-1\nx\n```\n"));
    expect(figure).toMatch(/lesson\.md 的示意图 1：认不出「320×180」/);
    expect(figure).toMatch(/认不出「t=-1」/);
  });
});

import { describe, expect, it } from "vitest";
import { HASH_LICENSE, courseTranslation, exportedCode, hashNotice, joinPath, libraryHeader, safeName, uniqueName } from "./export";
import type { LessonEntry } from "./loader";
import type { LessonMeta, LessonTexture } from "./model";

const thirdParty = Object.values(import.meta.glob("/course/THIRD-PARTY.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0];

const texture = (channel: number, extra: Partial<LessonTexture> = {}): LessonTexture => ({
  channel,
  file: channel === 0 ? "fish.png" : "noise.png",
  wrap: "clamp",
  filter: "linear",
  source: "s",
  role: null,
  data: false,
  ...extra,
});

function entry(meta: Partial<LessonMeta> = {}): LessonEntry {
  return {
    id: "sprite-dissolve",
    folder: "L7-03-sprite-dissolve",
    level: 7,
    index: 3,
    meta: { id: "sprite-dissolve", title: "精灵溶解", prerequisites: [], summary: "", tags: null, textures: [], alpha: false, model: null, exercises: {}, ...meta },
  };
}

const TEMPLATE = `// 公共函数库里的哈希（出处和许可见 course/THIRD-PARTY.md）：锁定不能改，下面直接调用
float hash12(vec2 p) {
    return fract(p.x);
}

// TODO 开始
// 从零挑战：题面在上面。写好了点「检查」
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    fragColor = vec4(0.0);
}
// TODO 结束`;

describe("safeName：课名当文件名用", () => {
  it("Windows 不允许的字符换成 _，结尾的点和空格去掉，空的时候给个名字", () => {
    expect(safeName("精灵溶解")).toBe("精灵溶解");
    expect(safeName('a\\b/c:d*e?f"g<h>i|j')).toBe("a_b_c_d_e_f_g_h_i_j");
    expect(safeName("step 与 smoothstep")).toBe("step 与 smoothstep");
    expect(safeName(" 名字. ")).toBe("名字");
    expect(safeName("a\tb")).toBe("a_b");
    expect(safeName("  ")).toBe("shader");
  });
});

describe("exportedCode：去掉写给课页的东西", () => {
  it("去掉 TODO 标记行和骨架里整行的注释，学员自己写的注释留着，开头结尾不剩空行", () => {
    const student = TEMPLATE.replace(
      "    fragColor = vec4(0.0);",
      "    // 我的注释：先算噪声\n    float n = hash12(fragCoord); // 行尾的注释\n    fragColor = vec4(n);",
    );
    expect(exportedCode(student, TEMPLATE)).toBe(`float hash12(vec2 p) {
    return fract(p.x);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 我的注释：先算噪声
    float n = hash12(fragCoord); // 行尾的注释
    fragColor = vec4(n);
}`);
  });

  it("「从零挑战」那一行在 TODO 区里，学员删了也没关系；缩进不同也认", () => {
    const student = TEMPLATE.replace("// 从零挑战：题面在上面。写好了点「检查」\n", "").replace("// TODO 结束", "    // TODO 结束");
    expect(exportedCode(student, TEMPLATE)).not.toMatch(/TODO|从零挑战|锁定不能改/);
  });
});

describe("hashNotice：哈希的出处和许可", () => {
  it("许可全文和 course/THIRD-PARTY.md 里的一字不差", () => {
    expect(thirdParty.replace(/\r\n?/g, "\n")).toContain(HASH_LICENSE);
  });

  it("定义了 hash12 或 hash22 才加：调用不算，注释里的不算", () => {
    expect(hashNotice("float hash12(vec2 p) { return 0.0; }")).toEqual(
      expect.arrayContaining(["// hash12 出自 Dave Hoskins 的 Shadertoy「Hash without Sine」（https://www.shadertoy.com/view/4djSRW），按 MIT 许可使用：", "// Copyright (c)2014 David Hoskins."]),
    );
    expect(hashNotice("float hash12(vec2 p) { return 0.0; }\nvec2 hash22(vec2 p) { return p; }")[1]).toContain("hash12、hash22 出自");
    expect(hashNotice("float h = hash12(p);")).toEqual([]);
    expect(hashNotice("// float hash12(vec2 p)\nvoid mainImage() {}")).toEqual([]);
  });

  it("每行都是注释：空行写成 //，许可的每一行都在", () => {
    const lines = hashNotice("float hash12(vec2 p) { return 0.0; }");
    expect(lines.every((line) => line.startsWith("//"))).toBe(true);
    expect(lines.filter((line) => line.startsWith("// ")).length).toBeGreaterThan(HASH_LICENSE.split("\n").filter(Boolean).length);
    expect(lines.at(-1)).toBe("// SOFTWARE.");
  });
});

describe("libraryHeader：存进库的 .glsl 开头的注释", () => {
  const code = "float hash12(vec2 p) { return 0.0; }\nvoid mainImage(out vec4 c, in vec2 p) { c = texture(iChannel0, p) * hash12(p); }";

  it("写明出自哪一级哪一节；用到的图在旁边哪个文件夹、每个槽放哪张图怎么采样；没用到的图不写；带上哈希的许可", () => {
    const lines = libraryHeader(entry({ textures: [texture(0), texture(1, { wrap: "repeat", filter: "nearest" })] }), "2D 游戏常用招式", "精灵溶解 2", code);
    expect(lines[0]).toBe("// 出自 ShaderMind 课程第 7 级「2D 游戏常用招式」第 3 节「精灵溶解」的从零挑战");
    expect(lines[1]).toBe("// 用到的图复制在旁边的「精灵溶解 2」文件夹里。自由模式打开这份代码时不会自动装图，要自己把图拖进纹理槽：");
    expect(lines[2]).toBe("//   iChannel0：fish.png（clamp、linear）");
    expect(lines.join("\n")).not.toContain("noise.png");
    expect(lines).toContain("// Copyright (c)2014 David Hoskins.");
  });

  it("保留透明度的节写明自由模式里看起来不一样；没有图、没有哈希的节只有一行", () => {
    const plain = "void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }";
    expect(libraryHeader(entry({ alpha: true }), "合成", "透明度", plain)).toEqual([
      "// 出自 ShaderMind 课程第 7 级「合成」第 3 节「精灵溶解」的从零挑战",
      "// 这一节保留透明度：自由模式里 alpha 固定成 1，透明的地方显示的是算出的颜色",
    ]);
    expect(libraryHeader(entry(), "合成", "x", plain)).toHaveLength(1);
  });
});

describe("courseTranslation：课页翻译时给的约定", () => {
  it("名字、出处、许可、透明度；精灵和存数据的图只算代码用到的", () => {
    const meta = { alpha: true, textures: [texture(0, { role: "sprite" }), texture(1, { data: true }), texture(2, { data: true })] };
    const code = "void mainImage(out vec4 c, in vec2 p) { c = texture(iChannel0, p) + texture(iChannel1, p); }";
    expect(courseTranslation(entry(meta), "2D 游戏常用招式", code)).toEqual({
      name: "精灵溶解",
      origin: "第 7 级「2D 游戏常用招式」第 3 节「精灵溶解」",
      notice: [],
      alpha: true,
      role: "sprite",
      dataChannels: [1],
    });
    expect(courseTranslation(entry(meta), "x", "void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }").role).toBeNull();
  });
});

describe("uniqueName、joinPath", () => {
  it("名字.glsl 或名字文件夹有一个在了，就依次试「名字 2」「名字 3」", async () => {
    const taken = new Set(["溶解", "溶解 2"]);
    expect(await uniqueName("溶解", async (name) => taken.has(name))).toBe("溶解 3");
    expect(await uniqueName("新的", async (name) => taken.has(name))).toBe("新的");
  });

  it("沿用文件夹路径里的分隔符，结尾多的分隔符去掉", () => {
    expect(joinPath("D:\\Shaders", "溶解.glsl")).toBe("D:\\Shaders\\溶解.glsl");
    expect(joinPath("D:\\Shaders\\", "溶解")).toBe("D:\\Shaders\\溶解");
    expect(joinPath("/home/me/shaders/", "a.glsl")).toBe("/home/me/shaders/a.glsl");
  });
});

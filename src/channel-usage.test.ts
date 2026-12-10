import { describe, expect, it } from "vitest";
import { usedChannels } from "./channel-usage";

describe("代码用到了哪几个 iChannel", () => {
  it("认出用到的通道，去重、排序", () => {
    expect(usedChannels("vec4 a = texture(iChannel2, uv); vec4 b = texture(iChannel0, uv) + texture(iChannel2, uv);")).toEqual([0, 2]);
  });

  it("没用到时是空的", () => {
    expect(usedChannels("void mainImage(out vec4 c, in vec2 f) { c = vec4(1.0); }")).toEqual([]);
  });

  it("注释里的不算", () => {
    expect(usedChannels("// texture(iChannel0, uv)\n/* iChannel1\n iChannel3 */ float x = 1.0;")).toEqual([]);
    expect(usedChannels("float x; // iChannel0\nvec4 y = texture(iChannel1, uv);")).toEqual([1]);
  });

  it("iChannelResolution / iChannelTime 和超出范围的编号不算", () => {
    expect(usedChannels("vec2 r = iChannelResolution[1].xy; float t = iChannelTime[2];")).toEqual([]);
    expect(usedChannels("texture(iChannel4, uv); texture(iChannel12, uv);")).toEqual([]);
    expect(usedChannels("myiChannel0 + iChannel0x")).toEqual([]);
  });

  it("没写完的块注释一直算到结尾", () => {
    expect(usedChannels("texture(iChannel3, uv); /* iChannel1")).toEqual([3]);
  });
});

先看「示例」：鱼外面一圈金色的描边，选中角色、可交互的道具、界面上高亮的按钮图标都这样画。单击 `3.0` 拖一拖，改描边多宽（像素）。

## 描边在哪

描边画在精灵**外面**一圈：这一点自己是透明的（s.a 是 0），可是往旁边挪一点就碰到精灵了。所以看看四周：往上、下、左、右各挪开 w，读那几个点的透明度，取最大的，叫它 around：

```glsl
float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                   max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
```

`alphaAt(uv)` 就是 `texture(iChannel0, uv).a`，写成小函数省得重复。around 是把精灵往四周「胖」了 w 的样子。描边多宽按像素给，再除以分辨率换成 uv 里的长度：`vec2 w = 3.0 / iResolution.xy;`。

下面三格从左到右：精灵本身的透明度、四周的 around、两个合起来：

```figure 300x100
float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着分成三格：精灵的透明度、四周的 around、合起来
    float cw = iResolution.x / 3.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    // 图小，描边画粗一点
    vec2 w = 5.0 / vec2(cw, iResolution.y);
    vec4 s = texture(iChannel0, uv);
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    vec3 gold = vec3(1.0, 0.85, 0.2);
    vec4 c = vec4(mix(gold, s.rgb, s.a), max(s.a, around));
    if (k < 0.5) c = vec4(vec3(1.0), s.a);
    else if (k < 1.5) c = vec4(gold, around);
    fragColor = c;
}
```

## 描边垫在精灵下面

描边是一层，精灵盖在它上面（第 6 级的多层组合）：颜色按精灵的透明度在描边色和精灵色之间混，`mix(描边色, s.rgb, s.a)`；透明度取两者大的，`max(s.a, around)`。精灵里面 s.a 是 1，看到的是精灵；外面那圈 s.a 是 0、around 是 1，看到的是描边；再往外两个都是 0，还是透明的。

## 斜着也要看

只看上下左右，尖角外面会缺一块：斜着的方向没人看。再看斜着的四个点，离得也是 w：x、y 各挪 `w * 0.7071`（斜着走 1，横竖各走 0.7071，也就是 √2 的一半）。八个点取最大的，描边就圆了。

```figure 240x120
float alphaAt(vec2 uv) {
    return texture(iChannel0, uv).a;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 左格只看上下左右，右格再加斜着的四个点；描边画得很粗，差别看得清
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 uv = vec2(fragCoord.x - k * cw, fragCoord.y) / vec2(cw, iResolution.y);
    vec2 w = vec2(0.1);
    vec2 d = w * 0.7071;
    vec4 s = texture(iChannel0, uv);
    float around = max(max(alphaAt(uv + vec2(w.x, 0.0)), alphaAt(uv - vec2(w.x, 0.0))),
                       max(alphaAt(uv + vec2(0.0, w.y)), alphaAt(uv - vec2(0.0, w.y))));
    if (k > 0.5) around = max(around, max(max(alphaAt(uv + d), alphaAt(uv - d)),
                                          max(alphaAt(uv + vec2(d.x, -d.y)), alphaAt(uv + vec2(-d.x, d.y)))));
    vec3 gold = vec3(1.0, 0.85, 0.2);
    fragColor = vec4(mix(gold, s.rgb, s.a), max(s.a, around));
}
```

## 这一节的练习

三道填空依次是：看上下左右算 around、把描边垫在精灵下面、加上斜着的四个点。挑战是「选中」的高亮：一明一暗地呼吸的金色描边。

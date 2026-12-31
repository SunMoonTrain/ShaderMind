先看「示例」：一个圆环，一圈圈鼓包沿着它往上走，轮廓也跟着变。单击 `0.04` 拖一拖，改鼓得多高。

到现在改的都是颜色，模型的形状一直没变。这一节动形状。

## 先挪顶点，再上颜色

模型是很多小三角形拼的，三角形的角叫**顶点**。画之前，显卡先对每个顶点执行一次 `mainVertex`，再对每个像素执行一次 `mainSurface`：

```glsl
void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv) {
    pos += normal * 0.05;
}
```

`inout` 是拿进来、改完、再交出去。改好的 `pos` 和 `normal` 会传给 `mainSurface`。上面这一句，每个顶点都沿着自己的法线往外走 0.05，整个模型就胖了一圈。

## 推多少，跟着位置和时间变

每个顶点推得一样多，只是胖瘦。推多少按高度用 sin 变，就是一圈圈的波，加上时间，波就走起来：

```glsl
pos += normal * 0.04 * sin(pos.y * 25.0 - iTime * 4.0);
```

下图是从正面看圆的轮廓，灰线是原来的，蓝线是推过的，左边每处推得一样多，右边跟着高度变：

```figure 340x170
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    // 横着两格，每格一个圆的轮廓
    float cw = iResolution.x / 2.0;
    float k = floor(fragCoord.x / cw);
    vec2 p = (vec2(fragCoord.x - k * cw, fragCoord.y) * 2.0 - vec2(cw, iResolution.y)) / iResolution.y;
    float px = 2.0 / iResolution.y;
    float r = length(p);
    // 这个方向上，原来的点推了多少
    float y = p.y / max(r, 0.001) * 0.7;
    float push = k < 0.5 ? 0.12 : 0.08 * sin(y * 22.0);
    vec3 col = vec3(0.09, 0.10, 0.12);
    col = mix(col, vec3(0.4), smoothstep(2.0 * px, 0.0, abs(r - 0.7)));
    col = mix(col, vec3(0.3, 0.75, 1.0), smoothstep(2.5 * px, 0.0, abs(r - 0.7 - push)));
    fragColor = vec4(col, 1.0);
}
```

## 拧一拧

不只能推，还能转。把 x、z 绕竖轴转一个角度，角度按高度变，越高转得越多，模型就拧起来了。转用的是第 8 级的 `rotate`：

```glsl
pos.xz = rotate(pos.xz, pos.y * 3.0);
```

法线是方向，也要跟着转同样的角度，不然光照会错。

## 这一节的练习

三道填空依次是：整个胖瘦呼吸、一圈圈的波、拧起来。挑战是一个又呼吸又起波的圆环。推过以后，光照其实还是按原来的形状算的，仔细看会觉得鼓包上没有明暗，下一节专门解决它。

# 新增作品

网站直接使用静态 HTML、CSS 和 JavaScript。开发时在根目录修改以下文件。

1. 在 `index.html` 复制影石的 `article.project-cover`，替换唯一 ID、标题和正文。将 `data-route` 设成与主页目录链接相同的哈希，例如 `#work/tencent`。保留 `hidden`，路由会控制显示。
2. `data-full` 指向横版封面，`data-portrait` 可选，使用同一张图居中裁到 3∶4 的竖版。更改封面时一并更新图片 URL 的版本号。在 `project.css` 按作品 ID 设置 `--cover-preview`，使用相同构图的小幅 WebP。遮罩由公共样式绘制一次。
3. 如果作品需要继续往下阅读，在封面后紧接一个带 `hidden` 的 `.project-body`，每个直接子元素为一个独立章节。单屏作品省略这块。图片和视频写明宽高以预留位置，并用 `data-src`、`data-srcset` 或 `data-poster` 延后加载。示例结构如下。

```html
<div class="project-body" hidden>
  <section>
    <h2>设计背景</h2>
    <p>在这里放正文。</p>
    <img width="1600" height="900" data-src="assets/example/detail.webp" alt="设计过程">
  </section>
  <section>
    <video width="1600" height="900" controls playsinline preload="metadata"
      data-poster="assets/example/poster.webp" data-src="assets/example/demo.mp4"></video>
  </section>
</div>
```

## 更新文字后

在仓库根目录运行 `python3 scripts/work-fonts.py`。工具根据所有作品的 h1、h2 和正文选择 MiSans 分片，并更新字体样式表及其在 HTML 中的版本号。遇到缺少的分片，用 `python3 scripts/work-fonts.py --download` 从小米获取所需的原版 WOFF2。将新增字体和更新后的样式表一起提交。字符索引 `misans-shards.tsv` 来自小米 MiSans VF 和 Regular 两份官方样式表，浏览器不会下载这个索引。

首页空闲时仅提前准备目录中第一件已有封面的作品。悬停、聚焦或按下其他入口时准备对应封面。节省流量模式和已识别的 2G 网络会跳过空闲预加载。封面字体在 300 毫秒内未就绪时，当次浏览保持系统字体，重新进入时可使用已下载的 MiSans。长页在各章节靠近屏幕时才开始准备该节的字体和媒体。

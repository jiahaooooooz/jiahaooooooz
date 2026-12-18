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

## 窄窗口适配

后续作品优先保留电脑版布局，左侧目录和右侧内容一起缩放。某组内容放不下、继续压缩会影响阅读或演示时，就让这一组沿用手机端的排法。电脑端仍然保留左侧目录。

- 先按手机端顺序从上到下排。参考 `project.css` 的 `@container desktop-content`，根据右侧内容区的实际宽度决定何时能整组横排。三项要么同一排，要么每行一项，避免第三项单独落到下一行。胶囊内的文字保持单行且完整。
- 电脑窗口宽度小于屏幕宽度的三分之一时，左上角标志收起，内容区沿用手机端排列。窗口拉宽后，各组空间足够时再恢复横排。
- 调整时从宽到窄再拉回，检查临界宽度两侧的排版、最长文案、目录圆点和点击定位。用 `preview.html` 对照手机端。

## 带目录的章节

复制影石的 `section.project-part` 即可增加一章。封面占满首屏并停在原处，正文从下方覆盖封面。目录在电脑端位于左侧，在手机端位于顶部。

电脑端标题区按窗口可见高度填满。设计稿里的 996px 只用于画板排版。章标题距顶部 68px，目录距底部 16px，两组左对齐，中间留白随窗口高度伸缩。窗口过矮时只让目录内部滚动。

两栏宽度随窗口变化。标题和目录文字放不下时，在各自的文字框内单行省略，保留序号和圆点。检查时在同一窗口下替换长短标题，正文起点、宽度、分隔线和 16px 栏间距都应保持不变。1920px 宽的窗口下，正文从 432px 开始，宽 1472px。

iPhone 上，封面图延伸到工具栏后面，介绍文字按工具栏展开时的可见高度排版。`.project-body` 独立滚动，开头留出一屏透明区域。新增滚动交互时沿用 `trackParts` 中的滚动容器。测试时先滑到最后一节，再滑回顶部，检查封面图、文字位置和底栏后面的画面。

- 在 `.part-links` 中按阅读顺序放置按钮，文字放在 `<span>` 内，以便窄窗口只截断文字。每个按钮用 `aria-controls` 指向对应 `.part-topic` 的 ID，小节用 `aria-labelledby` 指回按钮。复制时给整组 ID 加上不同的作品和章节前缀。
- 在 `.part-index h2` 中用两个 `span` 分别放章节序号和标题，序号使用 `.part-number`。两者相隔 16px，窄窗口保留完整序号。电脑端章标题为 20px 字号、20px 行高。两端的目录小标题、灰色小标题和正文均为 16px 字号、24px 行高。各级标题用 MiSans Demibold，正文用 Regular。灰色小标题与正文间隔 16px。
- 每件作品的 `.project-body` 只放一颗 `.part-marker`，初始放在第一章的 `.part-links` 内。电脑端由 `combineIndexes` 把所有章节的小标题汇集到左下角。首章顶部留 68px，相邻章节之间留白 512px，不加横线。留白中点经过视窗上方三分之一时，序号与章标题一起滑动切换。末章底部留 16px。
- 影石的 `template.upcoming-topics` 只在电脑端展示暂时没有正文的占位项。补上小节和按钮时移除对应占位项。
- 手机端的章标题为 16px 字号、24px 行高，下方留 16px，吸顶栏共高 40px。相邻章节之间的横线与正文左右对齐，上下各留 128px。留白计入上一章高度，让标题保持吸附，直到下一章标题推走它。最后一章底部留 16px。
- 打开 `preview.html#chapters` 查看章节布局，`preview.html#mobile-text` 定位到手机端的「Connect 产品化版本二期需求」，`preview.html#mobile-break` 定位到手机章间横线。这些预览的顶部只保留手机和电脑切换。
- `preview.html#desktop-break` 从电脑端章间留白处开始。章内的小节横线始终显示，上下留白由 `--section-gap` 控制，电脑为 128px，手机为 64px。
- 相邻的 `.part-topic` 之间放一个 `<hr>`。分隔线越过视窗上方三分之一时切换圆点。多个小节共用一个目录项时，用 `.part-topic-group` 包住它们，按钮指向整组的 ID。点击按钮会把小节对齐到固定导航下方，对齐距离由 `--reading-top` 控制。最后一项较短时，仅在点击定位时补足滚动空间。
- 章节内的正文沿用 `.topic-block`，小节中可以放多个正文块。更换文字后重新运行字体脚本。

## 更新文字后

在仓库根目录运行 `python3 scripts/work-fonts.py`。工具根据所有作品的 h1、h2、h3、目录按钮和正文选择 MiSans 分片，并更新字体样式表及其在 HTML 中的版本号。遇到缺少的分片，用 `python3 scripts/work-fonts.py --download` 从小米获取所需的原版 WOFF2。将新增字体和更新后的样式表一起提交。字符索引 `misans-shards.tsv` 来自小米 MiSans VF 和 Regular 两份官方样式表，浏览器不会下载这个索引。分片不包含的全角问号保留原字符，由系统中文字体补足。

脚本还会按作品更新 `index.html` 中的 `coverFonts` 清单。直接打开线上作品链接时，浏览器会提前请求该作品封面的字体分片。节省流量模式和本地文件预览会跳过这一步。

首页空闲时仅提前准备目录中第一件已有封面的作品。悬停、聚焦或按下其他入口时准备对应封面。节省流量模式和已识别的 2G 网络会跳过空闲预加载。封面字体在 300 毫秒内未就绪时，当次浏览保持系统字体，重新进入时可使用已下载的 MiSans。长页在各章节靠近屏幕时才开始准备该节的字体和媒体。

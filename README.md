# FTB Quests 可视化编辑器

纯静态 Chrome 工具，用于查看和编辑 Minecraft 1.20.1 / Forge 版 FTB Quests 的 `config/ftbquests/quests` SNBT 任务书。

## 使用

1. 用 Chrome 打开 `docs/ftb-quests-editor/index.html`。
2. 点击“打开文件夹”，选择 `config/ftbquests/quests`。
3. 在左侧选择章节，在画布中拖动任务节点或在右侧编辑属性。
4. 点击“保存当前”或“保存全部”写回文件。

如果 Chrome 禁止目录写入，可以用“导入文件”读取任务书；保存时会下载修改后的 `.snbt` 文件，需要手动替换原文件。

## 支持范围

- 解析章节、任务、任务依赖、装饰图像、章节分组和奖励表数量。
- 编辑章节基础字段、任务标题/副标题/图标/位置/大小/形状/描述/依赖。
- 任务条件和奖励使用 SNBT 文本区编辑，能保留未知字段。
- 支持 `1.0d`、`123L`、`0b` 等数字后缀和 `[I; ...]` typed array。

保存前建议保留 git diff；编辑器会重新格式化保存的 SNBT 文件。

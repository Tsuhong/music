# 数据字典

正式数据表是 UTF-8 JSON 数组。每条记录有稳定的 `id`，以及 `fieldSources`（每字段来源）与 `locks`（人工锁定字段）。可空值用 `null`，列表用数组。人工编辑的字段自动锁定，可在管理页解除。手工调整导入时以平台标识和内部 ID 核对，禁止按单独标题自动合并。

| 数据表 | 字段和关系 |
| --- | --- |
| `pop/albums` | `title`、`artist`、`year`、`releaseDate`、`releaseType`、`language`、`durationSeconds`、`avgTrackSeconds`、`trackCount`、`tracks`。单曲包含 `title`、`durationSeconds`。`douban` 和 `rym` 为可空的 `{id,url}`。 |
| `pop/listening` | `albumId` 指向专辑。聆听字段见下。 |
| `pop/community` | `albumId`、`source` 作为唯一组合，包含 `rating`、`ratingCount`、`genres`、`descriptors`、`ranks`、`updatedAt`。排名项包含 `position`、`scope` 和可空的 `year`。成功社群更新记录 UTC 时间。 |
| `classical/composers` | `name`、`born`、`died`、`notes`。 |
| `classical/works` | `title`、`composerId`、`catalogNumber`、`year`、`form`、`notes`。 |
| `classical/recordings` | `title`，必含至少一个 `workIds`，以及 `performers`、`conductor`、`ensemble`、`recordedOn`、`notes`。 |
| `classical/releases` | `title`、至少一个 `recordingIds`、`label`、`catalogNumber`、`releasedOn`、`notes`。同一录音可在多个发行版本出现。 |
| `classical/listening` | `target` 指定 `{kind,id}`，其中 `kind` 可为 `works`、`recordings`、`releases`。未来现场演出可独立增加实体和引用类型。 |

## 聆听字段和评分

- `listenedOn` 是 `YYYY-MM-DD` 的实际聆听日期。豆瓣标记日期、专辑发行日期及导入时间与此字段无关。
- `rating` 为 `{value,original,scale,source}`，其中 `value` 按 10 分制。RYM 的 5 分制乘 2，豆瓣短评 10 分制直接使用。以 `alternateRating` 保存豆瓣整星参考分数。
- `source`、`sourceKey` 记录导入来源和去重标识。`needsReview` 表示缺失或异常待补录字段。原短评只进入私有导入草稿。`comment` 仅录入已确认公开的内容，并设置 `publicComment`。
- 豆瓣导入优先用专辑平台 ID 和 `reviewId` 识别记录。缺少 `reviewId` 时，同一豆瓣专辑、同一实际日期合并为一个导入条目，另有一个无日期条目。如需记录同一天多次独立聆听，使用独立 `reviewId` 或手动录入。源端更改一个无独立 ID 条目的日期可能产生新条目，预览会显示新条目，确认前可先修正原记录。
- 专辑显示最新有日期的有效个人评分。同日或全部无日期时，优先人工评分，再优先豆瓣短评，最后按稳定 ID 排序。无日期评分仍可浏览。年度报告按实际聆听年选取各专辑当年的最新评分，月历按事件计数，专辑、流派、时长及封面汇总按当年唯一专辑计数。古典评分只展示在指定关联对象上。
- 社群资料按来源保留。图谱优先使用有评分的 RYM、豆瓣、人工来源，再按同顺序回退到有属性的记录。无观测值的网页图谱字段保留为空或显示占位。
- 封面位于 `data/covers/pop/<id>.webp` 或 `data/covers/classical/<发行ID>.webp`。仅确认允许公开后导入。没有封面时使用本地占位。

## 公开字段

构建显式选择可公开专辑资料、关联、日期、评分、批准公开的评论、正式备注和封面。它不会复制整个 `data/` 树。导出路径为 `web/public/data/albums.json` 和 `web/public/data/classical.json`，封面、生成数据、关系 bundle 均由构建再生。

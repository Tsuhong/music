# 資料字典

正式資料表是 UTF-8 JSON 陣列。每筆記錄有穩定的 `id`。可空欄位用 `null`，列表用陣列。匯入取得同一專輯的兩個平台 ID 後，日後可直接更新既有條目。

| 数据表 | 字段和关系 |
| --- | --- |
| `pop/albums` | `title`、`artist`、`year`、`releaseDate`、`releaseType`、`language`、`durationSeconds`、`avgTrackSeconds`、`trackCount`、`tracks`。单曲包含 `title`、`durationSeconds`。`douban` 和 `rym` 为可空的 `{id,url}`。 |
| `pop/listening` | `albumId` 指向专辑。聆听字段见下。 |
| `pop/community` | 每張專輯只保留一筆 RYM 資料，包含 `rating`、`ratingCount`、`genres`、`descriptors`、`ranks`、`updatedAt`。排名项包含 `position`、`scope` 和可空的 `year`。成功社群更新记录 UTC 时间。 |
| `pop/style-moments` | `targetId` 指向自動風格時刻。以 `hidden` 隱藏，或補上 `title`、`note`、`startsOn`、`endsOn`、`categories`、`albumIds`。新增無對應候選的人工標註須填標題和起止日期。 |
| `classical/composers` | `name`、`born`、`died`、`notes`。 |
| `classical/works` | `title`、`composerId`、可選的 `composerName`、`catalogNumber`、`year`、`form`、`notes`。 |
| `classical/recordings` | `title`、`workIds`、可選的 `composerName`、`performers`、`conductor`、`ensemble`、`recordedOn`、`notes`。 |
| `classical/releases` | `title`、`recordingIds`、`label`、`catalogNumber`、`releasedOn`、`notes` 和可选的 `artists`。同一录音可在多个发行版本出现。 |
| `classical/listening` | `target` 指定 `{kind,id}`，其中 `kind` 可为 `works`、`recordings`、`releases`。未来现场演出可独立增加实体和引用类型。 |
| `editorial/reviews` | UUID、固定的唯一 URL `slug`、标题、副标题、`writtenOn`、首次确认公开的 `publishedOn`、`updatedAt`、分类、标签、摘要、`bodyMarkdown`、可空的 `cover` 与 `coverCaption`。每个 `relatedMusic` 项通过 `{kind,id,role?}` 指向现代专辑或古典作品、录音、唱片。 |
| `editorial/quarters` | 唯一 ID `YYYY-season` 与 `year`、`season` 对应。另有可空主题 `title`、Markdown 编者按 `introduction`、`publishedOn` 和 `updatedAt`。可选 `groups` 记录子类的 `title`、可空 `recommendationMarkdown` 及本期该子类首条推介的 `firstSelectionId`。 |
| `editorial/selections` | `quarterId`、`section`（`albums` 或 `tracks`）、区块内从 1 开始的 `order`、`target`、`recommendationMarkdown`、可空的 `reviewId` 与 `cover`，以及 HTTPS `links`。同一期同区块的目标和顺序均唯一。 |
| `pop/tracks` | UUID、曲名、艺术家、可空 `albumId`、`durationSeconds`、`releaseYear`、独立封面和 HTTPS `links`。未设独立封面时可继承所属专辑封面。只有选用的曲目需要独立 ID。 |

季节由 `shared/utils/seasons.mjs` 统一按上海日历定义。春、夏、秋分别从 3 月、6 月、9 月的第一天开始，冬从 12 月 1 日到次年 2 月末。ID 的年份取季节开始年份。季度归档按季节开始日期排序，入选音乐的发行日期和聆听日期由策展人自行决定。

## 聆听字段和评分

- `listenedOn` 是 `YYYY-MM-DD` 的实际聆听日期。豆瓣标记日期、专辑发行日期及导入时间与此字段无关。
- `rating` 以 10 分制表示。豆瓣短評直接使用 10 分制，RYM 社群評分由 5 分制換算。
- `source`、`sourceKey` 記錄導入來源與去重識別碼。`needsReview` 標示待補錄的日期或評分。匯入記錄只保留需要優先採用人工編輯的日期、評分來源標記。手動編輯的短評位於 Git 忽略的 `local/listening-comments.json`。
- 豆瓣导入优先用专辑平台 ID 和 `reviewId` 识别记录。缺少 `reviewId` 时，同一豆瓣专辑、同一实际日期合并为一个导入条目，另有一个无日期条目。如需记录同一天多次独立聆听，使用独立 `reviewId` 或手动录入。源端更改一个无独立 ID 条目的日期可能产生新条目，预览会显示新条目，确认前可先修正原记录。
- 专辑显示最新有日期的有效个人评分。同日或全部无日期时，优先人工评分，再优先豆瓣短评，最后按稳定 ID 排序。无日期评分仍可浏览。年度报告按实际聆听年选取各专辑当年的最新评分，月历按事件计数，专辑、流派、时长及封面汇总按当年唯一专辑计数。古典评分只展示在指定关联对象上。
- 社群資料從 RYM SingleFile 匯入。新版頁面提供的資料有變時才更新，上次有值而新版缺少的欄位保留。
- Apple Music Classical 匯入以 `appleClassicalKey` 識別右側詳情條目。缺少庫內關聯時，作品和錄音仍可保留詳情中署名的作曲家，唱片也可獨立匯入。手動建立作品、錄音及唱片時，仍須分別關聯作曲家、作品及錄音。
- 封面位于 `data/covers/pop/<id>.webp` 或 `data/covers/classical/<发行ID>.webp`。仅确认允许公开后导入。没有封面时使用本地占位。

## 公开字段

构建显式选择可公开专辑资料、关联、日期、评分、批准公开的评论、正式备注和封面。它不会复制整个 `data/` 树。导出路径为 `web/public/data/albums.json` 和 `web/public/data/classical.json`，封面、生成数据、关系 bundle 均由构建再生。

音樂評論列表使用 `reviews.json`，並按需載入 `reviews-search.json` 搜尋正文。文章和期刊按永久 URL 生成靜態頁。季度目錄與單曲資料分別匯出到 `quarters.json`、`tracks.json`。構建從公開引用生成 `editorial-related.json`，供音樂詳情頁顯示評論及推介。圖片透過 `m editorial image` 轉為以內容哈希命名的 WebP，正式路徑為 `/covers/editorial/<sha256>.webp`。正文可用腳注和 Markdown 圖片標題補充註解。

## 資料表操作

用 `m f` 查找專輯和聆聽 ID，`m e` 編輯聆聽記錄，`m rm` 刪除專輯。舊資料讀入時會相容已移除的欄位，下一次寫入會更新正式檔案。寫入前的資料會保存在本機備份。

`m find 關鍵字 --table 資料表` 可用於查找其他資料表。古典資料仍可透過 `npm run music -- list 資料表` 或 `npm run music -- save 資料表 檔案.json` 維護，新增時省略 `id`，修改時提供 `id` 及要更新的欄位。

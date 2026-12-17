# 維護與故障復原

`tools/cli/shortcut.mjs` 分派短命令。日常流程與 `npm run music -- …` 共用 `tools/` 的儲存、匯入、校驗及 Git 邏輯。`web/` 是靜態 Next.js 網站。GitHub Pages 於 main 推送或手動觸發後構建並部署 `web/out/`。

## 預覽與驗收

在 PowerShell 啟動公開網站，在第二個終端重新產生公開資料。完成後重新整理瀏覽器。

```powershell
.\m.cmd d
# 在另一個 PowerShell
.\m.cmd refresh
```

在 Git Bash、Linux 或 macOS 可用下列命令預覽靜態版本。

```bash
./m b
npm run start
```

`m refresh` 使用構建中的 `node tools/build/build.mjs`，產生 `web/public/data/`、封面及關係漫遊資源。CI 使用既有 npm 腳本。

```bash
npm ci
npm run validate
npm run lint
npm test
npm run build
```

支援 Node.js 22.13 以上版本。豆瓣 HTML 和 RYM SingleFile 使用 `parse5`，豆瓣 CSV 使用 `csv-parse`。`sharp` 驗證與轉換封面和評論圖片。Markdown 使用 `markdown-it`、腳注外掛和 `js-yaml` 處理 YAML front matter。回歸測試使用合成資料和本機 Git 遠端。

## 評論與季度推介

在 PowerShell 匯入評論後，用清單尋找草稿 ID。將下列 `DRAFT_ID`、`ALBUM_ID` 換成實際值。

```powershell
.\m.cmd editorial import "local/音樂 評論.md"
.\m.cmd editorial list
.\m.cmd f "專輯 名稱"
.\m.cmd editorial relate DRAFT_ID pop/albums ALBUM_ID --role primary
.\m.cmd editorial image DRAFT_ID "local/題圖.png" --cover
.\m.cmd editorial image DRAFT_ID "local/內文 圖.png" --source "images/cover.png"
.\m.cmd editorial preview DRAFT_ID
.\m.cmd editorial publish DRAFT_ID
```

`--source` 須符合 Markdown 內解析出的圖片路徑，例如 `![唱片](images/cover.png)`。單獨執行 `editorial image` 會儲存圖片並回傳 `/covers/editorial/<sha256>.webp`，可以填入題圖 `cover` 或 Markdown 圖片連結。題圖圖注寫在 `coverCaption`。`editorial preview` 產生本機 HTML，核對終端顯示的遺漏圖片及瀏覽器中的正文後確認公開。

### 季度 Markdown 匯入

將下列內容存成 UTF-8 `.md` 檔案，並把名稱換成實際推介的音樂。`quarter` 使用 `YYYY-spring`、`YYYY-summer`、`YYYY-autumn` 或 `YYYY-winter`，冬季以 12 月所在的年份記錄。`title` 和編者按可省略。

```markdown
---
quarter: 2026-autumn
title: 秋日聆聽
---

這一季的編者按。

## 專輯

### Orchestration

這個子類的推介文字。

### 唱片名稱 - 藝人名稱

這張唱片的推薦文字。

### Jazz

這個子類的推介文字。

### 另一張唱片 - 藝人名稱

另一張唱片的推薦文字。

## 單曲

### 曲名 - 藝人名稱
專輯：唱片名稱 - 藝人名稱

這首曲目的推薦文字。
```

```powershell
.\m.cmd editorial import-quarter "local/秋季推介.md"
.\m.cmd editorial delete quarter 2026-autumn
```

- 在 `## 專輯` 或 `## 單曲` 下，可用 `### 子類名稱` 加上子類推介語，接著寫該類的推介項目，直到下一個子類或二級標題。若子類名稱同時是曲庫裡的唱片名稱，或包含 ` - `／` — `，請寫成 `### 分類：子類名稱`。
- 每項推介用 `### 名稱 - 藝人` 或 `### 名稱 — 藝人`，下方接 Markdown 推薦文字。專輯也可直接用唯一的唱片名稱，或填 `pop/albums/唱片ID` 或 `classical/releases/唱片ID`。有歧義時可加上藝人或使用 ID。
- 單曲以曲名和藝人配對，曲庫裡缺少時會自動建立。可在推薦文字前加一行 `專輯：` 指定所屬現代音樂專輯。省略時，若只有一張同藝人專輯收錄這首曲目，就會自動關聯。同一期推介多個同名版本時，請各自指定所屬專輯。
- 同一個 `quarter` 再次匯入時，會以檔案更新主題、編者按和推介順序，並移除檔案中已刪去的選條。重匯相同內容會回報 `unchanged`。刪除一期會移除該期推介和選條，已入庫的音樂會保留。
- 直接匯入的 Markdown 圖片可引用已入庫的 `/covers/editorial/…webp`。需要上傳新圖或手動調整題圖時，可使用下方草稿指令。

### 季度草稿編輯

以下是 Git Bash 範例。

```bash
./m editorial open quarter
./m editorial select DRAFT_ID albums pop/albums ALBUM_ID
./m editorial select DRAFT_ID tracks pop/tracks EXISTING_TRACK_ID
./m editorial track DRAFT_ID "新單曲 標題" "藝人 名稱" --album ALBUM_ID
./m editorial export DRAFT_ID
# 編輯輸出路徑中的 JSON，補上推薦文字及排列順序
./m editorial save "local/drafts/editorial/輸出的草稿檔.edit.json"
./m editorial preview DRAFT_ID
./m editorial publish DRAFT_ID
```

- 依 `selections` 陣列順序排列各區塊。每條填寫 `recommendationMarkdown`，可用 `reviewId` 關聯公開評論。`editorial track` 會同時建立一筆草稿單曲和推介，單曲的時長、年份及連結可在 `tracks` 內補齊。已存在的古典唱片以 `classical/releases` 加入專輯區塊。
- 季度題圖可設定在選條或草稿單曲上。使用 `editorial image DRAFT_ID FILE --selection SELECTION_ID --cover` 或 `--track TRACK_ID --cover`。可用 `--selection SELECTION_ID --source 路徑` 替換推薦正文的圖片。
- 使用 `editorial open-key DRAFT_ID` 重開本機草稿，或以 `editorial open review PUBLIC_ID`／`editorial open quarter YYYY-season` 編輯公開版本。`editorial save` 會檢查版本，草稿已變更時，重新匯出再合併手上的修改。
- 用 `editorial delete-draft DRAFT_ID` 刪除本機草稿。用 `editorial delete review PUBLIC_ID` 或 `editorial delete quarter YYYY-season` 確認刪除正式內容。如季度推介仍引用評論，可加 `--detach` 同時解除引用。刪除季度會移除該期選條，已入庫的單曲及唱片仍可用於其他季度。

評論和季度推介由 `tools/importers/editorial.mjs` 管理草稿、圖片、版本檢查和公開事務。正式資料在 `data/editorial/` 和 `data/pop/tracks.json`，圖片在 `data/covers/editorial/`。`tools/build/editorial-data.mjs` 產生公開資料及關聯索引。編輯檔、預覽和草稿圖在 Git 忽略的 `local/drafts/editorial/`。

## 備份與復原

- 原始 `data/enriched.json`、`web/public/data/albums.json` 及兩處封面的字節備份位於 `local/archive/original-871df1a/`。其中的 `manifest.json` 記錄原路徑與 SHA-256。
- `local/backups/` 保存寫入前的 JSON 快照。使用 `npm run music -- restore 備份檔名.json --confirm` 還原，並以 `m check` 檢查。封面覆寫和移除有各自的 `local/backups/covers/` 備份。失去引用的評論圖片由 `local/backups/editorial-assets/` 保存，可按哈希取回。
- 資料更新先校驗各表，寫入舊快照與事務日誌，再更換正式 JSON。發生中斷時，工具可依日誌回到寫入前。異常退出後先關閉相關程序，再執行 `npm run music -- recover`。若鎖內的 PID 已重用或鎖檔是空的，確認所有寫入及構建程序都已停止，才手動移除 `local/database.lock` 並執行復原。
- 匯入已寫入資料但封面失敗時，該頁面仍待處理。修正後重跑 `m i r` 即可補圖，或加 `--no-cover` 略過。完整處理的頁面以內容雜湊記在 `local/singlefile-imported/`。備份、原檔及短評皆保存在 `local/`。
- Git 同步僅快進。分支分叉時先在獨立分支解決衝突，校驗後再發布。推送失敗可能已建立本機資料提交，以 `m st` 核對後重跑 `m p`。

若舊遷移仍把生成資源留在 Git 索引，先檢視 Git 狀態，再透過 `git rm -r --cached --ignore-unmatch -- web/public/data web/public/covers web/public/relation-walk` 取消追蹤並保留本機生成檔。審查後提交移除項目。

## 樣式與來源授權

全站樣式在 `web/styles/`。現代音樂頁由 `music-collection.tsx` 處理載入及視圖切換，並依次載入基礎、控制項、視圖和主題樣式。現代音樂 CSS 在 `web/components/pop/`，古典列表共享 `web/styles/music.css`，關係漫遊樣式和可編輯檔案在 `web/relation-walk/`。3D bundle 由 esbuild 重建。樣式調整後分別檢查流動裝置和桌面寬度。

部分視覺元件源自 RYMVisualizer 的 CHROMA 圖譜。原 RYM 發行頁解析器源自 RYMCrawler（`f8d6412`），保留原解析契約及合成樣本。關係漫遊的構建產物保留第三方程式庫的授權註解。

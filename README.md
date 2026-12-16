# Music 個人音樂檔案

Music 是設有現代音樂、古典音樂、評論和季度推介的個人收藏網站。本機維護使用命令列，正式曲庫位於 `data/`，GitHub Pages 從 `web/out/` 部署。

## 安裝與啟動

安裝 Node.js 22.13+ 和 Git，在倉庫根目錄執行 `npm ci`。PowerShell 若禁止執行 `npm.ps1`，可改用 `npm.cmd ci`。

| 完整命令 | 簡寫 | 操作 |
| --- | --- | --- |
| `m help` | `m h` | 查閱旗標及範例 |
| `m import` | `m i` | 匯入 `local/inbox/` 的豆瓣與 RYM SingleFile |
| `m import douban [檔案...]` | `m i d` | 預覽、核對與匯入豆瓣 |
| `m import rym [檔案...]` | `m i r` | 匯入 RYM 並補缺失的內嵌封面 |
| `m find 關鍵字或ID` | `m f` | 查找專輯及聆聽摘要 |
| `m edit 關鍵字或ID` | `m e` | 編輯個人評分、聆聽日期及短評 |
| `m pending` |  | 在本機頁面批量補登個人評分和聆聽日期，可用 `--list` 只列出待補項目 |
| `m genre pending`、`m genre help` | `m g`、`m g h` | 查看待確認流派與分類維護指令 |
| `m genre accept` | `m g a` | 預覽並批量確認家族建議 |
| `m check` | `m c` | 校驗資料、引用和封面 |
| `m delete 關鍵字或ID` | `m rm` | 確認刪除專輯 |
| `m dev`、`m build` | `m d`、`m b` | 啟動開發預覽或構建靜態網站 |
| `m status`、`m diff` | `m st`、`m dt` | 查看工作區、發布範圍及資料差異 |
| `m sync`、`m publish` | `m s`、`m p` | 快進同步，或核對當次變更後發布 |
| `m refresh` |  | 重新產生公開資料 |
| `m style-moments` |  | 列出自動風格時刻與人工標註 |
| `m editorial help` |  | 查閱評論、季度推介、草稿和圖片指令 |

PowerShell 範例

```powershell
.\m.cmd h
.\m.cmd i d --dry-run --detail
.\m.cmd i
.\m.cmd f "專輯 標題"
.\m.cmd e "專輯 標題"
.\m.cmd c
.\m.cmd d
```

Git Bash、Linux 或 macOS 範例

```bash
./m i r "local/inbox/發行 頁面.html"
./m f "藝人 名稱"
./m e ALBUM_ID --listening LISTENING_ID
./m st
./m diff
./m s
./m p
```

開發入口為 [公開網站預覽](http://localhost:3001/music/music/)，實際路徑取決於 `config/music.json` 的 `basePath`。開發伺服器已開啟時，在另一個終端執行 `m refresh`，完成後重新整理瀏覽器。Windows 可雙擊 `start-web.cmd`。構建完成後可用 `npm run start` 預覽靜態產物。

## 匯入豆瓣與 RYM

把豆瓣音樂和 RYM 發行頁的 SingleFile HTML／HTM 放進 `local/inbox/`，執行 `m i`。Windows 也可執行 `import-singlefile.cmd`。可指定個別檔案，單檔上限為 40 MiB。`--dry-run` 預覽，`--detail` 顯示逐欄差異。

豆瓣匯入須在互動終端執行。每個解析成功的條目都可選擇更新既有專輯、新建或跳過，古典唱片可選擇跳過。更新時，已綁定的豆瓣 ID 會指向原專輯，其他條目可用專輯名、藝人或 ID 搜尋可綁定的專輯。選完後核對整批摘要，再確認一次寫入。輸入 `q` 可在選擇途中取消整批匯入。

RYM 匯入會依已綁定的平台 ID 更新既有專輯。首次遇到另一平台時，符合相同藝人、年份與曲序的唯一候選可自動合併。有疑義時選擇合併、新建或跳過。非互動執行會留下待匹配項目，並繼續處理其餘 RYM 頁面。

豆瓣只從自己的短評讀取聆聽日期與 10 分制個人評分。短評第一行可寫 `YYYY.MM.DD`，例如 `2026.08.28`。缺少日期或評分時會列為待填。如果匯入提示「HTML 未包含短評」，請在豆瓣顯示自己的短評，確認能看到日期，再用 SingleFile 儲存整頁並重新匯入。

平均評分、評分人數、榜單、曲風、描述詞及內嵌封面從 RYM 發行頁匯入。重新保存有變動的 RYM 頁面即可更新社群資料。

原檔留在原位。執行 `m i` 掃描 `local/inbox/` 時，仍留有原檔的已刪除專輯可重新匯入。已處理且對應專輯仍在資料庫的 RYM 檔案可補上缺失的內嵌封面，專輯及社群資料會保留。其餘已處理且所有對應專輯都仍在資料庫的檔案會自動跳過。解析或封面處理失敗，以及使用者跳過的頁面，可修正後重跑。`--no-cover` 可略過封面。

## 編輯和刪除

`./m pending`（PowerShell 用 `.\m.cmd pending`）開啟本機聆聽補登頁面，列出所有欠缺個人評分或聆聽日期的聆聽記錄，以及暫無聆聽記錄的專輯和古典唱片。在各行填入已知資料，按「儲存這批補登」一次寫入。沒有聆聽記錄的專輯或唱片填入任一欄便會新增一筆。尚未填完的記錄會繼續留在待補清單。只想查詢可用 `./m pending --list`，在終端以 JSON 列出全部項目。

`m e ALBUM_ID` 開啟只含個人評分、聆聽日期及短評的草稿。評分為 0 至 10，日期為 `YYYY-MM-DD`，清空欄位可填 `null`。可輸入聆聽記錄 ID 直接修改，或用 `--listening new` 新增一筆。文字編輯器透過 `MUSIC_EDITOR` 和 `MUSIC_EDITOR_ARGS` 設定，也可用 `--draft` 建立草稿，再以 `m e --apply 草稿路徑` 套用。新編輯的短評只存於 `local/listening-comments.json`。

`m rm ALBUM_ID` 顯示受影響的聆聽記錄、社群資料和封面，確認後一併刪除。若專輯仍被文章、推介、單曲或風格標註引用，先處理列出的引用。

## 評論與季度推介

`m editorial import "評論 草稿.md"` 可讀取 UTF-8 Markdown 與 YAML front matter。匯入時若找到相似內容，請用 `--key` 選現有草稿、`--target` 選公開評論或用 `--new` 新建。支援 `title`、`subtitle`、`date`、`category`、`tags`、`excerpt`、`slug` 和 `id`，分類為 `modern`、`classical`、`mixed` 或 `essay`。

`m editorial open quarter` 建立季度草稿。草稿 JSON 可選擇展出的專輯與單曲、排列順序、補推薦文字及關聯評論。匯入圖片、設定題圖、預覽與確認公開的完整指令見[維護文件](docs/maintenance.md#評論與季度推介)。公開內容先寫入正式資料，隨下一次 Git 發布上線。

## GitHub Pages 設定與發布

1. 核對目前檔案、提交歷史和授權。公開倉庫的歷史可能包含以前的資料與封面。
2. 在 `config/music.json` 設定 `githubUser` 和遠端名稱。個人站點的 `basePath` 留空，專案站點可填 `/倉庫名`，或用 `MUSIC_BASE_PATH` 設定。
3. 設定 GitHub 的 SSH 或 HTTPS 遠端及驗證方式，啟用 `main`，審查後推送首次程式碼提交。
4. 在 GitHub 倉庫的 Pages 設定選 **GitHub Actions**。 [GitHub Pages 設定](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

日常以 `m status` 檢視狀態，`m diff` 核對正式資料差異，`m sync` 快進同步。`m publish` 會列出候選資料檔、封面及待推送提交，輸入 `y` 後發布。推送成功後依終端提供的 Actions 連結查看部署進度。原有 `npm run sync` 和 `npm run publish` 進階入口也可使用。

- [資料字典](docs/data.md)
- [維護和故障復原](docs/maintenance.md)
- [流派分類維護](docs/genre-taxonomy.md)

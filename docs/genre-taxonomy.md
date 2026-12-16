# 流派分類維護

[家族設定](../data/taxonomy/genre-families.json)記錄英名、繁中譯名、索引色與順序。[流派映射](../data/taxonomy/genre-mapping.json)記錄來源名稱、別名及一個或多個家族。這套分類供現代音樂的流派索引使用。唱片的原始流派標籤仍保存在原資料中。

在專案根目錄使用 `./m`。PowerShell 將範例中的 `./m` 換成 `.\m.cmd`。

| 快捷命令 | 完整命令 | 操作 |
| --- | --- | --- |
| `./m g` 或 `./m g p` | `./m genre pending` | 列出待確認流派與家族建議，包含尚未同步的標籤 |
| `./m g f` | `./m genre families` | 查閱可用的家族 ID、英名和繁中譯名 |
| `./m g set 流派 家族` | `./m genre set 流派 家族` | 依流派名稱、別名或 ID 更新映射 |
| `./m g a` | `./m genre accept` | 預覽並批量確認家族建議 |
| `./m g s` | `./m genre sync` | 將新標籤登記為待確認，保留既有映射 |
| `./m g c` | `./m genre validate` | 校驗家族引用、重複 ID、名稱、別名及分類狀態 |
| `./m g h` | `./m genre help` | 查看用法 |

匯入後可直接執行 `./m g`。若清單顯示 `Jazz Pop` 的建議是 `jazz, pop`，確認後可用一條命令歸入兩個家族。待確認清單已能看到尚未同步的流派，因此可直接執行 `set`。`set` 也會把這次掃描到的其他新標籤登記為待確認。難以判斷的項目可以留在清單中，日後再處理。

```bash
./m g set "Jazz Pop" jazz,pop
./m g c
```

批量處理時執行 `./m g a`，核對列出的流派和家族 ID，輸入 `y` 一次套用。一個流派若有多個建議家族，會一起寫入。已有建議的待確認流派都可參與，包含尚未同步的新標籤。沒有建議的流派留在 `./m g` 的待確認清單。

```bash
./m g a --dry-run  # 只預覽
./m g a            # 顯示清單並詢問確認
./m g a --confirm  # 直接確認整批，可在非互動終端使用
```

`set` 的家族參數是以逗號分隔的完整清單。含空格的流派名稱要加引號。可用 `--families` 取代最後的家族參數，也可以單獨修改別名、譯名或簡介。

```powershell
.\m.cmd g set jazz-funk --families jazz,funk --alias "Jazz Funk" --zh "爵士放克"
.\m.cmd g set "Jazz Pop" --families=
```

- `--families=` 清空家族，讓流派回到待確認。
- 可重複使用 `--alias` 指定完整別名清單，或用 `--clear-aliases` 清空。明確指定為別名的名稱可併入既有流派。若該名稱已有已確認映射或人工補充資料，驗證會提示衝突，請先人工核對。
- `--zh` 和 `--description` 分別設定譯名和人工簡介。可用 `--zh=` 或 `--description=` 清除對應欄位。更新後保留既有 ID。

流派頁使用現有唱片匯出所選來源的原始 `genres`。靜態建構將分類匯出至 `data/genre-taxonomy.json`，並把尚未同步的流派放入「未分類」。分類檔案隨網站原始碼一起提交，GitHub Pages 會在既有建構工作流程中讀取它們。

開發伺服器已啟動時，執行 `./m refresh` 後重新整理瀏覽器。也可用 `./m d` 開啟開發預覽，或用 `./m b` 和 `npm run start` 預覽靜態版。預設入口為 [現代音樂 → 流派](http://127.0.0.1:3001/music/music/pop/#view-genres)。

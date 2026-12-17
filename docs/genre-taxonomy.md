# 流派分類維護

[家族設定](../data/taxonomy/genre-families.json)記錄英文名稱、索引色與順序。[流派映射](../data/taxonomy/genre-mapping.json)記錄來源名稱、別名與家族歸屬。現代音樂的流派與時間演化頁面均顯示英文流派名稱。唱片的原始流派標籤仍保存在原資料中。

家族與映射取自 [2026 年 12 月 13 日的 RYM MusicBee 社群階層](https://github.com/FlakyBlueJay/mb-rym-hierarchy/blob/48fbe4d75798b12d0dab6da8caef5ae5743ce8da/RateYourMusic%20Hierarchy.txt)中的 `Genres` 與 `Scenes & Movements`。映射涵蓋家族下各層的子流派，保留多重歸屬，家族名稱本身也可作為唱片標籤。只出現在 `Uncategorised` 組別的流派會登記為待確認。

在專案根目錄使用 `./m`。PowerShell 將範例中的 `./m` 換成 `.\m.cmd`。

| 快捷命令 | 完整命令 | 操作 |
| --- | --- | --- |
| `./m g` 或 `./m g p` | `./m genre pending` | 列出待確認流派與家族建議，包含尚未同步的標籤 |
| `./m g f` | `./m genre families` | 查閱可用的家族 ID 和英文名稱 |
| `./m g set 流派 家族` | `./m genre set 流派 家族` | 依流派名稱、別名或 ID 更新映射 |
| `./m g a` | `./m genre accept` | 預覽並批量確認家族建議 |
| `./m g s` | `./m genre sync` | 將新標籤登記為待確認，保留既有映射 |
| `./m g c` | `./m genre validate` | 校驗家族引用、重複 ID、名稱、別名及分類狀態 |
| `./m g h` | `./m genre help` | 查看用法 |

匯入後可直接執行 `./m g`，其中會列出尚未同步的流派。家族建議根據名稱比對產生，請先查閱 RYM 的歸屬再套用。`set` 可一次指定多個家族，也會把這次掃描到的其他新標籤登記為待確認。難以判斷的項目可以留在清單中，日後再處理。

```bash
./m g set "Jazz-Funk" jazz,randb-soul-funk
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
.\m.cmd g set jazz-funk --families jazz,randb-soul-funk --alias "Jazz Funk" --zh "爵士放克"
.\m.cmd g set "Jazz Pop" --families=
```

- `--families=` 清空家族，讓流派回到待確認。
- 可重複使用 `--alias` 指定完整別名清單，或用 `--clear-aliases` 清空。明確指定為別名的名稱可併入既有流派。若該名稱已有已確認映射或人工補充資料，驗證會提示衝突，請先人工核對。
- `--zh` 可維護舊有的流派譯名欄位，公開頁面使用英文名稱。`--description` 可設定人工簡介。可用 `--zh=` 或 `--description=` 清除對應欄位。更新後保留既有 ID。

修改流派映射或家族設定後，可用 `./m dt` 核對差異，再執行 `./m p` 確認發布。只有分類變更時也可發布，推送前會驗證流派分類。

流派頁使用現有唱片匯出所選來源的原始 `genres`。GitHub Pages 會在建構時將分類匯出至 `data/genre-taxonomy.json`，並把尚未同步的流派放入「未分類」。

開發伺服器已啟動時，執行 `./m refresh` 後重新整理瀏覽器。也可用 `./m d` 開啟開發預覽，或用 `./m b` 和 `npm run start` 預覽靜態版。預設入口為 [現代音樂 → 流派](http://127.0.0.1:3001/music/music/pop/#view-genres)。

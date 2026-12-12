# 流派分類維護

[家族設定](../data/taxonomy/genre-families.json)記錄英名、繁中譯名、索引色與順序。[流派映射](../data/taxonomy/genre-mapping.json)記錄來源名稱、別名及一個或多個家族。這套分類供 CHROMA 的流派索引使用。唱片的原始流派標籤仍保存在原資料中。

在專案根目錄執行以下命令。

```powershell
node tools/cli/genre-taxonomy.mjs sync
node tools/cli/genre-taxonomy.mjs pending
node tools/cli/genre-taxonomy.mjs validate
```

`sync` 掃描現代音樂全部社群來源的流派標籤，將新名稱加入待確認清單。`pending` 也會列出尚未同步的名稱。它依名稱提供家族建議，須由維護者確認。重複同步會保留既有映射。

`set` 以 `pending` 顯示的 ID 為準。可單獨更新任一欄位。以下範例會更新現有的 Jazz-Funk 映射，僅在確認資料後執行。

```powershell
node tools/cli/genre-taxonomy.mjs set jazz-funk --families jazz,funk --alias "Jazz Funk" --zh "爵士放克"
```

- `--families` 用逗號分隔家族 ID，更新後視為已確認。用 `--families=` 回到待確認。
- 可重複使用 `--alias` 指定完整別名清單，或用 `--clear-aliases` 清空。明確指定為別名的名稱可併入既有流派。若該名稱已有已確認映射或人工補充資料，驗證會提示衝突，請先人工核對。
- `--zh` 和 `--description` 分別設定譯名和人工簡介，可用空值清除。保留既有 ID。
- `validate` 檢查家族引用、重複 ID、名稱、別名及分類狀態。

流派頁使用現有唱片匯出所選來源的原始 `genres`。靜態建構將分類匯出至 `data/genre-taxonomy.json`，並把尚未同步的流派放入「未分類」。分類檔案隨網站原始碼一起提交，GitHub Pages 會在既有建構工作流程中讀取它們。

維護後重新啟動 `npm run dev`，或以 `npm run build` 和 `npm run start` 預覽靜態版。預設入口為 [現代音樂 → 流派](http://127.0.0.1:3001/music/music/pop/#view-genres)。

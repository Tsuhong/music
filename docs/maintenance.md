# 维护和故障恢复

## 架构与迁移

`music` 是根套件。`web/`（`music-web`）是靜態 Next.js 網站，`admin/`（`music-admin`）是綁定 127.0.0.1 的本機應用程式。GUI 和 CLI 使用同一个 `tools/` 存储、匹配和更新入口。`shared/schemas/music.mjs` 校验类型、唯一标识及引用。CI 执行校验、检查、测试和构建。定时任务在同一工作流更新后直接从指定提交构建，Pages 从 `web/out/` 部署。

原始 `data/enriched.json`、`web/public/data/albums.json` 和两处封面的字节备份位于 `local/archive/original-871df1a/`，含原路径与 SHA-256 的 `manifest.json`。相同字节仅保存一份。已有 Git 历史也包含原始文件。原 `web/public/relation-walk/` 的可编辑文件已移至 `web/relation-walk/`，3D bundle 由 esbuild 重建。

首次提交迁移前，需让 Git 取消跟踪旧的生成目录。构建会在原公开路径重建部分文件，所以仅修改 `.gitignore` 无法取消这些已跟踪文件。审查初始工作区后，可在仓库根目录用下列命令将这些目录从索引移除并保留本地生成文件：

```powershell
git rm -r --cached --ignore-unmatch -- web/public/data web/public/covers web/public/relation-walk
git status --short
```

然后审核迁移和旧资产删除并提交。保留归档在 `local/` 或个人备份设备，不要添加到公开仓库。有权使用的图片可以在管理页按新 ID 单独上传。

## 备份和恢复

- 数据读写用单进程锁协调。写入先校验所有表，备份旧快照，再通过同目录临时文件替换 JSON。中途退出留下的事务记录可回滚到写入前。覆盖或移除封面也会备份单文件。
- 查看 `local/backups/`，用 `npm run music -- restore 备份文件名.json --confirm` 重载快照。先停止其他写入；恢复的 JSON 仍需校验，若同时手工备份了封面，应按内部 ID 恢复相应文件并验证。
- 老数据、事务日志和备份缺少新表时，以空表处理。编辑资产随确认公开进入正式封面目录。失去引用的生成 WebP 归入 `local/backups/editorial-assets/`，旧快照恢复时可按哈希重新取回。把该目录和 JSON 备份一起保留。
- 如果异常退出留下锁，关闭相关进程后运行 `npm run music -- recover`。工具会检查登记的进程是否仍存活。若进程号已重用或空锁文件来自初始化中断，先确认所有管理、CLI 与构建进程都已停止，再手动移除 `local/database.lock` 并运行恢复。保留事务和备份文件。
- Git 仅快进同步。远程和本地已分叉时，先保留本地变更和备份，在独立分支解决冲突并校验数据，之后再恢复发布。推送失败时通常会留下已创建的本地数据提交，可核对状态后重新发布。
- 管理服务关闭会尝试停止由它启动的网页预览。若端口已占用，检查已有服务。通过根目录 `npm run dev` 手动运行时，保存数据后可从管理页重新生成静态 JSON。

## 样式和功能

全局基础样式与新页面布局在 `web/styles/`。現代音樂的 CSS 位於 `web/components/pop/`，关系漫游样式在 `web/relation-walk/`，古典列表目前共享 `web/styles/music.css`。修改视觉样式后分别查看移动和桌面宽度。管理界面的布局和样式位于 `admin/ui/`。数据来源和公共字段由 `tools/` 与共享模式管理，年度报告和古典浏览统计由网站模块处理。

現代音樂入口 `music-collection.tsx` 處理資料載入、全域篩選及視圖切換。`album-grid.tsx` 提供各視圖的專輯排序與陳列，`collection-charts.tsx` 處理時長、評分及封面圖表，`theme-baskets.tsx` 管理主題籃子。專輯詳情及其樣式由收藏頁與年度報告共用。收藏頁依序載入基礎、控制項、視圖及主題樣式，維護時應保留此覆蓋順序。

音乐评论和季度推介由 `tools/importers/editorial.mjs` 管理草稿与公开事务，由 `tools/build/editorial-data.mjs` 派生公开数据。草稿、草稿图片和备份都在 Git 忽略的 `local/` 下。正式内容位于 `data/editorial/` 和 `data/pop/tracks.json`，内容图片在 `data/covers/editorial/`。Git 发布核对覆盖这些正式路径。删除评论时，管理页可同时解除季度推介的显式引用。删除季度只删除期刊和推介，音乐库仍保留单曲与唱片。重新构建会清理过期的公开 JSON 和封面。

现有导入验证基于脱敏测试资料。真实豆瓣授权导出、RYM 社群自动源与 GitHub 认证需要各自的配置。没有可用授权源时仍可离线导入。社群源失败时会保留正式数据，Pages 工作流继续使用最近的数据构建。

## 匯入執行環境

在 Node.js 22.13 或更新版本執行 `npm ci`。豆瓣 HTML 和 RYM SingleFile 由 HTML5 解析器 `parse5` 讀取，豆瓣 CSV 由 `csv-parse` 讀取，豆瓣 JSON 由 Node.js 直接讀取。CLI、管理端和社群更新共用同一套輸入驗證及正規化，匯入仍須預覽、核對匹配及確認寫入。RYM 內嵌封面在預覽時檢查格式，正式保存時由既有封面處理程序驗證尺寸、轉為 WebP 並保留備份。

從舊版本升級時，可移除本機 `.env` 裡的 `MUSIC_PYTHON` 設定。舊 `.venv` 和解析快取已退出執行路徑。確認相關程序已停止，且目錄只含可重建的環境或快取後，可自行移除。

## 來源與授權

部分視覺元件源自 RYMVisualizer 的 CHROMA 圖譜。原 RYM 發行頁解析器源自 RYMCrawler（`f8d6412`），遷移以其輸入與輸出契約和合成樣本為基準。關係漫遊的建置產物保留第三方程式庫的授權註解。

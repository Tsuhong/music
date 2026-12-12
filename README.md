# Music 個人音樂檔案

Music 是個人音樂檔案，設有現代音樂與古典音樂專區、本機音樂庫管理工具，以及 GitHub Pages 靜態網站。正式曲庫位於 `data/`。

## 安装与启动

安装 Node.js 22.13+ 和 Git。在仓库根目录运行：

```powershell
npm ci
npm run music -- doctor
npm run validate
npm run admin
```

浏览器访问 <http://localhost:3000/> 打开管理页面。另开一个终端运行 `npm run dev`，访问 <http://localhost:3001/>。当前配置的部署前缀为 `/music`，开发入口会跳转到 <http://localhost:3001/music/music/>。管理页面也可以启动网页预览。Windows 可双击 `start-admin.cmd` 或 `start-web.cmd`。使用 `npm run build` 产生 `web/out/`，再运行 `npm run start` 可预览静态产物。

HTML、CSV 和 RYM SingleFile 导入需要 Python 3.11+ 与仓库锁定的依赖。豆瓣 JSON 导入、网页和管理员浏览无需 Python。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

macOS、Linux 使用 `.venv/bin/python -m pip install -r requirements.txt`。工具优先使用 `.venv`，也可在 `.env` 中配置 `MUSIC_PYTHON` 指向所需的解释器。Windows PowerShell 若禁止 `npm.ps1`，可使用 `npm.cmd`。

## 日常使用

- 在管理页「资料与聆听」中选择数据表。先录入专辑，或按作曲家、作品、录音、唱片的顺序建立古典条目。个人聆听可以直接关联作品、录音或唱片。可以编辑字段、解除人工锁定或筛选待补录。涉及引用的删除会给出错误，可先调整关联。
- 在「导入与更新」中选择文件，查看差异并处理待匹配记录。确认写入后可继续补录。RYM SingleFile 导入预览默认勾选随导入保存内嵌封面，也可取消勾选，导入后再逐张保存。
- 在「同步与发布」中校验并查看本地网页。核对 Git 变更并确认可公开后，才提交并推送当前音乐数据。页面提供通往 Pages 工作流的链接。网页刷新预览前重新生成导出。

### 音乐评论与季度推介

1. 打开管理页的「内容管理」。在「音乐评论」手写、粘贴或读取 UTF-8 的 `.md` 文件。可用 `---` 包围 YAML front matter，支持 `title`、`subtitle`、`date`（写作日期，YYYY-MM-DD）、`category`、`tags`（列表）、`excerpt` 和 `slug`。`id` 可辅助提示已有文章；导入后可编辑字段。分类值为 `modern`、`classical`、`mixed` 或 `essay`。
2. 在 Markdown 预览中为列出的本地图片补齐文件，或上传新图直接插入。可另选题图及图注，并在音乐库中按名称、作者或内部 ID 搜索关联对象。
3. 在「季度推介」选起始年份和季节，填写编者按，并分别添加、排列专辑与单曲。可以复用已有单曲、从专辑曲目建立单曲或手动录入。春为 3–5 月、夏为 6–8 月、秋为 9–11 月、冬为 12 月至次年 2 月末。「2026 冬」从 2026-12-01 到 2027-02-28，归入 2026 年报告。
4. 「保存草稿」只更新本机 `local/drafts/editorial/`。确认预览后点「确认公开」或「确认更新公开版本」，将内容和用到的图片写入正式数据。随后在「同步与发布」重建预览、核对 Git 变更并选择是否推送。已公开内容的后续草稿与公开版本独立。

### 豆瓣和 RYM

从本人授权的豆瓣记录导出 HTML、JSON 或 CSV。手动保存的页面应包含完整条目，分页需分别保存。JSON 支持数组或 `{"records":[...]}`，CSV 表头使用相同字段：

```csv
doubanId,title,artist,reviewId,review,stars
123456789,Synthetic Release,Mock Artist,entry-a,"2024.02.29
8.5",4
```

可用 `url` 代替 `doubanId`。有独立的聆听或评论标识时填 `reviewId`。短评第一行是实际聆听日期，第二行是 10 分制评分。整星评分单独保存为参考。原始短评保存在私有草稿中。需要发布的评论可在管理页明确确认公开。豆瓣授权导出地址可配置为 HTTPS，并可使用可选的 Bearer token。没有可用导出时使用本地文件。

RYM 使用 SingleFile 保存发行页。可以直接导入社群属性、曲目和封面。只有主动选择导入个人评分时，才读取已保存页面上明确显示的个人分数，聆听日期仍待补录。平台 ID 或规范条目链接用于匹配。相似标题作为人工匹配提示。

```powershell
npm run import:douban -- "local/inbox/douban/export.csv"
npm run import:douban -- --remote
npm run import:rym -- "local/inbox/rym/release.html"
npm run music -- review TOKEN --decisions decisions.json
npm run music -- apply TOKEN --confirm --decisions decisions.json
npm run music -- import-cover TOKEN 0 --confirm
npm run update:community -- "local/inbox/rym/release.html"
npm run validate
npm run lint
npm test
npm run build
```

指定文件时可传多个路径。省略时扫描 `local/inbox/douban/` 或 `local/inbox/rym/`。用预览输出的 `token` 替换 `TOKEN`。决定文件是由预览行序号映射至专辑内部 ID、`"new"` 或 `"skip"` 的 JSON 对象。没有待匹配记录可省略决定文件。其他 CLI 命令见 `npm run music -- --help`。

Windows 也可用 `import-rym-singlefile.cmd` 啟動同一個 RYM 匯入預覽命令。

### 社群来源

`npm run update:community` 使用 `MUSIC_COMMUNITY_URL` 指向你有权访问的 HTTPS JSON 导出。可通过环境变量 `MUSIC_COMMUNITY_TOKEN` 提供 Bearer token。也可传入本地 JSON 或 SingleFile 发行页。JSON 接受数组或 `records` 数组，条目格式示例：

```json
{
  "records": [{
    "source": "rym", "platformId": "987654321",
    "rating": 3.75, "scale": 5, "ratingCount": 120,
    "genres": ["Example Genre"], "descriptors": ["example"],
    "ranks": [{"position": 9, "scope": "year", "year": 2024}]
  }]
}
```

只更新已经绑定的平台 ID。缺失属性保留旧值，JSON 中的空列表可清空属性。社群获取失败保留上次成功值，在本地日志和工作流中报告状态。每周工作流使用同一更新命令。需要自行提供实际可访问且获授权的数据源。

## GitHub Pages 初始化

1. 核对本次迁移的文件、删除项、现有提交历史和许可。公开仓库的历史可能包含旧示例数据和封面。确有需要时先准备经审查的历史，再公开仓库。
2. 在 `config/music.json` 填写你的 `githubUser`，个人站点的 `basePath` 留空。项目站点构建可填 `/仓库名` 或设置 `MUSIC_BASE_PATH`。
3. 由你创建或选定 `<GitHub用户名>.github.io` 仓库，配置 SSH 密钥或 Git Credential Manager，然后把选定远程设为 `config/music.json` 中的远程名称。工具接受 GitHub SSH / HTTPS 地址。启用 `main`，审核后完成首次源代码和迁移提交及推送。首次提交应明确移除已跟踪的旧生成文件，见维护文档。
4. GitHub 仓库 Settings → Pages → Source 选择 **GitHub Actions**。需要每周远程更新时，在仓库的 Actions Secrets 中配置 `MUSIC_COMMUNITY_URL` 和可选的 `MUSIC_COMMUNITY_TOKEN`。分支规则需允许工作流提交社群更新。常规推送或手动触发会构建当前 `main`。

日常 CLI 可用 `npm run sync`，`npm run publish` 查看待发布范围，再用 `npm run publish -- --confirm --revision REVISION` 发布。自动同步仅快进。出现本地未提交修改、远程变化或冲突时按明确的状态提示操作。个人站点 Pages 只接收 `web/out/`。

[GitHub Pages 部署设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 维护文档

- [数据字典](docs/data.md)
- [架构、迁移、备份和样式维护](docs/maintenance.md)

視覺元件與發行頁解析器的來源及授權說明見[維護文件](docs/maintenance.md#來源與授權)。

# CHROMA 公开音乐主页

从仓库根目录执行安装和构建：

```sh
npm ci
npm run dev
npm run build
npm run start
```

本地默认使用端口 3001。Windows 可使用根目录的 `start-web.cmd`。Android Termux 可运行 `bash web/deploy-termux.sh`，可用 `PORT` 或 `MODE=production` 调整。Termux 建议在私有主目录检出仓库，以支持依赖的链接和文件权限。

公开页面及数据格式见根目录 README 与 `docs/`。

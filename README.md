# 啥子桌宠 1.2.5

一只住在 Windows 桌面上的东方 Project 同人桌宠。现在分成两只完整独立的运行分支：琪露诺 和 莉莉白。透明无边框，单击说话；右键菜单里有查余额、看屏幕、日程、设置和退出。

两个独立分支：

- `啥子桌宠-琪露诺/`：琪露诺分支，数据在 `%APPDATA%\WhaleGirlPet\`
- `啥子桌宠-莉莉白/`：莉莉白分支，数据在 `%APPDATA%\WhaleGirlPetLily\`

每个分支都有各自的 exe、resources/app、表情包、人设、使用说明和快捷方式，互不覆盖；两只都启动后会在本机后台自动配对。

## 下载与运行

Release 页面提供两个 1.2.4 首次安装包：`cirno-1.2.4.zip`（琪露诺）和 `lily-1.2.4.zip`（莉莉白），各自是完整分支包（含表情包）。按你要的那只下载解压。已经装过旧版的，可以在设置里点「检查更新」到 1.2.5；1.2.5 是增量更新，沿用 1.2.4 安装包，不另发新 zip。

解压后双击 `啥子桌宠.exe` 即可运行，免安装、免 Node。系统要求：Windows 10 / 11 x64。

## 自动更新（按分支分开）

本仓库同时是这个版本的更新源。从 1.2.2 起两个分支各有自己的清单，不会互相覆盖：

- 琪露诺：`dist/manifest.json` — `dist/app/`、`dist/native/`、`dist/使用说明.txt`、`dist/琪露诺表情包/ANIM_Lurk-*.webp`
- 莉莉白：`dist/lily/manifest.json` — `dist/lily/app/`、`dist/lily/native/`、`dist/lily/使用说明.txt`、`dist/lily/莉莉白表情包/ANIM_Lurk-*.webp`

客户端会从 Gitee、gh-proxy、GitHub raw 中取版本号最新的清单，按文件 sha256 增量替换。人设卡（persona*.md）永远不通过更新覆盖。

> Releases 里的 zip 是首次安装用；已经装好旧版的用户直接在设置里点「检查更新」即可。

## 数据位置

- 琪露诺：配置 / 聊天记录 / 人设卡 / 记忆在 `%APPDATA%\WhaleGirlPet\`
- 莉莉白：配置 / 聊天记录 / 人设卡 / 记忆在 `%APPDATA%\WhaleGirlPetLily\`
- 自动配对用的临时文件在 `%APPDATA%\WhaleGirlPetDuo\`（只存在本机）
- 人设卡可以自己改，改完重启对应分支生效

## 说明

- 东方 Project 二次创作，非官方作品
- 详细说明见两个分支各自的 `使用说明.txt`

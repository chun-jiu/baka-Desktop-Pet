# 啥子桌宠 1.2.0

一只住在 Windows 桌面上的琪露诺同人桌宠（东方 Project 二创）。透明无边框，单击说话，右键菜单里查余额、看屏幕、日程、设置和退出。

## 下载与运行

到 **Releases** 页面下载 `1.2.0.zip`（主程序 + 必需的表情包，一个包搞定）。

解压后目录结构：

```
啥子桌宠1.2.0\
  啥子桌宠.exe
  使用说明.txt
  resources\
  琪露诺表情包\
```

双击 `啥子桌宠.exe` 即可运行，免安装、免 Node。

系统要求：Windows 10 / 11 x64。

## 自动更新

本仓库同时是更新源：

- `dist/manifest.json` — 版本与逐文件 sha256
- `dist/app/`、`dist/native/`、`dist/使用说明.txt`、`dist/琪露诺表情包/ANIM_Lurk-*.webp`

客户端会从 Gitee、gh-proxy、GitHub raw 中取版本号最新的清单，按文件替换，不需要重新下载整个程序。

> Releases 里的两个 zip 是首次安装用；已经装好旧版的用户直接在设置里点「检查更新」即可。

## 数据位置

- 配置 / 聊天记录 / 人设卡：`%APPDATA%\WhaleGirlPet\`
- 人设卡可以自己改，改完重启生效

## 说明

- 东方 Project 二次创作，非官方作品
- 表情素材版权归原作者，仅供个人使用

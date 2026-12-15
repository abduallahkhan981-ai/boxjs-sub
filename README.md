# le 的 Loon 插件和 BoxJs 订阅

这个仓库放我自己用的 Loon 签到插件（自制版）和 BoxJs / Relay 订阅。插件文件位置不要挪，Loon 和 Relay 里存的是这里的链接，挪了就失效。

## 乐蛙每日签到（自制版）

乐蛙 Emby（`ue2.taotu.ink`）每天签到领积分，100~120 分。账号密码在 Relay 里填，不用抓 Cookie、不用开 MITM。

- Loon 插件：`https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-lewa/LeWaCheckin.plugin`
- Relay 订阅：`https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-lewa/lewa-boxjs.json`
- 详细说明：[loon-lewa/README.md](loon-lewa/README.md)

版本用处：

- 自制版 v1：第一版，账号密码填在 Loon 插件页。已不用。
- 自制版 v2：改成搭配 Relay，账号密码在 Relay 里填。已不用。
- 自制版 v3（现在用的）：手动测试改成开关，打开后 1 分钟内真跑一次并弹通知；加了乐蛙青蛙图标；失败 1 小时后自动再试，不锁死一整天。

## 法拉利每日签到（自制版）

法拉利机场（`pop67xra.faalaa.cc`）每天签到领流量，领到的 MB 加到当前套餐。邮箱密码在 Relay 里填，不用抓 Token、不用开 MITM。套餐要在有效期内、且绑定 Telegram 小助手才能签到。

- Loon 插件：`https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-falali/FalaliCheckin.plugin`
- Relay 订阅：`https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-falali/falali-boxjs.json`
- 详细说明：[loon-falali/README.md](loon-falali/README.md)

版本用处：

- 自制版 v1（现在用的）：搭配 Relay，邮箱密码自动登录拿新 Token，手动测试开关，失败 1 小时后自动再试。

## BoxJs 订阅

- `boxjs.json`：原来的 BoxJs 订阅合集，Relay / BoxJs 里添加这个链接用。位置不要挪。

## 我其他仓库是干啥的

GitHub 仓库名不能用中文，所以名字是英文，介绍写中文：

- `boxjs-sub`（本仓，公开）：Loon 签到插件和 BoxJs 订阅，正在用。
- `cyrillic-write-v1`（私有）：西里尔蒙古文字母手写练习 App 的正式版，打 IPA 发版用。
- `cyrillic-ui-preview`（私有）：同一个 App 的 UI 原型，改界面先在这改，确认后才进正式版，不发版。
- `cyrillic-write-content`（公开）：App 的题库 `content.json`，App 联网拉新词靠它，公开是因为 App 要直接读。
- `cyrillic-write-app`（私有）：最早的 App 仓，早期存档，正式版已挪到 `cyrillic-write-v1`。
- `planet60fps`（私有）：星布谷地 60 帧插件。
- `danmu_api`（公开）：fork 的弹幕 API 项目，里面存着以前改的比价脚本，存档用。

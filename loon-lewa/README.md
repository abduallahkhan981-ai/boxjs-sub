# 乐蛙每日签到（自制版，搭配 Relay）

乐蛙 `ue2.taotu.ink` 自动签到。账号密码在 Relay 里填，不用抓 Cookie、不用开 MITM。

## 安装（两处）

1. Loon → 配置 → 插件 → 右上角 + → 粘贴插件地址 → 保存：

```
https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-lewa/LeWaCheckin.plugin
```

2. Relay → 订阅 → 添加订阅 → 粘贴这个地址：

```
https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-lewa/lewa-boxjs.json
```

前提：Loon 里已装 BoxJs 插件且 Loon 保持开启（Relay 靠它读写数据）。

## 使用

1. Relay → 乐蛙每日签到（自制版）→ 填**乐蛙账号、密码** → 保存
2. 回 Loon 插件页，打开「手动测试签到」开关，1 分钟内等通知，看到通知后关掉开关
3. 回 Relay 刷新，能看到 `session_id` 和「上次签到结果」被自动写入，就说明整条链通了

之后每天 09:05 自动签到（Relay 里可开自定义时间）；失败 1 小时后自动再试，不锁死一整天。早上 Loon 没开，中午打开也会补签。

## 说明

- 账号密码优先读 Relay 里填的；Relay 没填时才用 Loon 插件页的兜底栏。
- 账号密码只存在手机本地，脚本只把它们发给乐蛙官网 `ue2.taotu.ink` 登录。
- 旧的 Crack22 版乐蛙插件请关掉或删掉，避免两个插件重复签到、重复弹窗。
- 以前在 Relay 旧版「乐蛙每日签到」里填的账号密码是同一组键，新版直接沿用，不用重填；但新订阅里只有账号、密码、时间、结果这几项，没有旧版的多账号和随机时间。

- 自动兑换：爆米花够 15 个时，签到后自动换半月卡，每天最多一次；半月卡涨价超过 15 爆米花则不换并通知手动换。

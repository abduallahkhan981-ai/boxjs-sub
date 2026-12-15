# 乐蛙每日签到（自制版）

乐蛙 `ue2.taotu.ink` 自动签到，简化版。不用 BoxJs、不用 Relay、不用抓 Cookie、不用开 MITM。

## 安装

Loon → 配置 → 插件 → 右上角 + → 粘贴插件地址 → 保存：

```
https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-lewa/LeWaCheckin.plugin
```

## 使用（只有三步）

1. 打开刚装的「乐蛙每日签到（自制版）」插件页
2. 填乐蛙账号、密码，保存
3. 点插件页下面的「手动测试签到」，等通知：签到成功 / 今日已签到 / 失败原因

之后每天 09:05 自动签到；早上失败或 Loon 没开，晚上 21:05 自动补签一次。Loon 需要保持开启。

## 说明

- 账号密码只存在手机本地的插件参数里，脚本只把它们发给乐蛙官网 `ue2.taotu.ink` 登录。
- 插件页没填账号密码时，会沿用以前 BoxJs 里填过的 `embypulse1_username` / `embypulse1_password`。
- 签到失败不会锁死一整天，晚上会自动再试；手动测试永远真跑，点了必有通知结果。
- 旧的 Crack22 版乐蛙插件请关掉或删掉，避免两个插件重复签到、重复弹窗。

# 法拉利每日签到（自制版，搭配 Relay）

法拉利 `pop67xra.faalaa.cc` 每日签到领流量。邮箱密码在 Relay 里填，不用抓 Token、不用开 MITM。

## 安装（两处）

1. Loon → 配置 → 插件 → 右上角 + → 粘贴插件地址 → 保存：

```
https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-falali/FalaliCheckin.plugin
```

2. Relay → 订阅 → 添加订阅 → 粘贴这个地址：

```
https://raw.githubusercontent.com/abduallahkhan981-ai/boxjs-sub/main/loon-falali/falali-boxjs.json
```

前提：Loon 里已装 BoxJs 插件且 Loon 保持开启（Relay 靠它读写数据）。

## 使用

1. Relay → 法拉利每日签到（自制版）→ 填**邮箱、密码** → 保存（以前旧版里填过的是同一组键，会自动沿用）
2. 回 Loon 插件页，打开「手动测试签到」开关，1 分钟内等通知，看到通知后关掉开关
3. 回 Relay 刷新，能看到 Token 和「上次签到结果」被自动写入，就说明整条链通了

之后每天 09:05 自动签到（Relay 里可开自定义时间）；失败 1 小时后自动再试，不锁死一整天。早上 Loon 没开，中午打开也会补签。

## 说明

- 邮箱密码优先读 Relay 里填的；Relay 没填时才用 Loon 插件页的兜底栏。
- 每次签到都重新登录拿新 Token，Token 过期不用管、不用重新抓。
- 旧的 Crack22 版法拉利插件请关掉或删掉，避免两个插件重复签到、重复弹窗。

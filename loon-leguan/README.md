# 乐观每日签到（自制版）

乐观 embyyh.dijia.de 每日签到 +90~130 积分，简化复刻自许諾 Crack22 原版，搭配 Relay 用，不用抓 Cookie、不用 MITM。

- Loon 插件：LeGuanCheckin.plugin
- Relay 订阅：leguan-boxjs.json（填账号密码保存）
- 每天 09:05 自动签，失败 1 小时后重试

- 积分够 700 自动换 7 天续期（商品 ID 从商城配置动态查，价格超 700 不换只通知，每天最多一次）

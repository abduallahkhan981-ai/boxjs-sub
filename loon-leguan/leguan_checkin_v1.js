// 乐观每日签到（自制版，搭配 Relay / BoxJs）+ 积分够700自动换7天
// 账号密码在 Relay 里填：乐观每日签到（自制版）→ 账号 / 密码 → 保存。
// Relay 没填时，才用插件页 Argument 里填的账号密码兜底。
// 不用抓 Cookie、不用开 MITM。登录后 session_id 和签到结果会写回 Relay 里能看到。
const SITE = "https://embyyh.dijia.de";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DONE_KEY = "leguan_simple_done_date";
const TRY_KEY = "leguan_simple_last_try";
const RESULT_KEY = "leguan_simple_last_result";
const MANUAL_FIRED_KEY = "leguan_simple_manual_fired";
const REDEEM_DONE_KEY = "leguan_simple_redeem_done_date";
const REDEEM_NOTICE_KEY = "leguan_simple_redeem_notice_date";

function arg(name) {
  try {
    if (typeof $argument === "object" && $argument && $argument[name] != null) {
      return String($argument[name]).trim();
    }
  } catch (e) {}
  return "";
}
function store(k) {
  try { return ($persistentStore.read(k) || "").toString().trim(); } catch (e) { return ""; }
}
function save(k, v) { try { $persistentStore.write(String(v), k); } catch (e) {} }
function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function nowStr() {
  const d = new Date();
  return todayStr() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
function isManual() {
  try { return typeof $script !== "undefined" && $script.name && $script.name.indexOf("手动") !== -1; }
  catch (e) { return false; }
}
function isTrue(v) { return v === true || v === "true" || v === 1 || v === "1"; }
function targetMin() {
  // Relay 里开了自定义时间就按那个时间，没开/填错按 09:05
  if (isTrue(store("embypulse2_time_enabled"))) {
    const m = store("embypulse2_time").match(/^(\d{1,2}):(\d{1,2})$/);
    if (m) {
      const h = +m[1], mi = +m[2];
      if (h <= 23 && mi <= 59) return h * 60 + mi;
    }
  }
  return 9 * 60 + 5;
}
function notify(title, body) {
  save(RESULT_KEY, nowStr() + " " + title + "：" + body);
  $notification.post("乐观签到", title, body);
}
function parseJson(d) { try { return JSON.parse(d); } catch (e) { return null; } }
function extractSession(resp) {
  if (!resp || !resp.headers) return "";
  let v = resp.headers["Set-Cookie"] || resp.headers["set-cookie"] || resp.headers["SET-COOKIE"] || "";
  if (Array.isArray(v)) v = v.join("\n");
  const m = String(v).match(/session_id=([^;,\s]+)/);
  return m ? m[1] : "";
}

// Relay 优先，插件页兜底
const username = store("embypulse2_username") || arg("username");
const password = store("embypulse2_password") || arg("password");
const manual = isManual();
const now = new Date();
const nowMin = now.getHours() * 60 + now.getMinutes();

// 手动测试开关：打开后 1 分钟内只跑一次，看到通知后关掉开关；
// 关掉后自动脚本会清掉标记，下次打开还能再测。
if (!manual && !isTrue(arg("manualRun"))) save(MANUAL_FIRED_KEY, "");
if (manual && store(MANUAL_FIRED_KEY) === "1") {
  $done({});
} else if (!manual && store(DONE_KEY) === todayStr()) {
  $done({}); // 今天已签成功，自动跑安静跳过
} else if (!manual && nowMin < targetMin()) {
  $done({}); // 还没到签到时间
} else if (!manual && store(TRY_KEY) && Date.now() - (+store(TRY_KEY) || 0) < 60 * 60 * 1000) {
  $done({}); // 刚失败过，1 小时内不重复试、不重复弹窗
} else if (!username || !password) {
  if (manual) { save(MANUAL_FIRED_KEY, "1"); notify("还没填账号密码", "打开 Relay → 乐观每日签到（自制版）→ 填账号和密码 → 保存，关掉手动测试开关再重新打开。"); }
  $done({});
} else {
  if (manual) save(MANUAL_FIRED_KEY, "1");
  save(TRY_KEY, Date.now());
  login(0);
}

function login(retry) {
  $httpClient.post({
    url: SITE + "/api/requests/auth",
    headers: { "Content-Type": "application/json", "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA },
    body: JSON.stringify({ username: username, password: password })
  }, function (error, response, data) {
    const r = parseJson(data);
    if (error || !r) {
      if (retry < 1) return login(retry + 1);
      notify("签到失败", "连不上乐观网站：" + (error || ("HTTP " + (response && response.status))) + "。检查 Loon 是否开启。1 小时后自动再试。");
      return $done({});
    }
    if (r.status !== "success") {
      notify("登录失败", (r.message || "账号或密码不对") + "。去 Relay 核对账号密码。");
      return $done({});
    }
    const sessionId = extractSession(response);
    if (!sessionId) {
      notify("登录成功但没拿到 session_id", "网站返回变了，把这条通知截图发我，我来改脚本。");
      return $done({});
    }
    save("embypulse2_session_id", sessionId); // 写回 Relay，能看见
    checkin(sessionId, 0);
  });
}

function checkin(sessionId, retry) {
  const h = { "Cookie": "session_id=" + sessionId, "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  $httpClient.get({ url: SITE + "/api/user/points/info", headers: h }, function (e1, r1, d1) {
    const info = parseJson(d1);
    if (info && info.status === "success" && info.data && info.data.has_checked_in) {
      save(DONE_KEY, todayStr());
      notify("今日已签到", "当前积分 " + info.data.points + "，不用重复签。");
      return afterCheckin(sessionId);
    }
    $httpClient.post({ url: SITE + "/api/user/points/checkin", headers: h, body: "" }, function (e2, r2, d2) {
      const res = parseJson(d2);
      if (res && res.status === "success" && res.data) {
        save(DONE_KEY, todayStr());
        notify("签到成功", "+" + (res.data.reward || 0) + " 积分，当前 " + (res.data.balance != null ? res.data.balance : ""));
        return afterCheckin(sessionId);
      } else if (res && res.message && (res.message.indexOf("签到成功") !== -1 || res.message.indexOf("抽中") !== -1)) {
        save(DONE_KEY, todayStr());
        notify("签到成功", res.message);
        return afterCheckin(sessionId);
      } else if (res && res.message && res.message.indexOf("已经签到") !== -1) {
        save(DONE_KEY, todayStr());
        notify("今日已签到", "今天已经签过了。");
        return afterCheckin(sessionId);
      } else if ((e2 || !res) && retry < 1) {
        return checkin(sessionId, retry + 1);
      } else {
        // 失败不写 DONE_KEY，不锁死；1 小时后自动再试
        notify("签到失败", ((res && res.message) || e2 || ("HTTP " + (r2 && r2.status))) + "。1 小时后自动再试。");
      }
      $done({});
    });
  });
}

// 自动兑换：积分 >=700 时换 7 天续期（每天最多换一次）。
// 商品 ID 不写死：从 /api/user/points/info 返回的 config.store_items 里
// 动态找 type=renew 且 val=7 的商品，cost 超过 700 就不换、只通知，防站方改价误扣。
function afterCheckin(sessionId) {
  const h = { "Cookie": "session_id=" + sessionId, "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  $httpClient.get({ url: SITE + "/api/user/points/info", headers: h }, function (e, r, d) {
    const info = parseJson(d);
    const data = info && info.data;
    const points = data && data.points != null ? +data.points : null;
    if (points == null || points < 700 || store(REDEEM_DONE_KEY) === todayStr()) {
      return fetchInfo(sessionId, points);
    }
    let items = data.config && data.config.store_items;
    if (typeof items === "string") { try { items = JSON.parse(items); } catch (err) { items = []; } }
    if (!Array.isArray(items)) items = [];
    const item = items.filter(function (x) { return x && x.type === "renew" && +x.val === 7; })[0];
    if (!item || !item.id || !(+item.cost > 0) || +item.cost > 700 || +item.cost > points) {
      if (store(REDEEM_NOTICE_KEY) !== todayStr()) {
        save(REDEEM_NOTICE_KEY, todayStr());
        notify("积分够700但没自动兑换", !item
          ? "当前积分 " + points + "，商城里没找到 7 天续期商品，请手动去网页兑换。"
          : "当前积分 " + points + "，7 天商品要 " + item.cost + " 积分（超过700上限），请手动确认。");
      }
      return fetchInfo(sessionId, points);
    }
    $httpClient.post({
      url: SITE + "/api/user/points/redeem",
      headers: Object.assign({ "Content-Type": "application/json" }, h),
      body: JSON.stringify({ item_id: item.id })
    }, function (e2, r2, d2) {
      const res = parseJson(d2);
      if (res && res.status === "success") {
        save(REDEEM_DONE_KEY, todayStr());
        notify("自动兑换成功", "花 " + item.cost + " 积分换 7 天，" + (res.message || "") + " 剩余积分约 " + (points - item.cost) + "。");
        return fetchInfo(sessionId, points - item.cost);
      }
      // 兑换失败不锁死签到，明天签到后会再试；当天不重复弹窗刷屏靠手动开关控制
      notify("自动兑换失败", ((res && res.message) || e2 || ("HTTP " + (r2 && r2.status))) + "。积分 " + points + " 还在，明天会自动再试，也可手动去网页换。");
      return fetchInfo(sessionId, points);
    });
  });
}

function fetchInfo(sessionId, points) {
  const h = { "Cookie": "session_id=" + sessionId, "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  $httpClient.get({ url: SITE + "/api/requests/check", headers: h }, function (e, r, d) {
    const finish = function (pts) {
      try {
        const body = parseJson(d) || {};
        const u = body.user || body.data || body;
        const exp = u.expire_date || u.expireDate || u.membershipExpiry || u.expireAt;
        let days = null;
        if (exp && exp !== "永久") {
          const t = typeof exp === "number" ? (exp < 1e12 ? exp * 1000 : exp) : Date.parse(exp);
          if (t) days = Math.max(0, Math.ceil((t - Date.now()) / 86400000));
        }
        const parts = [];
        if (days != null) parts.push("剩" + days + "天");
        else if (exp === "永久") parts.push("永久");
        if (pts != null) parts.push("积分" + pts);
        if (parts.length) save("leguan_simple_info", parts.join(" · "));
      } catch (err) {}
      $done({});
    };
    if (points != null) return finish(points);
    $httpClient.get({ url: SITE + "/api/user/points/info", headers: h }, function (e2, r2, d2) {
      const i = parseJson(d2);
      finish(i && i.data && i.data.points != null ? i.data.points : null);
    });
  });
}

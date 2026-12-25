// 乐蛙每日签到（自制版，搭配 Relay / BoxJs）+ 爆米花够15自动换半月卡
// 账号密码在 Relay 里填：乐蛙每日签到（自制版·新架构）→ 账号 / 密码 → 保存。
// Relay 没填时，才用插件页 Argument 里填的账号密码兜底。
// 不用抓 Cookie、不用开 MITM。登录后 session_id 和签到结果会写回 Relay 里能看到。
const SITE = "https://fp.taotu.ink";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DONE_KEY = "lewa_simple_done_date";
const TRY_KEY = "lewa_simple_last_try";
const RESULT_KEY = "lewa_simple_last_result";
const MANUAL_FIRED_KEY = "lewa_simple_manual_fired";
const REDEEM_DONE_KEY = "lewa_simple_redeem_done_date";
const REDEEM_NOTICE_KEY = "lewa_simple_redeem_notice_date";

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
  if (isTrue(store("embypulse1_time_enabled"))) {
    const m = store("embypulse1_time").match(/^(\d{1,2}):(\d{1,2})$/);
    if (m) {
      const h = +m[1], mi = +m[2];
      if (h <= 23 && mi <= 59) return h * 60 + mi;
    }
  }
  return 9 * 60 + 5;
}
function notify(title, body) {
  save(RESULT_KEY, nowStr() + " " + title + "：" + body);
  $notification.post("乐蛙签到", title, body);
}
function parseJson(d) { try { return JSON.parse(d); } catch (e) { return null; } }
function extractCookie(resp) {
  if (!resp || !resp.headers) return "";
  let v = resp.headers["Set-Cookie"] || resp.headers["set-cookie"] || resp.headers["SET-COOKIE"] || "";
  if (Array.isArray(v)) v = v.join("\n");
  const pairs = [];
  String(v).split(/\n|,(?=\s*[A-Za-z0-9_-]+=)/).forEach(function (part) {
    const m = part.trim().match(/^([A-Za-z0-9_-]+)=([^;]*)/);
    if (m && ["path","expires","max-age","domain","samesite"].indexOf(m[1].toLowerCase()) === -1) pairs.push(m[1] + "=" + m[2]);
  });
  return pairs.join("; ");
}

// Relay 优先，插件页兜底
const username = store("embypulse1_username") || arg("username");
const password = store("embypulse1_password") || arg("password");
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
  if (manual) { save(MANUAL_FIRED_KEY, "1"); notify("还没填账号密码", "打开 Relay → 乐蛙每日签到（自制版·新架构）→ 填账号和密码 → 保存，关掉手动测试开关再重新打开。"); }
  $done({});
} else {
  if (manual) save(MANUAL_FIRED_KEY, "1");
  save(TRY_KEY, Date.now());
  login(0);
}

function login(retry) {
  $httpClient.post({
    url: SITE + "/api/auth/login",
    headers: { "Content-Type": "application/json", "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA },
    body: JSON.stringify({ username: username, password: password })
  }, function (error, response, data) {
    const r = parseJson(data);
    if (error || !r || (response && response.status >= 400)) {
      if (retry < 1) return login(retry + 1);
      notify("签到失败", "连不上乐蛙网站：" + (error || ("HTTP " + (response && response.status))) + "。检查 Loon 是否开启。1 小时后自动再试。");
      return $done({});
    }
    if (r.success === false || r.authenticated === false) {
      notify("登录失败", (r.message || "账号或密码不对") + "。去 Relay 核对账号密码。");
      return $done({});
    }
    const cookie = extractCookie(response);
    save("embypulse1_session_id", cookie ? "已登录" : "已登录(无Cookie)"); // 写回 Relay，能看见
    checkin(cookie, 0);
  });
}

function checkin(cookie, retry) {
  const h = { "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  if (cookie) h["Cookie"] = cookie;
  $httpClient.post({ url: SITE + "/api/auth/sign-in", headers: h, body: "" }, function (e2, r2, d2) {
      const res = parseJson(d2);
      if (res && res.success) {
        save(DONE_KEY, todayStr());
        notify("签到成功", "连续签到 " + (res.streak != null ? res.streak : "?") + " 天，爆米花 " + (res.popcorn != null ? res.popcorn : "?"));
        return afterCheckin(cookie, res.popcorn);
      } else if (res && res.message && (res.message.indexOf("已签到") !== -1 || res.message.indexOf("已经签到") !== -1)) {
        save(DONE_KEY, todayStr());
        notify("今日已签到", "今天已经签过了。");
        return afterCheckin(cookie, null);
      } else if ((e2 || !res) && retry < 1) {
        return checkin(cookie, retry + 1);
      } else {
        // 失败不写 DONE_KEY，不锁死；1 小时后自动再试
        notify("签到失败", ((res && res.message) || e2 || ("HTTP " + (r2 && r2.status))) + "。1 小时后自动再试。");
      }
      $done({});
  });
}

function fetchInfo(cookie, popcorn) {
  const h = { "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  if (cookie) h["Cookie"] = cookie;
  $httpClient.get({ url: SITE + "/api/auth/me", headers: h }, function (e, r, d) {
    try {
      const body = parseJson(d) || {};
      const u = body.user || body.data || body;
      const exp = u.membershipExpiry || u.membership_expiry || u.expireAt || u.expired_at;
      const pop = popcorn != null ? popcorn : (u.popcorn != null ? u.popcorn : null);
      let days = null;
      if (exp) {
        const t = typeof exp === "number" ? (exp < 1e12 ? exp * 1000 : exp) : Date.parse(exp);
        if (t) days = Math.max(0, Math.ceil((t - Date.now()) / 86400000));
      }
      const parts = [];
      if (days != null) parts.push("剩" + days + "天");
      if (pop != null) parts.push("爆米花" + pop);
      if (parts.length) save("lewa_simple_info", parts.join(" · "));
    } catch (err) {}
    $done({});
  });
}

// 自动兑换：爆米花 >=15 时换半月卡（每天最多换一次）。
// 动态找商城里名字含「半月」、爆米花付款、价格不超过 15 的会员商品，涨价就不换、只通知。
function afterCheckin(cookie, popcorn) {
  if (store(REDEEM_DONE_KEY) === todayStr()) return fetchInfo(cookie, popcorn);
  const h = { "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  if (cookie) h["Cookie"] = cookie;
  $httpClient.get({ url: SITE + "/api/shop", headers: h }, function (e, r, d) {
    const shop = parseJson(d);
    if (!shop || !shop.wallet) return fetchInfo(cookie, popcorn);
    const pop = shop.wallet.popcorn != null ? shop.wallet.popcorn : popcorn;
    if (pop == null || pop < 15) return fetchInfo(cookie, pop);
    const items = shop.items || [];
    let item = null;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const price = parseFloat(String(it.priceText || "").replace(/[^0-9.]/g, ""));
      if (it.name && it.name.indexOf("半月") !== -1 && it.payMethod !== "balance" && price <= 15) { item = it; break; }
    }
    if (!item) {
      if (store(REDEEM_NOTICE_KEY) !== todayStr()) {
        save(REDEEM_NOTICE_KEY, todayStr());
        notify("爆米花够了但没自动换", "商城里没找到 15 爆米花以内的半月卡，可能改价了，去商城手动看一下。");
      }
      return fetchInfo(cookie, pop);
    }
    const hh = { "Content-Type": "application/json", "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
    if (cookie) hh["Cookie"] = cookie;
    $httpClient.post({ url: SITE + "/api/shop", headers: hh, body: JSON.stringify({ itemId: item.id }) }, function (e2, r2, d2) {
      const res = parseJson(d2);
      if (res && !res.error && (r2 == null || r2.status < 400)) {
        save(REDEEM_DONE_KEY, todayStr());
        const left = res.wallet && res.wallet.popcorn != null ? res.wallet.popcorn : pop - 15;
        notify("自动兑换成功", "15 爆米花换了半月卡，剩余爆米花 " + left + "。");
        return fetchInfo(cookie, left);
      }
      notify("自动兑换失败", ((res && res.error) || e2 || ("HTTP " + (r2 && r2.status))) + "。明天签到后再试，也可以去商城手动换。");
      fetchInfo(cookie, pop);
    });
  });
}

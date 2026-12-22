// 法拉利每日签到（自制版，搭配 Relay / BoxJs）
// 邮箱密码在 Relay 里填：法拉利每日签到（自制版）→ 邮箱 / 密码 → 保存。
// Relay 没填时，才用插件页 Argument 里填的兜底。
// 不用抓 Token、不用开 MITM。每次自动登录拿新 Token，写回 Relay 能看到。
const API = "https://pop67xra.faalaa.cc/api/v1";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DONE_KEY = "falali_simple_done_date";
const TRY_KEY = "falali_simple_last_try";
const RESULT_KEY = "falali_simple_last_result";
const MANUAL_FIRED_KEY = "falali_simple_manual_fired";

function arg(name) {
  try {
    if (typeof $argument === "object" && $argument && $argument[name] != null) return String($argument[name]).trim();
  } catch (e) {}
  return "";
}
function store(k) { try { return ($persistentStore.read(k) || "").toString().trim(); } catch (e) { return ""; } }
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
  if (isTrue(store("falali_time_enabled"))) {
    const m = store("falali_time").match(/^(\d{1,2}):(\d{1,2})$/);
    if (m && +m[1] <= 23 && +m[2] <= 59) return (+m[1]) * 60 + (+m[2]);
  }
  return 9 * 60 + 5;
}
function notify(title, body) {
  save(RESULT_KEY, nowStr() + " " + title + "：" + body);
  $notification.post("法拉利签到", title, body);
}
function parseJson(d) { try { return JSON.parse(d); } catch (e) { return null; } }

const email = store("falali_username") || arg("username");
const password = store("falali_password") || arg("password");
const manual = isManual();
const now = new Date();
const nowMin = now.getHours() * 60 + now.getMinutes();

if (!manual && !isTrue(arg("manualRun"))) save(MANUAL_FIRED_KEY, "");
if (manual && store(MANUAL_FIRED_KEY) === "1") {
  $done({});
} else if (!manual && store(DONE_KEY) === todayStr()) {
  $done({});
} else if (!manual && nowMin < targetMin()) {
  $done({});
} else if (!manual && store(TRY_KEY) && Date.now() - (+store(TRY_KEY) || 0) < 60 * 60 * 1000) {
  $done({});
} else if (!email || !password) {
  if (manual) { save(MANUAL_FIRED_KEY, "1"); notify("还没填邮箱密码", "打开 Relay → 法拉利每日签到（自制版）→ 填邮箱和密码 → 保存，关掉手动测试开关再重新打开。"); }
  $done({});
} else {
  if (manual) save(MANUAL_FIRED_KEY, "1");
  save(TRY_KEY, Date.now());
  login(0);
}

function login(retry) {
  $httpClient.post({
    url: API + "/passport/auth/login",
    headers: { "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA },
    body: JSON.stringify({ email: email, password: password })
  }, function (error, response, data) {
    const body = parseJson(data);
    if (error || !body) {
      if (retry < 1) return login(retry + 1);
      notify("签到失败", "连不上法拉利网站：" + (error || ("HTTP " + (response && response.status))) + "。检查 Loon 是否开启。1 小时后自动再试。");
      return $done({});
    }
    const token = body.data && body.data.auth_data;
    if (body.status !== "success" || !token) {
      notify("登录失败", (body.message || "邮箱或密码不对") + "。去 Relay 核对邮箱密码。");
      return $done({});
    }
    save("falali_token", token);
    checkStatus(token, 0);
  });
}

function checkStatus(token, retry) {
  const h = { "Authorization": token, "Accept": "application/json", "User-Agent": UA };
  $httpClient.get({ url: API + "/user/falali-checkin", headers: h }, function (e, r, d) {
    const body = parseJson(d);
    if (e || !body) {
      if (retry < 1) return checkStatus(token, retry + 1);
      notify("签到失败", "查询签到状态失败：" + (e || ("HTTP " + (r && r.status))) + "。1 小时后自动再试。");
      return $done({});
    }
    const st = body.data;
    if (body.status === "fail" || !st) {
      notify("签到失败", body.message || "签到状态为空，可能不符合签到条件。");
      return $done({});
    }
    if (st.eligible === false) {
      notify("签到失败", "当前不符合签到条件。");
      return $done({});
    }
    if (st.checked_today) {
      save(DONE_KEY, todayStr());
      notify("今日已签到", "今天已领 " + (st.today_mb != null ? st.today_mb : "?") + " MB 流量。");
      return fetchInfo(token);
    }
    claim(token, 0);
  });
}

function claim(token, retry) {
  $httpClient.post({
    url: API + "/user/falali-checkin",
    headers: { "Authorization": token, "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA },
    body: "{}"
  }, function (e, r, d) {
    const body = parseJson(d);
    if (body && body.status === "success" && body.data) {
      save(DONE_KEY, todayStr());
      notify("签到成功", "领到 " + (body.data.mb != null ? body.data.mb : "?") + " MB 流量。");
      return fetchInfo(token);
    } else if ((e || !body) && retry < 1) {
      return claim(token, retry + 1);
    } else {
      notify("签到失败", ((body && body.message) || e || ("HTTP " + (r && r.status))) + "。1 小时后自动再试。");
    }
    $done({});
  });
}

function fetchInfo(token) {
  const h = { "Authorization": token, "Accept": "application/json", "User-Agent": UA };
  $httpClient.get({ url: API + "/user/getSubscribe", headers: h }, function (e, r, d) {
    try {
      const body = parseJson(d) || {};
      const u = body.data || {};
      const parts = [];
      if (u.expired_at) {
        const days = Math.max(0, Math.ceil((u.expired_at * 1000 - Date.now()) / 86400000));
        parts.push("剩" + days + "天");
      }
      if (u.transfer_enable != null) {
        const left = (u.transfer_enable - (u.u || 0) - (u.d || 0)) / 1073741824;
        parts.push("剩" + left.toFixed(1) + "GB");
      }
      if (parts.length) save("falali_simple_info", parts.join(" · "));
    } catch (err) {}
    $done({});
  });
}

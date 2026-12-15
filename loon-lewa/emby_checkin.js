// 乐蛙每日签到（自制简化版）
// 只做一件事：用账号密码登录 ue2.taotu.ink 并签到。
// 不用 BoxJs、不用 Relay、不用抓 Cookie、不用开 MITM。
// 账号密码在插件页填写（$argument），只存在手机本地，脚本只发给乐蛙官网。
// 插件页没填时，自动沿用以前 BoxJs 里填过的 embypulse1_username / embypulse1_password。
const SITE = "https://ue2.taotu.ink";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DONE_KEY = "lewa_simple_done_date";

function arg(name) {
  try {
    if (typeof $argument === "object" && $argument && $argument[name] != null) {
      return String($argument[name]).trim();
    }
  } catch (e) {}
  return "";
}
function store(k) {
  try { return ($persistentStore.read(k) || "").trim(); } catch (e) { return ""; }
}
function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function isManual() {
  try { return typeof $script !== "undefined" && $script.name && $script.name.indexOf("手动") !== -1; }
  catch (e) { return false; }
}
function notify(title, body) {
  $notification.post("乐蛙签到", title, body);
}
function parseJson(d) { try { return JSON.parse(d); } catch (e) { return null; } }
function extractSession(resp) {
  if (!resp || !resp.headers) return "";
  let v = resp.headers["Set-Cookie"] || resp.headers["set-cookie"] || resp.headers["SET-COOKIE"] || "";
  if (Array.isArray(v)) v = v.join("\n");
  const m = String(v).match(/session_id=([^;,\s]+)/);
  return m ? m[1] : "";
}

const username = arg("username") || store("embypulse1_username");
const password = arg("password") || store("embypulse1_password");
const manual = isManual();

// 晚上补签那一跑：今天已经签成功就安静跳过，不重复弹窗。
// 手动测试永远真跑，点了就必须有结果。
if (!manual && store(DONE_KEY) === todayStr()) {
  $done({});
} else if (!username || !password) {
  notify("还没填账号密码", "打开 Loon → 配置 → 插件 → 乐蛙每日签到（自制版），填账号和密码后保存，再点手动测试。");
  $done({});
} else {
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
      notify("签到失败", "连不上乐蛙网站：" + (error || ("HTTP " + (response && response.status))) + "。检查 Loon 是否开启、网络是否正常。");
      return $done({});
    }
    if (r.status !== "success") {
      notify("登录失败", (r.message || "账号或密码不对") + "。去插件页核对账号密码。");
      return $done({});
    }
    const sessionId = extractSession(response);
    if (!sessionId) {
      notify("登录成功但没拿到 session_id", "网站返回变了，把这条通知截图发我，我来改脚本。");
      return $done({});
    }
    checkin(sessionId, 0);
  });
}

function checkin(sessionId, retry) {
  const h = { "Cookie": "session_id=" + sessionId, "Origin": SITE, "Referer": SITE + "/", "User-Agent": UA };
  $httpClient.get({ url: SITE + "/api/user/points/info", headers: h }, function (e1, r1, d1) {
    const info = parseJson(d1);
    if (info && info.status === "success" && info.data && info.data.has_checked_in) {
      $persistentStore.write(todayStr(), DONE_KEY);
      notify("今日已签到", "当前积分 " + info.data.points + "，不用重复签。");
      return $done({});
    }
    $httpClient.post({ url: SITE + "/api/user/points/checkin", headers: h, body: "" }, function (e2, r2, d2) {
      const res = parseJson(d2);
      if (res && res.status === "success" && res.data) {
        $persistentStore.write(todayStr(), DONE_KEY);
        notify("签到成功", "+" + (res.data.reward || 0) + " 积分，当前 " + (res.data.balance != null ? res.data.balance : ""));
      } else if (res && res.message && res.message.indexOf("已经签到") !== -1) {
        $persistentStore.write(todayStr(), DONE_KEY);
        notify("今日已签到", "今天已经签过了。");
      } else if ((e2 || !res) && retry < 1) {
        return checkin(sessionId, retry + 1);
      } else {
        // 失败不写 DONE_KEY，晚上 21:05 还会自动补签，不会锁死一整天。
        notify("签到失败", (res && res.message) || e2 || ("HTTP " + (r2 && r2.status)) + "。晚上 21:05 会自动再试一次。");
      }
      $done({});
    });
  });
}

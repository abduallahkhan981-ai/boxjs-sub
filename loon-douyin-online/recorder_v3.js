// 抖音互关好友在线时长记录（正式版 v3）
// 原理：网页版接口。spotlight/relation 拿好友名单（sec_uid+昵称），
// im/user/active/status 批量查 last_active_time（最近活跃时间戳），
// 距今 <=5 分钟判定在线，记录每次上线/下线与时长。抖音 App 不用开，Loon 开着即可。
// 凭证：抓包模板（含 Cookie）只存手机本地，不上传、不写进报告。
const TEMPLATE_KEY = "douyin_probe_template"; // 与探针共用，已抓到的模板可直接用
const STATE_KEY = "douyin_online_state";
const LOG_KEY = "douyin_online_log";
const NOW_KEY = "douyin_online_now";
const STATUS_KEY = "douyin_online_status";
const ONLINE_WINDOW_SEC = 300; // last_active 距今 <=5 分钟算在线
const POLL_MIN_INTERVAL_MS = 100 * 1000; // 两次轮询至少间隔100秒，防 cron 重叠

function arg(name) {
  try { if (typeof $argument === "object" && $argument && $argument[name] != null) return String($argument[name]).trim(); } catch (e) {}
  return "";
}
function isTrue(v) { return v === true || v === "true" || v === 1 || v === "1"; }
function store(k) { try { return ($persistentStore.read(k) || "").toString(); } catch (e) { return ""; } }
function save(k, v) { try { $persistentStore.write(String(v), k); } catch (e) {} }
function notify(t, b) { try { $notification.post(t, "", b); } catch (e) {} }
function pad(n) { return String(n).padStart(2, "0"); }
function fmt(ts) {
  const d = new Date(ts);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h > 0 ? (h + "小时" + m + "分钟") : (m + "分钟");
}
function loadJSON(k, dft) { try { const v = JSON.parse(store(k) || ""); return v == null ? dft : v; } catch (e) { return dft; } }

function handleRequestCapture() {
  try {
    const url = ($request && $request.url) || "";
    let name = "";
    if (url.indexOf("spotlight/relation") !== -1) name = "spotlight_relation";
    else if (url.indexOf("im/user/info") !== -1) name = "im_user_info";
    if (name && isTrue(arg("captureOn"))) {
      const tpl = loadJSON(TEMPLATE_KEY, {});
      tpl[name] = { url: url, method: ($request.method || "GET"), headers: $request.headers || {}, body: $request.body || "", at: fmt(Date.now()) };
      save(TEMPLATE_KEY, JSON.stringify(tpl));
    }
  } catch (e) {}
  $done({});
}

function httpReq(opt) {
  return new Promise((resolve) => {
    const cb = (err, resp, body) => resolve({ err: err, status: resp && (resp.status || resp.statusCode), body: body || "" });
    try {
      if ((opt.method || "GET").toUpperCase() === "POST") $httpClient.post(opt, cb);
      else $httpClient.get(opt, cb);
    } catch (e) { resolve({ err: String(e), status: 0, body: "" }); }
  });
}

function cookieFromTemplate(tpl) {
  const h = (tpl && tpl.headers) || {};
  for (const k of Object.keys(h)) if (k.toLowerCase() === "cookie") return h[k];
  return "";
}

async function fetchFriends(tpl) {
  // 先原样重放；再试 count 放大（拿全名单），哪个用户数多用哪个
  const variants = [tpl.url];
  try {
    const u = tpl.url.replace(/([?&]count=)\d+/, "$1100");
    if (u !== tpl.url) variants.push(u);
  } catch (e) {}
  let best = null;
  for (const url of variants) {
    const r = await httpReq({ url: url, method: tpl.method || "GET", headers: tpl.headers || {}, body: tpl.body || undefined });
    try {
      const j = JSON.parse(r.body);
      const arr = j.followings || j.data || [];
      if (Array.isArray(arr) && arr.length && (!best || arr.length > best.length)) best = arr;
    } catch (e) {}
  }
  return best || [];
}

async function fetchActive(cookie, secUids) {
  const out = {};
  for (let i = 0; i < secUids.length; i += 20) {
    const chunk = secUids.slice(i, i + 20);
    const body = "source=heartbeat&sec_user_ids=" + encodeURIComponent(JSON.stringify(chunk));
    const r = await httpReq({
      url: "https://www.douyin.com/aweme/v1/web/im/user/active/status/?aid=6383",
      method: "POST",
      headers: { "Cookie": cookie, "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", "Referer": "https://www.douyin.com/" },
      body: body
    });
    try {
      const j = JSON.parse(r.body);
      (j.data || []).forEach((d) => {
        const id = d.sec_user_id || d.sec_uid;
        if (id && d.last_active_time != null) out[id] = Number(d.last_active_time);
      });
      if (j.status_code != null && j.status_code !== 0) out.__status_code = j.status_code;
    } catch (e) { out.__error = String(e); }
  }
  return out;
}

async function poll(manual) {
  const tplAll = loadJSON(TEMPLATE_KEY, {});
  const tpl = tplAll.spotlight_relation || tplAll.im_user_info;
  if (!tpl) {
    save(STATUS_KEY, fmt(Date.now()) + " 还没抓到模板：打开「抓取凭证」开关，浏览器打开 douyin.com 点消息，等半分钟后关掉开关。");
    if (manual) notify("抖音在线记录", "还没抓到凭证模板，先开「抓取凭证」去网页版消息页停留半分钟。");
    $done({}); return;
  }
  const state = loadJSON(STATE_KEY, { users: {}, lastPoll: 0 });
  const now = Date.now();
  if (!manual && now - (state.lastPoll || 0) < POLL_MIN_INTERVAL_MS) { $done({}); return; }
  state.lastPoll = now;

  const allFriends = await fetchFriends(tpl);
  // 只留互关：social_relation_type>0 为互关（实测15人中5人>0，与互关数吻合）
  let friends = allFriends.filter((f) => Number(f.social_relation_type) > 0);
  if (!friends.length) friends = allFriends.filter((f) => Number(f.follow_status) === 1 && Number(f.follower_status) === 1);
  let filterNote = "";
  if (!friends.length && allFriends.length) { friends = allFriends; filterNote = "（互关过滤为空，暂用全部关注名单）"; }
  if (!friends.length) {
    save(STATUS_KEY, fmt(now) + " 好友名单拉取失败（凭证可能过期）：重新开「抓取凭证」去网页版消息页刷新一次。");
    if (manual) notify("抖音在线记录", "好友名单拉取失败，凭证可能过期，重新抓一次凭证。");
    save(STATE_KEY, JSON.stringify(state));
    $done({}); return;
  }
  const cookie = cookieFromTemplate(tpl);
  const secUids = friends.map((f) => f.sec_uid).filter(Boolean);
  const active = await fetchActive(cookie, secUids);
  const nowSec = Math.floor(now / 1000);
  const log = loadJSON(LOG_KEY, []);
  const onlineNow = [];
  let transitions = [];

  friends.forEach((f) => {
    const id = f.sec_uid; if (!id) return;
    const name = f.remark_name || f.nickname || id.slice(0, 8);
    const lastActive = active[id];
    const isOnline = lastActive != null && (nowSec - lastActive) <= ONLINE_WINDOW_SEC && lastActive <= nowSec + 60;
    const prev = state.users[id] || { online: false, since: 0, name: name };
    prev.name = name;
    if (isOnline && !prev.online) {
      prev.online = true; prev.since = now;
      transitions.push(name + " 上线");
    } else if (!isOnline && prev.online) {
      prev.online = false;
      const dur = (now - prev.since) / 1000;
      log.unshift({ name: name, start: fmt(prev.since), end: fmt(now), durSec: Math.round(dur) });
      transitions.push(name + " 下线，本次在线 " + fmtDur(dur));
      prev.since = 0;
    }
    prev.lastActive = lastActive || prev.lastActive || 0;
    state.users[id] = prev;
    if (isOnline) onlineNow.push(name + "（已在线" + fmtDur((now - prev.since) / 1000) + "）");
  });

  save(STATE_KEY, JSON.stringify(state));
  save(LOG_KEY, JSON.stringify(log.slice(0, 200)));
  save(NOW_KEY, fmt(now) + " 当前在线 " + onlineNow.length + "/" + friends.length + " 人" + filterNote + (onlineNow.length ? "：" + onlineNow.join("、") : ""));
  const logText = log.slice(0, 50).map((e) => e.name + " " + e.start + " → " + e.end + "（" + fmtDur(e.durSec) + "）").join("\n");
  save(STATUS_KEY, fmt(now) + " 轮询成功，好友 " + friends.length + " 人，当前在线 " + onlineNow.length + " 人。" +
    (active.__status_code ? " active接口status_code=" + active.__status_code : "") +
    (logText ? "\n【最近在线记录】\n" + logText : "\n暂无完整上下线记录（有人下线后这里会出现时长）。"));

  if (transitions.length && isTrue(arg("notifyChange"))) {
    notify("抖音好友上下线", transitions.join("\n"));
  }
  if (manual) {
    notify("抖音在线记录测试", "互关好友 " + friends.length + " 人（" + friends.map((f) => f.remark_name || f.nickname || "?").join("、") + "），当前在线 " + onlineNow.length + " 人" +
      (onlineNow.length ? "：" + onlineNow.join("、") : "") +
      "。完整记录在 Relay「抖音互关好友在线记录」里。把「手动测试」开关关掉。");
  }
  $done({});
}

(function main() {
  if (typeof $request !== "undefined" && typeof $response === "undefined") { handleRequestCapture(); return; }
  let name = "";
  try { name = ($script && $script.name) || ""; } catch (e) {}
  if (name.indexOf("手动") !== -1) { poll(true); return; }
  poll(false);
})();

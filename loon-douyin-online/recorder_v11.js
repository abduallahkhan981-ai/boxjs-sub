// 抖音互关好友在线时长记录（正式版 v11）
// 原理：网页版接口。spotlight/relation 拿好友名单（sec_uid+昵称），
// im/user/active/status 批量查 last_active_time（最近活跃时间戳），
// 距今 <=5 分钟判定在线，记录每次上线/下线与时长。抖音 App 不用开，Loon 开着即可。
// 凭证：抓包模板（含 Cookie）只存手机本地，不上传、不写进报告。
const TEMPLATE_KEY = "douyin_probe_template"; // 与探针共用，已抓到的模板可直接用
const STATE_KEY = "douyin_online_state";
const LOG_KEY = "douyin_online_log";
const NOW_KEY = "douyin_online_now";
const STATUS_KEY = "douyin_online_status";
const DAILY_KEY = "douyin_online_daily";
const GIST_ID_KEY = "douyin_gist_id";
const TOKEN_KEY = "douyin_github_token";
const LAST_UPLOAD_KEY = "douyin_last_upload";
const ONLINE_WINDOW_SEC = 300; // last_active 距今 <=5 分钟算在线
const POLL_MIN_INTERVAL_MS = 50 * 1000; // 两次轮询至少间隔50秒，防 cron 重叠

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
    if (name) { // 常开静默抓取：只要打开网页版消息页就自动刷新凭证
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
      const m = (opt.method || "GET").toUpperCase();
      if (m === "POST") $httpClient.post(opt, cb);
      else if (m === "PATCH" && $httpClient.patch) $httpClient.patch(opt, cb);
      else if (m === "PUT" && $httpClient.put) $httpClient.put(opt, cb);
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


function parseTs(str) {
  const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+)/.exec(str || "");
  if (!m) return 0;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}
function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function hm(ts) { const d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function bar(sec) { const n = Math.max(1, Math.min(12, Math.round(sec / 900))); return "━".repeat(n); }

function buildDailyReport(log, state) {
  const now = Date.now();
  // 收集会话（含正在进行的）
  let sessions = log.map((e) => ({
    name: e.name,
    start: e.startTs || parseTs(e.start),
    end: e.endTs || parseTs(e.end),
    ongoing: false
  })).filter((e) => e.start && e.end && e.end > e.start);
  Object.keys(state.users || {}).forEach((id) => {
    const u = state.users[id];
    if (u.online && u.since) sessions.push({ name: u.name, start: u.since, end: now, ongoing: true });
  });
  // 按人合并间隔<=10分钟的会话
  const byName = {};
  sessions.sort((a, b) => a.start - b.start).forEach((e) => {
    const arr = byName[e.name] = byName[e.name] || [];
    const last = arr[arr.length - 1];
    if (last && e.start - last.end <= 10 * 60 * 1000) { last.end = Math.max(last.end, e.end); last.ongoing = last.ongoing || e.ongoing; }
    else arr.push({ name: e.name, start: e.start, end: e.end, ongoing: e.ongoing });
  });
  // 按天切分（跨午夜拆开），只留最近7天
  const days = {};
  const cutoff = now - 7 * 24 * 3600 * 1000;
  Object.keys(byName).forEach((name) => {
    byName[name].forEach((e) => {
      let cur = e.start;
      while (cur < e.end) {
        const d = new Date(cur);
        const nextMid = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
        const segEnd = Math.min(e.end, nextMid);
        if (segEnd > cutoff) {
          const dk = dayKey(cur);
          days[dk] = days[dk] || {};
          (days[dk][name] = days[dk][name] || []).push({ start: cur, end: segEnd, ongoing: e.ongoing && segEnd === e.end });
        }
        cur = segEnd;
      }
    });
  });
  const dayKeys = Object.keys(days).sort().reverse();
  if (!dayKeys.length) return "暂无记录。有人上线又下线后，这里会出现日报。";
  const lines = [];
  dayKeys.forEach((dk) => {
    const parts = dk.split("-");
    lines.push("📅 " + (+parts[1]) + "月" + (+parts[2]) + "日 抖音在线日报");
    lines.push("━━━━━━━━━━━━━━");
    const names = Object.keys(days[dk]).sort((a, b) => {
      const tot = (n) => days[dk][n].reduce((s, e) => s + (e.end - e.start), 0);
      return tot(b) - tot(a);
    });
    names.forEach((name) => {
      const segs = days[dk][name].sort((a, b) => a.start - b.start);
      const totalSec = segs.reduce((s, e) => s + (e.end - e.start), 0) / 1000;
      const anyOnline = segs.some((e) => e.ongoing);
      lines.push((anyOnline ? "🟢 " : "⚪ ") + name + "  合计 " + fmtDur(totalSec) + " · " + segs.length + "次");
      segs.forEach((e) => {
        lines.push("   " + hm(e.start) + " " + bar((e.end - e.start) / 1000) + " " + (e.ongoing ? "在线中" : hm(e.end)) + "（" + fmtDur((e.end - e.start) / 1000) + "）");
      });
    });
    lines.push("");
  });
  return lines.join("\n").trim();
}

function handleDailySummary() {
  const log = loadJSON(LOG_KEY, []);
  const state = loadJSON(STATE_KEY, { users: {} });
  const report = buildDailyReport(log, state);
  save(DAILY_KEY, report);
  const today = report.split("\n\n")[0];
  notify("抖音在线日报", today);
  $done({});
}


function avatarOf(f) {
  try {
    if (f.avatar) return f.avatar;
    for (const k of Object.keys(f)) {
      if (!/avatar|pic|image/i.test(k)) continue;
      const v = f[k];
      if (typeof v === "string" && /^https?:/.test(v)) return v;
      if (v && Array.isArray(v.url_list) && v.url_list[0]) return v.url_list[0];
      if (v && typeof v.url === "string") return v.url;
    }
    return "";
  } catch (e) { return ""; }
}

async function uploadToGist(log, state, friends, onlineNow, force) {
  const token = store(TOKEN_KEY).trim();
  if (!token) return;
  const now = Date.now();
  const lastUp = Number(store(LAST_UPLOAD_KEY) || 0);
  if (!force && now - lastUp < 10 * 60 * 1000) return;
  const sessions = log.map((e) => ({ name: e.name, start: e.startTs || parseTs(e.start), end: e.endTs || parseTs(e.end) }))
    .filter((e) => e.start && e.end);
  Object.keys(state.users || {}).forEach((id) => {
    const u = state.users[id];
    if (u.online && u.since) sessions.push({ name: u.name, start: u.since, end: now, ongoing: true });
  });
  const payload = JSON.stringify({
    updatedAt: now,
    friends: friends.map((f) => ({ name: f.remark_name || f.nickname || "?", avatar: avatarOf(f) })),
    onlineNow: onlineNow,
    sessions: sessions.slice(0, 3000)
  });
  const headers = { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "douyin-online-recorder" };
  const gistId = store(GIST_ID_KEY).trim();
  try {
    if (gistId) {
      const r = await httpReq({ url: "https://api.github.com/gists/" + gistId, method: "PATCH", headers: headers,
        body: JSON.stringify({ files: { "douyin-online.json": { content: payload } } }) });
      if (r.status >= 200 && r.status < 300) { save(LAST_UPLOAD_KEY, String(now)); return; }
    }
    const r2 = await httpReq({ url: "https://api.github.com/gists", method: "POST", headers: headers,
      body: JSON.stringify({ description: "抖音互关好友在线记录数据（自动更新）", public: false, files: { "douyin-online.json": { content: payload } } }) });
    const j = JSON.parse(r2.body || "{}");
    if (j.id) {
      save(GIST_ID_KEY, j.id);
      save(LAST_UPLOAD_KEY, String(now));
      notify("抖音在线记录", "数据已上传，Gist ID：" + j.id + "（在 Relay 里也能看到，填到看板页面里）");
    } else if (force) {
      notify("抖音在线记录", "上传失败，HTTP " + r2.status + "，检查 Relay 里的 GitHub 令牌填对没有（需要 gist 权限）。");
    }
  } catch (e) {}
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
  if (friends.length) {
    // 缓存互关名单：签名过期拉不到名单时，用缓存名单+Cookie继续查在线
    save("douyin_friends_cache", JSON.stringify(friends.map((f) => ({ sec_uid: f.sec_uid, nickname: f.nickname, remark_name: f.remark_name, avatar: avatarOf(f) }))));
  } else {
    const cached = loadJSON("douyin_friends_cache", []);
    if (Array.isArray(cached) && cached.length) { friends = cached; filterNote = "（名单接口失败，用缓存名单继续）"; }
  }
  if (!friends.length) {
    save(STATUS_KEY, fmt(now) + " 好友名单拉取失败（凭证可能过期）：浏览器打开 douyin.com 点消息停留半分钟，会自动刷新凭证。");
    const fails = (parseInt(store("douyin_fail_count") || "0", 10) || 0) + 1;
    save("douyin_fail_count", String(fails));
    const alertDay = store("douyin_expire_alert_day");
    if (manual || (fails >= 3 && alertDay !== dayKey(now))) {
      save("douyin_expire_alert_day", dayKey(now));
      notify("抖音在线记录凭证过期", "浏览器打开 douyin.com 点「消息」停留半分钟，凭证会自动刷新，不用开任何开关。");
    }
    save(STATE_KEY, JSON.stringify(state));
    $done({}); return;
  }
  const cookie = cookieFromTemplate(tpl);
  const secUids = friends.map((f) => f.sec_uid).filter(Boolean);
  const active = await fetchActive(cookie, secUids);
  const nowSec = Math.floor(now / 1000);
  const log = loadJSON(LOG_KEY, []);
  save("douyin_fail_count", "0");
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
      log.unshift({ name: name, start: fmt(prev.since), end: fmt(now), durSec: Math.round(dur), startTs: prev.since, endTs: now });
      transitions.push(name + " 下线，本次在线 " + fmtDur(dur));
      prev.since = 0;
    }
    prev.lastActive = lastActive || prev.lastActive || 0;
    state.users[id] = prev;
    if (isOnline) onlineNow.push(name + "（已在线" + fmtDur((now - prev.since) / 1000) + "）");
  });

  save(STATE_KEY, JSON.stringify(state));
  save(LOG_KEY, JSON.stringify(log.slice(0, 3000)));
  save(NOW_KEY, fmt(now) + " 当前在线 " + onlineNow.length + "/" + friends.length + " 人" + filterNote + (onlineNow.length ? "：" + onlineNow.join("、") : ""));
  save(DAILY_KEY, buildDailyReport(log, state));
  const avKeys = friends.length ? Object.keys(friends[0]).filter((k) => /avatar|pic|image/i.test(k)).join(",") : "";
  const avCount = friends.filter((f) => avatarOf(f)).length;
  save(STATUS_KEY, fmt(now) + " 轮询成功，互关好友 " + friends.length + " 人，当前在线 " + onlineNow.length + " 人。头像 " + avCount + "/" + friends.length + "（字段:" + (avKeys || "无") + "）" +
    (active.__status_code ? " active接口status_code=" + active.__status_code : "") +
    "\n日报在「在线日报」里看，每晚23:55推送汇总。");

  if (transitions.length && isTrue(arg("notifyChange"))) {
    notify("抖音好友上下线", transitions.join("\n"));
  }
  await uploadToGist(log, state, friends, onlineNow, manual || transitions.length > 0);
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
  if (name.indexOf("汇总") !== -1) { handleDailySummary(); return; }
  if (name.indexOf("手动") !== -1) { poll(true); return; }
  poll(false);
})();

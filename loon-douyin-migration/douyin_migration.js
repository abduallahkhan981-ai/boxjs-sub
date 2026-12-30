// 抖音收藏转移（自用）
// 旧号网页版抓清单 -> 新号网页版抓凭证 -> 倒序逐条发收藏请求，顺序与旧号一致。
// 凭证只存手机本地 persistentStore，不上传任何服务器。
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
var K = {
  tpl: "dymig_tpl",            // 当前捕获的网页请求模板 {url,headers,at,kind}
  videoList: "dymig_video_list",
  musicList: "dymig_music_list",
  listDone: "dymig_list_done",
  testDone: "dymig_test_done",
  musicTestDone: "dymig_music_test_done",
  prog: "dymig_progress",      // {vNext: 下一个要转的视频编号(从大到小), mNext: 同音乐, vDone, mDone, failed:[]}
  lock: "dymig_lock",
  lastNotify: "dymig_last_notify"
};
var EXPECT_FIRST_VIDEO = "7706857898357592945"; // 旧号收藏第1条，校验没登错号
var BATCH = 40;              // 每轮 cron 转多少条
var INTERVAL_MS = 2500;      // 每条间隔

function arg(name) {
  try { if (typeof $argument === "object" && $argument && $argument[name] != null) return String($argument[name]).trim(); } catch (e) {}
  return "";
}
function isTrue(v) { return v === true || v === "true" || v === 1 || v === "1"; }
function store(k) { try { return ($persistentStore.read(k) || "").toString(); } catch (e) { return ""; } }
function save(k, v) { try { $persistentStore.write(String(v), k); } catch (e) {} }
function loadJSON(k, dft) { try { var v = JSON.parse(store(k) || ""); return v == null ? dft : v; } catch (e) { return dft; } }
function notify(t, b) { try { $notification.post(t, "", b); } catch (e) {} }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function httpReq(opt) {
  return new Promise(function (resolve) {
    var cb = function (err, resp, body) {
      resolve({ err: err ? String(err) : "", status: resp && (resp.status || resp.statusCode), body: body || "" });
    };
    try {
      if ((opt.method || "GET").toUpperCase() === "POST") $httpClient.post(opt, cb);
      else $httpClient.get(opt, cb);
    } catch (e) { resolve({ err: String(e), status: 0, body: "" }); }
  });
}

function cookieOf(headers) {
  var h = headers || {};
  for (var k in h) if (k.toLowerCase() === "cookie") return h[k];
  return "";
}

// 从捕获模板的 URL 里取通用参数，去掉一次性签名
function baseParams(tplUrl) {
  var q = {};
  try {
    var qs = tplUrl.split("?")[1] || "";
    qs.split("&").forEach(function (p) {
      if (!p) return;
      var i = p.indexOf("=");
      var k = decodeURIComponent(i < 0 ? p : p.slice(0, i));
      var v = i < 0 ? "" : decodeURIComponent(p.slice(i + 1));
      if (["max_cursor", "cursor", "count"].indexOf(k) === -1) q[k] = v;
    });
  } catch (e) {}
  if (!q.aid) q.aid = "6383";
  if (!q.device_platform) q.device_platform = "webapp";
  return q;
}
function buildUrl(path, params) {
  var parts = [];
  for (var k in params) parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(params[k]));
  return "https://www.douyin.com" + path + "?" + parts.join("&");
}
function reqHeaders(tpl) {
  return {
    "Cookie": cookieOf(tpl.headers),
    "User-Agent": UA,
    "Referer": "https://www.douyin.com/",
    "Accept": "application/json, text/plain, */*"
  };
}

// ---------- 捕获 ----------
function handleUa() {
  try {
    var headers = {};
    var src = ($request && $request.headers) || {};
    for (var k in src) if (k.toLowerCase() !== "user-agent") headers[k] = src[k];
    headers["User-Agent"] = UA;
    $done({ headers: headers });
  } catch (e) { $done({}); }
}
function handleCapture() {
  try {
    var url = ($request && $request.url) || "";
    var kind = "";
    if (url.indexOf("/aweme/listcollection/") !== -1) kind = "video_list";
    else if (url.indexOf("/music/listcollection/") !== -1) kind = "music_list";
    else if (url.indexOf("/aweme/collect/") !== -1) kind = "video_collect";
    else if (url.indexOf("/music/collect") !== -1) kind = "music_collect";
    else if (url.indexOf("/aweme/v1/web/") !== -1) kind = "web";
    if (kind && cookieOf($request.headers)) {
      var all = loadJSON(K.tpl, {});
      if (all.url) all = {}; // 旧格式作废
      var prev = all[kind] || {};
      all[kind] = { url: url, headers: $request.headers || {}, at: Date.now(), kind: kind };
      save(K.tpl, JSON.stringify(all));
      if ((kind === "video_list" || kind === "music_list") && (!prev.at || Date.now() - prev.at > 10 * 60 * 1000)) {
        notify("抖音收藏转移", "已抓到" + (kind === "video_list" ? "视频" : "音乐") + "收藏页凭证。按步骤开对应开关即可。");
      }
    }
  } catch (e) {}
  $done({});
}

// ---------- 拉清单 ----------
async function pullList(tpl, path, listKeys) {
  var params = baseParams(tpl.url);
  var out = [], cursor = 0, guard = 0, lastErr = "";
  while (guard++ < 100) {
    params.count = 50;
    params.max_cursor = cursor;
    var r = await httpReq({ url: buildUrl(path, params), method: "GET", headers: reqHeaders(tpl) });
    var d = null;
    try { d = JSON.parse(r.body); } catch (e) {}
    if (!d) { lastErr = "HTTP " + r.status + " " + (r.err || r.body.slice(0, 120)); break; }
    if (d.status_code !== 0 && d.status_code != null) { lastErr = "status_code=" + d.status_code + " " + (d.status_msg || ""); break; }
    var list = null;
    for (var i = 0; i < listKeys.length; i++) if (Array.isArray(d[listKeys[i]])) { list = d[listKeys[i]]; break; }
    if (!list || !list.length) break;
    out = out.concat(list);
    if (!d.has_more) break;
    cursor = d.max_cursor != null ? d.max_cursor : (d.cursor || 0);
    await sleep(300);
  }
  return { list: out, err: lastErr };
}

async function doPullOld(tpl) {
  var v = await pullList(tpl, "/aweme/v1/web/aweme/listcollection/", ["aweme_list", "awemeList", "list"]);
  if (!v.list.length) { notify("抖音收藏转移", "旧号视频清单拉取失败：" + (v.err || "列表为空") + "。确认网页版登的是旧号、打开过收藏-视频页。"); return; }
  var varr = v.list.map(function (a, i) {
    return { n: i + 1, id: String(a.aweme_id || a.id_str || a.id), type: (a.aweme_type == 68 || (a.images && a.images.length)) ? "note" : "video", aweme_type: a.aweme_type };
  });
  if (varr[0].id !== EXPECT_FIRST_VIDEO) {
    notify("抖音收藏转移", "校验没对上：第1条不是旧号的（拿到 " + varr[0].id + "），可能登错号，没保存。");
    return;
  }
  var m = await pullList(tpl, "/aweme/v1/web/music/listcollection/", ["music_list", "musicList", "list"]);
  var marr = m.list.map(function (x, i) {
    var s = x.music || x;
    return { n: i + 1, id: String(s.id_str || s.id || s.music_id), title: s.title || "", author: s.author || "" };
  });
  save(K.videoList, JSON.stringify(varr));
  save(K.musicList, JSON.stringify(marr));
  save(K.prog, JSON.stringify({ vNext: varr.length, mNext: marr.length, vDone: 0, mDone: 0, failed: [] }));
  save(K.listDone, "1");
  notify("抖音收藏转移", "旧号清单拉完：视频 " + varr.length + " 条，音乐 " + marr.length + " 首。关掉「抓旧号清单」，网页版退出旧号、登新号，再开「试转2条」。");
}

// ---------- 收藏 ----------
async function collectVideo(tpl, item) {
  var params = baseParams(tpl.url);
  var headers = reqHeaders(tpl);
  headers["Content-Type"] = "application/x-www-form-urlencoded";
  var body = "aweme_id=" + encodeURIComponent(item.id) + "&action=1&aweme_type=" + encodeURIComponent(item.aweme_type != null ? item.aweme_type : 0);
  var r = await httpReq({ url: buildUrl("/aweme/v1/web/aweme/collect/", params), method: "POST", headers: headers, body: body });
  var d = null;
  try { d = JSON.parse(r.body); } catch (e) {}
  return { ok: !!(d && d.status_code === 0), status: r.status, code: d && d.status_code, msg: (d && (d.status_msg || "")) || r.err || r.body.slice(0, 100) };
}
async function collectMusic(tpl, item) {
  var params = baseParams(tpl.url);
  var headers = reqHeaders(tpl);
  headers["Content-Type"] = "application/x-www-form-urlencoded";
  var body = "music_id=" + encodeURIComponent(item.id) + "&action=1";
  var r = await httpReq({ url: buildUrl("/aweme/v1/web/music/collect/", params), method: "POST", headers: headers, body: body });
  var d = null;
  try { d = JSON.parse(r.body); } catch (e) {}
  return { ok: !!(d && d.status_code === 0), status: r.status, code: d && d.status_code, msg: (d && (d.status_msg || "")) || r.err || r.body.slice(0, 100) };
}

async function doTest(tpl) {
  var varr = loadJSON(K.videoList, []);
  if (!varr.length) { notify("抖音收藏转移", "还没有旧号清单，先开「抓旧号清单」。"); return; }
  var prog = loadJSON(K.prog, null);
  if (!prog || prog.vNext < varr.length - 1) { notify("抖音收藏转移", "试转已做过或进度已推进，不重复试。"); save(K.testDone, "1"); return; }
  var a = varr[varr.length - 1], b = varr[varr.length - 2];
  var r1 = await collectVideo(tpl, a);
  await sleep(INTERVAL_MS);
  var r2 = r1.ok ? await collectVideo(tpl, b) : null;
  if (r1.ok && r2 && r2.ok) {
    prog.vNext = varr.length - 2; prog.vDone = 2;
    save(K.prog, JSON.stringify(prog));
    save(K.testDone, "1");
    notify("抖音收藏转移", "试转2条成功。去新号收藏页看：最上面两条顺序对不对。没问题就关「试转2条」、开「正式转视频」。");
  } else {
    var bad = !r1.ok ? r1 : r2;
    notify("抖音收藏转移", "试转失败：HTTP " + bad.status + " code=" + bad.code + " " + bad.msg + "。先别开正式转，把这条通知截图发我。");
    save(K.testDone, "1");
  }
}

async function doRun(tpl, which) {
  var list = loadJSON(which === "video" ? K.videoList : K.musicList, []);
  var prog = loadJSON(K.prog, null);
  if (!list.length || !prog) { notify("抖音收藏转移", "清单或进度不存在，先抓旧号清单。"); return; }
  var nextKey = which === "video" ? "vNext" : "mNext";
  var doneKey = which === "video" ? "vDone" : "mDone";
  if (prog[nextKey] <= 0) { notify("抖音收藏转移", (which === "video" ? "视频" : "音乐") + "已全部转完，共 " + prog[doneKey] + " 条。关掉对应开关。"); return; }
  var n = 0;
  while (n < BATCH && prog[nextKey] > 0) {
    var item = list[prog[nextKey] - 1];
    var r = which === "video" ? await collectVideo(tpl, item) : await collectMusic(tpl, item);
    if (!r.ok) {
      prog.failed = prog.failed || [];
      prog.failed.push({ which: which, n: item.n, id: item.id, code: r.code, msg: r.msg, at: Date.now() });
      save(K.prog, JSON.stringify(prog));
      notify("抖音收藏转移", "停在第 " + item.n + " 条（已转 " + prog[doneKey] + "/" + list.length + "）：HTTP " + r.status + " code=" + r.code + " " + r.msg + "。没跳过，截图发我。");
      return;
    }
    prog[nextKey]--; prog[doneKey]++; n++;
    save(K.prog, JSON.stringify(prog));
    if (n < BATCH && prog[nextKey] > 0) await sleep(INTERVAL_MS);
  }
  if (prog[nextKey] <= 0) notify("抖音收藏转移", (which === "video" ? "视频" : "音乐") + "全部转完，共 " + prog[doneKey] + " 条。关掉对应开关。");
  else notify("抖音收藏转移", (which === "video" ? "视频" : "音乐") + "进度 " + prog[doneKey] + "/" + list.length + "，继续转中。");
}

async function main() {
  var pullOld = isTrue(arg("pullOld")), test = isTrue(arg("testCollect"));
  var runV = isTrue(arg("runVideo")), runM = isTrue(arg("runMusic"));
  if (!pullOld && !test && !runV && !runM) return;
  var now = Date.now();
  var lock = Number(store(K.lock) || 0);
  if (now - lock < 90 * 1000) return; // 上一轮还在跑
  save(K.lock, String(now));
  try {
    var all = loadJSON(K.tpl, {});
    var tpl = all.video_list || all.web || all.music_list || null;
    if (!tpl || !cookieOf(tpl.headers)) { notify("抖音收藏转移", "还没抓到收藏页凭证：手机浏览器打开 douyin.com 登录对应账号，打开收藏-视频页停一下。"); return; }
    if (pullOld && !store(K.listDone)) await doPullOld(tpl);
    else if (test && !store(K.testDone)) await doTest(tpl);
    else if (runV) await doRun(tpl, "video");
    else if (runM) await doRun(tpl, "music");
  } catch (e) {
    notify("抖音收藏转移", "脚本出错：" + String(e).slice(0, 150));
  } finally {
    save(K.lock, "0");
  }
}

if (typeof $request !== "undefined" && $request && $request.url) {
  if ($request.url.indexOf("/aweme/v1/web/") !== -1) handleCapture();
  else handleUa();
} else {
  main().then(function () { $done({}); }, function () { $done({}); });
}

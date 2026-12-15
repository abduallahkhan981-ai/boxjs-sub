// 抖音好友在线状态抓包验证（临时探针 v5）
// v4 变化：转抓网页版，重点盯 /aweme/v1/web/im/user/active/status/ 活跃状态接口：记录其返回字段结构、请求参数名（不记值）、是否带 a_bogus 签名与 Cookie（只记有无）。v3 实测 App 主接口证书锁定抓不到，Loon 纯 MITM 路线已判死。
// 无论抓包开关开没开，都计数「脚本被触发了多少次」，用来区分 MITM 没生效还是页面没触发相关接口。
// 只做一件事：验证抖音打开消息页/好友列表时，普通接口返回里有没有好友在线状态字段。
// 只记录接口路径、字段名和在线类字段的数值/布尔值；不记录账号、密码、Token、聊天内容、昵称。
// 数据只存在手机本地（$persistentStore），不上传任何服务器。验证完请关掉并删除本插件。
const DATA_KEY = "douyin_probe_data";
const RESULT_KEY = "douyin_probe_result";
const DETAIL_KEY = "douyin_probe_detail";
const LAST_VIEW_KEY = "douyin_probe_last_view";
const TEMPLATE_KEY = "douyin_probe_template";
const REPLAY_KEY = "douyin_probe_replay";
const ONLINE_KEY_RE = /online|presence|last_active|active_status|is_active|activeness/i;
const INTEREST_PATH_RE = /im|friend|message|relation|chat|conversation|online|presence|follow/i;

function arg(name) {
try {
if (typeof $argument === "object" && $argument && $argument[name]!= null) return String($argument[name]).trim();
} catch (e) {}
return "";
}
function isTrue(v) { return v === true || v === "true" || v === 1 || v === "1";}
function store(k) { try { return ($persistentStore.read(k) || "").toString();} catch (e) { return "";}}
function save(k, v) { try { $persistentStore.write(String(v), k);} catch (e) {}}
function nowStr() {
const d = new Date();
const p = (n) => String(n).padStart(2, "0");
return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}
function loadData() {
try {
const d = JSON.parse(store(DATA_KEY) || "{}");
if (d && typeof d === "object") return d;
} catch (e) {}
return {};
}
function emptyData() {
return { startedAt: nowStr(), total: 0, seenTotal: 0, seenPaths: {}, interest: {}, hits: [], userObj: {}, nonJson: {}};
}
function notify(title, body) {
try { $notification.post(title, "", body);} catch (e) {}
}

// 在 JSON 里找在线类字段。只记字段名、数值/布尔值、同层字段名列表，不记昵称等文本值。
function scanJson(root, endpoint) {
const hits = [];
const userObjPaths = {};
const dist = {};
let budget = 30000;
function walk(node, path, depth) {
if (budget-- <= 0 || depth > 9 || node == null || typeof node!== "object") return;
if (Array.isArray(node)) {
for (let i = 0; i < node.length; i++) walk(node[i], path + "[]", depth + 1);
return;
}
const keys = Object.keys(node);
const onlineKeys = keys.filter((k) => ONLINE_KEY_RE.test(k));
const userLike = keys.indexOf("nickname")!== -1 &&
(keys.indexOf("uid")!== -1 || keys.indexOf("sec_uid")!== -1 || keys.indexOf("user_id")!== -1);
if (userLike) {
userObjPaths[path] = (userObjPaths[path] || 0) + 1;
if (node.im_activeness != null) {
const dk = endpoint + " im_activeness=" + node.im_activeness;
dist[dk] = (dist[dk] || 0) + 1;
}
if (node.social_relation_type != null) {
const sk = endpoint + " social_relation_type=" + node.social_relation_type;
dist[sk] = (dist[sk] || 0) + 1;
}
}
if (onlineKeys.length) {
const vals = {};
onlineKeys.forEach((k) => {
const v = node[k];
vals[k] = (typeof v === "number" || typeof v === "boolean")? v: ("<" + typeof v + ">");
});
hits.push({
endpoint: endpoint,
jsonPath: path,
values: vals,
userLike: userLike,
siblingKeys: keys.slice(0, 40)
});
}
keys.forEach((k) => walk(node[k], path? path + "." + k: k, depth + 1));
}
walk(root, "", 0);
return { hits: hits, userObjPaths: userObjPaths, dist: dist};
}

function handleResponse() {
try {
const url = ($request && $request.url) || "";
const m = url.match(/^https:\/\/([^\/]+)(\/[^?]*)/);
if (!m) { $done({}); return;}
const endpoint = m[1] + m[2];
// 先计数：证明 MITM 解密和脚本触发是否正常（只记路径，不看内容）
const seen = loadData();
if (!seen.startedAt) Object.assign(seen, emptyData());
seen.seenTotal = (seen.seenTotal || 0) + 1;
seen.seenPaths = seen.seenPaths || {};
if (seen.seenPaths[endpoint] || Object.keys(seen.seenPaths).length < 120) {
seen.seenPaths[endpoint] = (seen.seenPaths[endpoint] || 0) + 1;
}
save(DATA_KEY, JSON.stringify(seen));
if (!isTrue(arg("captureOn"))) { $done({}); return;}
const body = ($response && $response.body) || "";
const interest = INTEREST_PATH_RE.test(m[2]);
const quickHit = body.length <= 2000000 && ONLINE_KEY_RE.test(body);
if (!interest &&!quickHit) { $done({}); return;}

const data = loadData();
if (!data.startedAt) Object.assign(data, emptyData());
data.total = (data.total || 0) + 1;
data.interest = data.interest || {};
data.hits = data.hits || [];
data.userObj = data.userObj || {};
data.nonJson = data.nonJson || {};
data.interest[endpoint] = (data.interest[endpoint] || 0) + 1;

if (m[2].indexOf("active/status") !== -1) {
try {
const q = url.split("?")[1] || "";
const qkeys = q ? q.split("&").map((kv) => kv.split("=")[0]) : [];
const hdrs = ($request && $request.headers) || {};
const hkeys = Object.keys(hdrs).map((k) => k.toLowerCase());
data.activeMeta = {
method: ($request && $request.method) || "?",
queryKeys: qkeys,
hasABogus: qkeys.indexOf("a_bogus") !== -1,
hasCookie: hkeys.indexOf("cookie") !== -1,
respKeys: null, respSample: null
};
} catch (e) {}
}
let parsed = null;
const trimmed = body.replace(/^\s+/, "");
if (trimmed.charAt(0) === "{" || trimmed.charAt(0) === "[") {
try { parsed = JSON.parse(body);} catch (e) { parsed = null;}
}
if (parsed == null) {
const ct = (($response.headers || {})["Content-Type"] || ($response.headers || {})["content-type"] || "unknown").split(";")[0];
const key = endpoint + " (" + ct + ", " + body.length + "B)";
data.nonJson[key] = (data.nonJson[key] || 0) + 1;
} else {
if (m[2].indexOf("active/status") !== -1 && data.activeMeta) {
try {
data.activeMeta.respKeys = Array.isArray(parsed) ? ["(array)"] : Object.keys(parsed);
const arr = Array.isArray(parsed) ? parsed : (parsed.data || []);
if (Array.isArray(arr) && arr.length && typeof arr[0] === "object") {
const sample = {};
Object.keys(arr[0]).forEach((k) => {
const v = arr[0][k];
sample[k] = (typeof v === "number" || typeof v === "boolean") ? v : ("<" + typeof v + ">");
});
data.activeMeta.respSample = sample;
data.activeMeta.respCount = arr.length;
}
} catch (e) {}
}
const found = scanJson(parsed, endpoint);
data.dist = data.dist || {};
Object.keys(found.dist || {}).forEach((k) => { data.dist[k] = Math.max(data.dist[k] || 0, found.dist[k]); });
Object.keys(found.userObjPaths).forEach((p) => {
const key = endpoint + ":: " + p;
data.userObj[key] = Math.max(data.userObj[key] || 0, found.userObjPaths[p]);
});
found.hits.forEach((h) => {
const sig = h.endpoint + "|" + h.jsonPath + "|" + Object.keys(h.values).sort().join(",");
const exists = data.hits.some((x) => x.sig === sig);
if (!exists && data.hits.length < 60) {
h.sig = sig;
h.at = nowStr();
data.hits.push(h);
}
});
}
save(DATA_KEY, JSON.stringify(data));
} catch (e) {}
$done({});
}

function buildReport() {
const data = loadData();
if (!data.startedAt) {
return "还没有抓到任何记录。先打开插件页「开始抓包」开关，再打开抖音进消息页/好友列表停留半分钟，然后回来查看。";
}
const lines = [];
lines.push("抓包开始：" + data.startedAt);
lines.push("脚本触发次数（MITM是否生效）：" + (data.seenTotal || 0));
lines.push("相关请求数（开关打开时扫描的）：" + (data.total || 0));
lines.push("");
lines.push("【在线字段命中】" + ((data.hits || []).length? ("共 " + data.hits.length + " 处"): "无"));
(data.hits || []).forEach((h, i) => {
lines.push((i + 1) + ". " + h.endpoint);
lines.push(" 位置：" + (h.jsonPath || "(根)") + (h.userLike? "（用户对象）": ""));
lines.push(" 字段：" + JSON.stringify(h.values));
lines.push(" 同层字段：" + h.siblingKeys.join(", "));
});
lines.push("");
lines.push("【用户对象出现位置】");
const uo = Object.keys(data.userObj || {});
if (!uo.length) lines.push("无");
uo.forEach((k) => lines.push("- " + k + " ×" + data.userObj[k]));
lines.push("");
lines.push("【相关接口】");
Object.keys(data.interest || {}).sort((a, b) => data.interest[b] - data.interest[a])
.forEach((k) => lines.push("- " + k + " ×" + data.interest[k]));
const nj = Object.keys(data.nonJson || {});
if (nj.length) {
lines.push("");
lines.push("【非JSON响应】");
nj.forEach((k) => lines.push("- " + k + " ×" + data.nonJson[k]));
}
lines.push("");
lines.push("脚本触发过的接口（前20）：");
Object.keys(data.seenPaths || {}).sort((a, b) => data.seenPaths[b] - data.seenPaths[a]).slice(0, 20)
.forEach((k) => lines.push("- " + k + " x" + data.seenPaths[k]));
lines.push("");
const distKeys = Object.keys(data.dist || {});
if (distKeys.length) {
lines.push("【im_activeness / 关系类型分布】");
distKeys.sort().forEach((k) => lines.push("- " + k + " ×" + data.dist[k]));
lines.push("");
}
try {
const tpl = JSON.parse(store(TEMPLATE_KEY) || "{}");
const tplNames = Object.keys(tpl);
lines.push("【请求模板】" + (tplNames.length ? ("已抓到 " + tplNames.join(", ")) : "还没抓到"));
tplNames.forEach((n) => {
const t = tpl[n];
const q = (t.url.split("?")[1] || "");
const qk = q ? q.split("&").map((kv) => kv.split("=")[0]) : [];
lines.push("- " + n + " " + t.method + " 参数名：" + (qk.join(", ") || "无") + "，带a_bogus：" + (qk.indexOf("a_bogus") !== -1) + "，body长度：" + ((t.body || "").length));
});
const rp = store(REPLAY_KEY);
if (rp) { lines.push(""); lines.push("【重放测试】"); lines.push(rp); }
lines.push("");
} catch (e) {}
if (data.activeMeta) {
lines.push("【active/status 接口】");
lines.push("方法：" + data.activeMeta.method + "，带Cookie：" + data.activeMeta.hasCookie + "，带a_bogus签名：" + data.activeMeta.hasABogus);
lines.push("请求参数名：" + (data.activeMeta.queryKeys.join(", ") || "无"));
lines.push("返回顶层字段：" + ((data.activeMeta.respKeys || []).join(", ") || "未解析"));
if (data.activeMeta.respSample) lines.push("data[0]字段与数值：" + JSON.stringify(data.activeMeta.respSample) + "（共" + data.activeMeta.respCount + "条）");
lines.push("");
}
if (!(data.seenTotal || 0)) {
lines.push("结论：脚本一次都没被触发。说明 MITM 没解密到抖音域名（证书没信任/MITM没开/抖音证书锁定），或插件没启用。这不是在线状态不存在，是抓包通道没通。");
} else if (!(data.total || 0)) {
lines.push("结论：脚本触发了但没扫描到相关接口。检查开始抓包开关是否打开，并确认进了消息页/好友列表。");
} else {
lines.push((data.hits || []).length
? "结论：普通接口里有在线类字段，可以继续做 Loon 后台轮询版。"
: "结论：这次没抓到在线字段。可能在线状态只走私信长连接，也可能没进对页面。可以再抓一次：进消息页、点开一个互关好友聊天页再退回。");
}
return lines.join("\n");
}

function handleView() {
const last = parseInt(store(LAST_VIEW_KEY) || "0", 10);
if (Date.now() - last < 180000) { $done({}); return;}
save(LAST_VIEW_KEY, String(Date.now()));
const report = buildReport();
save(RESULT_KEY, nowStr() + "\n" + report);
save(DETAIL_KEY, report);
const data = loadData();
const hitCount = (data.hits || []).length;
const summary = "脚本触发 " + (data.seenTotal || 0) + " 次，相关请求 " + (data.total || 0) + " 个，在线字段命中 " + hitCount + " 处。" +
(hitCount? "有戏，普通接口能拿到在线状态。": "这次没命中，先别急着判死刑。") +
"完整结果在 Relay「抖音在线状态抓包验证」里，截图发我。看完把「查看抓包结果」和「开始抓包」开关都关掉。";
notify("抖音在线状态抓包结果", summary);
$done({});
}

function handleReset() {
save(DATA_KEY, "");
save(RESULT_KEY, "");
save(DETAIL_KEY, "");
save(LAST_VIEW_KEY, "0");
save(TEMPLATE_KEY, "");
save(REPLAY_KEY, "");
notify("抖音抓包记录已清空", "把「清空抓包记录」开关关掉，再打开「开始抓包」重新抓。");
$done({});
}

function handleRequestCapture() {
try {
const url = ($request && $request.url) || "";
let name = "";
if (url.indexOf("spotlight/relation") !== -1) name = "spotlight_relation";
else if (url.indexOf("im/user/info") !== -1) name = "im_user_info";
if (name && isTrue(arg("captureOn"))) {
let tpl = {};
try { tpl = JSON.parse(store(TEMPLATE_KEY) || "{}"); } catch (e) {}
tpl[name] = {
url: url,
method: ($request.method || "GET"),
headers: $request.headers || {},
body: $request.body || "",
at: nowStr()
};
save(TEMPLATE_KEY, JSON.stringify(tpl));
}
} catch (e) {}
$done({});
}

function handleReplay() {
let tpl = {};
try { tpl = JSON.parse(store(TEMPLATE_KEY) || "{}"); } catch (e) {}
const names = Object.keys(tpl);
if (!names.length) {
notify("抖音重放测试", "还没抓到请求模板。先开抓包打开 douyin.com 消息页，再来重放。");
$done({}); return;
}
const name = tpl.spotlight_relation ? "spotlight_relation" : names[0];
const t = tpl[name];
const opt = { url: t.url, headers: t.headers || {} };
if (t.body) opt.body = t.body;
const done = (err, resp, body) => {
let msg = "";
try {
const status = resp && (resp.status || resp.statusCode);
msg = "模板：" + name + "（抓于 " + t.at + "）\nHTTP状态：" + status + (err ? ("，错误：" + err) : "");
let parsed = null;
try { parsed = JSON.parse(body || ""); } catch (e) {}
if (parsed) {
msg += "\nstatus_code：" + parsed.status_code;
const arr = parsed.followings || parsed.data || [];
if (Array.isArray(arr)) {
const dist = {};
arr.forEach((u) => { if (u && u.im_activeness != null) dist[u.im_activeness] = (dist[u.im_activeness] || 0) + 1; });
msg += "\n用户数：" + arr.length + "，im_activeness分布：" + JSON.stringify(dist);
}
} else {
msg += "\n返回不是JSON，长度：" + ((body || "").length);
}
} catch (e) { msg = "重放异常：" + e; }
save(REPLAY_KEY, nowStr() + "\n" + msg);
notify("抖音重放测试结果", msg + "\n把「重放测试」开关关掉。");
$done({});
};
try {
if ((t.method || "GET").toUpperCase() === "POST") $httpClient.post(opt, done);
else $httpClient.get(opt, done);
} catch (e) { done(String(e), null, ""); }
}

(function main() {
if (typeof $response!== "undefined" && typeof $request!== "undefined") { handleResponse(); return;}
if (typeof $request!== "undefined" && typeof $response=== "undefined") { handleRequestCapture(); return;}
let name = "";
try { name = ($script && $script.name) || "";} catch (e) {}
if (name.indexOf("清空")!== -1) { handleReset(); return;}
if (name.indexOf("重放")!== -1) { handleReplay(); return;}
handleView();
})();

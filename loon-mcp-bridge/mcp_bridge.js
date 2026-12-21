// Loon MCP 中转桥手机端（每分钟轮询）
// Relay 填：loon_bridge_url（Worker 地址）、loon_bridge_phone_key（桥密钥）
// MCP 授权 Key 复用 loon_mcp_key，只发给本机 127.0.0.1:9270，永不外传。
// 只读白名单双重校验：Worker 已拦，这里再拦一次，写工具一律拒绝执行。
const WHITELIST = ["__tools_list", "loon_status", "loon_memory", "loon_profile_list", "loon_rule_match"];
const MCP_KEY = ($persistentStore.read("loon_mcp_key") || "").trim();
const BRIDGE_URL = ($persistentStore.read("loon_bridge_url") || "").trim().replace(/\/+$/, "");
const PHONE_KEY = ($persistentStore.read("loon_bridge_phone_key") || "").trim();
const MCP_URL = "http://127.0.0.1:9270/mcp";
const MAX_RESULT_CHARS = 50000;

function parseBody(data) {
  if (!data) return null;
  try { return JSON.parse(data); } catch (e) {}
  let last = null;
  String(data).split(/\r?\n/).forEach(function (line) {
    if (line.indexOf("data:") === 0) {
      try { last = JSON.parse(line.slice(5).trim()); } catch (e) {}
    }
  });
  return last;
}
function httpPost(url, headers, body, cb) {
  $httpClient.post({ url: url, headers: headers, body: body, timeout: 15000 },
    function (err, resp, data) { cb(err, resp || {}, data || ""); });
}
function statusOf(resp) { return resp.status || resp.statusCode || 0; }
function sessionOf(resp) {
  const h = resp.headers || {};
  return h["Mcp-Session-Id"] || h["mcp-session-id"] || h["MCP-Session-Id"] || "";
}
function rpc(payload, sid, cb) {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "Authorization": "Bearer " + MCP_KEY,
  };
  if (sid) headers["Mcp-Session-Id"] = sid;
  httpPost(MCP_URL, headers, JSON.stringify(payload), cb);
}
function postResult(id, ok, result, error, cb) {
  let text = result == null ? null : JSON.stringify(result);
  if (text && text.length > MAX_RESULT_CHARS) {
    text = JSON.stringify({ truncated: true, preview: text.slice(0, MAX_RESULT_CHARS) });
  }
  httpPost(BRIDGE_URL + "/result",
    { "Content-Type": "application/json", "Authorization": "Bearer " + PHONE_KEY },
    JSON.stringify({ id: id, ok: ok, result: text ? JSON.parse(text) : null, error: error || null }),
    function () { cb(); });
}
function runCommand(cmd, cb) {
  if (WHITELIST.indexOf(cmd.tool) < 0) {
    postResult(cmd.id, false, null, "tool_not_allowed_on_phone:" + cmd.tool, cb);
    return;
  }
  if (!MCP_KEY) { postResult(cmd.id, false, null, "loon_mcp_key_missing_in_relay", cb); return; }
  rpc({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {},
      clientInfo: { name: "loon-mcp-bridge", version: "1.0" } },
  }, "", function (err, resp) {
    const st = statusOf(resp);
    if (err || st < 200 || st >= 300) {
      postResult(cmd.id, false, null, "mcp_initialize_failed:" + (err || st), cb);
      return;
    }
    const sid = sessionOf(resp);
    rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, sid, function () {
      const payload = cmd.tool === "__tools_list"
        ? { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }
        : { jsonrpc: "2.0", id: 2, method: "tools/call",
            params: { name: cmd.tool, arguments: cmd.arguments || {} } };
      rpc(payload, sid, function (err2, resp2, data2) {
        const st2 = statusOf(resp2);
        if (err2 || st2 < 200 || st2 >= 300) {
          postResult(cmd.id, false, null, "mcp_call_failed:" + (err2 || st2), cb);
          return;
        }
        const obj = parseBody(data2);
        if (obj && obj.error) {
          postResult(cmd.id, false, null, "mcp_error:" + JSON.stringify(obj.error).slice(0, 1000), cb);
        } else {
          // tools/list 只回工具名+只读标记，避免超限
          let result = obj ? obj.result : null;
          if (cmd.tool === "__tools_list" && result && Array.isArray(result.tools)) {
            result = { tools: result.tools.map(function (t) {
              return { name: t.name, readOnly: !!(t.annotations && t.annotations.readOnlyHint) };
            }) };
          }
          postResult(cmd.id, true, result, null, cb);
        }
      });
    });
  });
}

(function main() {
  if (!BRIDGE_URL || !PHONE_KEY) { $done(); return; } // 未配置静默，不刷通知
  httpPost(BRIDGE_URL + "/poll",
    { "Content-Type": "application/json", "Authorization": "Bearer " + PHONE_KEY },
    "{}", function (err, resp, data) {
      if (err || statusOf(resp) !== 200) { $done(); return; }
      let cmds = [];
      try { cmds = JSON.parse(data).commands || []; } catch (e) {}
      const now = Date.now();
      cmds = cmds.filter(function (c) { return c.expires_at > now; });
      (function next(i) {
        if (i >= cmds.length) { $done(); return; }
        runCommand(cmds[i], function () { next(i + 1); });
      })(0);
    });
})();

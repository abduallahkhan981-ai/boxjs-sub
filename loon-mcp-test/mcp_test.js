// Loon MCP 本机连通测试（只读）
// 只做 initialize + tools/list，不读配置、不改任何东西。
// 授权 Key 从 Relay 的 loon_mcp_key 读取，只发给本机 127.0.0.1:9270。

const KEY = ($persistentStore.read("loon_mcp_key") || "").trim();
const URL = "http://127.0.0.1:9270/mcp";

function now() {
  const d = new Date();
  const p = (n) => (n < 10 ? "0" + n : "" + n);
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
    " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

function finish(title, body) {
  $persistentStore.write(now() + " " + title + "：" + body, "loon_mcp_test_result");
  $notification.post("Loon MCP 测试", title, body);
  $done();
}

function parseBody(data) {
  if (!data) return null;
  try { return JSON.parse(data); } catch (e) {}
  // SSE 格式：逐行找 data: 开头
  const lines = String(data).split(/\r?\n/);
  let last = null;
  for (const line of lines) {
    if (line.indexOf("data:") === 0) {
      try { last = JSON.parse(line.slice(5).trim()); } catch (e) {}
    }
  }
  return last;
}

function rpc(payload, sessionId, cb) {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "Authorization": "Bearer " + KEY
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  $httpClient.post({
    url: URL,
    headers: headers,
    body: JSON.stringify(payload),
    timeout: 10000
  }, function (err, resp, data) {
    cb(err, resp || {}, data || "");
  });
}

function statusOf(resp) {
  return resp.status || resp.statusCode || 0;
}

function sessionOf(resp) {
  const h = resp.headers || {};
  return h["Mcp-Session-Id"] || h["mcp-session-id"] || h["MCP-Session-Id"] || "";
}

(function main() {
  // 开关开着时每分钟触发，10 分钟内只测一次，避免刷屏
  const last = parseInt($persistentStore.read("loon_mcp_test_last") || "0", 10);
  const t = Date.now();
  if (t - last < 10 * 60 * 1000) { $done(); return; }
  $persistentStore.write(String(t), "loon_mcp_test_last");

  if (!KEY) {
    finish("还没填 Key", "去 Relay「Loon MCP 测试」里填授权 Key 并保存，再打开手动测试开关。");
    return;
  }

  rpc({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "loon-mcp-bridge-test", version: "1.0" }
    }
  }, "", function (err, resp, data) {
    const st = statusOf(resp);
    if (err) {
      finish("连不上本机 MCP", "脚本请求 127.0.0.1:9270 失败：" + err + "。确认 MCP 已启用。");
      return;
    }
    if (st === 401) { finish("Key 不对", "本机 MCP 通了，但授权 Key 被拒（401）。核对 Relay 里填的 Key。"); return; }
    if (st === 403) { finish("被拒绝（403）", "本机请求也被拒，记下这个结果告诉小乐。"); return; }
    if (st < 200 || st >= 300) {
      finish("initialize 失败", "状态码 " + st + "，记下告诉小乐。");
      return;
    }
    const sid = sessionOf(resp);
    rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, sid, function () {
      rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, sid,
        function (err2, resp2, data2) {
          const st2 = statusOf(resp2);
          if (err2) { finish("列工具失败", "请求错误：" + err2); return; }
          const obj = parseBody(data2);
          const tools = obj && obj.result && obj.result.tools;
          if (Array.isArray(tools)) {
            const names = tools.slice(0, 5).map(function (x) { return x.name; }).join("、");
            finish("连通了！", "本机 MCP 可用，共 " + tools.length + " 个工具，如：" + names + "。中转桥路线成立，告诉小乐。");
          } else {
            finish("列工具异常", "状态码 " + st2 + "，返回没解析出工具列表，记下告诉小乐。");
          }
        });
    });
  });
})();

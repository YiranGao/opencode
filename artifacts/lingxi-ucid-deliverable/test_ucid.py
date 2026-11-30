#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LingxiCode ucid · 多场景模拟对话测试脚本（Python 3.9+，零第三方依赖）

默认起三个本机 mock 服务，完全离线跑：
  - mock opencode server   模拟 legacy /session/* 与 current /api/session/*
  - mock 模型网关           记录收到的请求头（含 ucid），返回 SSE 流
  - 容器代理（真实 Node 进程，proxy/ucid-proxy.js）  +  插件（真实 Node 桥接）

覆盖场景见 --list。重点是：
  [1] 创建对话并附带用户（ucid + 业务 meta 字段）
  [2] 只回传 ucid 的错误示范 —— 演示 PATCH metadata「整体替换」会丢字段
  [3] 切换对话用户（先 GET 全量 → 只改 ucid → 整体回传），断言其它 meta 逐项不变
  [7~] 插件注入 / 并发不串号 / 静默降级 / strict / debug 日志
  [~] 代理免注册反查、伪造头覆盖、SSE 透传、strict 403

用法：
  python test_ucid.py                         # 默认：mock 模式跑全部场景
  python test_ucid.py --list                  # 只列场景
  python test_ucid.py --only http             # 只跑 HTTP 语义场景
  python test_ucid.py --only plugin           # 只跑插件场景
  python test_ucid.py --only proxy            # 只跑代理场景
  python test_ucid.py --live http://127.0.0.1:4096            # 对真实 opencode serve 跑 HTTP 语义
  python test_ucid.py --live http://127.0.0.1:4096 --auth user:pass
  python test_ucid.py --debug-demo                # 本地复现「插件日志 + 网关 access log」两种排查方法

--live 会在真实库里创建若干测试 session（名称带 ucid_test_ 前缀），不会删除；
模型请求是否真的带 ucid 请在网关侧抓包确认，脚本无法替你验证出站头。
--debug-demo 用真实插件/代理 + mock 服务，直接打印插件日志与网关 access log 两种排查效果。
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent
PLUGIN = ROOT / "plugin" / "lingxi-ucid.js"
PROXY = ROOT / "proxy" / "ucid-proxy.js"

BASE_META = {
    "ucid": "001287516",
    "tenant": "crm",
    "ticket": "T-123",
    "region": "sz",
    "cost_center": "CC-8848",
}


# --------------------------------------------------------------------------- 输出

class Report:
    def __init__(self):
        self.passed = 0
        self.failed = 0
        self.demo = 0

    def ok(self, name, detail=""):
        self.passed += 1
        print(f"  [PASS] {name}" + (f"  — {detail}" if detail else ""))

    def fail(self, name, detail=""):
        self.failed += 1
        print(f"  [FAIL] {name}" + (f"  — {detail}" if detail else ""))

    def check(self, cond, name, detail=""):
        (self.ok if cond else self.fail)(name, detail)
        return bool(cond)

    def note(self, name, detail=""):
        self.demo += 1
        print(f"  [DEMO] {name}" + (f"  — {detail}" if detail else ""))

    def section(self, title):
        print(f"\n{title}")

    def summary(self):
        total = self.passed + self.failed
        print("\n" + "=" * 66)
        print(f"结果：{total} 项断言，PASS {self.passed}，FAIL {self.failed}，演示项 {self.demo}")
        print("=" * 66)
        return 0 if self.failed == 0 else 1


def show(label, value):
    print(f"    {label}: {json.dumps(value, ensure_ascii=False, sort_keys=True)}")


# --------------------------------------------------------------------------- HTTP 工具

def http_json(method, url, body=None, headers=None, timeout=10, auth=None):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    hdrs = {"content-type": "application/json"}
    hdrs.update(headers or {})
    if auth:
        hdrs["authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8", "replace")
            parsed = json.loads(raw) if raw.lstrip().startswith(("{", "[")) else raw
            return res.status, parsed, dict(res.headers)
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", "replace")
        parsed = json.loads(raw) if raw.lstrip().startswith(("{", "[")) else raw
        return err.code, parsed, dict(err.headers)
    except Exception as err:  # 网络错误也要能反馈
        return -1, {"error": str(err)}, {}


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port, path="/_ucid/health", timeout=8.0, proc=None):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc is not None and proc.poll() is not None:
            return False
        status, _, _ = http_json("GET", f"http://127.0.0.1:{port}{path}", timeout=1)
        if status != -1:
            return True
        time.sleep(0.1)
    return False


# --------------------------------------------------------------------------- Mock opencode server

class OpencodeState:
    def __init__(self):
        self.sessions = {}
        self.messages = []
        self.v2_created = []
        self.counter = 0
        self.lock = threading.Lock()


def make_opencode_handler(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, status, payload):
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read(self):
            size = int(self.headers.get("content-length", "0") or 0)
            if not size:
                return {}
            try:
                return json.loads(self.rfile.read(size).decode("utf-8"))
            except Exception:
                return {}

        def _sid(self, prefix="/session/"):
            path = self.path.split("?")[0]
            return path[len(prefix):].split("/")[0] if path.startswith(prefix) else ""

        def do_POST(self):
            path = self.path.split("?")[0]
            body = self._read()

            # V2 current protocol：模拟「无 metadata、无 PATCH」，故意忽略传入的 metadata
            if path == "/api/session":
                with state.lock:
                    state.counter += 1
                    sid = f"ses_v2_{state.counter}"
                state.v2_created.append(body)
                return self._send(200, {"data": {"id": sid, "location": {"directory": "/workspace"}}})

            if path == "/session":
                with state.lock:
                    state.counter += 1
                    sid = f"ses_ucid_test_{state.counter}"
                    info = {
                        "id": sid,
                        "title": body.get("title", "ucid test session"),
                        "time": {"created": int(time.time() * 1000)},
                    }
                    # 源码语义：未传 metadata 时该字段不存在，而不是 {}
                    if "metadata" in body:
                        info["metadata"] = body["metadata"]
                    state.sessions[sid] = info
                return self._send(200, info)

            if re.fullmatch(r"/session/[^/]+/message", path):
                sid = self._sid()
                with state.lock:
                    state.messages.append({"sessionID": sid, "body": body})
                return self._send(200, {"info": {"id": f"msg_{len(state.messages)}"}, "parts": [{"type": "text", "text": "ok"}]})

            return self._send(404, {"error": "not found"})

        def do_GET(self):
            path = self.path.split("?")[0]

            if path.startswith("/api/session/"):
                sid = path[len("/api/session/"):]
                # V2 SessionV2.Info 不含 metadata
                return self._send(200, {"data": {"id": sid, "location": {"directory": "/workspace"}}})

            if path.startswith("/session/"):
                sid = self._sid()
                with state.lock:
                    info = state.sessions.get(sid)
                return self._send(200, info) if info else self._send(404, {"error": "session not found"})

            return self._send(404, {"error": "not found"})

        def do_PATCH(self):
            path = self.path.split("?")[0]

            # V2 没有 PATCH 端点
            if path.startswith("/api/session/"):
                return self._send(405, {"error": "method not allowed"})

            if path.startswith("/session/"):
                sid = self._sid()
                body = self._read()
                with state.lock:
                    info = state.sessions.get(sid)
                    if not info:
                        return self._send(404, {"error": "session not found"})
                    if "metadata" in body:
                        if body["metadata"] is None:
                            return self._send(400, {"error": "metadata must be a record"})
                        # 关键：整体替换，不做 {...old, ...new}
                        info["metadata"] = body["metadata"]
                    if "title" in body:
                        info["title"] = body["title"]
                    snapshot = dict(info)
                return self._send(200, snapshot)

            return self._send(404, {"error": "not found"})

    return Handler


class GatewayState:
    def __init__(self):
        self.records = []
        self.lock = threading.Lock()

    def reset(self):
        with self.lock:
            self.records = []

    def records_snapshot(self):
        with self.lock:
            return [dict(item) for item in self.records]


def make_gateway_handler(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == "/_log":
                raw = json.dumps(state.records_snapshot(), ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            if self.path == "/_reset":
                state.reset()
                self.send_response(200)
                self.send_header("content-length", "0")
                self.end_headers()
                return
            self.send_response(404)
            self.send_header("content-length", "0")
            self.end_headers()

        def do_POST(self):
            size = int(self.headers.get("content-length", "0") or 0)
            if size:
                self.rfile.read(size)
            with state.lock:
                state.records.append({
                    "path": self.path,
                    "ucid": self.headers.get("ucid"),
                    "session": self.headers.get("x-session-id"),
                    "all_headers": {k.lower(): v for k, v in self.headers.items()},
                })
            frames = [
                'data: {"choices":[{"delta":{"content":"hello "}}]}\n\n',
                'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
                "data: [DONE]\n\n",
            ]
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.send_header("cache-control", "no-cache")
            self.end_headers()
            for frame in frames:
                try:
                    self.wfile.write(frame.encode("utf-8"))
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError):
                    return

    return Handler


def start_server(handler_cls):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, server.server_address[1]


def stop_server(server):
    server.shutdown()
    server.server_close()


# --------------------------------------------------------------------------- Node 桥：驱动真实插件

NODE_BRIDGE = r'''
import { pathToFileURL } from "node:url";
const plugin = await import(pathToFileURL(process.env.UCID_PLUGIN_PATH).href);
const base = process.env.UCID_MOCK_BASE;
const client = {
  session: {
    get: async ({ path }) => {
      const res = await fetch(`${base}/session/${encodeURIComponent(path.id)}`);
      if (!res.ok) return { data: undefined };
      return { data: await res.json() };
    },
  },
};
const cases = JSON.parse(process.env.UCID_PLUGIN_CASES);
const out = [];
for (const c of cases) {
  const hooks = await plugin.default.server({ client }, c.options ?? {});
  let error = null;
  if (c.sessionIDs) {
    const pairs = c.sessionIDs.map((id) => ({ id, output: { headers: {} } }));
    try {
      await Promise.all(pairs.map((p) => hooks["chat.headers"]({ sessionID: p.id }, p.output)));
    } catch (e) { error = String(e?.message ?? e); }
    out.push({ name: c.name, concurrent: pairs.map((p) => ({ sessionID: p.id, headers: p.output.headers })), error });
    continue;
  }
  const output = { headers: {} };
  try {
    await hooks["chat.headers"]({ sessionID: c.sessionID }, output);
  } catch (e) { error = String(e?.message ?? e); }
  out.push({ name: c.name, headers: output.headers, error });
}
console.log("__RESULT__" + JSON.stringify(out));
'''


def run_plugin_bridge(cases, mock_base, extra_env=None):
    env = os.environ.copy()
    env["UCID_PLUGIN_PATH"] = str(PLUGIN)
    env["UCID_MOCK_BASE"] = mock_base
    env["UCID_PLUGIN_CASES"] = json.dumps(cases, ensure_ascii=False)
    if extra_env:
        env.update(extra_env)
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_BRIDGE],
        env=env, capture_output=True, text=True, timeout=40,
    )
    match = re.search(r"__RESULT__([^\n]+)", proc.stdout)
    if not match:
        raise RuntimeError(f"插件桥接未返回结果：stdout={proc.stdout!r} stderr={proc.stderr!r}")
    return json.loads(match.group(1)), proc.stdout, proc.stderr


# --------------------------------------------------------------------------- 容器代理（真实 Node 进程）

def start_proxy(gateway_port, opencode_port, strict=False, extra_env=None):
    port = free_port()
    env = os.environ.copy()
    env.update({
        "UCID_UPSTREAM": f"http://127.0.0.1:{gateway_port}",
        "UCID_SESSION_API": f"http://127.0.0.1:{opencode_port}",
        "UCID_PORT": str(port),
        "UCID_HOST": "127.0.0.1",
        "UCID_STRICT": "1" if strict else "0",
    })
    if extra_env:
        env.update(extra_env)
    proc = subprocess.Popen(
        ["node", str(PROXY)], env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    if not wait_port(port, proc=proc):
        proc.terminate()
        raise RuntimeError("容器代理启动超时（本机需要 Node 18+）")
    return proc, port


def stop_proxy(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()


def post_chat(proxy_port, session_id, forged=None, extra_headers=None, body=None):
    headers = {"content-type": "application/json", "x-session-id": session_id}
    if forged is not None:
        headers["ucid"] = forged
    headers.update(extra_headers or {})
    return http_json(
        "POST", f"http://127.0.0.1:{proxy_port}/v1/chat/completions",
        body=body or {"model": "demo", "messages": [{"role": "user", "content": "hi"}]},
        headers=headers,
    )


# --------------------------------------------------------------------------- 场景：HTTP 语义

def http_scenarios(report, base, auth=None, live=False):
    report.section("[HTTP] 会话 metadata 语义（创建 / 切换 / 整体替换）")

    # [1] 创建对话并附带用户 -------------------------------------------------
    print("\n  场景 1 · 创建对话并附带用户（ucid + 业务 meta 字段）")
    meta = dict(BASE_META)
    if live:
        payload = {"title": "ucid_test_create", "metadata": meta}
    else:
        payload = {"metadata": meta}
    status, created, _ = http_json("POST", f"{base}/session", payload, auth=auth)
    sid = created.get("id") if isinstance(created, dict) else None
    report.check(status == 200 and bool(sid), "创建会话成功", f"status={status} id={sid}")
    if not sid:
        return None
    show("创建时 metadata", meta)
    status, fetched, _ = http_json("GET", f"{base}/session/{sid}", auth=auth)
    report.check(fetched.get("metadata") == meta, "GET 回读：ucid 与全部业务字段齐全")
    show("回读 metadata", fetched.get("metadata"))

    # 模拟发一条消息（完整对话流程）
    status, _, _ = http_json(
        "POST", f"{base}/session/{sid}/message",
        {"parts": [{"type": "text", "text": "帮我写个函数"}]}, auth=auth,
    )
    report.check(status == 200, "模拟发一条消息（对话链路可达）", f"status={status}")

    # [2] 错误示范：只回传 ucid --------------------------------------------
    print("\n  场景 2 · 错误示范：只回传 ucid（演示 PATCH 整体替换会丢字段）")
    status, bad, _ = http_json(
        "PATCH", f"{base}/session/{sid}", {"metadata": {"ucid": "001287517"}}, auth=auth,
    )
    show("before", meta)
    show("after ", bad.get("metadata"))
    lost = sorted(set(meta) - set(bad.get("metadata") or {}))
    report.note("复现丢字段", f"丢失 {lost}（这是预期演示，不是失败）")
    report.check(
        bad.get("metadata") == {"ucid": "001287517"} and len(lost) == len(meta) - 1,
        "确认服务端是整体替换，不是合并",
    )

    # 恢复成完整 metadata，便于后续场景
    http_json("PATCH", f"{base}/session/{sid}", {"metadata": meta}, auth=auth)

    # [3] 正确切换用户 ------------------------------------------------------
    print("\n  场景 3 · 切换对话用户（先 GET 全量 → 只改 ucid → 整体回传）")
    status, current, _ = http_json("GET", f"{base}/session/{sid}", auth=auth)
    before = dict(current.get("metadata") or {})
    merged = dict(before)
    merged["ucid"] = "001287517"
    show("before", before)
    status, after, _ = http_json("PATCH", f"{base}/session/{sid}", {"metadata": merged}, auth=auth)
    show("after ", after.get("metadata"))
    report.check(status == 200, "PATCH 切换成功", f"status={status}")
    report.check(after.get("metadata", {}).get("ucid") == "001287517", "ucid 已切换为 001287517")
    other_before = {k: v for k, v in before.items() if k != "ucid"}
    other_after = {k: v for k, v in (after.get("metadata") or {}).items() if k != "ucid"}
    report.check(other_before == other_after, "除 ucid 外其它 metadata 字段逐项不变", f"共 {len(other_before)} 个字段")
    show("保持不变的字段", other_after)
    report.check(before.get("tenant") == after.get("metadata", {}).get("tenant"), "抽查 tenant 未被清空")

    # [4] 其它 metadata 语义 ------------------------------------------------
    if not live:
        print("\n  场景 4 · 其它 metadata 语义（不传 / 空对象 / null）")
        http_json("PATCH", f"{base}/session/{sid}", {"title": "renamed"}, auth=auth)
        _, keep, _ = http_json("GET", f"{base}/session/{sid}", auth=auth)
        report.check(keep.get("metadata") == merged and keep.get("title") == "renamed",
                     "不传 metadata 时保持原值，其它字段可独立更新")
        _, cleared, _ = http_json("PATCH", f"{base}/session/{sid}", {"metadata": {}}, auth=auth)
        report.check(cleared.get("metadata") == {}, "metadata:{} 清空全部字段")
        code, _, _ = http_json("PATCH", f"{base}/session/{sid}", {"metadata": None}, auth=auth)
        report.check(code == 400, "metadata:null 返回 400", f"status={code}")
        http_json("PATCH", f"{base}/session/{sid}", {"metadata": merged}, auth=auth)

    # [5] 多 session 并发不串号 ---------------------------------------------
    print("\n  场景 5 · 多用户并发（三个 session 各自不同 ucid）")
    ids = []
    for i, ucid in enumerate(["001287516", "009876543", "001111111"], start=1):
        m = dict(BASE_META)
        m["ucid"] = ucid
        _, info, _ = http_json("POST", f"{base}/session", {"metadata": m}, auth=auth)
        if isinstance(info, dict) and info.get("id"):
            ids.append((info["id"], ucid, m))

    def fetch_meta(item):
        _, info, _ = http_json("GET", f"{base}/session/{item[0]}", auth=auth)
        return item[0], item[1], info.get("metadata")

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(fetch_meta, ids))
    report.check(len(results) == 3, "三个会话均创建成功")
    for session_id, expected_ucid, got in results:
        report.check(
            isinstance(got, dict) and got.get("ucid") == expected_ucid,
            f"并发隔离 {session_id}", f"期望 ucid={expected_ucid}，实际={got.get('ucid') if isinstance(got, dict) else got}",
        )

    # [6] V2 端点误用（仅 mock 模式） ---------------------------------------
    if not live:
        print("\n  场景 6 · V2 /api/session 误用检测（应表现为写不进 metadata）")
        status, v2info, _ = http_json(
            "POST", f"{base}/api/session",
            {"metadata": {"ucid": "001287516"}},
        )
        data = v2info.get("data", {}) if isinstance(v2info, dict) else {}
        report.check(status == 200 and "metadata" not in data,
                     "POST /api/session 响应不含 metadata（ucid 静默丢失）")
        _, v2get, _ = http_json("GET", f"{base}/api/session/{data.get('id', 'ses_v2_1')}")
        report.check("metadata" not in (v2get.get("data") or {}), "GET /api/session/:id 也不含 metadata")
        code, _, _ = http_json("PATCH", f"{base}/api/session/{data.get('id', 'ses_v2_1')}",
                               {"metadata": {"ucid": "001287517"}})
        report.check(code == 405, "该组没有 PATCH 端点", f"status={code}")
        report.note("结论", "云端接入必须用 legacy /session/*；V2 方案见 V2-PLAN.md")

    return {"sid": sid, "meta_after": merged, "multi": [(s, u) for s, u, _ in ids]}


# --------------------------------------------------------------------------- 场景：插件

def plugin_scenarios(report, mock_base, ctx):
    report.section("[插件] 真实 lingxi-ucid.js 的 chat.headers 行为")
    sid = ctx["sid"]
    multi = ctx["multi"]

    # 准备两个特殊 session：缺 ucid、含控制字符
    special = {}
    for key, meta in [
        ("missing", {"tenant": "crm"}),
        ("invalid", {"ucid": "001287516\r\nX-Injected: 1"}),
    ]:
        _, info, _ = http_json("POST", f"{mock_base}/session", {"metadata": meta})
        special[key] = info["id"]

    cases = [
        {"name": "normal", "sessionID": sid, "options": {}},
        {"name": "concurrent", "sessionIDs": [s for s, _ in multi], "options": {}},
        {"name": "strict", "sessionID": special["missing"], "options": {"strict": True}},
        {"name": "ttl0", "sessionID": sid, "options": {"ttlMs": 0}},
        {"name": "missing", "sessionID": special["missing"], "options": {}},
        {"name": "invalid", "sessionID": special["invalid"], "options": {}},
    ]

    results, stdout, stderr = run_plugin_bridge(cases, mock_base)
    by_name = {item["name"]: item for item in results}

    normal = by_name.get("normal", {})
    report.check(normal.get("headers", {}).get("ucid") == "001287517",
                 "插件按 session.metadata 注入 ucid",
                 f"headers={normal.get('headers')}")
    report.check(not normal.get("error"), "正常场景插件不抛错")

    concurrent = by_name.get("concurrent", {})
    pairs = concurrent.get("concurrent") or []
    expected = dict(multi)
    all_good = len(pairs) == len(multi) and all(
        p["headers"].get("ucid") == expected.get(p["sessionID"]) for p in pairs
    )
    report.check(all_good, "多 session 并发注入，各自 ucid 不串号",
                 ", ".join(f"{p['sessionID']}->{p['headers'].get('ucid')}" for p in pairs))

    missing = by_name.get("missing", {})
    report.check(missing.get("headers") == {} and not missing.get("error"),
                 "缺 ucid 时静默不写头（保留静态配置），且不抛错")

    invalid = by_name.get("invalid", {})
    report.check(invalid.get("headers") == {},
                 "含 \\r\\n 的 ucid 被拒绝（防 HTTP 头注入）", f"headers={invalid.get('headers')}")

    strict = by_name.get("strict", {})
    report.check(bool(strict.get("error")),
                 "strict:true 时抛错（会中断该次模型请求）", f"error={strict.get('error')}")

    ttl0 = by_name.get("ttl0", {})
    report.check(ttl0.get("headers", {}).get("ucid") == "001287517",
                 "ttlMs=0 时每次重新查询，metadata 变更立即生效")

    # debug 日志：环境变量强制开启，日志走 stderr
    print("\n  场景 7 · 静默失败的排查：LINGXI_UCID_DEBUG=1")
    debug_results, debug_stdout, debug_stderr = run_plugin_bridge(
        [{"name": "debug", "sessionID": sid, "options": {"debug": False}}],
        mock_base, extra_env={"LINGXI_UCID_DEBUG": "1"},
    )
    report.check("loaded {" in debug_stderr, "环境变量强制开启 loaded 启动日志")
    report.check("inject ucid 001287517 session" in debug_stderr, "stderr 可见 inject 日志（完整 ucid）")
    report.check("resolved" in debug_stderr and "001287517" in debug_stderr,
                 "resolved 日志可见完整 ucid")
    report.check("__RESULT__" in debug_stdout and "loaded" not in debug_stdout,
                 "日志确实走 stderr，不污染 stdout")
    report.check(debug_stderr.count("[lingxi-ucid]") > 0, "debug 日志非空")

    # 静默降级证据：不开 debug 时 stderr 为空
    quiet_results, _, quiet_stderr = run_plugin_bridge(
        [{"name": "quiet", "sessionID": special["missing"], "options": {}}],
        mock_base, extra_env={"LINGXI_UCID_DEBUG": ""},
    )
    report.check(quiet_stderr.strip() == "",
                 "不开 debug 时查询失败/缺 ucid 完全静默（无任何日志）")


# --------------------------------------------------------------------------- 场景：代理

def proxy_scenarios(report, gateway, opencode_port, gateway_port, ctx):
    report.section("[代理] 容器薄代理：反查注入 / 防伪造 / SSE / strict")

    sid = ctx["sid"]
    multi = ctx["multi"]

    proc, port = start_proxy(gateway_port, opencode_port, strict=False)
    try:
        # 免注册反查 + 伪造覆盖
        print("\n  场景 8 · 免注册反查 + 客户端伪造 ucid 被覆盖")
        gateway.reset()
        status, body, _ = post_chat(port, sid, forged="forged-by-client")
        records = gateway.records_snapshot()
        got = records[-1]["ucid"] if records else None
        report.check(status == 200, "请求经代理转发成功", f"status={status}")
        report.check(got == "001287517", "网关收到 metadata 中的 ucid，伪造值被覆盖",
                     f"客户端伪造=forged-by-client → 网关收到={got}")
        report.check("[DONE]" in str(body), "SSE 流式响应完整透传（含 [DONE] 帧）")

        # 多 session 并发
        print("\n  场景 9 · 两个 session 并发，各自 ucid 不串号")
        gateway.reset()
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda item: post_chat(port, item[0], forged="forged"), multi[:2]))
        records = gateway.records_snapshot()
        expected = dict(multi[:2])
        pairs = {r["session"]: r["ucid"] for r in records}
        report.check(len(records) == 2, "两条请求都到达网关")
        for session_id, ucid in expected.items():
            report.check(pairs.get(session_id) == ucid,
                         f"并发隔离 {session_id}", f"期望 {ucid}，实际 {pairs.get(session_id)}")

        # bind 模式
        print("\n  场景 10 · bind 注册模式（每 session 一次）")
        gateway.reset()
        bind_sid, bind_ucid = "ses_bind_demo", "007700770"
        code, bind_body, _ = http_json(
            "POST", f"http://127.0.0.1:{port}/_ucid/bind",
            {"sessionID": bind_sid, "ucid": bind_ucid},
        )
        report.check(code == 200 and bind_body.get("ok"), "bind 注册成功", f"status={code}")
        post_chat(port, bind_sid)
        records = gateway.records_snapshot()
        report.check(bool(records) and records[-1]["ucid"] == bind_ucid,
                     "bind 后自动注入，无需再调接口", f"网关收到 ucid={records[-1]['ucid'] if records else None}")

        # 自定义头名与 metadata 键解耦
        print("\n  场景 11 · UCID_HEADER / UCID_METADATA_KEY 解耦")
        custom_proc, custom_port = start_proxy(
            gateway_port, opencode_port, strict=False,
            extra_env={"UCID_HEADER": "x-ucid", "UCID_METADATA_KEY": "ucid"},
        )
        try:
            gateway.reset()
            post_chat(custom_port, sid, extra_headers={"x-ucid": "forged"})
            records = gateway.records_snapshot()
            hdr = records[-1]["all_headers"] if records else {}
            report.check(hdr.get("x-ucid") == "001287517" and not hdr.get("ucid"),
                         "自定义头名生效，且读的是 metadata.ucid",
                         f"x-ucid={hdr.get('x-ucid')}")
        finally:
            stop_proxy(custom_proc)
    finally:
        stop_proxy(proc)

    # strict 模式
    print("\n  场景 12 · strict=1：查不到 ucid 时 403 且不触达网关")
    strict_proc, strict_port = start_proxy(gateway_port, opencode_port, strict=True)
    try:
        gateway.reset()
        code, body, _ = post_chat(strict_port, "ses_never_bound")
        report.check(code == 403, "返回 403", f"status={code}")
        report.check(len(gateway.records_snapshot()) == 0, "网关完全没有收到请求")
    finally:
        stop_proxy(strict_proc)


# --------------------------------------------------------------------------- 调试效果演示

def debug_demo():
    """本地复现两种排查方法：插件日志（stderr）+ 网关 access log（端到端权威）。"""
    if not node_available():
        print("[FAIL] --debug-demo 需要 Node 18+（要加载真实插件与代理）")
        return 1

    print("=" * 66)
    print("调试效果演示（mock 灵犀code 服务 / mock 网关；插件与代理是真实文件）")
    print("=" * 66)

    oc_state = OpencodeState()
    gw_state = GatewayState()
    oc_server, oc_port = start_server(make_opencode_handler(oc_state))
    gw_server, gw_port = start_server(make_gateway_handler(gw_state))
    mock_base = f"http://127.0.0.1:{oc_port}"
    try:
        _, info, _ = http_json("POST", f"{mock_base}/session", {"metadata": dict(BASE_META)})
        sid = info["id"]

        print("\n【方法 1】看灵犀code 日志（最快）")
        print("启动前打开调试（真实部署用这两条）：")
        print("  Linux / macOS : LINGXI_UCID_DEBUG=1 lingxicode")
        print("  Windows cmd   : set LINGXI_UCID_DEBUG=1 && lingxicode.bat")
        print("\n发一条消息，stderr 输出：")
        _, _, stderr = run_plugin_bridge(
            [{"name": "demo", "sessionID": sid, "options": {}}],
            mock_base, extra_env={"LINGXI_UCID_DEBUG": "1"},
        )
        print("  " + "\n  ".join(line for line in stderr.rstrip().splitlines() if line.strip()))
        print("\n  → 看到 `inject ucid 001287516 session ...` 即注入成功（日志是完整值，可直接核对员工编号）。")

        print("\n【方法 2】看网关日志（最权威：证明端到端真的上送）")
        proc, port = start_proxy(gw_port, oc_port)
        try:
            post_chat(port, sid, forged="forged-by-client")
        finally:
            stop_proxy(proc)

        lines = [
            json.dumps({
                "time": time.strftime("%Y-%m-%dT%H:%M:%S"),
                "method": "POST",
                "path": rec["path"],
                "ucid": rec["ucid"],
                "session": rec["session"],
            }, ensure_ascii=False)
            for rec in gw_state.records_snapshot()
        ]
        log_path = Path(tempfile.gettempdir()) / "lingxi-ucid-gateway-access.log"
        log_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"  本地 mock 网关 access log：{log_path}")
        print(f'  $ grep \'"ucid"\' {log_path} | tail -5')
        for line in lines[-5:]:
            print("  " + line)
        print("\n  → 网关侧确认收到 ucid=001287516，客户端伪造值已被覆盖。")
        print("\n提示：真实网关必须开启请求头记录（如 nginx log_format 加 $http_ucid），")
        print("      否则 access log 不会出现 ucid；插件日志打印完整值，但只有网关日志能证明请求到达。")
        return 0
    finally:
        stop_server(oc_server)
        stop_server(gw_server)


# --------------------------------------------------------------------------- 主流程

SCENARIOS = """\
HTTP 语义（场景 1-6，--live 模式也会跑 1/2/3/5）
  1  创建对话并附带用户（ucid + 业务 meta 字段），GET 回读，模拟发消息
  2  错误示范：只回传 ucid，演示 PATCH metadata 整体替换会丢其它字段
  3  切换对话用户：先 GET 全量 → 只改 ucid → 整体回传；断言其它字段逐项不变
  4  其它语义：不传保持原值 / {} 清空 / null 400
  5  三个 session 并发，各自 ucid 不串号
  6  V2 /api/session 误用检测（无 metadata、无 PATCH）
插件（一组断言 + 场景 7）
  -  真实 lingxi-ucid.js：按 metadata 注入 / 并发不串号 / 缺 ucid 静默 /
     含控制字符拒绝 / strict 抛错 / ttlMs=0 立即生效
  7  LINGXI_UCID_DEBUG=1 日志走 stderr；不开 debug 时完全静默
代理（场景 8-12）
  8  免注册反查 + 伪造 ucid 被覆盖 + SSE 完整透传
  9  两 session 并发不串号
  10 bind 注册模式（每 session 一次）
  11 UCID_HEADER / UCID_METADATA_KEY 解耦
  12 strict=1 返回 403 且网关零请求

调试演示：--debug-demo 直接打印插件日志（方法 1）与网关 access log（方法 2）两种排查效果。

说明：--only plugin / proxy 仍会先跑 HTTP 场景准备会话数据；--live 只跑 HTTP 语义，
      出站 ucid 需在网关侧抓包确认。
"""


def node_available():
    try:
        proc = subprocess.run(["node", "--version"], capture_output=True, text=True, timeout=5)
        return proc.returncode == 0
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser(description="LingxiCode ucid 多场景模拟对话测试")
    parser.add_argument("--live", metavar="URL", help="对真实 opencode serve 跑 HTTP 语义场景")
    parser.add_argument("--auth", metavar="USER:PASS", help="Basic Auth（--live 时用）")
    parser.add_argument("--only", choices=["http", "plugin", "proxy"], help="只跑某一组场景")
    parser.add_argument("--list", action="store_true", help="列出全部场景后退出")
    parser.add_argument("--debug-demo", action="store_true", help="演示插件日志与网关 access log 两种排查方法")
    args = parser.parse_args()

    if args.list:
        print(SCENARIOS)
        return 0

    if args.debug_demo:
        return debug_demo()

    report = Report()
    print("=" * 66)
    print("LingxiCode ucid · 多场景模拟对话测试")
    print("=" * 66)

    if args.live:
        base = args.live.rstrip("/")
        print(f"模式：LIVE（真实服务 {base}）—— 只跑 HTTP 语义场景")
        print("注意：会创建若干测试 session；出站 ucid 请在网关抓包确认\n")
        http_scenarios(report, base, auth=args.auth, live=True)
        return report.summary()

    if not PLUGIN.exists() or not PROXY.exists():
        print(f"[FAIL] 找不到交付文件：{PLUGIN} / {PROXY}")
        return 1

    need_node = args.only in (None, "plugin", "proxy")
    has_node = node_available() if need_node else False
    if need_node and not has_node:
        print("[WARN] 本机没有 Node 18+，插件/代理场景将跳过（HTTP 场景照常跑）")

    oc_state = OpencodeState()
    gw_state = GatewayState()
    oc_server, oc_port = start_server(make_opencode_handler(oc_state))
    gw_server, gw_port = start_server(make_gateway_handler(gw_state))
    mock_base = f"http://127.0.0.1:{oc_port}"

    try:
        ctx = None
        if args.only in (None, "http", "plugin", "proxy"):
            ctx = http_scenarios(report, mock_base) or {"sid": None, "multi": []}

        if args.only in (None, "plugin") and has_node and ctx and ctx["sid"]:
            plugin_scenarios(report, mock_base, ctx)

        if args.only in (None, "proxy") and has_node and ctx and ctx["sid"]:
            proxy_scenarios(report, gw_state, oc_port, gw_port, ctx)
    finally:
        stop_server(oc_server)
        stop_server(gw_server)

    return report.summary()


if __name__ == "__main__":
    sys.exit(main())

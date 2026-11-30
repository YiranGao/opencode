# `test_ucid.py` 测试使用说明

> 面向：接入方、运维、版本升级回归。
> 一句话：**起一套本机的 mock 灵犀code 服务 + mock 模型网关，用真实的插件和代理跑一遍完整对话链路**，验证 ucid 从「写进 session」到「上送网关」的每一步。默认完全离线，不碰生产环境。

---

## 0. 先说清楚它能做什么、不能做什么

| 能验证 | 不能验证 |
| --- | --- |
| `session.metadata` 的创建 / 整体替换 / 切换用户语义 | 真实 opencode 进程内插件是否真的被加载（本机没跑过真实进程） |
| 插件 `chat.headers` 的注入行为、静默降级、日志 | 真实模型网关是否收到请求头（需网关抓包） |
| 容器代理的反查、防伪造、SSE 透传、strict | 真实网络 / TLS / 认证中间件 |
| 多 session 并发不串号、V2 端点误用 | 真实 LLM 响应内容 |

因此：**脚本全绿 ≠ 可以上线**，上线前仍要按 `USER-GUIDE.md` 第 5 节在网关侧抓包冒烟。

---

## 1. 环境准备

| 项目 | 要求 |
| --- | --- |
| Python | **3.9+**，零第三方依赖，不用 `pip install` |
| Node.js | **18+**：跑插件 / 代理 / `--debug-demo` 时需要（脚本要真实启动这两个 `.js` 文件）。只跑 `--only http` 或 `--live` 时可纯 Python |
| 工作目录 | 建议 `cd artifacts/_lingxi-ucid-deliverable` 后执行；脚本按自身所在路径找 `plugin/`、`proxy/` |
| 系统 | Windows / Linux / macOS 均可，输出 UTF-8 |

```bash
cd artifacts/_lingxi-ucid-deliverable
python --version          # Windows 也可能是 py / python3
node --version
```

> 如果本机没有 Node，脚本不会报错退出：会打印 `[WARN] ... 插件/代理场景将跳过`，HTTP 语义场景照常跑。

---

## 2. 五种运行方式

| 命令 | 用途 | 需要 Node | 连真实服务 |
| --- | --- | --- | --- |
| `python test_ucid.py` | **离线全量**，12 个场景 | 是 | 否 |
| `python test_ucid.py --list` | 只列场景清单后退出 | 否 | 否 |
| `python test_ucid.py --only http` | 只跑会话 metadata 语义（场景 1–6） | 否 | 否 |
| `python test_ucid.py --only plugin` / `--only proxy` | 只跑插件组 / 代理组（仍会先准备会话数据） | 是 | 否 |
| `python test_ucid.py --live http://127.0.0.1:4096` | 对真实 `opencode serve` 跑会话语义 | 否 | **是** |
| `python test_ucid.py --debug-demo` | 演示「插件日志 + 网关 access log」两种排查方法 | 是 | 否 |

**退出码**：`0` = 全部断言通过；`1` = 有 FAIL。可直接接 CI。

---

## 3. 场景清单（12 个）

### HTTP 语义（场景 1–6，`--live` 模式跑 1/2/3/5）

| # | 验证什么 | 关键断言 |
| --- | --- | --- |
| **1** | **创建对话并附带用户**：`POST /session` 带 `ucid` + 4 个业务字段（tenant / ticket / region / cost_center） | GET 回读五个字段全在；再 `POST /session/:id/message` 模拟发一条消息，链路可达 |
| **2** | **错误示范**：换人时只回传 `{"metadata":{"ucid":"001287517"}}` | 其它 4 个字段全部丢失 → 证明 `PATCH` 的 metadata 是**整体替换**不是合并。这是 `[DEMO]` 演示项，**不是失败** |
| **3** | **切换对话用户（重点）**：先 `GET /session/:id` 拿全量 → 只改 `ucid` → 整体回传 | `ucid` 变为 `001287517`，**除 ucid 外 4 个字段逐项不变**，并抽查 tenant 未被清空 |
| 4 | 其它语义 | 不传 `metadata` 保持原值（可单独改 title）；`{}` 清空全部；`null` 返回 400 |
| 5 | 多用户并发 | 三个 session 各带不同 ucid，并发 GET 不串号 |
| 6 | V2 端点误用检测 | `POST /api/session` 响应无 metadata、`GET /api/session/:id` 无 metadata、该组 `PATCH` 返回 405 |

### 插件（一组断言 + 场景 7）

真实 `plugin/lingxi-ucid.js` 通过 Node 桥接驱动，断言：按 metadata 注入、并发不串号、缺 ucid 静默不写头、含 `\r\n` 的值被拒绝、`strict:true` 抛错、`ttlMs=0` 立即生效。

- **场景 7**：`LINGXI_UCID_DEBUG=1` 时 stderr 出现 `loaded` / `resolved` / `inject` 三行完整 ucid；不开 debug 时**完全静默**（无任何日志）。

### 代理（场景 8–12）

真实 `proxy/ucid-proxy.js` 作为独立 Node 进程启动。

| # | 验证什么 |
| --- | --- |
| 8 | 免注册反查 `GET /session/:id` 的 metadata + 客户端伪造 `ucid` 被覆盖 + SSE 帧（含 `[DONE]`）完整透传 |
| 9 | 两个 session 并发，网关收到各自不同的 ucid |
| 10 | `POST /_ucid/bind` 注册模式（每 session 一次，之后自动注入） |
| 11 | `UCID_HEADER` / `UCID_METADATA_KEY` 与头名解耦 |
| 12 | `UCID_STRICT=1` 时查不到 ucid 返回 403，且网关**零请求** |

---

## 4. 输出怎么读

```
  [PASS] 创建会话成功  — status=200 id=ses_ucid_test_1
  [PASS] 除 ucid 外其它 metadata 字段逐项不变  — 共 4 个字段
  [DEMO] 复现丢字段  — 丢失 ['cost_center', 'region', 'tenant', 'ticket']（这是预期演示，不是失败）
  [FAIL] ...                                  ← 只有这行需要关注

==================================================================
结果：42 项断言，PASS 42，FAIL 0，演示项 2
==================================================================
```

- `[PASS]` / `[FAIL]` 是断言，`[DEMO]` 是**故意演示错误做法**的输出，不计入断言数。
- 场景 2 输出里的 `before` / `after` 可以直接截图给接入方看，说明「为什么切换用户必须先 GET 全量」。
- 场景 3 输出里的 `保持不变的字段` 就是「切换后其它 meta 信息不变」的证据。

---

## 5. 对真实服务跑（`--live`）

```bash
python test_ucid.py --live http://127.0.0.1:4096
python test_ucid.py --live http://127.0.0.1:4096 --auth user:pass
```

注意：

1. **只跑场景 1 / 2 / 3 / 5**（场景 4/6 依赖 mock 的特定行为，插件/代理组不跑）。
2. **会创建若干测试 session 且不会删除**（`ses_ucid_test_*`，标题 `ucid_test_create`）——请在测试环境跑。
3. 场景 2 会先把该 session 的 metadata 覆盖成只剩 ucid，随后恢复。**不要对承载真实业务数据的 session 跑**。
4. 返回 401 说明服务开了 Basic Auth，补 `--auth 用户名:密码`。
5. 出站请求头是否真的带 ucid，脚本看不到，仍需网关抓包。

---

## 6. 调试效果演示（`--debug-demo`）

一条命令把两种排查方法都跑出来（用 mock 服务，插件/代理是真实文件）：

```bash
python test_ucid.py --debug-demo
```

**方法 1 · 看灵犀code 日志（最快）**——真实部署时启动前打开调试：

```bash
# Linux / macOS
LINGXI_UCID_DEBUG=1 lingxicode
# Windows cmd
set LINGXI_UCID_DEBUG=1 && lingxicode.bat
# Windows PowerShell
$env:LINGXI_UCID_DEBUG="1"; lingxicode
```

发一条消息，stderr 会输出：

```
[lingxi-ucid] loaded { header: 'ucid', metadataKey: 'ucid', providers: 'all', ttlMs: 3000, timeoutMs: 1500, strict: false, envFallback: false }
[lingxi-ucid] resolved ses_ucid_test_1 -> 001287516
[lingxi-ucid] inject ucid 001287516 session ses_ucid_test_1
```

看到 `inject ucid ... session ...` 说明插件把头写进去了。**日志打印完整 ucid**，可直接核对员工编号；环境变量在插件加载时读取，设置后必须重启进程。

**方法 2 · 看网关日志（最权威）**——`inject` 只说明「写进了请求头」，只有网关 access log 能证明端到端真的上送：

```bash
grep '"ucid"' /var/log/gateway/access.log | tail -5
```

`--debug-demo` 会把 mock 网关收到的请求写成一行 JSON 到系统临时目录并打印路径，例如：

```json
{"time": "2026-11-16T03:16:17", "method": "POST", "path": "/v1/chat/completions", "ucid": "001287516", "session": "ses_ucid_test_1"}
```

> ⚠️ 真实网关必须先开启**请求头记录**（nginx 示例：`log_format main '$remote_addr $request $http_ucid';`），否则 access log 里根本不会出现 `ucid`。这一条也是上线排查最常见的坑。

---

## 7. 常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| `[WARN] 本机没有 Node 18+` | 插件/代理场景被跳过，HTTP 场景照常跑；装 Node 18+ 后重跑全量 |
| 中文输出乱码 | 脚本已把 stdout/stderr 重设为 UTF-8；Windows 老终端可执行 `chcp 65001` 或改用 Windows Terminal |
| `容器代理启动超时` | 检查 Node 版本、本机防火墙、随机端口是否被拦截 |
| `--live` 返回 -1 / 连接失败 | URL 写错或服务没起；确认端口（默认 4096） |
| `--live` 返回 401 | 补 `--auth 用户名:密码` |
| 出现 `[FAIL]` | 看该行的 detail；优先检查 `plugin/`、`proxy/` 是否与文档版本一致，再跑 `node verify.mjs` 交叉验证 |
| 场景 2 显示「丢字段」 | **预期行为**，是 `[DEMO]` 不是失败；它演示的正是 PATCH 整体替换 |

---

## 8. 建议的回归节奏

1. 改了插件 / 代理 / `opencode.json` 配置 → 跑 `python test_ucid.py` + `node verify.mjs`（Node 侧 14 项）。
2. 上线前 → 按 `USER-GUIDE.md` 第 5 节用两个不同 ucid 并发抓包。
3. **升级 opencode 2.0 前后各跑一次**：V1→V2 时插件会静默失效，脚本里的 mock 不会自动发现，必须靠真实网关抓包（方案见 `V2-PLAN.md`）。
4. 把 `python test_ucid.py` 的退出码接进 CI。

---

## 9. 其它文档

| 文档 | 看什么 |
| --- | --- |
| `USER-GUIDE.md` | 部署操作：三套方案怎么装怎么配、端点选择、故障排查、第 9 节静默失败 |
| `README.md` | 原理、源码证据、设计决策（维护方） |
| `V2-PLAN.md` | opencode 2.0 / V2 Session Core 的独立方案 |
| `verify.mjs` | Node 侧 14 项交付物自检（`node verify.mjs`） |

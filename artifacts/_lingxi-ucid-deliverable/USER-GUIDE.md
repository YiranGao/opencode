# LingxiCode `ucid` 请求头 · 使用说明

> **这份文档给谁看**：需要部署灵犀code、或需要把灵犀code 接入自家平台的同事。
> 不涉及源码、原理和内部设计，照着做即可。技术细节请看同目录的 `README.md`；跑模拟测试请看 `TEST-GUIDE.md`。

**要达成什么效果**：每一次灵犀code 发往模型网关的请求，都自动带上当前使用者的 `ucid`（员工统一认证编号，如 `001287516`）。请求头的名字就是小写 `ucid`，网关拿它做计费、审计和限流。

**适用版本**：灵犀code / opencode **1.18.18**。前提：只配一个 provider，容器内只跑一个灵犀code 实例。

> ⚠️ **云端接入的同事请特别注意第 3 节第 4 步**：接入层必须走 **legacy `/session/*`** 这套端点。opencode SDK 的 v1 / v2（即 `@opencode-ai/sdk` 的 `.` 与 `./v2` 两个导出）都能打这套端点，但 SDK v2 里还有一个 `client.v2.session.*`，它打的是 `/api/session/*` —— **那套端点写不了 `metadata.ucid`，且插件不生效**。详见第 3 节。
>
> 🔜 **准备升级 opencode 2.0 / V2 Session Core 的团队**：V1 插件方案会整体失效，请另看独立文档 `V2-PLAN.md`（含最小源码补丁与不改源码的代理方案）。本说明只适用 1.18.18 的 legacy 链路。

---

## 0. 先选方案（30 秒）

| 你的情况 | 用哪个 | 需要装什么 | 翻到 |
| --- | --- | --- | --- |
| **个人电脑**，一台机器固定一个人用 | **方案 A**：配置里写死 ucid | 什么都不装 | 第 2 节 |
| **服务器 / 容器**，一个实例服务多个员工、ucid 会变 | **方案 B**：插件模式（推荐） | 1 个 `.js` 插件文件 | 第 3 节 |
| 想在容器里**统一管控 ucid、防止客户端伪造** | **方案 C**：加一个薄代理 | 多跑 1 个 Node 进程 | 第 4 节 |

> **只记住一句就够了**：云端方案里，ucid 不是靠"用户每次请求带一个头"传进来的，而是**创建会话时把它存到这个会话上**，之后系统自动带上。所以接入方只需多做一件事 —— 建会话时多传一个字段。见第 3 节第 4 步。

---

## 1. 开始前准备

### 1.1 你会拿到的文件

```
_lingxi-ucid-deliverable/
├── USER-GUIDE.md                     ← 本文档
├── README.md                         ← 技术说明与源码依据（维护方查阅）
├── V2-PLAN.md                        ← opencode 2.0 / V2 独立方案
├── TEST-GUIDE.md                     ← Python 测试脚本使用说明
├── test_ucid.py                      ← 多场景模拟对话测试脚本
├── verify.mjs                        ← 交付物自检（14 项）
├── plugin/lingxi-ucid.js             ← 方案 B 要装的插件
├── proxy/ucid-proxy.js               ← 方案 C 要跑的代理
└── config/
    ├── opencode.personal.json        ← 方案 A 配置模板
    ├── opencode.cloud.json           ← 方案 B 配置模板
    └── opencode.cloud-proxy.json     ← 方案 C 配置模板
```

### 1.2 需要你替换的占位符

| 占位符 | 换成什么 |
| --- | --- |
| `http://YOUR_LLM_SERVER:8080/v1` | 真实模型网关地址 |
| `ENTERPRISE_API_KEY` | 网关的 API Key（建议用环境变量，不要写进配置文件） |
| `your-model-name` | 实际使用的模型名 |
| `001287516` | 实际员工的 ucid |
| `127.0.0.1:4096` | 灵犀code 服务的实际地址和端口 |

> 注：网关地址里的 `/v1` 是**模型网关的 OpenAI 兼容接口路径**，与本文后面讲的 **opencode SDK v1 / v2** 完全是两回事，不要混淆。

### 1.3 环境要求

- 方案 A、B：**无额外要求**，灵犀code 本体能跑就行。
- 方案 C：容器内需要 **Node.js 18+**（或 Bun）。代理零第三方依赖，不用 `npm install`。
- 想跑 `test_ucid.py` 做本地模拟：**Python 3.9+**（零第三方依赖；插件/代理场景另需 Node 18+）。
- 如果灵犀code 服务开了 Basic Auth，下面所有 curl 都要加 `-u 用户名:密码`。

---

## 2. 方案 A｜个人电脑

适用：一人一机，ucid 永远不变。

**第 1 步**：打开 `opencode.json`（或直接用 `config/opencode.personal.json` 改名）。

**第 2 步**：在唯一那个 provider 的 `options` 里加一段 `headers`：

```json
{
  "provider": {
    "enterprise-llm": {
      "options": {
        "baseURL": "http://YOUR_LLM_SERVER:8080/v1",
        "apiKey": "{env:ENTERPRISE_API_KEY}",
        "headers": {
          "ucid": "001287516"
        }
      }
    }
  }
}
```

把 `001287516` 换成自己的工号即可。

**第 3 步**：正常启动灵犀code，完成。之后每个模型请求都会自动带 `ucid`。

> 个人电脑**不需要装插件**。就算装了也不冲突：插件没查到动态 ucid 时不会写这个头，静态配置原样生效。

> ⚠️ **改完 `options.headers`（包括换 ucid）必须重启整个灵犀code 进程**。配置在进程内被无限期缓存、且没有配置文件监听，热改 `opencode.json` 不会生效；**重启会话、仅"重新加载配置"都不够**。常见的误解是"请求头被 SDK 实例缓存住了"——其实 SDK 实例的缓存键包含 headers 内容，改了会生成新实例；真正拦住热生效的是上层的配置缓存。同理，`opencode.json` 里任何改动（含插件的 `debug` / `strict` 参数）都需要重启进程。技术依据见 `README.md`。

---

## 3. 方案 B｜服务器 / 容器 · 插件模式（推荐）

适用：一个灵犀code 实例服务多个员工，ucid 需要按人变化。

### 第 1 步 · 放插件

把 `plugin/lingxi-ucid.js` 复制到灵犀code 的配置目录：

```
<LingxiCode 根目录>/config/plugins/lingxi-ucid.js
```

### 第 2 步 · 改配置

用 `config/opencode.cloud.json` 作为 `opencode.json`，替换 `baseURL` / `apiKey` / 模型名。**不要**在 `options.headers` 里写死 ucid。关键是末尾这段：

```json
"plugin": [
  ["./plugins/lingxi-ucid.js", { "ttlMs": 3000, "strict": false }]
]
```

### 第 3 步 · 启动服务

```bash
opencode serve
```

> `opencode serve` 同时提供 legacy `/session/*` 和 current `/api/session/*` 两套入站 API，无需任何开关。**本方案必须使用前者**，原因见下一步。

### 第 4 步 · ⚠️ 接入方必做：用对端点，创建会话时写入 ucid

这是整套方案里**唯一需要业务侧改动的地方**。云端本来就有平台/调度系统负责调灵犀code API 创建会话，现在多传一个 `metadata.ucid`：

```bash
# 新建会话（一人一会话），响应里会返回 sessionID
# 除了 ucid，业务侧原有的 metadata 字段一起带上
curl -X POST http://127.0.0.1:4096/session \
  -H 'content-type: application/json' \
  -d '{"metadata":{"ucid":"001287516","tenant":"crm","ticket":"T-123","region":"sz"}}'
```

#### ⚠️ 切换用户时：PATCH 的 metadata 是「整体替换」，不是合并

这是接入层最容易丢数据的一处。`PATCH /session/:id` 收到的 `metadata` 会**整体覆盖**原有的整个对象，服务端不会帮你和旧值合并。所以换人时只回传 `ucid`，其它字段会被清空。

```bash
# ❌ 错误：只回传 ucid —— tenant / ticket / region 全部丢失
curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
  -H 'content-type: application/json' \
  -d '{"metadata":{"ucid":"001287517"}}'

# ✅ 正确做法 1：明确把原有字段一起回传（只改 ucid，其它原样）
curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
  -H 'content-type: application/json' \
  -d '{"metadata":{"ucid":"001287517","tenant":"crm","ticket":"T-123","region":"sz"}}'

# ✅ 正确做法 2：字段多/会变时，先 GET 全量 → 只改 ucid → 整体回传
curl -s http://127.0.0.1:4096/session/<sessionID> | jq '.metadata' > /tmp/meta.json
jq '.ucid = "001287517"' /tmp/meta.json > /tmp/meta-new.json
curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
  -H 'content-type: application/json' \
  -d "$(jq -c '{metadata: .}' /tmp/meta-new.json)"
```

> 其它语义：`metadata` 不传 → 保持原值；`metadata: {}` → 清空全部；`metadata: null` → 400 错误；没有"删除单个键"或按 null 删键的特殊语义。切人后最多 `ttlMs`（默认 3 秒）生效。
> 用 `test_ucid.py` 的「切换用户」用例可以直接验证：切换后除 `ucid` 外其它 meta 字段必须逐项不变。

#### ⚠️ 端点必须选对（这是最容易踩的坑）

opencode SDK 的 v1 / v2 是**同一个包 `@opencode-ai/sdk` 的两个导入路径**，不是两个服务。它们都能用，但**决定成败的是调用哪个方法**：

| 你想做的事 | ✅ 必须用（legacy `/session/*`） | ❌ 不要用（current `/api/session/*`） |
| --- | --- | --- |
| 导入 | **推荐** `from "@opencode-ai/sdk/v2"`（只用 `client.session.*`），或干脆用 curl | v1 SDK 也能打 `/session/*`，但调用形态不同且类型缺 metadata，**不推荐**；更不要调 `client.v2.session` |
| 创建会话并写 ucid | `client.session.create({ metadata: { ucid } })` → `POST /session` | `client.v2.session.create(...)` → `POST /api/session`，**请求体没有 metadata 字段** |
| 换人时改 ucid | `client.session.update({ sessionID, metadata: { ucid } })` → `PATCH /session/:id` | 该套 API **没有 PATCH 端点**，改不了 |
| 发消息 | `client.session.prompt(...)` → `POST /session/:id/message` | `client.v2.session.prompt(...)` → `POST /api/session/:id/prompt`，**插件不生效** |
| 查会话 | `client.session.get(...)` → `GET /session/:id`，响应含 metadata | `GET /api/session/:id` 响应**不含 metadata** |

**一句话**：用 `@opencode-ai/sdk/v2` 的 `client.session.*`（上表的扁平写法），或直接用 curl；**不要碰 `client.v2.session.*`**。

> ⚠️ **v1 SDK 不能照抄上表的扁平写法**：`@opencode-ai/sdk`（`.` 入口）的 `session.create` / `session.update` 是 hey-api 形态，必须传 `{ body: {...} }` / `{ path: { id }, body: {...} }`。直接写 `client.session.create({ metadata: {...} })`，`metadata` 不会进入请求体 —— **会话创建成功、但 ucid 丢失，且没有任何报错**。更麻烦的是 v1 SDK 生成的 `SessionCreateData` / `SessionUpdateData` / `Session` 类型里根本没有 `metadata` 字段（服务端其实支持），TypeScript 会直接报错。所以：**要么用 v2 SDK 的 `client.session.*`，要么用 curl**，不要用 v1 SDK 写 metadata。

> 如果误用了 `/api/session/*`：会话创建时写不进 `metadata.ucid`，发消息时插件也不会被触发，**ucid 完全不会上送网关，而且不报任何错**。上线前请务必按第 5 节抓包确认。

**必须遵守的另外两条规则**：

1. **一人一 session**。两个员工共用同一个 session，两人的请求会被记到同一个 ucid 上。
2. **换人 = 新建 session，或 PATCH 改 metadata**。改完后最多 3 秒（即 `ttlMs`）生效。

写完之后，后续发消息、工具调用、标题生成等所有模型请求都会自动带上该会话的 ucid，**接入方不需要在每次发消息时重复传 ucid**。

### 第 5 步 · 正常发消息

照常调用即可，不需要再加任何参数。

### 插件可调参数

写在 `opencode.json` 的 `plugin` 配置项里，一般保持默认即可：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `header` | `ucid` | 请求头名，一般不用改 |
| `metadataKey` | `ucid` | session.metadata 里的键名 |
| `envKey` | `LINGXI_UCID` | 环境变量兜底；**多用户场景不要设** |
| `ttlMs` | `3000` | 缓存时长；改 metadata 后最多这么久生效 |
| `timeoutMs` | `1500` | 查询超时，超时后本次不带 ucid，但不会中断对话 |
| `strict` | `false` | `true` 时取不到 ucid 直接报错；**灰度期先别开** |
| `debug` | `false` | 输出排查日志到 stderr；临时排查可改用环境变量 `LINGXI_UCID_DEBUG=1`（需重启进程），见第 9 节 |

取值优先级：`session.metadata.ucid` → 环境变量 → 不写头（保留静态配置）。

---

## 4. 方案 C｜容器薄代理（可选）

适合需要集中管控 ucid、防止客户端伪造、或希望把 ucid 映射锁在平台侧的场景。**一般与方案 B 二选一即可**。

### 第 1 步 · 改 baseURL

用 `config/opencode.cloud-proxy.json` 作为 `opencode.json`，让灵犀code 把请求发给本机代理：

```json
"options": {
  "baseURL": "http://127.0.0.1:8080/v1",
  "apiKey": "{env:ENTERPRISE_API_KEY}"
}
```

### 第 2 步 · 启动代理

**Linux / macOS / 容器：**

```bash
UCID_UPSTREAM=http://真实网关:9000 \
UCID_SESSION_API=http://127.0.0.1:4096 \
node proxy/ucid-proxy.js
```

**Windows PowerShell：**

```powershell
$env:UCID_UPSTREAM="http://真实网关:9000"
$env:UCID_SESSION_API="http://127.0.0.1:4096"
node proxy/ucid-proxy.js
```

> 灰度期先不要设 `UCID_STRICT`；确认每个请求都能查到 ucid 之后，再加 `UCID_STRICT=1`（取不到 ucid 直接 403，不放行到网关）。

代理默认监听 `127.0.0.1:8080`，SSE 流式响应原样透传，不缓冲。

### 第 3 步 · 选一种取 ucid 的方式

| 模式 | 需要额外接口吗 | 怎么用 |
| --- | --- | --- |
| **免注册反查（推荐）** | **不需要** | 设好 `UCID_SESSION_API` 即可。代理按 `X-Session-Id` 反查 `GET /session/:id` 的 `metadata.ucid`。**接入方仍然只做第 3 节第 4 步那一件事** |
| **bind 注册** | 需要，但**每个 session 只调一次** | 创建会话时顺带调一次 `POST /_ucid/bind`，之后每次模型请求自动注入 |

> 免注册模式查的是 legacy `GET /session/:id`，**不要改成 `GET /api/session/:id`**（后者响应里没有 metadata）。同理，代理模式也要求接入层走第 3 节第 4 步的 legacy 端点。

bind 模式示例：

```bash
curl -X POST http://127.0.0.1:8080/_ucid/bind \
  -H 'content-type: application/json' \
  -d '{"sessionID":"ses_xxx","ucid":"001287516"}'

curl http://127.0.0.1:8080/_ucid/health
```

> 代理会**先删掉客户端自带的 ucid 再写入查到的值**，所以客户端伪造无效。

### 代理环境变量表

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `UCID_UPSTREAM` | **必填** | 真实网关地址，如 `http://llm-gateway:9000` |
| `UCID_PORT` / `UCID_HOST` | `8080` / `127.0.0.1` | 监听端口 / 地址 |
| `UCID_SESSION_API` | 空 | 灵犀code 服务地址，开启免注册反查 |
| `UCID_SESSION_AUTH` | 空 | `user:pass` 或完整的 `Authorization` 值 |
| `UCID_BIND_TOKEN` | 空 | 设置后 bind 接口需带 `x-ucid-bind-token` 头 |
| `UCID_STRICT` | `0` | `1` = 取不到 ucid 直接返回 403，不放行到网关 |
| `UCID_DEFAULT` | 空 | 兜底 ucid；**多用户场景勿设**，会导致所有人记成同一个 |
| `UCID_HEADER` | `ucid` | 出站请求头名（与插件的 `header` 对应） |
| `UCID_METADATA_KEY` | `ucid` | 反查时读 `session.metadata` 的哪个键（与头名解耦，对应插件的 `metadataKey`） |

> ⚠️ **插件和代理不要同时开 strict**。代理只看自己的映射/反查结果，不看请求里已有的 ucid 头；若两个都装且代理查不到映射，会误把正常请求 403 掉。建议二选一，或确保代理配好了 `UCID_SESSION_API` / bind。

---

## 5. 怎么确认真的生效

上线前做一次冒烟，在网关侧抓包、看访问日志，或临时起一个记录请求头的 mock 网关：

1. 确认接入层调用的是 `POST /session` 和 `POST /session/:id/message`（不是 `/api/session/*`）。
2. **切换一次用户，确认除 `ucid` 外其它 metadata 字段逐项不变**（整体替换语义，见第 3 节第 4 步）。
3. 用两个不同 ucid 各建一个 session，**并发**各发一条消息。
4. 确认网关收到的 `ucid` 分别是各自的值，没有串号。
5. 确认**同一个 session 派生出来的多个模型请求**（工具调用、标题生成等）都带了 ucid。
6. 代理模式下，故意让客户端伪造一个 `ucid` 头，确认网关收到的是正确值。

预期效果（两个 session 并发，客户端故意伪造 ucid）：

```
X-Session-Id: ses_demo_A  ->  网关收到 ucid=001287516
X-Session-Id: ses_demo_B  ->  网关收到 ucid=009876543
```

> 建议把这一步写进版本升级的回归清单：接入端点改动或 opencode 升级后，插件有可能静默失效（不报错，只是不带 ucid），只有抓包能发现。

### 5.1 日常排查：两种方法

**方法 1 · 看灵犀code 日志（最快）**。启动前打开调试：

```bash
# Linux / macOS
LINGXI_UCID_DEBUG=1 lingxicode
# Windows cmd
set LINGXI_UCID_DEBUG=1 && lingxicode.bat
# Windows PowerShell
$env:LINGXI_UCID_DEBUG="1"; lingxicode
```

发一条消息，stderr 会出现：

```
[lingxi-ucid] loaded { header: 'ucid', metadataKey: 'ucid', providers: 'all', ttlMs: 3000, timeoutMs: 1500, strict: false, envFallback: false }
[lingxi-ucid] resolved ses_abc123 -> 001287516
[lingxi-ucid] inject ucid 001287516 session ses_abc123
```

看到 `inject ucid ... session ...` 就说明插件把 ucid 写进了本次模型请求。**日志打印完整 ucid**，可直接核对员工编号；环境变量在插件加载时读取，**设完必须重启进程**。日志走 stderr，容器里要确保 stderr 被采集。

**方法 2 · 看网关日志（最权威）**。`inject` 只证明"写进了请求头"，端到端是否真的上送要以模型网关 access log 为准：

```bash
grep '"ucid"' /var/log/gateway/access.log | tail -5
```

> ⚠️ 前提是网关**开启了请求头记录**（nginx 示例：`log_format main '$remote_addr $request $http_ucid';`），否则日志里不会出现 ucid。若日志有 `inject` 但网关收不到，检查是否有代理 / 中间件删了这个头，或接入端点走错。
>
> 想先看效果：`python test_ucid.py --debug-demo` 会用 mock 服务把两种方法都演示一遍。

### 5.2 上线前先在本地用测试脚本模拟

交付目录里的 `test_ucid.py` 会起 mock 的灵犀code 服务与模型网关，并用**真实的**插件、代理跑一遍完整对话链路，不需要连生产环境：

```bash
python test_ucid.py --list                                  # 看 12 个场景清单
python test_ucid.py                                         # 离线全量（42 项断言）
python test_ucid.py --only http                             # 只看会话 metadata 语义
python test_ucid.py --live http://127.0.0.1:4096            # 对真实服务跑会话语义
python test_ucid.py --debug-demo                            # 演示上面两种排查方法
```

重点看场景 1（**创建对话附带用户**）、场景 2（只回传 ucid 会丢字段的错误示范）、场景 3（**切换对话用户后，除 ucid 外其它 meta 逐项不变**）。`--live` 会在真实库里留下 `ucid_test_` 前缀的测试会话且不删除；出站请求头是否真带 ucid，仍需按上面第 5 节在网关抓包确认。**完整的命令、场景说明、输出解读与故障处理见 `TEST-GUIDE.md`**。

---

## 6. 常见问题排查

| 现象 | 原因 | 怎么处理 |
| --- | --- | --- |
| 切换用户后，业务侧其它 metadata 字段全没了 | `PATCH /session/:id` 的 metadata 是**整体替换**，只回传 ucid 会清空其它字段 | 先 GET 全量 → 只改 ucid → 整体回传，见第 3 节第 4 步 |
| 改了 `opencode.json` 的 `headers.ucid` 却没生效 | 配置在进程内无限期缓存，热改无效 | **重启整个灵犀code 进程**；重启会话无效，见第 2 节 |
| 出问题但日志里什么都看不到 | 插件默认静默降级，debug 未开 | 设 `LINGXI_UCID_DEBUG=1` 并重启进程，看 stderr，见第 9 节 |
| 日志里有 `inject` 但网关收不到 ucid | 中间代理 / 中间件删了这个头，或接入端点走错 | 按 5.1 的方法 2 在网关抓包，核对 `baseURL` 与端点 |
| 网关 access log 里搜不到 `"ucid"` | 网关没有记录请求头 | 在网关日志格式里加请求头（nginx 示例见 5.1） |
| 网关完全收不到 `ucid`，且不报错 | 接入层用了 `/api/session/*`（`client.v2.session.*`）：写不进 metadata，且发消息走 V2 链路不触发插件 | 改回 legacy 端点：`POST /session` + `/session/:id/message`，见第 3 节第 4 步 |
| `POST /api/session` 里 `metadata` 被忽略 / 没有 PATCH 接口 | 该套 API 设计上就没有 metadata 字段和更新端点 | 不要用这套端点；换成 `/session` |
| 用 SDK v1 时 TypeScript 报 `metadata` 不存在 | v1 SDK 生成的类型定义滞后（服务端其实支持） | 改从 `@opencode-ai/sdk/v2` 导入并只用 `client.session.*`，或直接用 curl |
| 网关完全收不到 `ucid`（端点已确认正确） | 接入层建会话时没写 `metadata.ucid` | 按第 3 节第 4 步补上；开 `debug: true` 看日志 |
| 所有人都是同一个 ucid | 多用户共用了同一个 session，或设了 `envKey` / `UCID_DEFAULT` | 保证一人一 session；删掉进程级兜底配置 |
| 请求被 403 / 抛错中断 | 开了 `strict` 但没查到 ucid | 灰度期先把 `strict` 关掉，补齐 metadata 再开 |
| 换人后还是旧 ucid | 缓存未过期 | 等 `ttlMs`（默认 3 秒）；或新建 session 立即生效 |
| 插件查询失败会中断对话吗 | **不会** | 超时/异常自动降级为"本次不带 ucid"，请求照常发出 |
| 代理报 `upstream unavailable` | `UCID_UPSTREAM` 填错或网关不可达 | 检查地址、网络、端口 |
| bind 接口返回 401 | 设了 `UCID_BIND_TOKEN` 但请求没带头 | 加 `-H 'x-ucid-bind-token: <token>'` |
| curl 返回 401 | 灵犀code 开了 Basic Auth | 加 `-u 用户名:密码`；代理侧设 `UCID_SESSION_AUTH` |
| 流式输出卡住 | 配置里 `baseURL` 还指向真实网关 | 方案 C 必须把 `baseURL` 改成代理地址 |

---

## 7. 上线检查清单

- [ ] 按部署形态选好方案（A / B / C），配置文件里的网关地址、Key、模型名已替换
- [ ] 方案 B：插件已放到 `config/plugins/`，`opencode.json` 的 `plugin` 路径正确
- [ ] **接入层锁定 legacy `/session/*` 端点，没有误用 `client.v2.session.*` / `/api/session/*`**
- [ ] **接入层创建 session 时写了 `metadata.ucid`，并保证一人一 session**
- [ ] **切换用户时确认 PATCH 是整体替换：除 ucid 外其它 metadata 字段逐项不变**（`test_ucid.py` 可验证）
- [ ] 改过 `opencode.json`（headers / 插件参数）后已**重启整个进程**
- [ ] 已掌握第 9 节的日志开关（`LINGXI_UCID_DEBUG=1`）与 stderr 排查路径
- [ ] 抓包 / 看网关日志，确认每个模型请求都带 `ucid`
- [ ] 两个不同 ucid 并发调用，确认不串号
- [ ] 灰度期 `strict` 保持关闭；稳定后再开启防漏记
- [ ] 已把"抓包确认 ucid 存在"加入版本升级与接入端点变更的回归清单

---

## 8. 使用注意

- **SDK v1 / v2 不是模型网关的 `/v1`**：前者是 `@opencode-ai/sdk` 的两个导入路径（`.` 与 `./v2`），决定入站调哪套 API；后者只是网关 OpenAI 兼容接口的路径前缀。两套 SDK 都随 1.18.18 交付，`opencode serve` 一个进程同时提供两套入站 API，没有开关切换。
- **ucid 的来源由接入方保证合法**。系统仍会做基本校验（去空格、长度 ≤128、拒绝换行等控制字符），含非法字符的 ucid 会被丢弃。
- **多用户场景不要设任何"全局兜底 ucid"**（插件的 `envKey`、代理的 `UCID_DEFAULT`）。容器内只有一个实例，全局值会把所有人的请求记到同一个 ucid 上。
- **权限**：灵犀code 服务只有全局 Basic Auth，没有按租户隔离。任何知道 sessionID 的调用方都能改 `metadata.ucid`。云端必须由上层平台控制会话创建与 metadata 写入；用方案 C 时可把映射锁在代理侧，并给 bind 接口设 `UCID_BIND_TOKEN`。
- **版本与端点变更**：本方案基于 1.18.18 的 legacy `/session/*` 链路。升级 opencode 大版本、或接入层改用 `/api/session/*` 后，插件会静默失效（不报错，只是不带 ucid）；请务必重做第 5 节冒烟，并联系维护方评估适配，不要自行改源码。
- **需要技术支持**：完整原理与技术细节见同目录 `README.md`，由维护方查阅。
- **升级 opencode 2.0**：见独立文档 `V2-PLAN.md`；日常模拟与回归用 `test_ucid.py`，用法见 `TEST-GUIDE.md`。

---

## 9. 插件静默失败：为什么「没报错」不等于「已生效」

这是整套方案**最反直觉**的一点，运维请务必看完。

### 9.1 默认行为：出错也不报错

插件为了不让自身故障拖垮用户对话，把查询失败一律降级为「本次不写 ucid 头」：

| 情况 | 插件行为 | 用户感知 |
| --- | --- | --- |
| 查 session 超时 / 抛异常 | 不写头，请求照常发出 | 对话正常，但网关收不到 ucid |
| `metadata.ucid` 缺失或为空 | 不写头（保留个人电脑的静态配置） | 无提示 |
| ucid 含换行等非法字符 | 校验拒绝，不写头 | 无提示 |
| 插件没被加载 / 走错链路 | 不写头 | 无提示 |

**不会有任何异常抛给用户**。唯一会中断对话的是显式开 `strict: true`：此时取不到 ucid 会抛错，该次模型请求直接失败（灰度期不要开）。

后果：当计费 / 审计侧发现"某段时间请求没有 ucid"时，opencode 日志里可能一片干净。**不能靠"有没有报错"判断 ucid 是否生效**，必须在网关侧抓包或看访问日志（第 5 节）。

### 9.2 打开日志

两种方式任选其一，**都需要重启进程**：

| 方式 | 怎么做 | 注意 |
| --- | --- | --- |
| **环境变量（临时排查推荐）** | 启动前设 `LINGXI_UCID_DEBUG=1` | 不必改配置文件，但**必须重启**；环境变量在插件加载时读取，进程已在跑时设置无效 |
| **配置文件** | `opencode.json` 的 plugin 参数加 `"debug": true` | 改配置同样必须重启（见第 2 节） |

Linux / 容器：

```bash
LINGXI_UCID_DEBUG=1 opencode serve
```

Windows PowerShell：

```powershell
$env:LINGXI_UCID_DEBUG="1"
opencode serve
```

**日志去向**：插件写 `console.error` → **stderr**，容器里要确保 stderr 被采集；方案 C 的代理日志走 **stdout** 且默认开启，两边别找错地方。

> 别混淆：`envKey`（默认 `LINGXI_UCID`）是 ucid 的**兜底值**，不是日志开关；多用户场景不要设。

### 9.3 日志怎么读

| 日志关键字 | 含义 | 下一步 |
| --- | --- | --- |
| `loaded { header: 'ucid', metadataKey: 'ucid', providers: 'all', ... }` | 插件已加载，打印头名 / metadata 键名 / 生效范围 / ttlMs / strict 等配置 | 看不到这行 = 插件没加载或日志没开；`providers: 'all'` 表示不按 provider 过滤，所有 provider 都生效 |
| `resolved <sessionID> -> 001287516` | 从 metadata 查到了 ucid | 正常 |
| `resolved <sessionID> -> (none)` | 没查到 | 检查该 session 的 metadata 是否写了 ucid |
| `session lookup failed: ...` | 查 session 超时 / 异常 | 检查内部 API 连通性、`timeoutMs` |
| `rejected invalid ucid value for ...` | metadata 里有值但含非法字符 | 检查字段内容（trim / 去换行） |
| `no dynamic ucid; keep static headers for ...` | 本次不写头，沿用静态配置 | 云端出现这行 = 漏记 |
| `inject ucid 001287516 session ses_abc123` | 成功写入出站头（**完整 ucid**，可直接核对员工编号） | 正常；但要确认端到端上送，仍须看网关日志（5.1 方法 2） |

### 9.4 排查顺序

1. 开日志并重启，确认有 `loaded {...}`（启动即打印，不需要发消息）。
2. 发一条消息，看 `resolved` 的值是不是期望的 ucid。
3. 有 `inject` 但网关仍收不到 → 检查是否被代理覆盖、或误走了 V2 `/api/session/*` 链路（插件根本不触发）。
4. 全程没有插件日志 → 插件没加载、`opencode.json` 的 plugin 路径写错、或镜像跑的是 V2 链路，见 `V2-PLAN.md`。
5. 最后**回到网关抓包确认** —— 日志显示 inject 成功，不等于网关真的收到了该请求头。

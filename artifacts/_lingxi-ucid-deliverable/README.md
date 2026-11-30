# LingxiCode ucid 请求头注入方案说明

> **一句话目标**：让每一次发往模型网关的请求，都自动带上**当前使用者**的 `ucid`（员工统一认证编号，例如 `001287516`），HTTP 请求头全名就是小写 `ucid`。
>
> 适用版本：灵犀code / opencode **1.18.18（legacy `/session/*` 链路）**。约束：**不改源码**，以插件 / 容器代理的形式实现；日常只配一个 provider；镜像内只有一个灵犀code 实例。云端接入层必须锁定 legacy 端点，见 2.7。
>
> 📘 **只关心"怎么装、怎么配、怎么用"的同事，请直接看 [`USER-GUIDE.md`](./USER-GUIDE.md)**（用户版使用说明，不含源码与原理）；跑测试 / 看验证脚本用法看 [`TEST-GUIDE.md`](./TEST-GUIDE.md)；本文档是面向维护方的技术说明。

---

## 0. 30 秒速读

| 部署形态 | 用哪个方案 | 改源码？ | 要装什么 |
| --- | --- | --- | --- |
| **个人电脑**（一人一机，ucid 固定） | 方案 A：`opencode.json` 里写死 `headers.ucid` | 不要 | 不要 |
| **服务器 / 容器**（一个实例服务多人，ucid 动态变） | 方案 B：装插件 + 把 ucid 写进 session | 不要 | 1 个 `.js` 插件 |
| **想在容器里统一管控 / 防伪造** | 方案 C：加一个极薄 Node 代理 | 不要 | 多跑 1 个进程 |

**三句话记住原理**：

1. opencode 在**每次请求模型之前**都会问一遍插件「要加什么请求头」，这个钩子叫 `chat.headers` —— 这就是注入点。
2. 插件**看不到用户从浏览器发来的 HTTP 头**，所以 ucid 不能靠入站请求头传进来；我们把它存进 **session 的 metadata**（可以理解为「一次对话的档案袋上贴一张标签」）。
3. 插件按 `sessionID` 回头去查这张标签，把 `ucid` 抄到出站请求头上；不同 session 各查各的，多人并发也不会串号。

**最容易误解的一点**：ucid 的传递**不是**「用户请求 → 插件 → 请求头」这条直线，而是绕了一圈：

```
用户 / 上层平台  ──① 创建会话时把 ucid 存进档案袋──►  session.metadata
                                                        │
                                                        │ ② 插件按 sessionID 回头查
                                                        ▼
                          模型请求  ──③ 写请求头 ucid──►  chat.headers 插件
                                                        │
                                                        ▼
                                          网关 /v1/chat/completions
```

存一次（每 session 一次），查很多次（每个模型请求一次），所以**每次用户调用都能带上正确的 ucid**。

---

## 1. 背景：到底难在哪

- `ucid` 是员工的统一认证编号，唯一不重复；网关靠它做计费 / 审计 / 限流。
- **个人电脑**：人和机器绑定，ucid 永远不变 → 写死在配置里就行，你已认可这个方案。
- **服务器 / 云容器**：一个灵犀code 进程要服务多个员工，甚至同一个人会切换身份。此时「写死」会让所有人被记到同一个 ucid 上（**串号**）。
- 约束：不改 opencode 源码，优先插件；镜像内默认只跑一个灵犀code 实例，所以**不能用一个全局变量存 ucid**（多用户并发必然互相覆盖）。
- 我们认为 ucid 由上送方保证合法，但仍需防 HTTP 头注入（见 5.3）。

---

## 2. 原理（重点）

### 2.1 一次对话，请求是怎么发出去的

```
用户发一条消息
   │
   ▼
opencode server: POST /session/:id/message
   │
   ▼
会话处理 → LLMRequestPrep.prepare()      ← ★ 每个「模型请求」都会走这里一次
   │                                        （注意：不是每个 HTTP 请求一次）
   ├─ 内置头     X-Session-Id、x-session-affinity、User-Agent ...
   ├─ 静态头     opencode.json 里的 model.headers
   └─ 插件头     chat.headers 钩子返回的内容        ← ★ 我们在这里写 ucid
   │
   ▼  prepare() 内合并顺序：内置 → model.headers → 插件头（插件最后展开）
   │
   ▼  另一路：provider.options.headers 走 SDK 工厂默认头 / combineHeaders；
      请求级头（含插件头）优先级更高。native 路径在 native-runtime.ts:101 二次合并
   │
POST http://网关/v1/chat/completions
   headers: { ..., "ucid": "001287516" }
   │
   ▼
模型网关
```

一次用户提示词可能触发**多个**模型请求（agent 循环、工具回调、标题生成、上下文压缩、小模型任务）。`prepare()` 每次都会重新执行，所以**每一个请求都带 ucid，不会漏**。

### 2.2 为什么个人电脑「静态配置」够用

provider 的配置结构允许任意自定义请求头：`provider.<id>.options.headers` 或 `provider.<id>.models.<模型>.headers`，键名没有白名单。这些值会传给 AI SDK 的 provider 工厂，成为该 provider 的默认头，**每个模型请求自动携带**。

```json
"options": {
  "baseURL": "http://YOUR_LLM_SERVER:8080/v1",
  "apiKey": "{env:ENTERPRISE_API_KEY}",
  "headers": { "ucid": "001287516" }
}
```

值只能是**字符串**、不能写函数（配置是 JSON）。不过整份配置会先做 `{env:VAR}` / `{file:path}` 模板替换（`config/variable.ts:33-38`、`config.ts:219-226`），所以 `{"ucid":"{env:UCID}"}` 这类写法合法。另外 `models.<id>.headers` 的 schema 是 `Record<String,String>`，而 `options.headers` 落在 `StructWithRest` 的 `Record<String,Any>` 里（非字符串值会在 native 路径被 `providerHeaders()` 过滤）。无论如何都是**启动时求值**，云端动态场景用不了。

> ⚠️ **改完 `options.headers` / `model.headers` 必须重启整个 opencode 进程**。配置经 `Config.get()` 走 `cachedInvalidateWithTTL(loadGlobal(), Duration.infinity)` 无限期缓存（`config.ts:281-289`），且没有配置文件 watcher；`Config.invalidate()` 只失效 global、不失效按目录的 `InstanceState`（`instance-state.ts:26-45`），重启 session 完全无关。**因果澄清**：SDK provider 实例确实用 `Hash.fast(JSON.stringify({ providerID, npm, options }))` 缓存（`provider/provider.ts:1727-1735`），但 key 里包含 headers 内容，改了会生成新实例 —— 拦住热生效的是上层配置缓存，不是「头被缓存进 SDK 实例」。同理 `opencode.json` 里任何改动（含插件参数）都要重启进程。

### 2.3 为什么插件拿不到「用户带进来的 HTTP 头」

这是整个方案最关键的限制，也是我们必须绕一圈的原因：

| 事实 | 说明 |
| --- | --- |
| `chat.headers` 的入参只有 `{ sessionID, agent, model, provider, message }` | 没有 `Request`、没有入站 headers、没有用户身份 |
| server 是 Effect HttpApi，只读取 `authorization`（Basic 鉴权）、`x-opencode-directory`（路由）等固定头 | 其他自定义头既不读取、也不往会话链路传递 |
| `prompt_async` 会把任务 fork 到后台执行 | HTTP 请求早就结束了，请求级上下文不存在 |
| 插件不能注册 HTTP 路由 / 中间件 | 没有入口可以「截住」入站请求 |

所以「客户端每次调用带 `ucid` 头 → 插件读到 → 塞进出站头」这条直线，**不改源码做不到**（要新增 middleware + 请求级 context + 贯穿 4 层，还要处理 fork 丢上下文）。

### 2.4 我们的解法：把 ucid 放进 session.metadata

opencode 的 session 结构里有一个 `metadata: Record<string, any>` 字段，可以存任意键值，并且**创建和更新都有现成 API**：

- `POST /session` 的请求体支持 `metadata`
- `PATCH /session/:id` 的请求体支持 `metadata`
- `GET /session/:id` 的响应 schema 是 `Session.Info`，**包含 metadata**（只有 **v1 SDK** 生成的 TS 类型里缺这个字段；v2 SDK 的 `client.session.get` 类型齐全。服务端实际返回里有，JS 插件读得到）

插件运行在 server 进程内，官方给了它一个 SDK 客户端 `input.client`，可以调 `session.get({ path: { id } })` 回查 metadata。这就把「读不到入站头」的问题转成「查自家数据库」的问题，零改源码。

**打个比方**：session 是一次对话的档案袋，metadata 是袋子上贴的标签。用户/平台开新对话时把 ucid 写好；插件每次寄快递（模型请求）前，按袋号（sessionID）去档案柜查标签，抄到快递单（请求头）上。

### 2.5 ucid 该绑在哪个维度

| 维度 | 结论 | 理由 |
| --- | --- | --- |
| **session** | ✅ **采用** | 并发安全（不同 session 各查各的）；语义正确（一次对话属于一个员工）；钩子天然拿得到 sessionID；出站通常带 `X-Session-Id`（`opencode*` provider 例外，改带 `x-opencode-session`，代理三个头都读故不受影响）；随 session 持久化，容器重启不丢；切换身份 = 新建 session 或改 metadata |
| 单次请求 | ❌ | 需要改源码透传上下文；`prompt_async` 会丢上下文；同一会话里换用户语义也不合理 |
| 进程 / 全局 | ❌ | **容器内只有一个实例，全局变量必然串号**，所有人被记成同一个 ucid |
| 连接（SSE / WebSocket） | ❌ | SSE 是全局事件广播按目录过滤，WS 只用于终端票据校验，都不保存用户身份 |

### 2.6 四个容易混淆的「v1 / v2」

| 说法 | 真实含义 |
| --- | --- |
| **网关的 `/v1`** | 模型网关 OpenAI 兼容接口的**出站**路径：`baseURL` 常配 `http://网关/v1`，最终请求是 `/v1/chat/completions` 或 `/v1/responses`。`ucid` 加在这一跳，**与 SDK 版本无关** |
| **opencode SDK 的 v1 / v2** | 用户所问的这个：`@opencode-ai/sdk@1.18.18` **同一个包的两个 exports** —— `.`（SDK v1）与 `./v2`（SDK v2），都随发布版交付。决定入站调哪套 API，详见 2.7 |
| **server 的两套入站 API** | `/session/...`（legacy 实例 API）与 `/api/session/...`（current protocol）。**都没有** `/v1` 前缀 |
| **两套执行引擎** | legacy `SessionPrompt` → `LLMRequestPrep.prepare()`（触发 `chat.headers`）与 V2 Session Core → `llm.stream()`（不触发）。由入站端点决定走哪套 |

> 早先把「V1/V2」理解成「两套二进制」是不准确的：`opencode serve` 一个进程同时挂两套路由（见 2.7），选择权在客户端调用哪个方法。

### 2.7 必须知道的 SDK v1 / v2 与两套入站 API

**SDK 侧**（`packages/sdk/js/package.json` 的 exports）：

- `.` → SDK v1：`OpencodeClient.session.*` 只打 legacy `/session/*`。
- `./v2` → SDK v2：**同一个 client 里装了两个 session 客户端** —— `client.session.*`（`Session2`，打 legacy `/session/*`）与 `client.v2.session.*`（`V2` → `Session3`，打 current `/api/session/*`）。见 `v2/gen/sdk.gen.ts:7195-7217, 7006-7009`。
- v1 SDK 的 `gen/types.gen.ts` 是滞后生成物：`SessionCreateData` / `SessionUpdateData` / `Session` 都**没有 metadata**（但服务端 `/session` 实际支持，见 `session/session.ts:266` 与 `packages/sdk/openapi.json`）。用 v1 SDK 写 metadata 会在 TS 类型层报错；v2 SDK 的 `client.session.*` 类型齐全（`v2/gen/types.gen.ts:9473-9495, 9613-9632`）。

**服务端**：`opencode serve`（`opencode` 二进制）通过 `Layer.mergeAll(instanceRoutes, serverRoutes)` **同时挂载两套路由**，无 flag 切换（`httpapi/server.ts:276-284`）。只有 `lildax`（`@opencode-ai/cli`）的 serve 仅挂 `/api/*`（`packages/server/src/routes.ts:54`）。两套 `createOpencodeServer()` spawn 的都是同一个 `opencode serve`。

**决定成败的是调哪个端点，不是 import 哪个包**：

| 能力 | legacy `/session/*`（SDK v1 或 v2 的 `client.session.*`） | current `/api/session/*`（v2 的 `client.v2.session.*`） |
| --- | --- | --- |
| 创建时写 `metadata.ucid` | ✅ `POST /session` 请求体含 metadata | ❌ `POST /api/session` 只有 `id/agent/model/location` |
| 事后改 `metadata.ucid` | ✅ `PATCH /session/:id` | ❌ 该组端点**没有 PATCH** |
| 读取 metadata | ✅ `GET /session/:id` → `Session.Info` 含 metadata | ❌ `GET /api/session/:id` → `SessionV2Info` 无 metadata |
| 发 prompt 触发 `chat.headers` | ✅ `POST /session/:id/message` → `SessionPrompt` | ❌ `POST /api/session/:id/prompt` → `SessionV2` → V2 runner（`packages/server/src/handlers/session.ts:1,21,140`） |
| ucid 方案 | ✅ 成立 | ❌ **整体不成立**（静默，不报错） |

**结论**：SDK v1/v2 的区分**不推翻**方案，但把风险点从「确认镜像跑哪个二进制」改成「**锁定接入层端点**」。接入层必须走 `/session/*`；推荐从 `@opencode-ai/sdk/v2` 导入但只用 `client.session.*`，或直接用 curl —— v1 SDK 虽然也能打 `/session/*`，但调用形态是 `{ body }` 且生成类型缺 metadata，**不能照抄 v2 的扁平写法**（详见 4.2）。若误用 `/api/session/*`，写不进 metadata 且插件不触发，`ucid` 完全不上送、且无任何报错。代理的免注册反查也只能用 `GET /session/:id`。

`OPENCODE_EXPERIMENTAL_NATIVE_LLM` 只是 legacy 链路内部「AI SDK ↔ native」的开关，两条子路径都保留同一份 headers，与这里的 SDK v1/v2、两套入站 API 都无关。

---

## 3. 方案总览

| 方案 | 适用 | 动态 ucid | 多用户隔离 | 额外组件 | 防伪造 |
| --- | --- | --- | --- | --- | --- |
| A 静态配置 | 个人电脑 | ❌ | 不需要 | 无 | — |
| B 插件 + session.metadata | 服务器 / 容器（**推荐**） | ✅ | session 维度 | 1 个插件文件 | 依赖接入层 |
| C 容器薄代理 | 需要集中管控 / V2 兜底 | ✅ | 取决于映射 | 1 个 Node 进程 | ✅ 代理强制覆盖 ucid |

> **B 和 C 共用同一份数据源 `session.metadata`**：不管最终用哪个，接入层都只做一件事 —— 创建 session 时写 metadata。这是整套设计最省事的地方。

---

## 4. 如何使用

### 4.1 方案 A：个人电脑（3 步）

1. 打开 `opencode.json`（或直接用交付目录的 `config/opencode.personal.json`）。
2. 在唯一那个 provider 的 `options` 里加 `headers.ucid`（见 2.2 的片段），把值换成自己的工号。
3. 启动灵犀code，完成。每个模型请求都会自动带 `ucid`。

> 个人电脑**不需要装插件**。即使装了也不冲突：插件查不到动态 ucid 时**不会写这个头**，静态配置原样保留（见 5.3）。

### 4.2 方案 B：服务器 / 容器 · 插件模式（5 步）

**第 1 步**：把插件放到配置目录
```
<LingxiCode 根目录>/config/plugins/lingxi-ucid.js
```
（源文件：`plugin/lingxi-ucid.js`）

**第 2 步**：用 `config/opencode.cloud.json` 作为 `opencode.json`，改掉 `baseURL` / `apiKey`。关键是这段：
```json
"plugin": [
  ["./plugins/lingxi-ucid.js", { "ttlMs": 3000, "strict": false }]
]
```

**第 3 步**：启动服务
```bash
opencode serve
```

**第 4 步**：上层平台创建会话时写入 ucid。**「ucid 是用户上送的」就落在这里** —— 云端本来就有 Web 平台 / 调度系统负责调 opencode API 开会话，只是多传一个字段：
```bash
# 新建会话（一人一会话）；业务侧原有的 metadata 字段一起带上
curl -X POST http://127.0.0.1:4096/session \
  -H 'content-type: application/json' \
  -d '{"metadata":{"ucid":"001287516","tenant":"crm","ticket":"T-123"}}'

# 同一会话切换身份（最多 ttlMs 之后生效）
# ⚠️ PATCH 的 metadata 是【整体替换】，原有字段必须一起回传，否则会被清空
curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
  -H 'content-type: application/json' \
  -d '{"metadata":{"ucid":"001287517","tenant":"crm","ticket":"T-123"}}'

# 字段多时：先 GET 全量 → 只改 ucid → 整体回传
curl -s http://127.0.0.1:4096/session/<sessionID> | jq '.metadata' > /tmp/meta.json
jq '.ucid = "001287517"' /tmp/meta.json | jq -c '{metadata: .}' > /tmp/patch.json
curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
  -H 'content-type: application/json' --data-binary @/tmp/patch.json
```
> 若 server 开了 Basic Auth，给 curl 加 `-u 用户名:密码`。

> **整体替换语义**（`session/session.ts:736-749, 763-765`）：`patch()` 是 `{ ...current, ...info }`，`metadata` 被整体覆盖，**没有** `{...current.metadata, ...info.metadata}`。只回传 `{"metadata":{"ucid":"..."}}` 会清空该 session 其它 metadata 字段。其它细节：不传 `metadata` 保持原值；`{}` 清空全部；`null` 被 `Schema.Record(String,Any)` 拒绝返回 400；没有"按 null 删键"。`share` 才有部分合并，`share/summary/revert/permission` 才有 `null → undefined`。`test_ucid.py` 的「切换用户」用例会逐字段断言。

> ⚠️ **端点必须选对**（SDK v1/v2 对方案的真正影响，详见 2.7）：上面两条 curl 打的是 **legacy `/session/*`**。接入层若改用 SDK v2 的 `client.v2.session.*`（current `/api/session/*`），则 `POST /api/session` 请求体没有 metadata、该组也没有 PATCH 端点、发 prompt 走 `SessionV2` 不触发 `chat.headers` —— **ucid 完全不上送且无任何报错**。
>
> | 目的 | ✅ 用 | ❌ 别用 |
> | --- | --- | --- |
> | 创建会话 | `client.session.create({ metadata: { ucid } })` / `POST /session` | `client.v2.session.create(...)` / `POST /api/session` |
> | 切换身份 | `client.session.update({ sessionID, metadata })` / `PATCH /session/:id` | 该组没有 PATCH 端点 |
> | 发消息 | `client.session.prompt(...)` / `POST /session/:id/message` | `client.v2.session.prompt(...)` / `/api/session/:id/prompt` |
> | 查会话 | `client.session.get(...)` / `GET /session/:id` | `/api/session/:id`（响应无 metadata） |
>
> ⚠️ **上表的扁平写法只适用于 `@opencode-ai/sdk/v2` 的 `Session2`**。v1 SDK（`.` 入口）的 `session.create` / `session.update` 是 hey-api 形态，必须传 `{ body: {...} }` / `{ path: { id }, body: {...} }`（`gen/sdk.gen.ts:445-454, 489-495`）；直接写 `client.session.create({ metadata })` 会让 metadata 根本不进请求体 —— **会话创建成功、ucid 静默丢失**，且 v1 生成的 `SessionCreateData` / `SessionUpdateData` / `Session` 类型都没有 metadata（`gen/types.gen.ts:2082-2092, 2207-2218, 533-560`），TS 会报错。因此推荐 **`@opencode-ai/sdk/v2` 的 `client.session.*` 或直接用 curl**，不要用 v1 SDK 写 metadata。
>
> 面向接入方的白话版见 `USER-GUIDE.md` 第 3 节第 4 步。

**第 5 步**：正常发消息即可。插件会在每个模型请求前自动注入 `ucid`。

**插件可调参数**（写在 `opencode.json` 的 plugin options 里）：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `header` | `"ucid"` | 请求头名 |
| `metadataKey` | `"ucid"` | session.metadata 里的键名 |
| `envKey` | `"LINGXI_UCID"` | 环境变量兜底；**仅一人一容器可用，多用户场景不要设** |
| `ttlMs` | `3000` | 查询结果缓存时长；改 metadata 后最多这么久生效 |
| `timeoutMs` | `1500` | 查 session 的超时，超时降级为「不写头」 |
| `strict` | `false` | `true` 时取不到 ucid 直接抛错（防漏记，灰度期先别开） |
| `debug` | `false` | 打日志到 stderr |

取值优先级：`session.metadata.ucid` → 环境变量兜底 → **不写头**（保留静态配置）。

### 4.3 方案 C：容器薄代理

**① 配置**：用 `config/opencode.cloud-proxy.json`，把 `baseURL` 从真实网关改成 `http://127.0.0.1:8080/v1`（代理地址）。

**② 启动代理**（零依赖，Node 18+ / Bun 都行）：
```bash
UCID_UPSTREAM=http://真实网关:9000 \
UCID_SESSION_API=http://127.0.0.1:4096 \
UCID_STRICT=1 \
node proxy/ucid-proxy.js
```
PowerShell 写法：`$env:UCID_UPSTREAM="http://真实网关:9000"; $env:UCID_SESSION_API="http://127.0.0.1:4096"; $env:UCID_STRICT="1"; node proxy/ucid-proxy.js`

**③ 两种取 ucid 的模式**（回答「是不是要额外请求一个接口上传 ucid」）：

| 模式 | 是否需要额外接口 | 怎么用 |
| --- | --- | --- |
| **免注册反查（推荐）** | ❌ **不需要** | 设 `UCID_SESSION_API`，代理按出站请求里的 `X-Session-Id` 反查 legacy `GET /session/:id` 的 `metadata.ucid` 并缓存。与方案 B 共用同一份数据，接入层只写 metadata。**不要改成 `GET /api/session/:id`**，其响应 `SessionV2Info` 不含 metadata |
| **bind 注册** | ✅ 需要，但**每 session 一次** | `POST /_ucid/bind {"sessionID":"ses_x","ucid":"001287516"}`，创建会话时顺带调一次；之后每次模型请求代理自动查表注入，用户无感 |

bind 模式示例：
```bash
curl -X POST http://127.0.0.1:8080/_ucid/bind \
  -H 'content-type: application/json' \
  -d '{"sessionID":"ses_xxx","ucid":"001287516"}'
curl http://127.0.0.1:8080/_ucid/health
```

**代理环境变量表**：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `UCID_UPSTREAM` | 必填 | 真实网关 origin，如 `http://llm-gateway:9000` |
| `UCID_PORT` / `UCID_HOST` | `8080` / `127.0.0.1` | 监听端口 / 地址；bind 接口默认只对本机或同 Pod 开放 |
| `UCID_SESSION_API` | 空 | opencode server 地址，开启免注册反查 |
| `UCID_SESSION_AUTH` | 空 | `user:pass` 或完整 `Authorization` 值 |
| `UCID_BIND_TOKEN` | 空 | 设置后 `/_ucid/bind` 需带 `x-ucid-bind-token` |
| `UCID_STRICT` | `0` | `1` = 取不到 ucid 直接 403，不把请求放去网关 |
| `UCID_DEFAULT` | 空 | 兜底 ucid；**多用户场景勿设** |
| `UCID_HEADER` | `ucid` | 出站请求头名（对应插件 `header`） |
| `UCID_METADATA_KEY` | `ucid` | 反查时读 `session.metadata` 的键名，与头名解耦（对应插件 `metadataKey`） |

**⚠️ 插件与代理不要同时开 `strict`**：代理判定时只看自己的映射/反查结果，不看请求里已有的 ucid 头。若两个都装且代理查不到映射，`UCID_STRICT=1` 会把正常请求 403 掉。建议**二选一**，或代理务必配好 `UCID_SESSION_API` / bind。

### 4.4 怎么确认真的生效（上线冒烟）

1. 起一个 mock 网关（或在网关侧抓包 / 看访问日志），记录收到的请求头。
2. **确认接入层调用的是 `POST /session` 与 `POST /session/:id/message`，不是 `/api/session/*`**（见 2.7，用错端点会静默失效）。
3. 用两个不同 ucid 各建一个 session，**并发**各发一条消息。
4. 确认：两条请求的 `ucid` 分别是各自的值，且**同一个 session 派生出来的多个模型请求都带**。
5. 故意让客户端伪造一个 `ucid` 头，确认插件/代理覆盖为正确值（代理模式）。
6. 把这一步写进 CI / 升级回归清单 —— 接入端点变更或 opencode 大版本升级时插件可能静默失效，只有抓包能发现。

---

## 5. 怎么做的（实现细节）

### 5.1 插件 `plugin/lingxi-ucid.js`

按 opencode 的插件约定导出 `export default { id, server(input, options) }`，`server()` 返回钩子对象：

```js
async "chat.headers"(hook, output) {
  const ucid = await resolve(hook.sessionID)       // 按 sessionID 查 metadata
  if (!ucid) return                                // 查不到就不写，保留静态配置
  output.headers["ucid"] = ucid                    // 写进出站请求头
}
```

`resolve()` 做的事：

1. 先查内存缓存（`Map<sessionID, {value, expires}>`），TTL 内直接返回 —— 避免每个模型请求都做一次进程内 HTTP 回环。
2. 未命中则调 `input.client.session.get({ path: { id } })` 读 `data.metadata.ucid`。
3. 并发的同一 session 查询合并成一个 Promise（不重复打 API）。
4. 查询超时 / 异常 → 降级为「不写头」，**绝不因为插件故障中断对话**。
5. 值经过 `normalize()`：trim、长度 ≤128、拒绝 `\r\n` 等控制字符。

### 5.2 代理 `proxy/ucid-proxy.js`

Node 原生 `http` / `https`，零第三方依赖，约 250 行：

- `POST /_ucid/bind` 写映射表；`GET /_ucid/health` 看状态；这两个路径**不会**转发到网关。
- 其余请求：从 `X-Session-Id` / `x-session-affinity` / `x-opencode-session` 取 sessionID → 查 bind 表 → 未命中则按 `UCID_SESSION_API` 反查 metadata → 缓存。
- 转发前**先删掉请求里原有的 `ucid`，再写入查到的值**：客户端伪造无效。
- SSE 流式响应直接 `pipe`，不缓冲、不聚合，长超时默认 10 分钟。
- 剥掉 hop-by-hop 头，处理 chunked 与 content-length 冲突。
- `strict` 模式取不到 ucid 直接 403，网关收不到「没主」的请求。

### 5.3 关键设计决策

| 决策 | 为什么 |
| --- | --- |
| 取不到 ucid **不写头** | `chat.headers` 的头在合并链最后、会覆盖静态配置。不写才能让个人电脑的静态 ucid 继续生效，一套镜像兼容两种部署 |
| 缓存 + 并发合并 | `chat.headers` 每次模型请求都触发，一次 prompt 可能触发十几次；不缓存会反复打内部 API |
| TTL 而非永久缓存 | metadata 可被 PATCH 修改，短 TTL 保证切换身份能生效（默认 3s） |
| 超时 / 异常降级 | 插件不能成为单点故障；宁可这次不带 ucid，也不能让对话挂掉 |
| 控制字符校验 | HTTP 头值含 `\r\n` 会导致整条请求被拒绝（头注入） |
| 代理强制覆盖 ucid | 防止客户端自己带一个假 ucid 冒用他人额度 |
| `strict` 默认关闭 | 灰度期接入层可能还没写 metadata，开启会直接中断对话；稳定后再开防漏记 |
| 查询失败 / 非法值 / 缺 ucid 一律**静默降级** | 插件不能成为单点故障，宁可这次不带 ucid 也不中断对话；代价是**没有任何报错**，只能在网关抓包或开日志发现（`debug: true` 或 `LINGXI_UCID_DEBUG=1`，输出到 stderr）。唯一例外：`strict: true` 会抛错并中断该次模型请求（经 `Effect.promise` 向上传播） |
| `LINGXI_UCID_DEBUG` 环境变量强制开日志 | 运维临时排查不必改 `opencode.json`；但变量在插件 `server()` 加载时读取，**设置后仍需重启进程**；启动打印 `loaded { header, metadataKey, providers: 'all', ... }`，每请求打印 `resolved <sid> -> <完整 ucid>` / `inject ucid <完整 ucid> session <sid>` 等（**不做掩码**，便于核对员工编号）。日志只证明"写入了头"，端到端上送须看网关 access log（`grep '"ucid"' ...`）。关键字逐项含义见 `USER-GUIDE.md` 第 9 节 |
| 代理新增 `metadataKey`（与 `header` 解耦） | 反查 `session.metadata` 的键名与出站头名是两个概念；自定义头名时两者可不同（环境变量 `UCID_HEADER` / `UCID_METADATA_KEY`） |

### 5.4 文件清单

```
artifacts/_lingxi-ucid-deliverable/
├── README.md                          本说明（维护方 / 技术细节）
├── USER-GUIDE.md                      用户版使用说明（含第 9 节静默失败排查）
├── V2-PLAN.md                         opencode 2.0 / V2 Session Core 独立方案
├── TEST-GUIDE.md                      Python 测试脚本使用说明
├── package.json                       声明 ESM（本地用 Node 跑验证时需要）
├── plugin/lingxi-ucid.js              V1 插件（部署到 config/plugins/）
├── proxy/ucid-proxy.js                容器薄代理
├── config/opencode.personal.json      个人电脑配置模板
├── config/opencode.cloud.json         云端插件模式配置模板
├── config/opencode.cloud-proxy.json   云端代理模式配置模板
├── verify.mjs                         14 项交付物自检
└── test_ucid.py                       Python 多场景模拟对话测试（含 PATCH 整体替换断言）
```

---

## 6. 验证

```bash
cd artifacts/_lingxi-ucid-deliverable
node --check plugin/lingxi-ucid.js
node --check proxy/ucid-proxy.js
node verify.mjs
```

本机 Node v22 实测 **14/14 通过**，覆盖：

- 插件：metadata 注入、多 session 并发不串号、无 ucid 时保留静态配置、拒绝控制字符、TTL 内复用缓存、metadata 变更后自动切换、strict 报错、**debug 日志输出 `loaded { ... }` 与 `inject ucid <值> session <sid>`**。
- 代理：bind 注册、两 session 并发上送不同 ucid、免注册反查 metadata、SSE 完整透传、伪造头被覆盖、bind/health 不误转发、strict 403 且不触达网关。

真实效果示例（客户端故意伪造 `ucid: forged-by-client`）：
```
X-Session-Id: ses_demo_A  ->  网关实际收到 ucid=001287516
X-Session-Id: ses_demo_B  ->  网关实际收到 ucid=009876543
```

### 6.1 Python 多场景模拟对话测试（`test_ucid.py`）

零第三方依赖（Python 3.9+；插件/代理场景另需 Node 18+）。脚本会起 mock opencode server + mock 网关，并用**真实的** `lingxi-ucid.js` / `ucid-proxy.js` 跑完整链路：

```bash
python test_ucid.py --list                                   # 列出 12 个场景
python test_ucid.py                                          # 离线全量
python test_ucid.py --only http                              # 只跑会话 metadata 语义
python test_ucid.py --live http://127.0.0.1:4096 --auth user:pass   # 对真实 serve 跑 HTTP 语义
python test_ucid.py --debug-demo                            # 演示插件日志 + 网关 access log 两种排查方法
```

本机实测 **42/42 断言通过 + 2 个演示项**；`--live` 分支对 mock server 实测 12/12 通过（真实服务上只跑场景 1/2/3/5，会创建 `ucid_test_` 前缀的测试 session 且**不会删除**，出站 ucid 仍需网关抓包确认）。完整用法见 `TEST-GUIDE.md`。

覆盖：创建会话带用户（ucid + 业务 meta）、**PATCH 整体替换丢字段反例**、**切换用户后除 ucid 外其它 meta 逐项不变**、不传 / `{}` / `null` 语义、三 session 并发隔离、`/api/session` 误用检测、插件注入 / 静默降级 / 控制字符拒绝 / strict / TTL / `LINGXI_UCID_DEBUG` 日志，以及代理免注册反查 / 伪造头覆盖 / SSE 透传 / bind / 自定义头名 / strict 403。

**验证边界**：本机没有 bun、也没有 `node_modules`，**无法启动真实 opencode 进程**。插件做的是单元级验证（mock `input.client`），代理做的是真实 HTTP 端到端验证。真实进程内集成仍需按 4.4 做一次冒烟。另外 `verify.mjs` 的 mock 未覆盖 `PATCH /session/:id` 的**整体替换语义**，这块与「创建会话附带用户 / 切换用户」由 `test_ucid.py` 覆盖。

---

## 7. 限制、风险与上线清单

### 7.1 安全

- opencode server 只有**全局 Basic Auth**，没有租户隔离：任何知道 `sessionID` 的客户端都能 `PATCH /session/:id` 改 `metadata.ucid`，冒用他人额度。云端必须由上层平台控制 session 创建与 metadata 写入，或把映射锁在代理侧（方案 C 更安全）。
- bind 接口默认只监听 `127.0.0.1`；跨容器暴露时务必设 `UCID_BIND_TOKEN`。
- `envKey` / `UCID_DEFAULT` 这类进程级兜底**只在「一人一容器」时可用**，多用户场景设了就是串号。

### 7.2 端点变更 / 版本升级

真正的风险不是「换哪个二进制」，而是**接入层改用 current `/api/session/*`**（SDK v2 的 `client.v2.session.*`），或镜像换成只挂 `/api/*` 的 `lildax serve`：这两种情况下 metadata 不存在、`chat.headers` 不触发，插件静默失效。

- **首选（零改动）**：接入层继续走 legacy `/session/*`。`opencode serve` 两套路由并存、无开关，成本最低。
- **若平台必须走 `/api/session/*`**：需在服务端 protocol 增加 metadata 字段与 update 端点，并在 V2 runner 里注入出站 header —— 已超出「不改源码」的约束。
- **最小源码改动（V2 runner 路径）**：在 `packages/core/src/session/runner/llm.ts` 构造 `LLM.request` 时传 `http.headers`（`LLMRequest.http.headers` 类型已支持），把 sessionID → ucid 的查询接进去。
- **容器代理兜底**：V2 出站请求**连 `X-Session-Id` 都不带**，代理会失去关联键（只能用 body 里的 `prompt_cache_key` 派生自 session.id，较脏），优先级低于前两条。

> 完整评估（三套方案对比、`LLM.request({ http: { headers } })` 的最小补丁 diff、ucid 数据源设计、验证清单）见独立文档 **`V2-PLAN.md`**。补充两条调研结论：① **V2 插件体系不可行** —— `packages/plugin/src/v2/**` 全是注册/reload 或模型初始化时触发的 hook，`aisdk.sdk/language` 的 `options.fetch` 是全局单例且无 session 上下文，更关键的是 V2 runner 根本不走 `AISDK.Service`（`runner/model.ts:131-170` 直接构造 `@opencode-ai/llm` 的 Model）；② **不改源码唯一可行解**是容器代理 + 把 ucid 编码进 `session.id` 从 `prompt_cache_key` 反解，但它只对 OpenAI Responses protocol 有效、必须缓冲解析请求体、且 V2 无 metadata 导致免注册反查失效。

### 7.3 上线 checklist

- [ ] 复制插件到 `config/plugins/`，确认 `opencode.json` 的 `plugin` 段路径正确
- [ ] **接入层锁定 legacy `/session/*` 端点，没有误用 `client.v2.session.*` / `/api/session/*`**
- [ ] 接入层创建 session 时写 `metadata.ucid`，并保证**一人一 session**
- [ ] mock 网关 / 抓包确认每个模型请求都带 `ucid`
- [ ] 两个不同 ucid 并发调用，确认不串号
- [ ] 灰度期 `strict=false`；稳定后开启
- [ ] 把「抓包确认 ucid 存在」加入版本升级回归清单

---

## 8. FAQ

**Q：代理是不是要额外请求一个接口上传 ucid？**
A：不一定。用免注册模式（`UCID_SESSION_API`）时代理自己反查 `session.metadata`，**完全不需要额外接口**；只有 bind 模式需要，而且是**每 session 一次**（创建会话时顺带），不是每次对话都调。

**Q：每次用户调用都能带不同的 ucid 上送到网关吗？**
A：能，前提是「一人一 session」并写对 metadata。`chat.headers` 是**每个模型请求**触发，一次 prompt 派生的多个请求（工具回调、标题生成、压缩等）都会带，且不同 session 并发各查各的。若两人共用同一个 session，会记成同一个 ucid —— 这要由接入层避免。

**Q：为什么不能直接从入站 HTTP 头读 ucid？**
A：见 2.3。钩子里没有 Request，server 不读也不传自定义头，`prompt_async` 还会 fork 到后台。要支持必须改源码，收益不抵成本。

**Q：云端走的是 v1 吗？（这里指 opencode SDK 的 v1 / v2）**
A：SDK v1/v2 是 `@opencode-ai/sdk` **同一个包的两个 exports**，都随 1.18.18 交付；`opencode serve` 一个进程同时提供 legacy `/session/*` 与 current `/api/session/*`，没有开关。**两套 SDK 都能打 legacy 端点，但调用哪个端点/方法才决定成败**（v1 SDK 不能照抄 v2 的扁平写法，见 4.2）：走 `/session/*` 插件生效、metadata 可写；走 `/api/session/*`（v2 的 `client.v2.session.*`）则写不进 metadata、没有 PATCH、发 prompt 不触发 `chat.headers`，ucid 完全不上送且无报错。推荐从 `@opencode-ai/sdk/v2` 导入但只用 `client.session.*`，详见 2.7 与 4.2。
另外澄清：网关出站 `/v1/chat/completions` 里的 `/v1` 是 OpenAI 兼容接口的版本号，与 SDK v1/v2 无关；opencode 的入站 API 本身没有 `/v1` 前缀。

**Q：切换 ucid 多久生效？**
A：新建 session 立即生效；同 session 内 PATCH metadata 后最多 `ttlMs`（默认 3 秒）生效。把 `ttlMs` 调 0 可每次都查，但会增加内部回环开销。

**Q：插件出错会不会拖垮对话？**
A：不会。查 session 超时或异常都会降级为「不写头」，请求照常发出；只有显式开 `strict=true` 才会抛错中断。

**Q：容器内只有一个灵犀code，为什么不能用全局变量存 ucid？**
A：正因为只有一个进程服务多人，全局变量会被后一个用户覆盖，所有人的请求都被记成最后一个人的 ucid。必须按 session 隔离。

**Q：插件和代理能一起用吗？**
A：能，但别让代理开 `strict`（见 4.3 的警告）。一般二选一即可：插件更轻，代理更适合集中管控与防伪造。

**Q：为什么改了 `opencode.json` 的 headers 却不生效？**
A：配置在进程内无限期缓存且没有文件 watcher，热改无效，必须**重启整个 opencode 进程**（重启 session 无效，`Config.invalidate()` 也只失效 global，见 2.2）。注意因果：不是「请求头被缓存进 SDK 实例」——SDK 实例的缓存 key 包含 headers 内容，改了会生成新实例（`provider/provider.ts:1727-1735`）；真正拦住热生效的是 `config.ts:281-289` 的 `cachedInvalidateWithTTL(..., Duration.infinity)` 与按目录的 `InstanceState`。插件参数改动同理。

**Q：切换用户时 PATCH 会不会丢掉其它 metadata 字段？**
A：**会**。`PATCH /session/:id` 的 metadata 是**整体替换**（`session/session.ts:736-749, 763-765` 的 `{ ...current, ...info }`），只回传 `{"metadata":{"ucid":"..."}}` 会清空该 session 其它字段。正确做法见 4.2：先 `GET /session/:id` 拿全量 → 只改 ucid → 整体回传。`test_ucid.py` 的「切换用户」用例有逐字段断言。

**Q：出问题为什么没有任何报错？怎么排查？**
A：插件默认把查询超时 / 异常 / 缺 ucid / 非法值一律**静默降级**为「本次不写头」，不中断对话；只有 `strict:true` 会抛错并让该次模型请求失败。排查靠日志：设 `LINGXI_UCID_DEBUG=1` **并重启进程**（或在 `opencode.json` 设 `debug:true` 后重启），日志输出到 **stderr**，启动打印 `loaded { header: 'ucid', metadataKey: 'ucid', providers: 'all', ... }`，每请求关键字 `resolved / session lookup failed / rejected invalid ucid value / no dynamic ucid / inject ucid <完整值> session <sid>`。环境变量在插件加载时读取，进程已在跑时设置无效；`LINGXI_UCID` 是 ucid 兜底值，不是日志开关。容器代理日志走 stdout 且默认开启。逐项含义与排查顺序见 `USER-GUIDE.md` 第 9 节。

---

## 9. 附录：源码证据索引

| 结论 | 位置 |
| --- | --- |
| provider 配置允许任意自定义 headers | `packages/core/src/v1/config/provider.ts:68, 90-124` |
| 静态 headers 合并进 SDK 默认头 | `packages/opencode/src/provider/provider.ts:1721-1725` |
| `chat.headers` 钩子定义 | `packages/plugin/src/index.ts:257-260` |
| 钩子触发点 / 头合并顺序（插件最后） | `packages/opencode/src/session/llm/request.ts:134-146, 187-204` |
| 默认 AI SDK 与 native 两条路径都吃同一份 headers | `packages/opencode/src/session/llm.ts:224-280, 322`；`session/llm/native-runtime.ts:101` |
| 插件导出约定 `export default { id, server }` | `packages/opencode/src/plugin/shared.ts:278-300` |
| `session.metadata` 结构 / 创建入参 / 更新 API | `packages/opencode/src/session/session.ts:222, 240, 266, 285-288` |
| `GET /session/:id` 响应含 metadata | `server/routes/instance/httpapi/groups/session.ts:135`；`handlers/session.ts:81-87, 191-192` |
| 插件拿不到入站 header | `packages/plugin/src/index.ts:56-66`；`httpapi/middleware/authorization.ts:73-83`；`handlers/session.ts:295-329` |
| 网关出站路径（源码是 `/chat/completions` / `/responses`，`/v1` 来自 `baseURL` 配置） | `packages/llm/src/protocols/openai-chat.ts:29`；`openai-responses.ts:30`；`artifacts/*/attached/config/opencode.json` |
| V2 runner 不触发 `chat.headers` | `packages/core/src/session/runner/llm.ts:205-232` |
| 既有签名插件用同一钩子（可行性先例） | `artifacts/_lingxi-sign-deliverable/plugin/lingxi-sign-auth.plain.js:164-188` |
| SDK v1 / v2 是同一包的两个 exports（`.` / `./v2`） | `packages/sdk/js/package.json`；发布产物 `artifacts/*/attached/config/node_modules/@opencode-ai/sdk/package.json` |
| v2 client 内含两个 session 客户端：`client.session`(`Session2`) 与 `client.v2.session`(`V2`→`Session3`) | `packages/sdk/js/src/v2/gen/sdk.gen.ts:7195-7217, 6990-7009` |
| v1 SDK 生成类型缺 metadata（滞后）；v2 SDK 的 legacy 类型含 metadata | `packages/sdk/js/src/gen/types.gen.ts:2082-2092, 2207-2218, 533-560`；`packages/sdk/js/src/v2/gen/types.gen.ts:9473-9495, 9613-9632, 170-221`；`packages/sdk/openapi.json` |
| `/api/session` 无 metadata、无 PATCH、GET 响应无 metadata | `packages/sdk/js/src/v2/gen/types.gen.ts:11373-11383, 3905-3930, 11442-11475`；`packages/protocol/src/groups/session.ts:109-360` |
| `opencode serve` 同时挂 legacy 与 current 两套路由 | `packages/opencode/src/server/routes/instance/httpapi/server.ts:271-284` |
| `/api/session/:id/prompt` 交给 `SessionV2`（插件不触发） | `packages/server/src/handlers/session.ts:1, 21, 140`；`packages/server/src/routes.ts:54`（`lildax` 只挂 `/api/*`） |
| PATCH 的 metadata **整体替换**（非合并） | `packages/opencode/src/session/session.ts:736-749, 763-765`；`handlers/session.ts:183-204`；`groups/session.ts:49-58` |
| 配置无限期缓存、无文件 watcher → 改 headers 需重启进程 | `config/config.ts:281-289, 600-607`；`effect/instance-state.ts:26-45`；`provider/provider.ts:1727-1735`（SDK 缓存 key 含 options） |
| `{env:VAR}` / `{file:path}` 模板替换；`options.headers` 为 `Record<String,Any>` | `config/variable.ts:33-38`；`config/config.ts:219-226`；`core/src/v1/config/provider.ts:68, 90-124` |
| v1 SDK 会话方法需 `{ body }` / `{ path, body }` 且类型缺 metadata | `packages/sdk/js/src/gen/sdk.gen.ts:445-454, 489-495`；`gen/types.gen.ts:2082-2092, 2207-2218, 533-560` |
| V2 `LLM.request` 支持 `http.headers`（最小补丁依据） | `packages/llm/src/schema/options.ts:53-57`；`llm.ts:62-74`；`route/transport/http.ts:88-106`；详见 `V2-PLAN.md` |
| 插件静默降级、debug 环境变量、strict 抛错传播 | `artifacts/_lingxi-ucid-deliverable/plugin/lingxi-ucid.js:64-96`；`packages/opencode/src/plugin/index.ts:282-295` |

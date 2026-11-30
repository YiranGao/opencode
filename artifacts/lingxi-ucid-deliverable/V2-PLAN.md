# opencode 2.0 / V2 Session Core · ucid 独立方案

> **这份文档与 V1 方案互相独立**。当前生产（1.18.18、`client.session.*`）请继续用 `README.md` / `USER-GUIDE.md` 的方案；本文只服务即将到来的 **opencode 2.0 / V2 Session Core / `/api/session/*`** 升级。
>
> 结论先行：**V1 的插件方案在 V2 会整体失效，且不是"改个配置"能救回来的**。推荐走「方案 A：最小源码补丁 + ucid 编码进 session.id」；若"绝不改源码"是硬约束，只剩「方案 C：容器代理 + 解析 prompt_cache_key」，但有明确硬限制。

---

## 0. 三套方案速览

| 方案 | 改源码 | 按 session 动态区分多用户 | 全协议生效 | 每请求开销 | 结论 |
| --- | --- | --- | --- | --- | --- |
| **A. 最小源码补丁** `LLM.request({ http: { headers } })` | 1 处（+ ucid 来源） | ✅ | ✅ | 无 | ⭐ **推荐** |
| **B. V2 插件 hook**（`aisdk.sdk` / `aisdk.language`） | 否 | ❌ | — | — | ❌ **不可行**，见 2.2 |
| **C. 容器代理 + `session.id` 编码** | 否（改代理） | ✅ | ❌ 仅 OpenAI Responses | 需缓冲并解析整个请求体 | ⚠️ 不改源码时唯一可行 |
| **D. 给 V2 session 正规加 metadata** | 4~5 处 | ✅ | ✅ | 无 | 中长期最干净，改动面大 |

---

## 1. 为什么 V1 方案在 2.0 会整体失效

| 变化 | V1（当前） | V2 Session Core | 后果 |
| --- | --- | --- | --- |
| session 存储 | `Session.Info` 有 `metadata: Record<String,Any>` | `SessionV2.Info` **无 metadata** | ucid 没有落点 |
| 创建/更新会话 | `POST /session` 带 metadata、`PATCH /session/:id` 可改 | `POST /api/session` 只有 `id/agent/model/location`，**整组没有 PATCH 端点** | 写不进、也改不了 ucid |
| 发 prompt | `/session/:id/message` → `SessionPrompt` → `LLMRequestPrep.prepare()` → **`chat.headers` 触发** | `/api/session/:id/prompt` → `SessionV2` → `core/src/session/runner/llm.ts` → `llm.stream(request)` | 插件静默失效，不报错 |
| 出站可关联键 | `X-Session-Id` / `x-session-affinity` / `x-opencode-session` | **一个都没有**；只有 body 里的 `prompt_cache_key`（且仅 OpenAI Responses protocol 有） | 容器代理失去关联键 |
| 插件体系 | V1 `chat.headers` 每模型请求触发 | V2 hooks 全在注册/reload 或模型初始化时跑一次，无 session 上下文 | 无每请求注入点 |

证据：`packages/schema/src/session.ts:19-44`、`packages/protocol/src/groups/session.ts:109-360`、`packages/server/src/handlers/session.ts:1,21,139-150`、`packages/core/src/session/runner/llm.ts:204-232`、`packages/opencode/src/session/llm/request.ts:187-204`。

---

## 2. 方案详评

### 2.1 方案 A（推荐）：最小源码补丁

**唯一同时满足「每 provider turn 触发 + 持有 session 对象 + 已有完整类型与出站链路」的接缝**：`packages/core/src/session/runner/llm.ts:205-214` 的 `LLM.request({...})`，目前 `http` 字段完全留空。

类型与出站链路已经打通，无需造轮子：

```
LLM.request({ http: { headers: { ucid } } })        llm.ts:73  HttpOptions.make
  → resolveRequestOptions 合并 route/model/request   route/client.ts:178
  → jsonRequestParts 把 request.http.headers 写进请求  route/transport/http.ts:101-103
  → FetchHttpClient                                  route/executor.ts:383
```

- `HttpOptions.headers` 类型是 `Record<String,String>`（`packages/llm/src/schema/options.ts:53-57`）。
- `route/transport/http.ts` 是**所有 http-json protocol 共用**的组装点，因此全协议生效、不依赖 `prompt_cache_key`。
- `Auth.none` 原样返回、`Auth.bearer/header` 用 `setAll` 追加而**不删除**自定义头（`route/auth.ts:65-68,96`）；日志脱敏规则不含 `ucid`（`route/executor.ts:48-56`）。
- SSE 是响应侧，不受影响。

**补丁**（ucid 数据源见第 4 节，这里用"编码进 session.id"）：

```diff
--- a/packages/core/src/session/runner/llm.ts
+++ b/packages/core/src/session/runner/llm.ts
@@ -202,8 +202,15 @@
   const promptCacheKey = /^ses_[0-9a-f]{64}$/.test(session.id) ? session.id.slice(4) : session.id
+  // V2 SessionV2.Info 没有 metadata；ucid 由接入层编码进 session.id
+  // 格式：ses_ucid_<ucid>_<nonce>（SessionID 只要求以 "ses" 开头）
+  const ucid = /^ses_ucid_([0-9]+)_/.exec(session.id)?.[1]
   const request = LLM.request({
     model,
     providerOptions: { openai: { promptCacheKey } },
     system: [...],
     messages: [...],
     tools: toolMaterialization?.definitions ?? [],
     toolChoice: isLastStep ? "none" : undefined,
+    http: ucid ? { headers: { ucid } } : undefined,
   })
```

**改动量**：1 个文件、约 4 行。`SessionID` 约束只有 `Schema.isStartsWith("ses")`（`packages/schema/src/session-id.ts:5`），编码 id 合法；`session.create({ id })` 原样透传（`packages/core/src/session.ts:209`、`packages/server/src/handlers/session.ts:71-76`）。

**风险**：
- 2.0 升级需维护这个 patch（本仓库本来就是修改版，成本可接受）。
- 非标准 id 会让 `promptCacheKey` 变成整串 id（`:204` 的正则不匹配），prompt cache 语义被污染；若在意，可在补丁里把 `<nonce>` 单独作为 cache key。
- ucid 会进入 sessionID、上游日志与审计记录；编号本身非敏感，但需确认合规。
- **切换用户只能新建 session**（V2 无 PATCH），"一人一 session" 规则比 V1 更硬。

### 2.2 方案 B（不可行）：V2 插件 hook

`packages/plugin/src/v2/effect/**` 全部 hook 为 `*.transform`（注册/reload 时重建 domain）、`aisdk.sdk` / `aisdk.language`（模型初始化时一次）。决定性证据：

- `packages/core/src/aisdk.ts:154-155,199-201` 用 `languages` / `sdks` 两个 Map 缓存，key 是 `providerID/modelID/variant`，**与 session 无关**，命中即复用同一个 `language` 与 `options.fetch`。
- `SDKEvent` / `LanguageEvent` / `ModelV2Info` / `PluginContext` 里都**没有 sessionID 或用户身份**；`effect/README.md:8` 明确写 "The public server client will be exposed separately. It is intentionally not part of PluginContext yet."
- 更关键：**V2 session runner 根本不走 `AISDK.Service`**。`runner/model.ts:131-170` 直接构造 `@opencode-ai/llm` 的 `Model`（含 `route`），`runner/llm.ts` 导入的是 `@opencode-ai/llm` 的 `LLM/LLMClient`。因此即使包装 `options.fetch`，对 V2 出站请求**完全不生效**。

退化用法只能写**静态** ucid 头（经 `schema/provider.ts:47-50` → `runner/model.ts:98` → `route/client.ts:114-118`），仅"一人一容器"可用，不满足多用户。

### 2.3 方案 C（不改源码时唯一可行）：容器代理 + `session.id` 编码

opencode 仓库零修改，改的是交付物 `proxy/ucid-proxy.js`：

1. 接入层 `POST /api/session` 传 `id: "ses_ucid_<ucid>_<nonce>"`。
2. V2 runner 把 `session.id`（非标准格式，正则不匹配）原样放进 body 顶层的 `prompt_cache_key`（`runner/llm.ts:204-207` → `protocols/utils/openai-options.ts:73-76` → `openai-responses.ts:458-470,496`）。
3. 代理**缓冲并 `JSON.parse` 请求体**，取 `body.prompt_cache_key`，正则反解 ucid，删掉客户端自带的 `ucid` 再写入。
4. 响应仍可 `upstreamRes.pipe(res)` 逐帧透传 SSE。

请求体是**明文 JSON、无压缩**（`protocols/shared.ts:320-324` 的 `bodyText`），`prompt_cache_key` 在顶层，无需解压；但 `messages` 可能几十 KB~MB，会**增加 TTFB 与内存占用**，破坏 V1 代理"零缓冲 pipe"的优势。

**四条硬限制，接受不了就别选**：
1. **仅 OpenAI Responses protocol 有 `prompt_cache_key`**。Anthropic Messages / OpenAI-compatible Chat / Gemini 等 protocol 全无此字段（`packages/llm/src/protocols/**` grep 零命中），这些 provider 无法关联用户。
2. **V2 无 metadata**，V1 代理的 `GET /session/:id` 反查彻底失效，只能靠编码或 `/_ucid/bind` 映射（bind 的 key 得用 `prompt_cache_key` 值，接入层需自行计算）。
3. **必须缓冲解析请求体**。
4. **session.id 被污染**（进日志、影响 prompt cache 语义）。

### 2.4 方案 D（中长期正规化）：给 V2 补 metadata

与 V1 对称的"正解"，改动面较大但一劳永逸：

| 改动 | 位置 |
| --- | --- |
| `SessionV2.Info` 加 `metadata?: Record<String,Unknown>` | `packages/schema/src/session.ts:19-44` |
| `POST /api/session` payload 加 `metadata`；新增 `PATCH /api/session/:sessionID` | `packages/protocol/src/groups/session.ts:129-143`、`109-360` |
| 实现 create / setMetadata / GET 返回 | `packages/server/src/handlers/session.ts:71-76, 139-150` |
| runner 读 `session.metadata.ucid` 填 `http.headers` | `packages/core/src/session/runner/llm.ts:205`（同方案 A） |

注意与 V1 保持**相同的整体替换语义**（`session.ts:736-749`），避免接入层两套心智模型。适合在 2.0 分支上作为正式 feature 提交，而不是外挂 patch。

---

## 3. 推荐落地路线

| 阶段 | 做什么 |
| --- | --- |
| **现在（V1）** | 维持现有插件方案；接入层锁定 legacy `/session/*`，按 `USER-GUIDE.md` 第 3 节第 4 步写 metadata（**PATCH 是整体替换**，正确/错误示例都在该节） |
| **升级窗口短** | 方案 A：`runner/llm.ts` 4 行补丁 + 接入层把 ucid 编码进 `session.id`。改动最小、全协议生效 |
| **"绝不改 opencode 源码"是硬约束** | 方案 C，但先确认线上 provider **全是 OpenAI Responses**；否则只能退回方案 A |
| **2.0 分支长期维护** | 方案 D，把 metadata 做成 V2 正式能力，接入层与 V1 完全对齐 |
| **任何阶段** | 把「抓包确认每个模型请求都带 ucid」写进升级回归清单 —— V1→V2 的失效是**静默**的 |

---

## 4. ucid 数据源：V2 没有 metadata 怎么办

| 来源 | 做法 | 适用 | 代价 |
| --- | --- | --- | --- |
| **编码进 `session.id`（推荐）** | `POST /api/session {"id":"ses_ucid_001287516_9f3c2a","location":{...}}` | 方案 A / C | id 被污染；换人必须新建 session |
| **外部 bind 映射** | 接入层自建 `sessionID → ucid`，补丁/代理查询外部服务 | 方案 A / C | 多一个有状态组件；补丁在 core 层调外部服务不优雅 |
| **环境变量** | `process.env.UCID` | **仅一人一容器** | 多用户必串号，禁止 |
| **正规加 metadata** | 方案 D | 长期 | 改动面大 |

编码 id 的接入层示例：

```bash
curl -X POST http://127.0.0.1:4096/api/session \
  -H 'content-type: application/json' \
  -d '{"id":"ses_ucid_001287516_9f3c2a","location":{"directory":"/workspace"}}'
```

> `location.directory` 必须与实际工作目录一致：`runner/llm.ts:180` 会强校验 `session.location.directory !== location.directory` 并中断 session。`LocationRef` 结构固定为 `{ directory, workspaceID? }`（`packages/schema/src/location.ts:9-12`），**不能**往 location 里塞 ucid —— 多余字段被 Schema 丢弃，且 location 不进 LLM 出站请求，代理读不到。

---

## 5. 验证清单（V2 上线前）

- [ ] 确认镜像的 prompt 端点：是 `/session/:id/message`（V1）还是 `/api/session/:id/prompt`（V2）
- [ ] 抓包确认出站请求带 `ucid`，且**同一个 turn 派生的多个模型请求都带**
- [ ] 两个不同 ucid 并发，确认不串号
- [ ] 切换用户（V2 必须新建 session），确认新 session 的 ucid 立即生效
- [ ] 若用方案 C：确认所有 provider 都是 OpenAI Responses；测大请求体下的 TTFB 与 SSE 逐帧输出
- [ ] 确认 SSE 流式响应未被代理缓冲
- [ ] 灰度期 `strict` 关闭；稳定后开启防漏记
- [ ] 把「抓包确认 ucid」加入版本升级回归清单

---

## 6. 附录：源码证据索引

| 结论 | 位置 |
| --- | --- |
| `LLM.request` 有 `http` / `HttpOptions.headers` | `packages/llm/src/schema/messages.ts:271-284`；`schema/options.ts:53-57`；`llm.ts:31-43,62-74` |
| V2 runner 构造 request 时 `http` 留空、持有 session | `packages/core/src/session/runner/llm.ts:179,204-214,232` |
| `request.http.headers` 进入真实 HTTP 请求 | `packages/llm/src/route/client.ts:167-180`；`route/transport/http.ts:88-106`；`route/executor.ts:370-383` |
| Auth 不覆盖自定义头 / 脱敏不含 ucid | `route/auth.ts:65-68,96`；`route/executor.ts:48-56` |
| V2 出站无 session 头；`prompt_cache_key` 派生自 session.id | `runner/llm.ts:204-207`；`protocols/utils/openai-options.ts:73-76`；`protocols/openai-responses.ts:458-470,496` |
| `prompt_cache_key` 仅 OpenAI Responses 有 | `packages/llm/src/protocols/**`（其余 protocol 零命中）；`core/src/session/runner/model.ts:142-162` |
| V2 插件 hooks 无每请求、无 session 上下文，且 runner 不走 AISDK | `packages/plugin/src/v2/effect/**`；`packages/core/src/aisdk.ts:154-155,199-223`；`core/src/session/runner/model.ts:131-170` |
| `/api/session` 无 metadata、无 PATCH | `packages/protocol/src/groups/session.ts:109-360`；`packages/sdk/js/src/v2/gen/types.gen.ts:11373-11405,3905-3930` |
| `SessionID` 只要求 `ses` 前缀；create 原样透传 id | `packages/schema/src/session-id.ts:5`；`core/src/session.ts:209`；`server/src/handlers/session.ts:71-76` |
| location 结构固定且被 runner 强校验 | `packages/schema/src/location.ts:9-12`；`runner/llm.ts:180` |
| V1 metadata 的 PATCH 是整体替换 | `packages/opencode/src/session/session.ts:736-749,763-765` |

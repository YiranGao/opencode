/**
 * ucid-proxy — 容器内极薄的出向代理（Node 18+ / Bun，零依赖）
 *
 * 位置：opencode -> 本代理 -> 模型网关。opencode 的 baseURL 改成 http://127.0.0.1:<port>/v1。
 *
 * 两种取 ucid 的模式，可同时启用：
 *   1) 注册模式：POST /_ucid/bind  {"sessionID":"ses_x","ucid":"001287516"}（每 session 一次）
 *   2) 免注册模式：设置 UCID_SESSION_API，代理按 X-Session-Id 反查 legacy
 *      GET <opencode>/session/<id> 的 metadata.ucid（与插件共用同一份数据源）
 *      不要用 /api/session/<id>，其响应不含 metadata。
 * 命中顺序：bind 映射 -> 反查结果缓存 -> 环境变量 UCID_DEFAULT。
 *
 * 每次模型请求都会覆盖（删除后重设）ucid 头，客户端伪造无效。
 * SSE 流式响应直接 pipe，不缓冲、不聚合。
 * stdout 日志打印完整 ucid（bind 行）；端到端是否上送仍以网关 access log 为准。
 * 注意：接入层 PATCH /session/:id 的 metadata 是整体替换，改 ucid 时要回传原有字段。
 *
 * 环境变量：
 *   UCID_UPSTREAM      必填，真实网关 origin，如 http://llm-gateway.internal:9000
 *   UCID_PORT          监听端口，默认 8080
 *   UCID_HOST          监听地址，默认 127.0.0.1（bind 接口只对本机/同 Pod 开放）
 *   UCID_SESSION_API   可选，opencode server 地址，如 http://127.0.0.1:4096
 *   UCID_SESSION_AUTH  可选，"user:pass" 或完整的 Authorization 值
 *   UCID_BIND_TOKEN    可选，设置后 /_ucid/bind 需带 x-ucid-bind-token
 *   UCID_STRICT        1 = 取不到 ucid 直接 403（生产建议开，防漏记）
 *   UCID_DEFAULT       可选，兜底 ucid；一人一容器才可用，多用户勿设
 *   UCID_HEADER        出站请求头名，默认 ucid
 *   UCID_METADATA_KEY  session.metadata 里的键名，默认 ucid（与 UCID_HEADER 解耦）
 */

import http from "node:http"
import https from "node:https"
import { pathToFileURL } from "node:url"

const DEFAULTS = {
  port: 8080,
  host: "127.0.0.1",
  upstream: "",
  sessionApi: "",
  sessionAuth: "",
  bindToken: "",
  bindPath: "/_ucid/bind",
  header: "ucid",
  metadataKey: "ucid",
  ttlMs: 5000,
  timeoutMs: 600000,
  lookupTimeoutMs: 2000,
  strict: false,
  quiet: false,
}

const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]

export function normalize(value) {
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const text = String(value).trim()
  if (!text || text.length > 128 || /[\r\n\x00-\x1f\x7f]/.test(text)) return undefined
  return text
}

function stripHopByHop(headers) {
  for (const key of HOP_BY_HOP) delete headers[key]
  return headers
}

function authHeader(value) {
  if (!value) return undefined
  if (/^(Basic|Bearer)\s/i.test(value)) return value
  return `Basic ${Buffer.from(value).toString("base64")}`
}

function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error("bind payload too large"))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) })
  res.end(payload)
}

export function createProxy(options = {}) {
  const cfg = { ...DEFAULTS, ...options }
  if (!cfg.upstream) throw new Error("UCID_UPSTREAM is required")
  const upstream = new URL(cfg.upstream)
  const transport = upstream.protocol === "https:" ? https : http
  const bindings = new Map()
  const cache = new Map()
  const pending = new Map()
  const log = (...args) => {
    if (!cfg.quiet) console.log("[ucid-proxy]", ...args)
  }

  async function lookupSession(sessionID) {
    if (!cfg.sessionApi) return undefined
    const url = new URL(`/session/${encodeURIComponent(sessionID)}`, cfg.sessionApi)
    const headers = {}
    const authorization = authHeader(cfg.sessionAuth)
    if (authorization) headers.authorization = authorization
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(cfg.lookupTimeoutMs) })
    if (!res.ok) return undefined
    const info = await res.json()
    return normalize(info?.metadata?.[cfg.metadataKey])
  }

  async function resolve(sessionID) {
    if (!sessionID) return normalize(process.env.UCID_DEFAULT)
    const bound = bindings.get(sessionID)
    if (bound) return bound
    const hit = cache.get(sessionID)
    if (hit && hit.expires > Date.now()) return hit.value
    const running = pending.get(sessionID)
    if (running) return running

    const task = (async () => {
      let value
      try {
        value = await lookupSession(sessionID)
      } catch (error) {
        log("session lookup failed for", sessionID, error?.message ?? error)
      }
      value ??= normalize(process.env.UCID_DEFAULT)
      cache.set(sessionID, { value, expires: Date.now() + cfg.ttlMs })
      pending.delete(sessionID)
      return value
    })()
    pending.set(sessionID, task)
    return task
  }

  const server = http.createServer(async (req, res) => {
    const path = (req.url ?? "").split("?")[0]

    if (req.method === "GET" && path === "/_ucid/health") {
      json(res, 200, { ok: true, bindings: bindings.size, cache: cache.size, strict: cfg.strict })
      return
    }

    if (req.method === "POST" && path === cfg.bindPath) {
      if (cfg.bindToken && req.headers["x-ucid-bind-token"] !== cfg.bindToken) {
        json(res, 401, { error: "invalid bind token" })
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(req))
      } catch (error) {
        json(res, 400, { error: error.message })
        return
      }
      const sessionID = typeof payload?.sessionID === "string" ? payload.sessionID.trim() : ""
      const ucid = normalize(payload?.ucid)
      if (!sessionID || !ucid) {
        json(res, 400, { error: "sessionID and ucid are required" })
        return
      }
      bindings.set(sessionID, ucid)
      cache.delete(sessionID)
      log("bind", sessionID, "->", ucid)
      json(res, 200, { ok: true, sessionID, ucid })
      return
    }

    const sessionID =
      req.headers["x-session-id"] ??
      req.headers["x-session-affinity"] ??
      req.headers["x-opencode-session"]
    const ucid = await resolve(sessionID)

    if (!ucid && cfg.strict) {
      log("BLOCKED: no ucid for session", sessionID ?? "(missing session header)")
      json(res, 403, { error: "ucid missing for this session" })
      return
    }

    const target = new URL(req.url ?? "/", upstream)
    const headers = stripHopByHop({ ...req.headers })
    headers.host = upstream.host
    delete headers[cfg.header]
    if (ucid) headers[cfg.header] = ucid

    const upstreamReq = transport.request(
      {
        protocol: upstream.protocol,
        hostname: upstream.hostname,
        port: upstream.port,
        method: req.method,
        path: `${target.pathname}${target.search}`,
        headers,
      },
      (upstreamRes) => {
        const out = stripHopByHop({ ...upstreamRes.headers })
        // chunked 上游不能同时带 content-length，交给 Node 自行分块，SSE 才能逐帧到达
        if (upstreamRes.headers["transfer-encoding"] === "chunked") delete out["content-length"]
        res.writeHead(upstreamRes.statusCode ?? 502, out)
        upstreamRes.pipe(res)
      },
    )
    upstreamReq.setTimeout(cfg.timeoutMs, () => upstreamReq.destroy(new Error("upstream timeout")))
    upstreamReq.on("error", (error) => {
      log("upstream error:", error.message)
      if (!res.headersSent) json(res, 502, { error: "upstream unavailable" })
      else res.destroy()
    })
    req.on("error", () => upstreamReq.destroy())
    req.pipe(upstreamReq)
  })

  const listen = (port = cfg.port, host = cfg.host) =>
    new Promise((resolve) => {
      server.listen(port, host, () => {
        log(`listening on http://${host}:${server.address().port} -> ${upstream.origin}`)
        resolve(server.address().port)
      })
    })

  return { server, listen, cfg, bindings, cache }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  createProxy({
    port: Number(process.env.UCID_PORT ?? 8080),
    host: process.env.UCID_HOST ?? "127.0.0.1",
    upstream: process.env.UCID_UPSTREAM,
    sessionApi: process.env.UCID_SESSION_API ?? "",
    sessionAuth: process.env.UCID_SESSION_AUTH ?? "",
    bindToken: process.env.UCID_BIND_TOKEN ?? "",
    header: process.env.UCID_HEADER ?? "ucid",
    metadataKey: process.env.UCID_METADATA_KEY ?? "ucid",
    strict: process.env.UCID_STRICT === "1",
  }).listen()
}

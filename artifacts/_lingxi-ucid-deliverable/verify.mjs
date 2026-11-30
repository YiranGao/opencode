/**
 * 端到端验证：mock 网关 + mock opencode session API，覆盖插件与薄代理两条路径。
 * 运行：node verify.mjs（需 Node 18+，零依赖）
 */

import assert from "node:assert/strict"
import http from "node:http"
import plugin from "./plugin/lingxi-ucid.js"
import { createProxy } from "./proxy/ucid-proxy.js"

const results = []
async function test(name, fn) {
  try {
    await fn()
    results.push({ ok: true, name })
    console.log("PASS", name)
  } catch (error) {
    results.push({ ok: false, name, error: error.message })
    console.error("FAIL", name, "-", error.message)
  }
}

const sessionStore = new Map()
const getCalls = []

const client = {
  session: {
    async get({ path }) {
      getCalls.push(path.id)
      return { data: { id: path.id, metadata: sessionStore.get(path.id) ?? {} } }
    },
  },
}

const received = []
const gateway = http.createServer((req, res) => {
  const chunks = []
  req.on("data", (chunk) => chunks.push(chunk))
  req.on("end", () => {
    received.push({ url: req.url, headers: { ...req.headers }, body: Buffer.concat(chunks).toString() })
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "transfer-encoding": "chunked",
    })
    res.write('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n')
    setTimeout(() => {
      res.write("data: [DONE]\n\n")
      res.end()
    }, 15)
  })
})

const sessionApi = http.createServer((req, res) => {
  const id = decodeURIComponent(req.url.split("/").pop())
  res.writeHead(200, { "content-type": "application/json" })
  res.end(JSON.stringify({ id, metadata: sessionStore.get(id) ?? {} }))
})

const listen = (server) =>
  new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)))

const makeHooks = (options = {}) =>
  plugin.server({ client }, { ttlMs: 40, timeoutMs: 500, ...options })

const fire = async (hooks, sessionID, initial = {}) => {
  const output = { headers: { ...initial } }
  await hooks["chat.headers"]({ sessionID }, output)
  return output.headers
}

const post = (port, path, headers = {}, body = "") =>
  fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers, body })

async function main() {
  const gwPort = await listen(gateway)
  const apiPort = await listen(sessionApi)
  const upstream = `http://127.0.0.1:${gwPort}`
  const sessionApiUrl = `http://127.0.0.1:${apiPort}`

  sessionStore.set("ses_A", { ucid: "001287516" })
  sessionStore.set("ses_B", { ucid: "001287517" })

  await test("插件：按 session.metadata 注入 ucid", async () => {
    const headers = await fire(await makeHooks(), "ses_A")
    assert.equal(headers.ucid, "001287516")
  })

  await test("插件：多 session 并发不串号", async () => {
    const hooks = await makeHooks()
    const [a, b, c] = await Promise.all([
      fire(hooks, "ses_A"),
      fire(hooks, "ses_B"),
      fire(hooks, "ses_A"),
    ])
    assert.equal(a.ucid, "001287516")
    assert.equal(b.ucid, "001287517")
    assert.equal(c.ucid, "001287516")
  })

  await test("插件：无动态 ucid 时保留静态配置", async () => {
    const headers = await fire(await makeHooks(), "ses_none", { ucid: "static-001287516" })
    assert.equal(headers.ucid, "static-001287516")
  })

  await test("插件：拒绝含控制字符的 ucid（防头注入）", async () => {
    sessionStore.set("ses_bad", { ucid: "001287516\r\nX-Evil: 1" })
    const headers = await fire(await makeHooks(), "ses_bad")
    assert.equal(headers.ucid, undefined)
  })

  await test("插件：TTL 内复用缓存，避免每请求回环查询", async () => {
    getCalls.length = 0
    const hooks = await makeHooks({ ttlMs: 5000 })
    await fire(hooks, "ses_A")
    await fire(hooks, "ses_A")
    assert.equal(getCalls.filter((id) => id === "ses_A").length, 1)
  })

  await test("插件：metadata 变更后 TTL 过期自动切换 ucid", async () => {
    const hooks = await makeHooks({ ttlMs: 30 })
    assert.equal((await fire(hooks, "ses_A")).ucid, "001287516")
    sessionStore.set("ses_A", { ucid: "009999999" })
    await new Promise((done) => setTimeout(done, 60))
    assert.equal((await fire(hooks, "ses_A")).ucid, "009999999")
    sessionStore.set("ses_A", { ucid: "001287516" })
  })

  await test("插件：strict 模式缺 ucid 时显式报错", async () => {
    const hooks = await makeHooks({ strict: true })
    await assert.rejects(() => fire(hooks, "ses_none"), /no ucid/)
  })

  await test("插件：debug 日志输出 loaded 与 inject 完整 ucid", async () => {
    const lines = []
    const original = console.error
    console.error = (...args) => lines.push(args.join(" "))
    try {
      const hooks = await makeHooks({ debug: true })
      await fire(hooks, "ses_A")
    } finally {
      console.error = original
    }
    const text = lines.join("\n")
    assert.match(text, /\[lingxi-ucid\] loaded \{ header: 'ucid', metadataKey: 'ucid', providers: 'all'/)
    assert.match(text, /\[lingxi-ucid\] inject ucid 001287516 session ses_A/)
    assert.match(text, /resolved ses_A -> 001287516/)
  })

  const proxy = createProxy({
    port: 0,
    host: "127.0.0.1",
    upstream,
    sessionApi: sessionApiUrl,
    quiet: true,
  })
  const proxyPort = await proxy.listen(0)

  await test("代理：bind 注册一次，之后每请求自动注入", async () => {
    const bind = await post(proxyPort, "/_ucid/bind", { "content-type": "application/json" },
      JSON.stringify({ sessionID: "ses_bind_A", ucid: "001287516" }))
    assert.equal(bind.status, 200)
    await post(proxyPort, "/v1/chat/completions", {
      "content-type": "application/json",
      "x-session-id": "ses_bind_A",
      ucid: "forged",
    }, '{"model":"x","messages":[]}')
    const hit = received.at(-1)
    assert.equal(hit.url, "/v1/chat/completions")
    assert.equal(hit.headers.ucid, "001287516", "客户端伪造的 ucid 必须被覆盖")
  })

  await test("代理：两个 session 并发请求上送不同 ucid", async () => {
    await post(proxyPort, "/_ucid/bind", { "content-type": "application/json" },
      JSON.stringify({ sessionID: "ses_bind_B", ucid: "001287517" }))
    const before = received.length
    await Promise.all([
      post(proxyPort, "/v1/chat/completions", { "x-session-id": "ses_bind_A" }, "{}"),
      post(proxyPort, "/v1/chat/completions", { "x-session-id": "ses_bind_B" }, "{}"),
    ])
    const batch = received.slice(before)
    const ucids = batch.map((item) => item.headers.ucid).sort()
    assert.deepEqual(ucids, ["001287516", "001287517"])
  })

  await test("代理：免注册模式反查 session.metadata（无需 bind 接口）", async () => {
    sessionStore.set("ses_C", { ucid: "001287518" })
    await post(proxyPort, "/v1/chat/completions", {
      "x-session-id": "ses_C",
      ucid: "forged",
    }, "{}")
    assert.equal(received.at(-1).headers.ucid, "001287518")
  })

  await test("代理：SSE 流式响应完整透传", async () => {
    const res = await post(proxyPort, "/v1/chat/completions", { "x-session-id": "ses_bind_A" }, "{}")
    const text = await res.text()
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/)
    assert.match(text, /"hello"/)
    assert.match(text, /\[DONE\]/)
  })

  await test("代理：bind / health 不转发到网关", async () => {
    await fetch(`http://127.0.0.1:${proxyPort}/_ucid/health`)
    assert.equal(received.some((item) => item.url.startsWith("/_ucid/")), false)
  })

  await test("代理：strict 模式缺 ucid 返回 403 且不触达网关", async () => {
    const strictProxy = createProxy({ port: 0, upstream, sessionApi: sessionApiUrl, quiet: true, strict: true })
    const strictPort = await strictProxy.listen(0)
    const before = received.length
    const res = await post(strictPort, "/v1/chat/completions", { "x-session-id": "ses_unknown" }, "{}")
    assert.equal(res.status, 403)
    assert.equal(received.length, before)
    strictProxy.server.close()
  })

  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) {
    process.exitCode = 1
    console.error("FAILED:", failed.map((item) => item.name).join("; "))
  }
  proxy.server.close()
  gateway.close()
  sessionApi.close()
}

await main()

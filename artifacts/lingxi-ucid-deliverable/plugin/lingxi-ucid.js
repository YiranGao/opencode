/**
 * lingxi-ucid — 按 session 动态注入 ucid 请求头（opencode / LingxiCode 1.18.18 legacy 插件）
 *
 * 触发点：session/llm/request.ts:134 的 "chat.headers"，每次模型请求调用一次。
 * 该钩子的头在请求级合并链最后（内置头 -> model.headers -> 插件头），
 * 优先级高于 provider.options.headers（后者经 SDK 工厂默认头 / combineHeaders 合并）。
 *
 * 取值优先级：session.metadata.ucid -> 环境变量（仅一人一容器时可用）-> 不写（保留静态配置）。
 * 取不到时不写 header，这样个人电脑的 opencode.json 静态 headers.ucid 仍然生效。
 *
 * 配置示例（opencode.json）：
 *   "plugin": [["./plugins/lingxi-ucid.js", { "ttlMs": 3000, "strict": false, "debug": false }]]
 *
 * 日志排查：默认查询超时 / 异常 / 非法值都静默降级，不中断对话；strict:true 才会抛错。
 *   开日志：配置 debug:true，或设 LINGXI_UCID_DEBUG=1 后重启进程（不必改配置文件；
 *   环境变量在插件加载时读取，进程已在跑时设置不会生效）。
 *   日志输出到 stderr；容器代理的日志在 stdout。日志打印完整 ucid，便于直接核对员工编号：
 *     [lingxi-ucid] loaded { header: 'ucid', metadataKey: 'ucid', providers: 'all', ... }
 *     [lingxi-ucid] inject ucid 001287516 session ses_abc123
 *   注意：inject 只说明"写进了请求头"，端到端是否上送仍以网关 access log 为准。
 *
 * 接入层必须用 legacy /session/* 端点（不要用 /api/session/*）：
 *   curl -X POST http://127.0.0.1:4096/session \
 *     -H 'content-type: application/json' -d '{"metadata":{"ucid":"001287516"}}'
 *   curl -X PATCH http://127.0.0.1:4096/session/<sessionID> \
 *     -H 'content-type: application/json' -d '{"metadata":{...原有字段全部回传..., "ucid":"001287517"}}'
 * 注意：PATCH 的 metadata 是【整体替换】，必须把原有字段一起回传，否则丢字段。
 */

const DEFAULTS = {
  header: "ucid",
  metadataKey: "ucid",
  envKey: "LINGXI_UCID",
  ttlMs: 3000,
  timeoutMs: 1500,
  strict: false,
  debug: false,
}

// HTTP 头值不允许出现控制字符，否则整条请求会被运行时拒绝；顺带限制长度。
export function normalize(value) {
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const text = String(value).trim()
  if (!text || text.length > 128 || /[\r\n\x00-\x1f\x7f]/.test(text)) return undefined
  return text
}

export default {
  id: "lingxi-ucid",

  async server(input, options = {}) {
    const cfg = { ...DEFAULTS, ...options }
    // 运维临时排查用：不必改 opencode.json，设环境变量并重启进程即可开日志
    if (/^(1|true|yes|on)$/i.test(process.env.LINGXI_UCID_DEBUG ?? "")) cfg.debug = true
    const envUcid = normalize(cfg.envKey ? process.env[cfg.envKey] : undefined)
    const cache = new Map()
    const pending = new Map()
    const log = (...args) => {
      if (cfg.debug) console.error("[lingxi-ucid]", ...args)
    }
    const q = (value) => `'${String(value).replace(/['\\]/g, "\\$&")}'`
    // 插件不按 provider 过滤（日常只配一个 provider），所以一律是 all。
    log(
      "loaded",
      `{ header: ${q(cfg.header)}, metadataKey: ${q(cfg.metadataKey)}, providers: 'all', ` +
        `ttlMs: ${cfg.ttlMs}, timeoutMs: ${cfg.timeoutMs}, strict: ${cfg.strict}, ` +
        `envFallback: ${Boolean(envUcid)} }`,
    )

    async function load(sessionID) {
      const { data } = await input.client.session.get({ path: { id: sessionID } })
      const raw = data?.metadata?.[cfg.metadataKey]
      const value = normalize(raw)
      if (raw !== undefined && raw !== null && value === undefined) log("rejected invalid ucid value for", sessionID)
      return value
    }

    async function resolve(sessionID) {
      if (!sessionID) return envUcid
      const hit = cache.get(sessionID)
      if (hit && hit.expires > Date.now()) return hit.value
      const running = pending.get(sessionID)
      if (running) return running

      const task = (async () => {
        let value
        try {
          value = await Promise.race([
            load(sessionID),
            new Promise((done) => {
              const t = setTimeout(() => done(undefined), cfg.timeoutMs)
              t.unref?.()
            }),
          ])
        } catch (error) {
          log("session lookup failed:", error?.message ?? error)
          value = undefined
        }
        value ??= envUcid
        cache.set(sessionID, { value, expires: Date.now() + cfg.ttlMs })
        pending.delete(sessionID)
        log("resolved", sessionID, "->", value ?? "(none)")
        return value
      })()
      pending.set(sessionID, task)
      return task
    }

    return {
      async "chat.headers"(hook, output) {
        const ucid = await resolve(hook.sessionID)
        if (!ucid) {
          if (cfg.strict) throw new Error(`[lingxi-ucid] no ucid bound to session ${hook.sessionID}`)
          log("no dynamic ucid; keep static headers for", hook.sessionID)
          return
        }
        output.headers[cfg.header] = ucid
        log("inject", cfg.header, ucid, "session", hook.sessionID)
      },

      async dispose() {
        cache.clear()
        pending.clear()
      },
    }
  },
}

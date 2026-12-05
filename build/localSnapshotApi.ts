import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface LocalSnapshot {
  public_info?: Record<string, unknown>
  public_settings?: Record<string, unknown>
  backend_version?: Record<string, unknown>
  nodes?: Record<string, unknown>
  statuses?: Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => body += chunk)
    req.on('end', () => {
      try {
        const value: unknown = JSON.parse(body)
        if (!isRecord(value)) {
          reject(new Error('RPC body must be a JSON object'))
          return
        }
        resolve(value)
      }
      catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, payload: unknown, statusCode = 200): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

function buildFallbackDemoSnapshot(): LocalSnapshot {
  const now = new Date().toISOString()
  const baseNode = {
    cpu_name: 'Demo vCPU',
    virtualization: 'KVM',
    arch: 'amd64',
    cpu_cores: 2,
    os: 'Debian GNU/Linux 12 (bookworm)',
    kernel_version: '6.1.0',
    gpu_name: '',
    mem_total: 2 * 1024 ** 3,
    swap_total: 1024 ** 3,
    disk_total: 40 * 1024 ** 3,
    weight: 0,
    price: 19,
    billing_cycle: 365,
    auto_renewal: true,
    currency: '$',
    expired_at: new Date(Date.now() + 180 * 86_400_000).toISOString(),
    group: 'Demo',
    tags: '',
    public_remark: '',
    hidden: false,
    traffic_limit: 1000 * 1024 ** 3,
    traffic_limit_type: 'sum',
    created_at: now,
    updated_at: now,
  }
  const makeStatus = (client: string, online: boolean, up: number, down: number) => ({
    client,
    time: now,
    cpu: online ? 12 : 0,
    gpu: 0,
    ram: online ? 512 * 1024 ** 2 : 0,
    ram_total: 2 * 1024 ** 3,
    swap: 0,
    swap_total: 1024 ** 3,
    load: online ? 0.25 : 0,
    load5: online ? 0.2 : 0,
    load15: online ? 0.18 : 0,
    temp: 0,
    disk: online ? 8 * 1024 ** 3 : 0,
    disk_total: 40 * 1024 ** 3,
    net_in: online ? down : 0,
    net_out: online ? up : 0,
    net_total_up: 120 * 1024 ** 3,
    net_total_down: 180 * 1024 ** 3,
    process: online ? 85 : 0,
    connections: online ? 64 : 0,
    connections_udp: online ? 6 : 0,
    online,
    uptime: online ? 12 * 86_400 : 0,
  })
  return {
    public_settings: {
      sitename: 'Komari Local Preview',
      description: 'Local dev preview',
      theme: 'KomariEmeraldCompact',
      theme_settings: { rpcTransportMode: 'http' },
    },
    backend_version: { version: 'local-demo', hash: 'local-demo' },
    nodes: {
      'demo-us-1': { ...baseNode, uuid: 'demo-us-1', name: 'Demo-US-1', region: '🇺🇸' },
      'demo-us-2': { ...baseNode, uuid: 'demo-us-2', name: 'Demo-US-2', region: '🇺🇸' },
      'demo-jp-1': { ...baseNode, uuid: 'demo-jp-1', name: 'Demo-JP', region: '🇯🇵' },
      'demo-uk-1': { ...baseNode, uuid: 'demo-uk-1', name: 'Demo-UK', region: '🇬🇧' },
      'demo-de-1': { ...baseNode, uuid: 'demo-de-1', name: 'Demo-DE', region: '🇩🇪' },
      'demo-sg-1': { ...baseNode, uuid: 'demo-sg-1', name: 'Demo-SG', region: '🇸🇬' },
      'demo-hk-1': { ...baseNode, uuid: 'demo-hk-1', name: 'Demo-HK-Online', region: '🇭🇰' },
      'demo-hk-2': { ...baseNode, uuid: 'demo-hk-2', name: 'Demo-HK-Offline', region: '🇭🇰' },
    },
    statuses: {
      'demo-us-1': makeStatus('demo-us-1', true, 48_000, 92_000),
      'demo-us-2': makeStatus('demo-us-2', true, 32_000, 65_000),
      'demo-jp-1': makeStatus('demo-jp-1', true, 24_000, 76_000),
      'demo-uk-1': makeStatus('demo-uk-1', true, 54_000, 128_000),
      'demo-de-1': makeStatus('demo-de-1', true, 18_000, 42_000),
      'demo-sg-1': makeStatus('demo-sg-1', true, 28_000, 58_000),
      'demo-hk-1': makeStatus('demo-hk-1', true, 12_000, 34_000),
      'demo-hk-2': makeStatus('demo-hk-2', false, 0, 0),
    },
  }
}

/**
 * Serve a read-only copy of the live probe data during local development.
 * This is intentionally a Vite serve-only plugin and is never included in the
 * production theme bundle.
 */
export function localSnapshotApi(rootDir: string): Plugin {
  return {
    name: 'komari-local-snapshot-api',
    apply: 'serve',
    configureServer(server) {
      const snapshotCandidates = [
        resolve(rootDir, '..', 'komari-live-dedirock-us-20260921', 'data', 'current-public-snapshot.json'),
        resolve(rootDir, '..', 'Server-Ops-History', '05-Komari主题', 'komari-live-dedirock-us-20260921', 'data', 'current-public-snapshot.json'),
      ]
      const snapshotPath = snapshotCandidates.find(candidate => existsSync(candidate))
      let snapshot: LocalSnapshot
      if (!snapshotPath) {
        console.info('[komari-local-snapshot-api] External snapshot not found; serving built-in demo nodes for local preview.')
        snapshot = buildFallbackDemoSnapshot()
      }
      else {
        try {
          snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as LocalSnapshot
        }
        catch (error) {
          console.warn('[komari-local-snapshot-api] Failed to read snapshot:', error)
          return
        }
      }

      const publicSettings = snapshot.public_settings ?? snapshot.public_info ?? {}
      const publicThemeSettings = isRecord(publicSettings.theme_settings) ? publicSettings.theme_settings : {}
      const localPublicSettings = {
        ...publicSettings,
        // The snapshot is static, so local preview uses HTTP polling instead of
        // opening a WebSocket that the Vite middleware does not emulate.
        theme_settings: { ...publicThemeSettings, rpcTransportMode: 'http' },
      }

      server.middlewares.use(async (req, res, next) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname

        if (pathname === '/api/rpc2' && req.method === 'POST') {
          try {
            const request = await readJsonBody(req)
            const id = request.id ?? null
            let result: unknown

            switch (request.method) {
              case 'rpc.ping':
                result = 'pong'
                break
              case 'rpc.getMethods':
                result = [
                  'rpc.ping',
                  'rpc.getMethods',
                  'common:getPublicInfo',
                  'common:getNodes',
                  'common:getNodesLatestStatus',
                  'common:getNodeRecentStatus',
                  'common:getRecords',
                  'public:queryMetrics',
                  'public:getPingMetricStats',
                ]
                break
              case 'common:getPublicInfo':
                result = snapshot.public_info ?? localPublicSettings
                break
              case 'common:getNodes':
                result = snapshot.nodes ?? {}
                break
              case 'common:getNodesLatestStatus': {
                const rawStatuses = isRecord(snapshot.statuses) ? snapshot.statuses : {}
                const t = Date.now() / 1000
                const liveStatuses: Record<string, unknown> = {}
                let idx = 0
                for (const [uuid, value] of Object.entries(rawStatuses)) {
                  idx += 1
                  if (!isRecord(value) || value.online !== true) {
                    liveStatuses[uuid] = value
                    continue
                  }
                  // 仅在本地 dev 预览下对在线节点速率和 CPU 叠加轻微动态波动，便于直观验证前端错峰更新
                  const phase = idx * 1.73
                  const upWave = 1 + Math.sin(t * 0.42 + phase) * 0.24 + Math.cos(t * 0.91 + phase * 1.3) * 0.08
                  const downWave = 1 + Math.cos(t * 0.37 + phase * 0.8) * 0.22 + Math.sin(t * 0.83 + phase) * 0.09
                  const cpuWave = 1 + Math.sin(t * 0.29 + phase * 1.1) * 0.16
                  const baseUp = Number(value.net_out ?? 0)
                  const baseDown = Number(value.net_in ?? 0)
                  const baseCpu = Number(value.cpu ?? 0)
                  liveStatuses[uuid] = {
                    ...value,
                    time: new Date().toISOString(),
                    cpu: Number(Math.max(0, Math.min(100, baseCpu * cpuWave)).toFixed(1)),
                    net_out: Math.max(0, Math.round(baseUp * upWave)),
                    net_in: Math.max(0, Math.round(baseDown * downWave)),
                  }
                }
                result = liveStatuses
                break
              }
              case 'common:getNodeRecentStatus': {
                const params = isRecord(request.params) ? request.params : {}
                const uuid = typeof params.uuid === 'string' ? params.uuid : ''
                const status = isRecord(snapshot.statuses) && isRecord(snapshot.statuses[uuid]) ? snapshot.statuses[uuid] : null
                if (!status) {
                  result = { count: 0, records: [] }
                  break
                }
                const nowMs = Date.now()
                const records = Array.from({ length: 24 }, (_, idx) => {
                  const wave = Math.sin(idx * 0.45) * 0.12
                  return {
                    ...status,
                    client: uuid,
                    time: new Date(nowMs - (23 - idx) * 60_000).toISOString(),
                    cpu: Math.max(0, Math.min(100, Number(status.cpu ?? 0) * (1 + wave))),
                    net_in: Math.max(0, Math.round(Number(status.net_in ?? 0) * (1 + wave))),
                    net_out: Math.max(0, Math.round(Number(status.net_out ?? 0) * (1 - wave))),
                  }
                })
                result = { count: records.length, records }
                break
              }
              case 'common:getRecords':
                result = { records: [] }
                break
              case 'public:queryMetrics': {
                const params = isRecord(request.params) ? request.params : {}
                const uuid = typeof params.entity_id === 'string' ? params.entity_id : ''
                const metricKeys = Array.isArray(params.metric_keys) ? params.metric_keys.filter((k): k is string => typeof k === 'string') : []
                const hours = typeof params.hours === 'number' && params.hours > 0 ? params.hours : 1
                const status = isRecord(snapshot.statuses) && isRecord(snapshot.statuses[uuid]) ? snapshot.statuses[uuid] : null
                if (!status) {
                  result = { series: [] }
                  break
                }
                const nowMs = Date.now()
                const pointCount = 30
                const stepMs = (hours * 3600_000) / pointCount
                const pingMap = isRecord(status.ping) ? status.ping : {}

                if (metricKeys.includes('ping.latency_ms') || metricKeys.includes('ping.loss')) {
                  const series: Array<Record<string, unknown>> = []
                  for (const [taskId, pingRaw] of Object.entries(pingMap)) {
                    if (!isRecord(pingRaw))
                      continue
                    const avgLatency = Number(pingRaw.avg ?? pingRaw.latest ?? 50)
                    const lossPct = Number(pingRaw.loss ?? 0)
                    if (metricKeys.includes('ping.latency_ms')) {
                      series.push({
                        metric_key: 'ping.latency_ms',
                        tags: { task_id: taskId },
                        points: Array.from({ length: pointCount }, (_, idx) => ({
                          time: new Date(nowMs - (pointCount - 1 - idx) * stepMs).toISOString(),
                          value: Math.max(1, Math.round(avgLatency * (1 + Math.sin(idx * 0.6 + Number(taskId)) * 0.1))),
                        })),
                      })
                    }
                    if (metricKeys.includes('ping.loss')) {
                      series.push({
                        metric_key: 'ping.loss',
                        tags: { task_id: taskId },
                        points: Array.from({ length: pointCount }, (_, idx) => ({
                          time: new Date(nowMs - (pointCount - 1 - idx) * stepMs).toISOString(),
                          value: idx === 12 && lossPct > 0 ? 1 : 0,
                        })),
                      })
                    }
                  }
                  result = { series }
                  break
                }

                const loadFieldMap: Record<string, number> = {
                  'cpu.usage': Number(status.cpu ?? 0),
                  'gpu.usage': Number(status.gpu ?? 0),
                  'load.average': Number(status.load ?? 0),
                  'memory.used': Number(status.ram ?? 0),
                  'swap.used': Number(status.swap ?? 0),
                  'temperature': Number(status.temp ?? 0),
                  'disk.used': Number(status.disk ?? 0),
                  'net.in.rate': Number(status.net_in ?? 0),
                  'net.out.rate': Number(status.net_out ?? 0),
                  'net.total.up': Number(status.net_total_up ?? 0),
                  'net.total.down': Number(status.net_total_down ?? 0),
                  'process.count': Number(status.process ?? 0),
                  'connections.tcp': Number(status.connections ?? 0),
                  'connections.udp': Number(status.connections_udp ?? 0),
                }
                result = {
                  series: metricKeys
                    .filter(key => key in loadFieldMap)
                    .map(key => ({
                      metric_key: key,
                      points: Array.from({ length: pointCount }, (_, idx) => ({
                        time: new Date(nowMs - (pointCount - 1 - idx) * stepMs).toISOString(),
                        value: Math.max(0, (loadFieldMap[key] ?? 0) * (1 + Math.sin(idx * 0.4) * 0.08)),
                      })),
                    })),
                }
                break
              }
              case 'public:getPingMetricStats': {
                const params = isRecord(request.params) ? request.params : {}
                const uuid = typeof params.uuid === 'string' ? params.uuid : ''
                const status = isRecord(snapshot.statuses) && isRecord(snapshot.statuses[uuid]) ? snapshot.statuses[uuid] : null
                const pingMap = status && isRecord(status.ping) ? status.ping : {}
                result = {
                  stats: Object.entries(pingMap)
                    .filter(([, pingRaw]) => isRecord(pingRaw))
                    .map(([taskId, pingRaw]) => {
                      const p = pingRaw as Record<string, unknown>
                      const avg = Number(p.avg ?? 0)
                      const min = Number(p.min ?? avg)
                      const max = Number(p.max ?? avg)
                      return {
                        task_id: taskId,
                        name: typeof p.name === 'string' ? p.name : `Ping ${taskId}`,
                        type: 'icmp',
                        interval: 60,
                        loss: Number(p.loss ?? 0),
                        min,
                        max,
                        avg,
                        latest: Number(p.latest ?? avg),
                        total: 60,
                        p50: avg,
                        p99: max,
                        p99_p50_ratio: avg > 0 ? Number((max / avg).toFixed(2)) : 1,
                      }
                    }),
                }
                break
              }
              default:
                sendJson(res, {
                  jsonrpc: '2.0',
                  error: { code: -32601, message: 'Method not found in local snapshot' },
                  id,
                }, 404)
                return
            }

            sendJson(res, { jsonrpc: '2.0', result, id })
          }
          catch (error) {
            sendJson(res, {
              jsonrpc: '2.0',
              error: { code: -32600, message: error instanceof Error ? error.message : 'Invalid RPC request' },
              id: null,
            }, 400)
          }
          return
        }

        if (pathname === '/api/public' && req.method === 'GET') {
          sendJson(res, { status: 'success', message: '', data: localPublicSettings })
          return
        }

        if (pathname === '/api/me' && req.method === 'GET') {
          sendJson(res, { logged_in: false, username: 'Guest' })
          return
        }

        if (pathname === '/api/version' && req.method === 'GET') {
          sendJson(res, {
            status: 'success',
            message: '',
            data: snapshot.backend_version ?? { version: 'local-snapshot', hash: 'local-snapshot' },
          })
          return
        }

        next()
      })

      console.info(`[komari-local-snapshot-api] Serving ${Object.keys(snapshot.nodes ?? {}).length} preview nodes from ${snapshotPath ?? 'built-in demo'}`)
    },
  }
}

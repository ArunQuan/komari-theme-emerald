/**
 * 应用初始化模块
 * 负责应用启动时的初始化流程和 WebSocket 连接管理
 */

import type { Client, KomariRpc, NodeStatus } from '@/utils/rpc'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getSharedApi } from '@/utils/api'
import { translate } from '@/utils/i18n'
import { getSharedRpc, RpcError } from '@/utils/rpc'

/** 初始化配置 */
interface InitConfig {
  /** WebSocket 重连间隔（毫秒） */
  wsReconnectInterval?: number
  /** WebSocket 最大重连次数（失败后回落 POST） */
  wsMaxReconnectAttempts?: number
  /** 后端健康检查超时（毫秒） */
  healthCheckTimeout?: number
  /** POST 模式连续失败次数阈值 */
  postFailureThreshold?: number
}

const DEFAULT_CONFIG: Required<InitConfig> = {
  wsReconnectInterval: 3000,
  wsMaxReconnectAttempts: 5,
  healthCheckTimeout: 5000,
  postFailureThreshold: 3,
}

/** 节点基本信息（配置、价格、到期日等）变化很慢，低频刷新即可 */
const CLIENTS_REFRESH_INTERVAL_MS = 60_000
const THEME_SHORT = 'KomariEmeraldCompact'

/** 初始化状态管理 */
class InitManager {
  private config: Required<InitConfig>
  private rpc: KomariRpc
  private appStore: ReturnType<typeof useAppStore>
  private nodesStore: ReturnType<typeof useNodesStore>
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private staggerTimers: Array<ReturnType<typeof setTimeout>> = []
  private isPolling = false
  private isInitialized = false
  private lastClientsFetchedAt = 0
  private onVisibilityChange: (() => void) | null = null
  private useWebSocket: boolean | null = null // 根据主题配置决定
  constructor(config: InitConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config }
    this.rpc = getSharedRpc()
    this.appStore = useAppStore()
    this.nodesStore = useNodesStore()
  }

  /**
   * 获取轮询间隔（毫秒）
   * 从 publicSettings.theme_settings.dataUpdateInterval 读取，默认 3 秒
   */
  private getPollInterval(): number {
    const settings = this.appStore.publicSettings?.theme_settings
    const interval = settings?.dataUpdateInterval
    // 确保值在合理范围内（1-60秒）
    if (typeof interval === 'number' && interval >= 1 && interval <= 60) {
      return interval * 1000 // 转换为毫秒
    }
    return 3000 // 默认 3 秒
  }

  /**
   * 执行初始化流程
   */
  async init(): Promise<void> {
    if (this.isInitialized) {
      console.warn('[InitManager] Already initialized')
      return
    }

    try {
      // 并行执行健康检查、站点配置、登录态与节点首屏拉取，把 4 轮串行 RTT 压缩为 1 轮
      const [healthStatus, , , nodesResult] = await Promise.all([
        this.healthCheck(),
        this.fetchPublicSettings(),
        this.fetchUserInfo(),
        this.fetchNodesData().then(
          () => ({ ok: true as const }),
          error => ({ ok: false as const, error }),
        ),
      ])

      if (healthStatus === 'redirected')
        return
      if (!nodesResult.ok)
        throw nodesResult.error

      // 地址族标记不阻塞首页加载；管理员同步在后台完成。
      void this.syncPublicAddressFamilyFlags()

      // 5. 解除加载状态
      this.appStore.loading = false

      // 6. 建立 WebSocket 连接并开始轮询
      this.startWebSocketAndPolling()

      this.isInitialized = true
    }
    catch (error) {
      console.error('[InitManager] Initialization failed:', error)
      // 即使失败也解除加载状态，显示错误页面
      this.appStore.loading = false
      throw error
    }
  }

  /**
   * 健康检查 - 测试后端服务是否正常
   */
  private async healthCheck(): Promise<'ok' | 'redirected'> {
    try {
      const result = await this.rpc.ping()
      if (result !== 'pong') {
        throw new RpcError(-32000, 'Unexpected health check response')
      }
      return 'ok'
    }
    catch (error) {
      if (error instanceof RpcError && error.code === 401) {
        console.warn('[InitManager] Private site detected, redirecting to /admin')
        this.appStore.updateLoginState(false)
        this.appStore.loading = false
        location.href = '/admin'
        return 'redirected'
      }
      console.error('[InitManager] Health check failed:', error)
      this.appStore.connectionError = true
      throw new Error('Backend service unavailable')
    }
  }

  /**
   * 获取服务端公开属性
   */
  private async fetchPublicSettings(): Promise<void> {
    try {
      const api = getSharedApi()
      const publicSettings = await api.getPublicSettings()
      this.appStore.publicSettings = publicSettings
    }
    catch (error) {
      console.error('[InitManager] Failed to fetch public settings:', error)
      // 非关键错误，继续初始化
    }
  }

  /**
   * 获取用户信息
   */
  private async fetchUserInfo(): Promise<void> {
    try {
      const api = getSharedApi()
      const userInfo = await api.getMe()
      this.appStore.updateLoginState(userInfo.logged_in)
    }
    catch (error) {
      this.appStore.updateLoginState(false)
      console.error('[InitManager] Failed to fetch user info:', error)
      // 非关键错误，继续初始化
    }
  }

  /**
   * 管理员访问当前主题时，把公开节点的 IPv4/IPv6 有无状态写入主题公开配置。
   * 地址原文只在本次请求内存中读取，不保存、不返回给访客。
   */
  private async syncPublicAddressFamilyFlags(): Promise<void> {
    if (import.meta.env.DEV || !this.appStore.isLoggedIn)
      return

    const initialSettings = this.appStore.publicSettings
    if (!initialSettings || initialSettings.theme !== THEME_SHORT)
      return

    try {
      const api = getSharedApi()
      const clients = await api.getAdminClients()
      const flags: Record<string, { ipv4: boolean, ipv6: boolean }> = Object.create(null) as Record<string, { ipv4: boolean, ipv6: boolean }>

      for (const client of clients.filter(client => client.hidden !== true).sort((a, b) => a.uuid.localeCompare(b.uuid))) {
        if (!client.uuid)
          continue
        flags[client.uuid] = {
          ipv4: typeof client.ipv4 === 'string' && client.ipv4.trim().length > 0,
          ipv6: typeof client.ipv6 === 'string' && client.ipv6.trim().length > 0,
        }
      }

      const serialize = (value: Record<string, { ipv4: boolean, ipv6: boolean }>) => JSON.stringify(
        Object.fromEntries(Object.keys(value).sort().map(uuid => [uuid, {
          ipv4: value[uuid]?.ipv4 === true,
          ipv6: value[uuid]?.ipv6 === true,
        }])),
      )

      // 重新读取当前配置，避免用页面启动时的旧值覆盖管理员刚保存的其他主题设置。
      const currentSettings = await api.getPublicSettings()
      if (currentSettings.theme !== THEME_SHORT)
        return
      const serializedFlags = serialize(flags)
      if (currentSettings.theme_settings?.addressFamilyFlags === serializedFlags)
        return

      const nextThemeSettings = {
        ...(currentSettings.theme_settings ?? {}),
        addressFamilyFlags: serializedFlags,
      }
      await api.updateThemeSettings(THEME_SHORT, nextThemeSettings)
      this.appStore.publicSettings = {
        ...currentSettings,
        theme_settings: nextThemeSettings,
      }
    }
    catch (error) {
      console.warn('[InitManager] Could not refresh public address-family flags:', error)
    }
  }

  /**
   * 获取节点数据和最新状态
   */
  private async fetchNodesData(): Promise<void> {
    try {
      // 并行获取节点信息和最新状态
      const [clientsResult, statusesResult] = await Promise.all([
        this.rpc.getNodes() as Promise<Record<string, Client>>,
        this.rpc.getNodesLatestStatus() as Promise<Record<string, NodeStatus>>,
      ])

      // 初始化节点数据
      this.nodesStore.initNodes(clientsResult, statusesResult)
      this.lastClientsFetchedAt = Date.now()
    }
    catch (error) {
      console.error('[InitManager] Failed to fetch nodes data:', error)
      throw error
    }
  }

  /**
   * 启动 WebSocket 连接和轮询
   */
  private startWebSocketAndPolling(): void {
    // 根据主题配置决定初始连接模式
    const configuredMode = this.appStore.rpcTransportMode
    this.useWebSocket = configuredMode === 'websocket'

    if (this.useWebSocket) {
      // 尝试建立 WebSocket 连接
      this.connectWebSocket()
    }
    else {
      // HTTP 模式：直接设置 RPC 客户端为 HTTP 模式
      const client = this.rpc.getClient()
      client.setTransport(false)
      this.nodesStore.updateWsState('disconnected', this.config.wsMaxReconnectAttempts)
    }

    // 开始轮询（作为 WebSocket 的补充或备选方案）
    this.startPolling()
  }

  /**
   * 建立 WebSocket 连接
   */
  private async connectWebSocket(): Promise<void> {
    // 如果已回落到 POST 模式或配置为 HTTP 模式，不再尝试 WebSocket
    if (this.useWebSocket === false) {
      return
    }

    const client = this.rpc.getClient()

    // 切换到 WebSocket 模式
    client.setTransport(true)
    this.nodesStore.updateWsState('connecting', this.nodesStore.wsReconnectAttempts)

    try {
      // 使用 ping 验证连接，10 秒超时
      await client.ensureWebSocketConnectedWithPing(10000)
      this.nodesStore.updateWsState('connected', 0)

      // 连接成功，重置错误状态
      this.appStore.connectionError = false

      // 监听连接状态变化
      this.monitorWebSocketConnection()
    }
    catch (error) {
      console.error('[InitManager] WebSocket connection failed:', error)
      this.nodesStore.updateWsState('disconnected')
      this.scheduleReconnect()
    }
  }

  /**
   * 监控 WebSocket 连接状态
   */
  private monitorWebSocketConnection(): void {
    const client = this.rpc.getClient()
    const ws = client.getWebSocket()

    if (!ws) {
      return
    }

    ws.onclose = () => {
      // 如果当前是已连接状态且还在使用 WebSocket 模式，触发重连
      if (this.useWebSocket === true && this.nodesStore.wsConnectionState === 'connected') {
        this.nodesStore.updateWsState('disconnected')
        this.scheduleReconnect()
      }
    }

    ws.onerror = () => {
      console.error('[InitManager] WebSocket error')
    }
  }

  /**
   * 安排重连
   */
  private scheduleReconnect(): void {
    const attempts = this.nodesStore.wsReconnectAttempts

    // 达到最大重连次数，回落到 POST 模式
    if (attempts >= this.config.wsMaxReconnectAttempts) {
      console.error('[InitManager] Max reconnect attempts reached, falling back to POST mode')
      this.fallbackToPostMode()
      return
    }

    // 首次失败时显示提示
    if (attempts === 0) {
      window.$message?.error(translate(this.appStore.lang, 'conn.wsConnectFailed'))
    }

    this.nodesStore.updateWsState('reconnecting', attempts + 1)

    setTimeout(async () => {
      try {
        const client = this.rpc.getClient()
        client.close()
        await this.connectWebSocket()
      }
      catch (error) {
        console.error('[InitManager] Reconnect failed:', error)
        this.scheduleReconnect()
      }
    }, this.config.wsReconnectInterval)
  }

  /**
   * 回落到 POST 模式
   */
  private fallbackToPostMode(): void {
    this.useWebSocket = false
    this.nodesStore.updateWsState('disconnected', this.config.wsMaxReconnectAttempts)

    // 关闭 WebSocket 连接
    const client = this.rpc.getClient()
    client.setTransport(false)
    client.close()

    // 显示提示
    window.$message?.warning(translate(this.appStore.lang, 'conn.wsFallbackPost'))
  }

  /**
   * 开始轮询
   */
  private startPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
    }

    this.pollTimer = setInterval(() => {
      this.poll()
    }, this.getPollInterval())

    // 页面重新可见时立即补一次轮询（poll 在 document.hidden 时会跳过），并同步落地避免延迟感
    if (!this.onVisibilityChange) {
      this.onVisibilityChange = () => {
        if (!document.hidden)
          this.poll(true)
      }
      document.addEventListener('visibilitychange', this.onVisibilityChange)
    }
  }

  /**
   * 清理尚未执行的错峰更新定时器，防止旧快照覆盖新数据或造成泄漏
   */
  private clearStaggerTimers(): void {
    if (!this.staggerTimers.length)
      return
    for (const timer of this.staggerTimers)
      clearTimeout(timer)
    this.staggerTimers = []
  }

  /**
   * 前端错峰写入节点状态：
   * - 网络请求仍维持每轮仅 1 次，0 额外服务端负担；
   * - 节点上下线状态变动立即落地，不延迟告警与排序；
   * - 其余在线节点均匀打散至最多 6 个时间桶，在 0 ~ 1 秒内依次更新，
   *   既让各节点速率独立自然跳动，也摊平了单帧集中重绘开销。
   */
  private applyStatusesStaggered(statuses: Record<string, NodeStatus>, immediate: boolean): void {
    this.clearStaggerTimers()

    const entries = Object.entries(statuses)
    if (immediate || this.appStore.disablePageAnimation || entries.length <= 1) {
      this.nodesStore.updateNodeStatusBatch(entries)
      return
    }

    const immediateEntries: Array<[string, NodeStatus]> = []
    const staggeredEntries: Array<[string, NodeStatus]> = []
    const nodesByUuid = this.nodesStore.nodesByUuid

    for (const entry of entries) {
      const [uuid, status] = entry
      const current = nodesByUuid.get(uuid)
      if (!current || current.online !== status.online)
        immediateEntries.push(entry)
      else
        staggeredEntries.push(entry)
    }

    if (immediateEntries.length)
      this.nodesStore.updateNodeStatusBatch(immediateEntries)

    if (staggeredEntries.length <= 1) {
      if (staggeredEntries.length)
        this.nodesStore.updateNodeStatusBatch(staggeredEntries)
      return
    }

    // Fisher-Yates 轻量洗牌，避免每轮按固定顺序机械扫屏
    for (let i = staggeredEntries.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const tmp = staggeredEntries[i]!
      staggeredEntries[i] = staggeredEntries[j]!
      staggeredEntries[j] = tmp
    }

    const pollInterval = this.getPollInterval()
    const maxSpanMs = Math.min(1000, Math.floor(pollInterval * 0.65))
    const maxBuckets = pollInterval <= 1500 ? 4 : 6
    const bucketCount = Math.min(maxBuckets, staggeredEntries.length)

    if (bucketCount <= 1 || maxSpanMs < 150) {
      this.nodesStore.updateNodeStatusBatch(staggeredEntries)
      return
    }

    const buckets: Array<Array<[string, NodeStatus]>> = []
    for (let i = 0; i < bucketCount; i++)
      buckets.push([])
    staggeredEntries.forEach((entry, index) => {
      buckets[index % bucketCount]!.push(entry)
    })

    // 第 0 桶同步立即落地，其余桶按错峰时间依次写入
    if (buckets[0]?.length)
      this.nodesStore.updateNodeStatusBatch(buckets[0])

    const stepMs = maxSpanMs / (bucketCount - 1)
    for (let i = 1; i < bucketCount; i++) {
      const batch = buckets[i]
      if (!batch?.length)
        continue
      const jitter = (Math.random() - 0.5) * Math.min(120, stepMs * 0.35)
      const delayMs = Math.max(40, Math.min(maxSpanMs, Math.round(stepMs * i + jitter)))
      const timer = setTimeout(() => {
        const idx = this.staggerTimers.indexOf(timer)
        if (idx !== -1)
          this.staggerTimers.splice(idx, 1)
        if (!document.hidden && this.pollTimer)
          this.nodesStore.updateNodeStatusBatch(batch)
      }, delayMs)
      this.staggerTimers.push(timer)
    }
  }

  /**
   * 执行轮询任务
   */
  private async poll(immediate = false): Promise<void> {
    if (this.isPolling) {
      return
    }

    // 页面不可见时暂停轮询，回到前台由 visibilitychange 立即补一次
    if (document.hidden) {
      return
    }

    this.isPolling = true

    try {
      // 状态每轮都拉；节点基本信息变化很慢，按 CLIENTS_REFRESH_INTERVAL_MS 低频刷新
      const now = Date.now()
      const shouldRefreshClients = now - this.lastClientsFetchedAt >= CLIENTS_REFRESH_INTERVAL_MS

      const [, statusesResult, clientsResult] = await Promise.all([
        // 1. Ping 测试服务器状态
        this.rpc.ping(),
        // 2. 获取节点最新状态
        this.rpc.getNodesLatestStatus() as Promise<Record<string, NodeStatus>>,
        // 3. 低频获取节点信息
        shouldRefreshClients
          ? this.rpc.getNodes() as Promise<Record<string, Client>>
          : Promise.resolve(null),
      ])

      // 更新节点信息（就地合并，不会重建数组）
      if (clientsResult) {
        this.nodesStore.updateNodeClients(clientsResult)
        this.lastClientsFetchedAt = now
      }

      // 更新节点状态（常规轮询走前端错峰落地，切回前台时立即同步）
      this.applyStatusesStaggered(statusesResult, immediate)

      // 连接恢复正常，重置错误状态
      this.appStore.connectionError = false
    }
    catch (error) {
      if (error instanceof RpcError) {
        console.error('[InitManager] Poll RPC error:', error.message)
      }
      else {
        console.error('[InitManager] Poll error:', error)
      }

      // 一次失败就显示错误
      this.appStore.connectionError = true
    }
    finally {
      this.isPolling = false
    }
  }

  /**
   * 停止轮询
   */
  stopPolling(): void {
    this.clearStaggerTimers()
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.onVisibilityChange) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange)
      this.onVisibilityChange = null
    }
  }

  /**
   * 销毁管理器
   */
  destroy(): void {
    this.stopPolling()
    this.rpc.close()
    this.nodesStore.clearNodes()
    this.isInitialized = false
  }
}

// 单例实例
let initManager: InitManager | null = null

/**
 * 初始化应用
 */
export async function initApp(): Promise<void> {
  if (!initManager) {
    initManager = new InitManager()
  }

  await initManager.init()
}

/**
 * 销毁初始化管理器
 */
export function destroyInitManager(): void {
  if (initManager) {
    initManager.destroy()
    initManager = null
  }
}

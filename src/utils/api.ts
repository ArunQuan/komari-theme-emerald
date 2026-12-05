/**
 * Komari API 客户端 SDK（REST 接口）
 * @see https://www.komari.wiki/dev/api.html
 */

interface ApiResponse<T = unknown> {
  status: 'success' | 'error'
  message: string
  data: T
}

/** 用户信息 */
export interface MeInfo {
  'logged_in': boolean
  'username': string
  '2fa_enabled'?: boolean
  'sso_id'?: string
  'sso_type'?: string
  'uuid'?: string
}

/** 公开站点属性 */
export interface PublicSettings {
  allow_cors: boolean
  custom_body: string
  custom_head: string
  description: string
  disable_password_login: boolean
  oauth_enable: boolean
  oauth_provider: string | null
  ping_record_preserve_time: number
  private_site: boolean
  record_enabled: boolean
  record_preserve_time: number
  sitename: string
  theme: string
  theme_settings?: Record<string, unknown> | null
  /** 数据更新间隔（秒），主题配置项 */
  dataUpdateInterval?: number
}

/** 版本信息 */
export interface VersionInfo {
  hash: string
  version: string
}

/** 管理员节点信息中用于生成公开地址族标记的最小字段 */
export interface AdminClientInfo {
  uuid: string
  hidden: boolean
  ipv4?: string | null
  ipv6?: string | null
}

/** API 客户端配置 */
export interface ApiClientOptions {
  /** 基础路径，默认 '/api' */
  baseUrl?: string
  /** 超时时间（毫秒），默认 30000 */
  timeout?: number
}

/** API 错误 */
export class ApiError extends Error {
  status: string
  code?: number

  constructor(message: string, status: string = 'error', code?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** Komari API 客户端 */
export class KomariApi {
  private baseUrl: string
  private timeout: number

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl || import.meta.env.VITE_API_BASE || '/api'
    this.timeout = options.timeout || 30000
  }

  private async request<T>(
    path: string,
    options: { method?: 'GET' | 'POST', body?: unknown, raw?: boolean } = {},
  ): Promise<T> {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), this.timeout)

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers: options.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      })

      if (options.raw) {
        if (!response.ok)
          throw new ApiError(`HTTP error: ${response.status}`, 'error', response.status)
        return await response.json() as T
      }

      const result = await response.json() as ApiResponse<T> & { 'set-cookie'?: unknown }
      if (result['set-cookie'])
        return result as unknown as T
      if (result.status === 'error')
        throw new ApiError(result.message || 'Unknown error', 'error', response.status)
      return result.data
    }
    catch (error) {
      if (error instanceof ApiError)
        throw error
      throw new ApiError(`Network error: ${error instanceof Error ? error.message : String(error)}`, 'error')
    }
    finally {
      clearTimeout(timeoutId)
    }
  }

  /** 获取当前用户信息（直接返回 MeInfo，不包裹在 ApiResponse 中） */
  async getMe(): Promise<MeInfo> {
    return this.request<MeInfo>('/me', { raw: true })
  }

  /** 获取站点的公开设置属性 */
  async getPublicSettings(): Promise<PublicSettings> {
    return this.request<PublicSettings>('/public')
  }

  /** 获取服务端版本信息 */
  async getVersion(): Promise<VersionInfo> {
    return this.request<VersionInfo>('/version')
  }

  /** 获取管理员可见的完整节点信息（仅用于在内存中计算公开布尔标记） */
  async getAdminClients(): Promise<AdminClientInfo[]> {
    return this.request<AdminClientInfo[]>('/admin/client/list', { raw: true })
  }

  /** 保存当前主题的公开配置 */
  async updateThemeSettings(theme: string, settings: Record<string, unknown>): Promise<void> {
    await this.request<void>(`/admin/theme/settings?theme=${encodeURIComponent(theme)}`, {
      method: 'POST',
      body: settings,
    })
  }
}

let sharedApiInstance: KomariApi | null = null

export function getSharedApi(options?: ApiClientOptions): KomariApi {
  if (!sharedApiInstance)
    sharedApiInstance = new KomariApi(options)
  return sharedApiInstance
}

export default KomariApi

import type { Lang } from '@/stores/app'
import dayjs from 'dayjs'

/** 字节单位常量 */
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const
const LAST_BYTE_UNIT = BYTE_UNITS.at(-1)

/** 时间单位配置（秒为单位） */
const TIME_UNITS = [
  { value: 86400, zh: '天', en: 'd' },
  { value: 3600, zh: '小时', en: 'h' },
  { value: 60, zh: '分钟', en: 'm' },
  { value: 1, zh: '秒', en: 's' },
] as const

/** 运行时间格式化精度类型 */
export type UptimeFormat = 'day' | 'hour' | 'minute' | 'second'

/** 字节格式化精度配置 */
export interface ByteDecimalsConfig {
  /** B 精确位数，-1 为不显示此单位 */
  B?: number
  /** KB 精确位数，-1 为不显示此单位 */
  KB?: number
  /** MB 精确位数，-1 为不显示此单位 */
  MB?: number
  /** GB 精确位数，-1 为不显示此单位 */
  GB?: number
  /** TB 及以上精确位数，-1 为不显示此单位 */
  TB?: number
}

/** 默认字节精度配置 */
const DEFAULT_BYTE_DECIMALS: ByteDecimalsConfig = {
  B: 0,
  KB: 0,
  MB: 1,
  GB: 1,
  TB: 2,
}

/**
 * 格式化字节数为可读单位
 * @param bytes 字节数
 * @param decimals 小数位数
 * @returns 格式化后的字符串，如 "1.5 GB"
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0)
    return '0 B'

  const k = 1024
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return `${(bytes / k ** i).toFixed(decimals)} ${unit}`
}

/**
 * 格式化字节数为可读单位（支持自定义精度配置）
 * @param bytes 字节数
 * @param config 精度配置
 * @returns 格式化后的字符串，如 "1.5 GB"
 */
export function formatBytesWithConfig(bytes: number, config?: ByteDecimalsConfig): string {
  const mergedConfig = { ...DEFAULT_BYTE_DECIMALS, ...config }

  if (bytes === 0) {
    // 0 字节时，检查 B 是否被禁用
    if (mergedConfig.B === -1)
      return '0 KB'
    return '0 B'
  }

  const k = 1024
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  // 获取对应单位的精度配置
  const unitKey = BYTE_UNITS[i]
  // PB 及以上单位使用 TB 的精度配置
  const decimals = (unitKey === 'TB' || unitKey === 'PB') ? mergedConfig.TB : mergedConfig[unitKey as keyof ByteDecimalsConfig]

  // 如果当前单位被禁用，向上查找可用单位
  if (decimals === -1) {
    for (let j = i + 1; j < BYTE_UNITS.length; j++) {
      const nextUnitKey = BYTE_UNITS[j]
      const nextDecimals = (nextUnitKey === 'TB' || nextUnitKey === 'PB') ? mergedConfig.TB : mergedConfig[nextUnitKey as keyof ByteDecimalsConfig]
      if (nextDecimals !== -1) {
        const unit = BYTE_UNITS[j]
        return `${(bytes / k ** j).toFixed(nextDecimals)} ${unit}`
      }
    }
    // 所有单位都被禁用，使用默认行为
    const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
    return `${(bytes / k ** i).toFixed(1)} ${unit}`
  }

  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return `${(bytes / k ** i).toFixed(decimals)} ${unit}`
}

/**
 * 格式化字节数为分离的数值和单位（支持自定义精度配置）
 * @param bytes 字节数
 * @param config 精度配置
 * @returns 分离的数值和单位，如 { value: "1.5", unit: "GB" }
 */
export function formatBytesSplit(bytes: number, config?: ByteDecimalsConfig): { value: string, unit: string } {
  const mergedConfig = { ...DEFAULT_BYTE_DECIMALS, ...config }

  if (bytes === 0) {
    if (mergedConfig.B === -1)
      return { value: '0', unit: 'KB' }
    return { value: '0', unit: 'B' }
  }

  const k = 1024
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  const unitKey = BYTE_UNITS[i]
  const decimals = (unitKey === 'TB' || unitKey === 'PB') ? mergedConfig.TB : mergedConfig[unitKey as keyof ByteDecimalsConfig]

  if (decimals === -1) {
    for (let j = i + 1; j < BYTE_UNITS.length; j++) {
      const nextUnitKey = BYTE_UNITS[j]
      const nextDecimals = (nextUnitKey === 'TB' || nextUnitKey === 'PB') ? mergedConfig.TB : mergedConfig[nextUnitKey as keyof ByteDecimalsConfig]
      if (nextDecimals !== -1) {
        const unit = BYTE_UNITS[j]
        return { value: (bytes / k ** j).toFixed(nextDecimals), unit: `${unit}` }
      }
    }
    const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
    return { value: (bytes / k ** i).toFixed(1), unit: `${unit}` }
  }

  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return { value: (bytes / k ** i).toFixed(decimals), unit: `${unit}` }
}

/**
 * 格式化字节速率为分离的数值和单位（支持自定义精度配置）
 * @param bytes 字节速率
 * @param config 精度配置
 * @returns 分离的数值和单位，如 { value: "1.5", unit: "GB/s" }
 */
export function formatBytesPerSecondSplit(bytes: number, config?: ByteDecimalsConfig): { value: string, unit: string } {
  const result = formatBytesSplit(bytes, config)
  return { value: result.value, unit: `${result.unit}/s` }
}

/**
 * 格式化字节速率为可读单位
 * @param bytes 字节速率
 * @returns 格式化后的字符串，如 "1.5 GB/s"
 */
export function formatBytesPerSecond(bytes: number): string {
  return `${formatBytes(bytes)}/s`
}

/**
 * 格式化字节速率为可读单位（支持自定义精度配置）
 * @param bytes 字节速率
 * @param config 精度配置
 * @returns 格式化后的字符串，如 "1.5 GB/s"
 */
export function formatBytesPerSecondWithConfig(bytes: number, config?: ByteDecimalsConfig): string {
  return `${formatBytesWithConfig(bytes, config)}/s`
}

/**
 * 格式化运行时间
 * @param seconds 秒数
 * @param lang 语言
 * @returns 格式化后的字符串，如 "2 天 3 小时 15 分钟" 或 "2d 3h 15m"
 */
export function formatUptime(seconds: number, lang: Lang = 'zh-CN'): string {
  const isEn = lang === 'en-US'
  if (!seconds || seconds <= 0)
    return isEn ? '0s' : '0 秒'

  const parts: string[] = []
  let remaining = seconds

  for (const { value, zh, en } of TIME_UNITS) {
    const amount = Math.floor(remaining / value)
    if (amount > 0) {
      parts.push(isEn ? `${amount}${en}` : `${amount} ${zh}`)
      remaining %= value
    }
  }

  return parts.length > 0 ? parts.join(' ') : (isEn ? '0s' : '0 秒')
}

/**
 * 格式化运行时间（支持自定义精度）
 * @param seconds 秒数
 * @param format 精度格式：'day' | 'hour' | 'minute' | 'second'
 * @param lang 语言
 * @returns 格式化后的字符串
 */
export function formatUptimeWithFormat(seconds: number, format: UptimeFormat = 'day', lang: Lang = 'zh-CN'): string {
  const isEn = lang === 'en-US'
  if (!seconds || seconds <= 0)
    return isEn ? '0s' : '0 秒'

  // 根据格式确定最大单位索引（从天开始）
  const formatMaxUnitIndexMap: Record<UptimeFormat, number> = {
    day: 0, // 只到天
    hour: 1, // 到小时
    minute: 2, // 到分钟
    second: 3, // 到秒
  }

  const maxUnitIndex = formatMaxUnitIndexMap[format]
  const parts: string[] = []
  let remaining = seconds

  for (let i = 0; i < TIME_UNITS.length; i++) {
    const unit = TIME_UNITS[i]
    if (!unit)
      continue
    const { value, zh, en } = unit
    const amount = Math.floor(remaining / value)
    if (amount > 0) {
      parts.push(isEn ? `${amount}${en}` : `${amount} ${zh}`)
      remaining %= value
    }
    // 达到最大单位索引时停止
    if (i >= maxUnitIndex) {
      break
    }
  }

  // 如果没有任何单位有值，显示"不足 1 X" / "<1X"
  if (parts.length === 0) {
    const fallbackUnit = TIME_UNITS[maxUnitIndex]
    if (isEn)
      return `<1${fallbackUnit?.en ?? 's'}`
    return `不足 1 ${fallbackUnit?.zh ?? '秒'}`
  }

  return parts.join(' ')
}

/**
 * 计算占用百分比
 * @param used 已使用量
 * @param total 总量
 * @returns 百分比（0-100）
 */
export function calcPercentage(used: number, total: number): number {
  if (total === 0)
    return 0
  return (used / total) * 100
}

/** 状态阈值配置 */
const STATUS_THRESHOLDS = {
  success: 60,
  warning: 80,
} as const

/**
 * 根据占用百分比返回状态
 * @param percentage 百分比
 * @returns 状态类型
 */
export function getStatus(percentage: number): 'success' | 'warning' | 'error' {
  if (percentage < STATUS_THRESHOLDS.success)
    return 'success'
  if (percentage < STATUS_THRESHOLDS.warning)
    return 'warning'
  return 'error'
}

/**
 * 格式化时间戳为可读日期时间
 * @param timestamp 时间戳字符串或 Date 对象
 * @returns 格式化后的字符串，如 "2024-01-15 14:30:00"
 */
export function formatDateTime(timestamp: string | Date | undefined, format = 'YYYY-MM-DD HH:mm:ss'): string {
  if (!timestamp)
    return '-'

  const date = dayjs(timestamp)

  if (!date.isValid())
    return '-'

  return date.format(format)
}

/**
 * 格式化为相对时间，如 "3 小时前" 或 "3h ago"
 */
export function formatRelativeTime(timestamp: string | Date | undefined, lang: Lang = 'zh-CN'): string {
  if (!timestamp)
    return '-'

  const date = dayjs(timestamp)
  if (!date.isValid())
    return '-'

  const isEn = lang === 'en-US'
  const minutes = dayjs().diff(date, 'minute')
  if (minutes < 1)
    return isEn ? 'just now' : '刚刚'
  if (minutes < 60)
    return isEn ? `${minutes}m ago` : `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24)
    return isEn ? `${hours}h ago` : `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30)
    return isEn ? `${days}d ago` : `${days} 天前`
  const months = Math.floor(days / 30)
  if (months < 12)
    return isEn ? `${months}mo ago` : `${months} 个月前`
  const years = Math.floor(months / 12)
  return isEn ? `${years}y ago` : `${years} 年前`
}

/**
 * 纯整数快速解析 ISO-8601 UTC 时间戳（YYYY-MM-DDTHH:mm:ss(.sss)?Z）；
 * 非标准或带时区偏移的字符串自动回落原生 Date.parse。
 */
export function parseIsoTimeMs(raw: string | undefined): number {
  if (!raw)
    return Number.NaN
  const len = raw.length
  if (
    len >= 20
    && raw.charCodeAt(4) === 45
    && raw.charCodeAt(7) === 45
    && raw.charCodeAt(10) === 84
    && raw.charCodeAt(13) === 58
    && raw.charCodeAt(16) === 58
    && raw.charCodeAt(len - 1) === 90
  ) {
    const y = (raw.charCodeAt(0) - 48) * 1000
      + (raw.charCodeAt(1) - 48) * 100
      + (raw.charCodeAt(2) - 48) * 10
      + (raw.charCodeAt(3) - 48)
    const m = (raw.charCodeAt(5) - 48) * 10 + (raw.charCodeAt(6) - 48)
    const d = (raw.charCodeAt(8) - 48) * 10 + (raw.charCodeAt(9) - 48)
    const hh = (raw.charCodeAt(11) - 48) * 10 + (raw.charCodeAt(12) - 48)
    const mm = (raw.charCodeAt(14) - 48) * 10 + (raw.charCodeAt(15) - 48)
    const ss = (raw.charCodeAt(17) - 48) * 10 + (raw.charCodeAt(18) - 48)
    let ms = 0
    if (len > 20) {
      if (raw.charCodeAt(19) !== 46)
        return Date.parse(raw)
      const fracLen = len - 21
      if (fracLen < 1)
        return Date.parse(raw)
      const d1 = raw.charCodeAt(20) - 48
      const d2 = fracLen >= 2 ? raw.charCodeAt(21) - 48 : 0
      const d3 = fracLen >= 3 ? raw.charCodeAt(22) - 48 : 0
      if (d1 < 0 || d1 > 9 || d2 < 0 || d2 > 9 || d3 < 0 || d3 > 9)
        return Date.parse(raw)
      ms = d1 * 100 + d2 * 10 + d3
    }
    if (
      y >= 1970 && y <= 9999
      && m >= 1 && m <= 12
      && d >= 1 && d <= 31
      && hh >= 0 && hh <= 23
      && mm >= 0 && mm <= 59
      && ss >= 0 && ss <= 59
    ) {
      const adjY = m <= 2 ? y - 1 : y
      const era = Math.floor(adjY / 400)
      const yoe = adjY - era * 400
      const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
      const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
      const days = era * 146097 + doe - 719468
      return days * 86_400_000 + hh * 3_600_000 + mm * 60_000 + ss * 1000 + ms
    }
  }
  return Date.parse(raw)
}

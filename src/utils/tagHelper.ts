/** 过期状态类型 */
export type ExpireStatus = 'expired' | 'critical' | 'warning' | 'normal' | 'long_term'

/** Radix Themes 颜色到 HEX 的映射（基于 light 模式的 9 色阶） */
const TAG_COLOR_HEX_MAP = {
  ruby: '#E5484D',
  gray: '#8D8D8D',
  gold: '#E5C00D',
  bronze: '#C2853C',
  brown: '#AA6A38',
  yellow: '#F9D400',
  amber: '#F5B21A',
  orange: '#F97316',
  tomato: '#E54D2E',
  red: '#E5484D',
  crimson: '#E93D82',
  pink: '#E24D8C',
  plum: '#A855C2',
  purple: '#8E4EC6',
  violet: '#7C5DFA',
  iris: '#5B5BD6',
  indigo: '#6366F1',
  blue: '#0090FF',
  cyan: '#00A2C7',
  teal: '#12A594',
  jade: '#29A383',
  green: '#30A46C',
  grass: '#46A358',
  lime: '#84CC16',
  mint: '#4FD1C5',
  sky: '#00A6ED',
} as const

export type TagColor = keyof typeof TAG_COLOR_HEX_MAP

const TAG_COLORS = Object.keys(TAG_COLOR_HEX_MAP) as TagColor[]
const MS_PER_DAY = 86_400_000
const TAG_COLOR_SUFFIX_REGEX = /<(\w+)>$/

const BILLING_CYCLES: ReadonlyArray<readonly [min: number, max: number, zh: string, en: string]> = [
  [27, 32, '月', 'Month'],
  [87, 95, '季', 'Quarter'],
  [175, 185, '半年', 'Semi-Annual'],
  [360, 370, '年', 'Year'],
  [720, 750, '两年', 'Biennial'],
  [1080, 1150, '三年', 'Triennial'],
  [1800, 1850, '五年', 'Quinquennial'],
]

export function getBillingCycleText(billingCycle: number, lang: 'zh-CN' | 'en-US' = 'zh-CN'): string {
  if (billingCycle === -1)
    return lang === 'zh-CN' ? '一次性' : 'Once'
  for (const [min, max, zh, en] of BILLING_CYCLES) {
    if (billingCycle >= min && billingCycle <= max)
      return lang === 'zh-CN' ? zh : en
  }
  return lang === 'zh-CN' ? `${billingCycle} 天` : `${billingCycle} Days`
}

function getDaysUntilExpired(expiredAt: string | number | undefined): number {
  if (!expiredAt)
    return 0
  const ms = typeof expiredAt === 'number' ? expiredAt : Date.parse(expiredAt)
  if (!Number.isFinite(ms))
    return 0
  return Math.trunc((ms - Date.now()) / MS_PER_DAY)
}

function classifyExpireDays(days: number): ExpireStatus {
  if (days <= 0)
    return 'expired'
  if (days <= 7)
    return 'critical'
  if (days <= 15)
    return 'warning'
  if (days > 36500)
    return 'long_term'
  return 'normal'
}

export function getExpireStatus(expiredAt: string | number | undefined): ExpireStatus {
  return classifyExpireDays(getDaysUntilExpired(expiredAt))
}

export function getExpireText(expiredAt: string | number | undefined, lang: 'zh-CN' | 'en-US' = 'zh-CN'): string {
  const days = getDaysUntilExpired(expiredAt)
  const status = classifyExpireDays(days)
  if (status === 'expired')
    return lang === 'zh-CN' ? '已过期' : 'Expired'
  if (status === 'long_term')
    return lang === 'zh-CN' ? '长期' : 'Long-term'
  return lang === 'zh-CN' ? `${days} 天` : `${days} days`
}

export function parseTags(tags: string | undefined): Array<{ text: string, color: TagColor, hex: string }> {
  if (!tags || !tags.trim())
    return []

  return tags
    .split(';')
    .filter(tag => tag.trim() !== '')
    .map((tag, index) => {
      const match = tag.match(TAG_COLOR_SUFFIX_REGEX)
      const candidate = match?.[1]?.toLowerCase()
      const hasKnownColor = !!candidate && Object.hasOwn(TAG_COLOR_HEX_MAP, candidate)
      const text = hasKnownColor ? tag.slice(0, -match![0].length) : tag
      const color = (hasKnownColor ? candidate : TAG_COLORS[index % TAG_COLORS.length] ?? 'blue') as TagColor
      return { text, color, hex: TAG_COLOR_HEX_MAP[color] }
    })
}

export function hasIPv4(ipv4: string | undefined | null): boolean {
  return !!ipv4 && ipv4.trim() !== ''
}

export function hasIPv6(ipv6: string | undefined | null): boolean {
  return !!ipv6 && ipv6.trim() !== ''
}

export interface PriceTag {
  text: string
  /** danger：已过期/7 天内到期；warn：15 天内到期 */
  tone: 'danger' | 'warn' | 'normal'
}

/** 构造节点价格/到期标签（带临期色调），卡片与列表视图共用 */
export function buildPriceTags(
  node: { price: number, expired_at?: string | number, billing_cycle: number, currency: string },
  lang: 'zh-CN' | 'en-US' = 'zh-CN',
): PriceTag[] {
  if (node.price === 0)
    return []

  const days = getDaysUntilExpired(node.expired_at)
  const status = classifyExpireDays(days)
  const tone: PriceTag['tone'] = status === 'expired' || status === 'critical'
    ? 'danger'
    : status === 'warning' ? 'warn' : 'normal'

  const expireLabel = status === 'expired'
    ? (lang === 'zh-CN' ? '已过期' : 'Expired')
    : status === 'long_term'
      ? (lang === 'zh-CN' ? '长期' : 'Long-term')
      : (lang === 'zh-CN' ? `剩余 ${days} 天` : `${days} days left`)

  const priceText = node.price === -1
    ? (lang === 'zh-CN' ? '免费' : 'Free')
    : `${node.currency || '￥'}${node.price}`

  return [
    { text: expireLabel, tone },
    { text: `${priceText} / ${getBillingCycleText(node.billing_cycle, lang)}`, tone: 'normal' },
  ]
}

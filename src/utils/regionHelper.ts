interface RegionInfo {
  en: string
  zh: string
  code: string
  searchText: string
}

const REGIONAL_INDICATOR_START = 0x1F1E6
const REGIONAL_INDICATOR_END = 0x1F1FF

// 保持与原界面一致的精简中文简称（Intl.DisplayNames 对港澳会返回“中国香港特别行政区”等长称）
const ZH_DISPLAY_OVERRIDES: Record<string, string> = {
  HK: '香港',
  MO: '澳门',
  TW: '台湾',
  UN: '联合国',
  EU: '欧盟',
  XK: '科索沃',
}

const EN_DISPLAY_OVERRIDES: Record<string, string> = {
  HK: 'Hong Kong',
  MO: 'Macau',
  TW: 'Taiwan',
  UN: 'United Nations',
  EU: 'European Union',
  XK: 'Kosovo',
}

// 常用中英文俗称与缩写，用于搜索栏精准匹配
const EXTRA_ALIASES: Record<string, string> = {
  HK: 'hongkong 港',
  CN: 'zhongguo 中华人民共和国 prc 大陆',
  US: 'usa america 美利坚',
  TW: 'taiwan 台北',
  MO: 'macao 澳门',
  GB: 'uk britain england 大不列颠',
  JP: 'jpn 东京 大阪',
  KR: 'korea 南韩 首尔',
  SG: 'sgp 狮城',
  DE: 'ger 法兰克福',
  FR: 'fra 巴黎',
  NL: 'nld holland 阿姆斯特丹',
  RU: 'rus 莫斯科',
  CA: 'can 多伦多',
  AU: 'aus 悉尼',
  IN: 'ind 孟买',
  BR: 'bra 圣保罗',
  TR: 'tur 土耳其',
  VN: 'vnm 越南',
  TH: 'tha 泰国',
  MY: 'mys 马来',
  ID: 'idn 印尼',
  PH: 'phl 菲律宾',
  AE: 'uae 迪拜 阿联酋',
  CH: 'che 瑞士',
  SE: 'swe 瑞典',
  PL: 'pol 波兰',
  IT: 'ita 意大利',
  ES: 'esp 西班牙',
  UA: 'ukr 乌克兰',
}

const zhNames = typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['zh-CN'], { type: 'region' })
  : null
const enNames = typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null

const regionCache = new Map<string, RegionInfo | null>()

function flagEmojiToCode(input: string): string | null {
  const first = input.codePointAt(0)
  if (first === undefined || first < REGIONAL_INDICATOR_START || first > REGIONAL_INDICATOR_END)
    return null
  const firstLen = first > 0xFFFF ? 2 : 1
  const second = input.codePointAt(firstLen)
  if (second === undefined || second < REGIONAL_INDICATOR_START || second > REGIONAL_INDICATOR_END)
    return null
  const secondLen = second > 0xFFFF ? 2 : 1
  if (input.length !== firstLen + secondLen)
    return null
  return String.fromCharCode(65 + first - REGIONAL_INDICATOR_START, 65 + second - REGIONAL_INDICATOR_START)
}

function safeDisplayName(display: Intl.DisplayNames | null, code: string): string {
  if (!display)
    return code
  try {
    return display.of(code) || code
  }
  catch {
    return code
  }
}

function getRegionInfo(regionEmoji: string): RegionInfo | null {
  const cached = regionCache.get(regionEmoji)
  if (cached !== undefined)
    return cached

  const code = flagEmojiToCode(regionEmoji.trim())
  if (!code) {
    regionCache.set(regionEmoji, null)
    return null
  }

  const zh = ZH_DISPLAY_OVERRIDES[code] ?? safeDisplayName(zhNames, code)
  const en = EN_DISPLAY_OVERRIDES[code] ?? safeDisplayName(enNames, code)
  const extra = EXTRA_ALIASES[code] ?? ''
  const info: RegionInfo = {
    code,
    zh,
    en,
    searchText: `${code.toLowerCase()} ${en.toLowerCase()} ${zh.toLowerCase()} ${extra}`,
  }
  regionCache.set(regionEmoji, info)
  return info
}

/**
 * 检查地区 emoji 是否匹配搜索词
 */
export function isRegionMatch(regionEmoji: string, searchTerm: string): boolean {
  const lowerSearchTerm = searchTerm.toLowerCase().trim()
  if (regionEmoji === searchTerm)
    return true

  const info = getRegionInfo(regionEmoji)
  if (!info)
    return regionEmoji.toLowerCase().includes(lowerSearchTerm)

  return info.searchText.includes(lowerSearchTerm)
}

/**
 * 获取地区的显示名称
 */
export function getRegionDisplayName(regionEmoji: string, language: 'en' | 'zh' = 'zh'): string {
  const info = getRegionInfo(regionEmoji)
  if (!info)
    return regionEmoji
  return language === 'zh' ? info.zh : info.en
}

/**
 * 根据 ISO 两位地区代码获取显示名称（如：US -> 美国 / United States）
 */
export function getRegionDisplayNameByCode(code: string, language: 'en' | 'zh' = 'zh'): string {
  const normalized = code.trim().toUpperCase()
  if (!normalized)
    return ''
  if (language === 'zh')
    return ZH_DISPLAY_OVERRIDES[normalized] ?? safeDisplayName(zhNames, normalized)
  return EN_DISPLAY_OVERRIDES[normalized] ?? safeDisplayName(enNames, normalized)
}

/**
 * 获取地区代码（如：HK, CN, US）
 */
export function getRegionCode(regionEmoji: string): string {
  return getRegionInfo(regionEmoji)?.code ?? regionEmoji
}

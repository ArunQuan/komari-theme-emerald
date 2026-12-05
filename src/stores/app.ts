import type { PublicSettings } from '@/utils/api'
import type { ByteDecimalsConfig } from '@/utils/helper'
import { usePreferredDark, useStorageAsync } from '@vueuse/core'
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type PageWidthMode = 'wide' | 'standard' | 'full'
export type Lang = 'zh-CN' | 'en-US'
type NodeViewMode = 'card' | 'list'
type RpcTransportMode = 'websocket' | 'http'

interface AddressFamilyAvailability {
  ipv4: boolean
  ipv6: boolean
}

/** 固定的字节精度配置 */
const BYTE_DECIMALS: ByteDecimalsConfig = {
  B: 0,
  KB: 0,
  MB: 1,
  GB: 1,
  TB: 2,
}

function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'auto' || value === 'light' || value === 'dark'
}

function isValidLang(value: unknown): value is Lang {
  return value === 'zh-CN' || value === 'en-US'
}

function parseAddressFamilyFlags(value: unknown): Record<string, AddressFamilyAvailability> {
  let parsed = value
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown
    }
    catch {
      return {}
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return {}

  const flags: Record<string, AddressFamilyAvailability> = Object.create(null) as Record<string, AddressFamilyAvailability>
  for (const [uuid, availability] of Object.entries(parsed)) {
    if (!uuid || typeof availability !== 'object' || availability === null || Array.isArray(availability))
      continue

    const value = availability as Record<string, unknown>
    flags[uuid] = {
      ipv4: value.ipv4 === true,
      ipv6: value.ipv6 === true,
    }
  }

  return flags
}

const useAppStore = defineStore('app', () => {
  const loading = ref<boolean>(true)

  // 使用 VueUse 的 useStorageAsync 实现自动持久化（默认深色主题与简体中文）
  const themeMode = useStorageAsync<ThemeMode>('themeMode', 'dark', localStorage)
  const lang = useStorageAsync<Lang>('lang', 'zh-CN', localStorage)
  const publicSettings = ref<PublicSettings>()
  const addressFamilyFlags = computed(() => parseAddressFamilyFlags(publicSettings.value?.theme_settings?.addressFamilyFlags))
  const nodeSelectedGroup = useStorageAsync<string>('nodeSelectedGroup', 'all', localStorage)
  const isLoggedIn = ref<boolean>(false)
  const connectionError = ref<boolean>(false)

  // 收藏置顶的节点 uuid 列表
  const pinnedNodes = useStorageAsync<string[]>('pinnedNodes', [], localStorage)

  function togglePinnedNode(uuid: string) {
    const list = pinnedNodes.value
    const index = list.indexOf(uuid)
    if (index === -1)
      pinnedNodes.value = [...list, uuid]
    else
      pinnedNodes.value = list.filter(id => id !== uuid)
  }

  function isNodePinned(uuid: string): boolean {
    return pinnedNodes.value.includes(uuid)
  }

  // 首页节点搜索词（放 store 供标签点击筛选等跨组件写入）
  const nodeSearchText = ref('')

  // 卡片视图密度
  const cardDensity = useStorageAsync<'comfortable' | 'compact'>('cardDensity', 'comfortable', localStorage)

  function toggleCardDensity() {
    cardDensity.value = cardDensity.value === 'compact' ? 'comfortable' : 'compact'
  }

  // 节点掉线浏览器通知开关
  const offlineNotifyEnabled = useStorageAsync<boolean>('offlineNotifyEnabled', false, localStorage)

  // 首页滚动位置记忆
  const homeScrollPosition = ref<number>(0)

  // 使用 null 表示未设置，等待主题配置加载后决定
  const storedViewMode = useStorageAsync<NodeViewMode | null>('nodeViewMode', null, localStorage)

  // 计算属性：从主题配置获取默认视图模式
  const defaultViewMode = computed<NodeViewMode>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.defaultViewMode === 'string') {
      const mode = settings.defaultViewMode
      if (mode === 'card' || mode === 'list') {
        return mode
      }
    }
    return 'card'
  })

  // 校验视图模式是否为合法值
  function isValidViewMode(value: string | null): value is NodeViewMode {
    return value === 'card' || value === 'list'
  }

  // 页面宽度模式（默认 wide：自适应宽屏，上限 1920px）
  const storedPageWidthMode = useStorageAsync<PageWidthMode | null>('pageWidthMode', null, localStorage)

  function isValidPageWidthMode(value: unknown): value is PageWidthMode {
    return value === 'wide' || value === 'standard' || value === 'full'
  }

  const defaultPageWidthMode = computed<PageWidthMode>(() => {
    const mode = publicSettings.value?.theme_settings?.pageWidthMode
    return isValidPageWidthMode(mode) ? mode : 'wide'
  })

  const pageWidthMode = computed<PageWidthMode>({
    get: () => {
      if (isValidPageWidthMode(storedPageWidthMode.value)) {
        return storedPageWidthMode.value
      }
      return defaultPageWidthMode.value
    },
    set: (val) => {
      storedPageWidthMode.value = val
    },
  })

  function cyclePageWidthMode() {
    const nextMap: Record<PageWidthMode, PageWidthMode> = {
      wide: 'full',
      full: 'standard',
      standard: 'wide',
    }
    pageWidthMode.value = nextMap[pageWidthMode.value]
  }

  const containerWidthClass = computed<string>(() => {
    switch (pageWidthMode.value) {
      case 'standard':
        return 'w-full max-w-[1280px] mx-auto'
      case 'full':
        return 'w-full max-w-full lg:max-w-[96vw] mx-auto'
      case 'wide':
      default:
        return 'w-full max-w-full lg:max-w-[min(94vw,1920px)] mx-auto'
    }
  })

  // 当前实际使用的视图模式
  const nodeViewMode = computed<NodeViewMode>({
    get: () => {
      // 校验 storedViewMode 是否为合法值，非法值时使用默认值
      if (storedViewMode.value !== null && isValidViewMode(storedViewMode.value)) {
        return storedViewMode.value
      }
      return defaultViewMode.value
    },
    set: (val) => {
      storedViewMode.value = val
    },
  })

  // 计算属性：从主题配置获取 RPC 连接模式
  const rpcTransportMode = computed<RpcTransportMode>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.rpcTransportMode === 'string') {
      const mode = settings.rpcTransportMode
      if (mode === 'websocket' || mode === 'http') {
        return mode
      }
    }
    return 'websocket'
  })

  // 字节格式化精度（固定配置）
  const byteDecimals: ByteDecimalsConfig = { ...BYTE_DECIMALS }

  // 计算属性：公告配置
  const alertEnabled = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.alertEnabled === 'boolean') {
      return settings.alertEnabled
    }
    return false
  })

  const alertTitle = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.alertTitle === 'string') {
      return settings.alertTitle
    }
    return ''
  })

  const alertContent = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.alertContent === 'string') {
      return settings.alertContent
    }
    return ''
  })

  const stopEarth = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.stopEarth === 'boolean') {
      return settings.stopEarth
    }
    return false
  })

  const hideEarth = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.hideEarth === 'boolean') {
      return settings.hideEarth
    }
    return false
  })

  const hideGeneralCard = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.hideGeneralCard === 'boolean') {
      return settings.hideGeneralCard
    }
    return false
  })

  type SummaryCardType = 'nodes' | 'regions' | 'memory' | 'disk' | 'finance' | 'traffic' | 'speedUp' | 'speedDown' | 'connections'
  const VALID_SUMMARY_CARDS: SummaryCardType[] = ['nodes', 'regions', 'memory', 'disk', 'finance', 'traffic', 'speedUp', 'speedDown', 'connections']
  const FLEXIBLE_ROW3_CARDS: SummaryCardType[] = ['finance', 'traffic', 'connections']
  const DEFAULT_ROW3_CARDS: SummaryCardType[] = ['finance', 'traffic']

  const summaryCards = computed<SummaryCardType[]>(() => {
    const settings = publicSettings.value?.theme_settings
    const previewSelection = import.meta.env.DEV && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('previewSummaryCards')
      : null
    const configuredSelection = previewSelection || settings?.summaryCards

    const parsed: SummaryCardType[] = []
    if (typeof configuredSelection === 'string' && configuredSelection.trim()) {
      for (const raw of configuredSelection.split(',')) {
        const card = raw.trim() as SummaryCardType
        if (VALID_SUMMARY_CARDS.includes(card) && !parsed.includes(card)) {
          parsed.push(card)
        }
      }
    }

    // 第 1 行（节点状态 + 地区分布）、第 2 行（内存 + 硬盘）、第 4 行（实时上行 + 实时下行）固定；
    // 第 3 行左右两格从弹性候选池（剩余价值 / 累计流量 / 连接数）中选取 2 张：
    // - 若后台仅专门配置了第 3 行（<= 2 项），尊重其左右顺序；
    // - 若后台为旧版全量列表（如历史乱序 6~8 卡），按标准优先级自动归整（优先 剩余价值 | 累计流量）。
    const selectedFlexible = parsed.filter(card => FLEXIBLE_ROW3_CARDS.includes(card))
    const row3: SummaryCardType[] = parsed.length <= 2
      ? [...selectedFlexible.slice(0, 2)]
      : FLEXIBLE_ROW3_CARDS.filter(card => selectedFlexible.includes(card)).slice(0, 2)

    for (const fallback of [...DEFAULT_ROW3_CARDS, ...FLEXIBLE_ROW3_CARDS]) {
      if (row3.length >= 2)
        break
      if (!row3.includes(fallback))
        row3.push(fallback)
    }

    return [
      'nodes',
      'regions',
      'memory',
      'disk',
      row3[0]!,
      row3[1]!,
      'speedUp',
      'speedDown',
    ]
  })

  const nodeCardMinWidth = computed<number>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.nodeCardMinWidth === 'number' && settings.nodeCardMinWidth >= 200) {
      return settings.nodeCardMinWidth
    }
    return 300
  })

  const showNodeConnections = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.showNodeConnections === 'boolean') {
      return settings.showNodeConnections
    }
    return true
  })

  const showNodeUptime = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.showNodeUptime === 'boolean') {
      return settings.showNodeUptime
    }
    return true
  })

  const visitorInfoCardEnabled = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.visitorInfoCardEnabled === 'boolean') {
      return settings.visitorInfoCardEnabled
    }
    return true
  })

  const hideAdminEntryWhenLoggedOut = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.hideAdminEntryWhenLoggedOut === 'boolean') {
      return settings.hideAdminEntryWhenLoggedOut
    }
    return false
  })

  const disablePageAnimation = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.disablePageAnimation === 'boolean') {
      return settings.disablePageAnimation
    }
    return false
  })

  const enableGlassEffect = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (!settings || settings.enableGlassEffect === undefined || settings.enableGlassEffect === null) {
      return true
    }
    const val = settings.enableGlassEffect
    if (typeof val === 'boolean')
      return val
    if (val === 'true' || val === '1')
      return true
    if (val === 'false' || val === '0')
      return false
    return true
  })

  // 计算属性：ICP 备案配置
  const icpEnabled = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.icpEnabled === 'boolean') {
      return settings.icpEnabled
    }
    return false
  })

  const icpNumber = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.icpNumber === 'string') {
      return settings.icpNumber
    }
    return ''
  })

  const icpUrl = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.icpUrl === 'string' && settings.icpUrl.trim()) {
      return settings.icpUrl.trim()
    }
    return 'https://beian.miit.gov.cn/'
  })

  // 计算属性：公安备案配置
  const policeEnabled = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.policeEnabled === 'boolean') {
      return settings.policeEnabled
    }
    return false
  })

  const policeNumber = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.policeNumber === 'string') {
      return settings.policeNumber
    }
    return ''
  })

  const policeUrl = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.policeUrl === 'string' && settings.policeUrl.trim()) {
      return settings.policeUrl.trim()
    }
    return ''
  })

  // 计算属性：自定义背景配置
  const backgroundEnabled = computed<boolean>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.backgroundEnabled === 'boolean') {
      return settings.backgroundEnabled
    }
    return false
  })

  const backgroundType = computed<'image' | 'video'>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.backgroundType === 'string') {
      const type = settings.backgroundType
      if (type === 'image' || type === 'video') {
        return type
      }
    }
    return 'image'
  })

  const lightBackgroundUrl = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.lightBackgroundUrl === 'string') {
      return settings.lightBackgroundUrl.trim()
    }
    return ''
  })

  const darkBackgroundUrl = computed<string>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.darkBackgroundUrl === 'string') {
      return settings.darkBackgroundUrl.trim()
    }
    return ''
  })

  const backgroundBlur = computed<number>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.backgroundBlur === 'number' && settings.backgroundBlur >= 0) {
      return settings.backgroundBlur
    }
    return 0
  })

  const backgroundOverlay = computed<number>(() => {
    const settings = publicSettings.value?.theme_settings
    if (settings && typeof settings.backgroundOverlay === 'number' && settings.backgroundOverlay >= -100 && settings.backgroundOverlay <= 100) {
      return settings.backgroundOverlay
    }
    return 0
  })

  // 当 publicSettings 加载后，如果 localStorage 没有保存过视图模式或值为非法值，使用默认值
  watch(publicSettings, (settings) => {
    if (settings && !isValidViewMode(storedViewMode.value)) {
      // 触发 computed setter，会自动保存到 localStorage
      storedViewMode.value = defaultViewMode.value
    }
  }, { immediate: true })

  // 使用 VueUse 的 usePreferredDark 检测系统主题偏好
  const prefersDark = usePreferredDark()

  watch(themeMode, (mode) => {
    if (!isValidThemeMode(mode)) {
      themeMode.value = 'dark'
    }
  }, { immediate: true })

  watch(lang, (value) => {
    if (!isValidLang(value)) {
      lang.value = 'zh-CN'
    }
  }, { immediate: true })

  // 计算当前是否为暗色模式
  const isDark = computed(() => {
    if (themeMode.value === 'auto') {
      return prefersDark.value
    }
    return themeMode.value === 'dark'
  })

  const resolvedThemeMode = computed<'light' | 'dark'>(() => isDark.value ? 'dark' : 'light')

  // 计算属性：当前主题模式下的背景 URL
  const currentBackgroundUrl = computed<string>(() => {
    if (resolvedThemeMode.value === 'dark') {
      return darkBackgroundUrl.value
    }
    return lightBackgroundUrl.value
  })

  function updateThemeMode(mode?: ThemeMode) {
    if (mode) {
      themeMode.value = isValidThemeMode(mode) ? mode : 'dark'
      return
    }

    const nextMode: Record<ThemeMode, ThemeMode> = {
      dark: 'light',
      light: 'auto',
      auto: 'dark',
    }

    const currentMode = isValidThemeMode(themeMode.value) ? themeMode.value : 'dark'
    themeMode.value = nextMode[currentMode]
  }

  function updateLang(nextLang?: Lang) {
    if (nextLang) {
      lang.value = isValidLang(nextLang) ? nextLang : 'zh-CN'
      return
    }
    lang.value = lang.value === 'zh-CN' ? 'en-US' : 'zh-CN'
  }

  function toggleLang() {
    updateLang()
  }

  function updateLoginState(loggedIn: boolean) {
    isLoggedIn.value = loggedIn
  }

  return {
    loading,
    themeMode,
    isDark,
    resolvedThemeMode,
    lang,
    nodeSelectedGroup,
    nodeViewMode,
    pageWidthMode,
    defaultPageWidthMode,
    containerWidthClass,
    cyclePageWidthMode,
    pinnedNodes,
    togglePinnedNode,
    isNodePinned,
    nodeSearchText,
    cardDensity,
    toggleCardDensity,
    offlineNotifyEnabled,
    defaultViewMode,
    rpcTransportMode,
    byteDecimals,
    alertEnabled,
    alertTitle,
    alertContent,
    stopEarth,
    hideEarth,
    hideGeneralCard,
    summaryCards,
    nodeCardMinWidth,
    showNodeConnections,
    showNodeUptime,
    visitorInfoCardEnabled,
    hideAdminEntryWhenLoggedOut,
    disablePageAnimation,
    enableGlassEffect,
    icpEnabled,
    icpNumber,
    icpUrl,
    policeEnabled,
    policeNumber,
    policeUrl,
    backgroundEnabled,
    backgroundType,
    lightBackgroundUrl,
    darkBackgroundUrl,
    currentBackgroundUrl,
    backgroundBlur,
    backgroundOverlay,
    isLoggedIn,
    publicSettings,
    addressFamilyFlags,
    connectionError,
    homeScrollPosition,
    updateThemeMode,
    updateLang,
    toggleLang,
    updateLoginState,
  }
})

export { useAppStore }

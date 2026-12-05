<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, onMounted, ref } from 'vue'
import { useAppStore } from '@/stores/app'
import { useI18n } from '@/utils/i18n'
import { getRegionDisplayNameByCode } from '@/utils/regionHelper'

type DeviceKey = 'desktop' | 'android' | 'iphone' | 'ipad' | 'tablet'

interface VisitorGeoData {
  ip: string
  isp?: string
  countryCode: string
  countryName?: string
  cityOrRegion?: string
}

interface VisitorClientData {
  deviceKey: DeviceKey
  browser: string | null
}

interface VisitorInfoRow {
  value: string
  icon: string
  expandOnly?: boolean
}

const ANDROID_REGEX = /android/i
const IPHONE_OR_IPOD_REGEX = /iphone|ipod/i
const IPAD_REGEX = /ipad/i
const TABLET_REGEX = /tablet/i
const EDGE_VERSION_REGEX = /Edg\/(\d+)/i
const OPERA_VERSION_REGEX = /OPR\/(\d+)/i
const CHROME_VERSION_REGEX = /Chrome\/(\d+)/i
const EDGE_OR_OPERA_REGEX = /Edg|OPR/i
const FIREFOX_VERSION_REGEX = /Firefox\/(\d+)/i
const SAFARI_REGEX = /Safari/i
const CHROME_REGEX = /Chrome/i

const appStore = useAppStore()
const { t } = useI18n()

const loading = ref(true)
const clientDetected = ref(false)
const deviceKey = ref<DeviceKey>('desktop')
const browserRaw = ref<string | null>(null)
const geoData = ref<VisitorGeoData | null>(null)
const geoLoaded = ref(false)
const visitDate = ref(new Date())
const flagVisible = ref(true)
const expand = ref(false)

const countryCode = computed(() => (geoData.value?.countryCode || '').toUpperCase())
const flagSrc = computed(() => countryCode.value ? `/images/flags/${countryCode.value}.svg` : '')

const deviceText = computed(() => {
  if (!clientDetected.value)
    return t('visitor.detecting')
  switch (deviceKey.value) {
    case 'android':
      return t('visitor.androidPhone')
    case 'iphone':
      return 'iPhone'
    case 'ipad':
      return 'iPad'
    case 'tablet':
      return t('visitor.tablet')
    case 'desktop':
    default:
      return t('visitor.desktop')
  }
})

const browserText = computed(() => {
  if (!clientDetected.value)
    return t('visitor.detecting')
  return browserRaw.value ?? t('visitor.unknownBrowser')
})

const ipText = computed(() => {
  if (!geoLoaded.value)
    return t('visitor.fetching')
  return geoData.value?.ip || t('visitor.ipUnavailable')
})

const ispText = computed(() => {
  if (!geoLoaded.value)
    return t('visitor.fetching')
  if (!geoData.value)
    return t('visitor.networkUnavailable')
  return geoData.value.isp || t('visitor.unknownIsp')
})

const locationText = computed(() => {
  if (!geoLoaded.value)
    return t('visitor.locating')
  if (!geoData.value)
    return t('visitor.networkVisitor')
  const lang = appStore.lang === 'zh-CN' ? 'zh' : 'en'
  const country = countryCode.value
    ? getRegionDisplayNameByCode(countryCode.value, lang) || geoData.value.countryName || ''
    : geoData.value.countryName || ''
  return [country, geoData.value.cityOrRegion].filter(Boolean).join(' · ') || t('visitor.unknownLocation')
})

const subtitle = computed(() => loading.value ? t('visitor.detecting') : locationText.value || t('visitor.networkVisitor'))

const visitTime = computed(() => new Intl.DateTimeFormat(appStore.lang, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
}).format(visitDate.value))

const visitorRows = computed<VisitorInfoRow[]>(() => [
  {
    value: subtitle.value,
    icon: 'tabler:world-pin',
  },
  {
    value: ipText.value,
    icon: 'tabler:brand-socket-io',
  },
  {
    value: ispText.value,
    icon: 'tabler:building-skyscraper',
    expandOnly: true,
  },
  {
    value: deviceText.value,
    icon: 'tabler:device-desktop',
    expandOnly: true,
  },
  {
    value: browserText.value,
    icon: 'tabler:browser',
  },
  {
    value: visitTime.value,
    icon: 'tabler:clock-hour-4',
    expandOnly: true,
  },
])
const visibleRows = computed(() => visitorRows.value.filter(item => expand.value || !item.expandOnly))

function detectClient(): VisitorClientData {
  const ua = navigator.userAgent

  let detectedDevice: DeviceKey = 'desktop'
  if (ANDROID_REGEX.test(ua))
    detectedDevice = 'android'
  else if (IPHONE_OR_IPOD_REGEX.test(ua))
    detectedDevice = 'iphone'
  else if (IPAD_REGEX.test(ua))
    detectedDevice = 'ipad'
  else if (TABLET_REGEX.test(ua))
    detectedDevice = 'tablet'

  let detectedBrowser: string | null = null
  const edgeMatch = ua.match(EDGE_VERSION_REGEX)
  const operaMatch = ua.match(OPERA_VERSION_REGEX)
  const chromeMatch = ua.match(CHROME_VERSION_REGEX)
  const firefoxMatch = ua.match(FIREFOX_VERSION_REGEX)

  if (edgeMatch) {
    detectedBrowser = 'Edge'
  }
  else if (operaMatch) {
    detectedBrowser = 'Opera'
  }
  else if (chromeMatch && !EDGE_OR_OPERA_REGEX.test(ua)) {
    detectedBrowser = 'Chrome'
  }
  else if (firefoxMatch) {
    detectedBrowser = 'Firefox'
  }
  else if (SAFARI_REGEX.test(ua) && !CHROME_REGEX.test(ua)) {
    detectedBrowser = 'Safari'
  }

  return {
    deviceKey: detectedDevice,
    browser: detectedBrowser,
  }
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`)
    }
    return await response.text()
  }
  finally {
    window.clearTimeout(timeoutId)
  }
}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status}`)
    }
    return await response.json() as T
  }
  finally {
    window.clearTimeout(timeoutId)
  }
}

// 同一会话内地理信息不会变，缓存原始字段后支持中英即时切换且零外部请求
const GEO_CACHE_KEY = 'emerald-visitor-geo-v2'

function readGeoCache(): VisitorGeoData | null {
  try {
    const raw = sessionStorage.getItem(GEO_CACHE_KEY)
    if (!raw)
      return null
    const data = JSON.parse(raw) as VisitorGeoData
    return data.ip ? data : null
  }
  catch {
    return null
  }
}

function writeGeoCache(data: VisitorGeoData): void {
  try {
    sessionStorage.setItem(GEO_CACHE_KEY, JSON.stringify(data))
  }
  catch {
  }
}

function parseCfTrace(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=')
    if (idx > 0) {
      result[line.slice(0, idx)] = line.slice(idx + 1)
    }
  }
  return result
}

async function fetchVisitorGeo(): Promise<VisitorGeoData | null> {
  // Step 1: Get real outbound IP via services that require proxy in China
  let cfIp = ''
  let cfCountryCode = ''

  const ipSources = [
    async () => {
      // ipify - blocked in China, must go through proxy
      const text = await fetchText('https://api.ipify.org', 3000)
      return { ip: text.trim(), loc: '' }
    },
    async () => {
      // Cloudflare trace - returns ip + country code
      const traceText = await fetchText('https://1.1.1.1/cdn-cgi/trace', 3000)
      const trace = parseCfTrace(traceText)
      return { ip: trace.ip || '', loc: (trace.loc || '').toUpperCase() }
    },
    async () => {
      const traceText = await fetchText('https://www.cloudflare.com/cdn-cgi/trace', 3000)
      const trace = parseCfTrace(traceText)
      return { ip: trace.ip || '', loc: (trace.loc || '').toUpperCase() }
    },
  ]

  for (const source of ipSources) {
    try {
      const result = await source()
      if (result.ip) {
        cfIp = result.ip
        cfCountryCode = result.loc
        break
      }
    }
    catch {
    }
  }

  // Step 2: Get geo details for the IP
  const geoLoaders = [
    async (): Promise<VisitorGeoData> => {
      // ipwho.is：免费支持 HTTPS + CORS（ip-api.com 免费版走 HTTPS 会 403，不能用）
      const url = cfIp ? `https://ipwho.is/${cfIp}` : 'https://ipwho.is/'
      const data = await fetchJson<{
        success: boolean
        ip?: string
        country?: string
        country_code?: string
        region?: string
        city?: string
        connection?: { isp?: string, org?: string }
      }>(url, 4000)

      if (!data.success || !data.ip) {
        throw new Error('ipwho.is unavailable')
      }

      return {
        ip: cfIp || data.ip,
        isp: data.connection?.isp || data.connection?.org || '',
        countryCode: data.country_code || cfCountryCode || '',
        countryName: data.country || '',
        cityOrRegion: data.city || data.region || '',
      }
    },
    async (): Promise<VisitorGeoData> => {
      const url = cfIp
        ? `https://ipapi.co/${cfIp}/json/`
        : 'https://ipapi.co/json/'
      const data = await fetchJson<{
        error?: boolean
        reason?: string
        ip?: string
        org?: string
        country_name?: string
        country_code?: string
        region?: string
        city?: string
      }>(url, 4000)

      if (data.error || !data.ip) {
        throw new Error(data.reason || 'ipapi unavailable')
      }

      return {
        ip: cfIp || data.ip,
        isp: data.org || '',
        countryCode: data.country_code || cfCountryCode || '',
        countryName: data.country_name || '',
        cityOrRegion: data.city || data.region || '',
      }
    },
    async (): Promise<VisitorGeoData> => {
      // If we have CF IP but geo APIs all failed, return minimal info
      if (cfIp) {
        return {
          ip: cfIp,
          isp: '',
          countryCode: cfCountryCode,
          countryName: cfCountryCode,
          cityOrRegion: '',
        }
      }
      throw new Error('no IP available')
    },
  ]

  for (const load of geoLoaders) {
    try {
      return await load()
    }
    catch {
    }
  }

  return null
}

function handleFlagError(): void {
  flagVisible.value = false
}

onMounted(async () => {
  const client = detectClient()
  deviceKey.value = client.deviceKey
  browserRaw.value = client.browser
  clientDetected.value = true
  visitDate.value = new Date()

  const cached = readGeoCache()
  const geo = cached ?? await fetchVisitorGeo()
  if (!cached && geo)
    writeGeoCache(geo)
  geoData.value = geo
  geoLoaded.value = true
  loading.value = false
})
</script>

<template>
  <div class="fixed inset-x-0 bottom-2.5 z-30 flex justify-center pointer-events-none px-3">
    <div
      role="button"
      tabindex="0"
      :aria-expanded="expand"
      :title="t('visitor.toggleTitle')"
      class="pointer-events-auto cursor-pointer select-none bg-background/45 p-1.5 px-3 shadow-[-1px_-1px_0_background,0_0_16px_rgba(0,0,0,0.05)] backdrop-blur-xl backdrop-saturate-150 ring-1 ring-glass-border-strong hover:ring-glass-border-hover transition-[border-radius,transform,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
      :class="[expand ? 'rounded-lg -translate-y-1 bg-background/60 shadow-[-1px_-1px_0_background,0_10px_28px_rgba(0,0,0,0.1)]' : 'rounded-xl hover:bg-background/55']"
      @click="expand = !expand"
      @keydown.enter.prevent="expand = !expand"
      @keydown.space.prevent="expand = !expand"
    >
      <div class="flex items-end gap-2">
        <TransitionGroup
          tag="div"
          name="visitor-pill"
          class="transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          :class="[expand ? 'grid grid-cols-2 items-start justify-start gap-x-3 gap-y-2' : 'flex flex-nowrap items-center justify-center gap-x-3 gap-y-1']"
        >
          <div
            v-for="item in visibleRows" :key="item.icon"
            class="flex min-w-0 items-center gap-1 rounded-full"
          >
            <img
              v-if="item.icon === 'tabler:world-pin' && flagSrc && flagVisible" :src="flagSrc" :alt="countryCode"
              class="h-4 w-4 shrink-0 object-cover" @error="handleFlagError"
            >
            <div
              v-else
              class="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
            >
              <Icon :icon="item.icon" :width="14" :height="14" />
            </div>
            <div class="min-w-0">
              <div v-if="loading" class="h-2 w-24 animate-pulse rounded-full bg-muted/70" />
              <p v-else class="mt-0.5 max-w-36 truncate text-xs font-medium text-muted-foreground sm:max-w-52">
                {{ item.value }}
              </p>
            </div>
          </div>
        </TransitionGroup>
        <Icon
          icon="tabler:chevron-up"
          :width="14"
          :height="14"
          class="shrink-0 self-center text-muted-foreground/70 transition-transform duration-300"
          :class="expand ? 'rotate-180' : ''"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.visitor-pill-enter-active,
.visitor-pill-leave-active,
.visitor-pill-move {
  transition:
    opacity 220ms ease,
    transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.visitor-pill-enter-active {
  transition-delay: var(--visitor-pill-delay, 0ms);
}

.visitor-pill-enter-from,
.visitor-pill-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.96);
}

.visitor-pill-leave-active {
  position: absolute;
}

@media (prefers-reduced-motion: reduce) {
  .visitor-pill-enter-active,
  .visitor-pill-leave-active,
  .visitor-pill-move {
    transition: none;
  }

  .visitor-pill-enter-from,
  .visitor-pill-leave-to {
    opacity: 1;
    transform: none;
  }
}
</style>

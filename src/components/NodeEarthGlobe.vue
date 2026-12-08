<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import type { MapArcInput, MapLabelLayout, MapRegionNode, MapViewport, RegionHealth } from '@/utils/worldMapRenderer'
import { Icon } from '@iconify/vue'
import {
  useDocumentVisibility,
  useElementSize,
  useElementVisibility,
  useRafFn,
} from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getCoordByCode, getCountryCodeFromRegion } from '@/utils/geoHelper'
import { formatBytesPerSecondSplit } from '@/utils/helper'
import { useI18n } from '@/utils/i18n'
import { perfTier } from '@/utils/perfTier'
import { getRegionDisplayNameByCode } from '@/utils/regionHelper'
import {
  buildActiveCountriesSvgPath,
  buildRegionSvgPath,
  computeViewport,
  getWorldMapSvgData,
  resolveHighlightCountryIds,
  WorldMapCanvasEngine,
} from '@/utils/worldMapRenderer'

const props = defineProps<{
  nodes?: NodeData[]
}>()

const filterUid = Math.random().toString(36).slice(2, 8)
const glowOuterId = `world-map-led-outer-${filterUid}`
const glowInnerId = `world-map-led-inner-${filterUid}`
const focusGlowId = `world-map-focus-glow-${filterUid}`

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()

const displayNodes = computed(() => props.nodes ?? nodesStore.nodes)

const containerRef = ref<HTMLDivElement>()
const canvasRef = ref<HTMLCanvasElement>()
const { width: containerWidth, height: containerHeight } = useElementSize(containerRef)

const documentVisibility = useDocumentVisibility()
const elementVisible = useElementVisibility(containerRef)
const shouldRender = computed(() => documentVisibility.value === 'visible' && elementVisible.value)
const shouldAnimateArcs = computed(() => !appStore.disablePageAnimation && !appStore.stopEarth)
const shouldAnimateRadar = computed(() => !appStore.disablePageAnimation && !appStore.stopEarth && perfTier.value !== 'low')

const hoveredCode = ref<string | null>(null)
const showRegionPills = ref(true)
const labelLayouts = ref<MapLabelLayout[]>([])
const mapViewport = ref<MapViewport>(computeViewport(720, 310))
let mapEngine: WorldMapCanvasEngine | null = null

// 无损 Natural Earth 10m 中国标准视角（太平洋居中、中国在左、Miller 平直投影）SVG 矢量世界地图
const svgData = getWorldMapSvgData()

const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 768
const MAP_FPS_LIMIT = isSmallScreen ? 30 : undefined

function getCappedDpr(): number {
  if (typeof window === 'undefined')
    return 1
  const cap = perfTier.value === 'low' ? 1.25 : isSmallScreen ? 1.5 : 2
  return Math.min(window.devicePixelRatio || 1, cap)
}

interface RegionCluster {
  code: string
  coord: [number, number]
  servers: number
  onlineServers: number
  nodes: NodeData[]
}

function clusterKey(c: RegionCluster) {
  return `${c.code}:${c.servers}:${c.onlineServers}`
}

const regionClusters = computed<RegionCluster[]>(() => {
  const map = new Map<string, RegionCluster>()
  for (const node of displayNodes.value) {
    const code = getCountryCodeFromRegion(node.region)
    if (!code)
      continue
    const coord = getCoordByCode(code)
    if (!coord)
      continue

    let entry = map.get(code)
    if (!entry) {
      entry = { code, coord, servers: 0, onlineServers: 0, nodes: [] }
      map.set(code, entry)
    }
    entry.servers += 1
    if (node.online)
      entry.onlineServers += 1
    entry.nodes.push(node)
  }
  for (const entry of map.values()) {
    entry.nodes.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  }
  return Array.from(map.values()).sort((a, b) => b.servers - a.servers)
})

const clusterByCode = computed(() => {
  const map = new Map<string, RegionCluster>()
  for (const cluster of regionClusters.value)
    map.set(cluster.code, cluster)
  return map
})

const activeCountriesPath = computed(() => {
  return buildActiveCountriesSvgPath(regionClusters.value.map(c => c.code))
})

const selectedRegionCode = computed<string | null>(() => {
  const selected = appStore.nodeSelectedGroup
  return selected.startsWith('region:') ? selected.slice(7) : null
})

const focusedRegionCode = computed<string | null>(() => hoveredCode.value ?? selectedRegionCode.value)

const focusedCountryPath = computed(() => {
  return buildRegionSvgPath(focusedRegionCode.value)
})

const focusedRegionHealth = computed<RegionHealth>(() => {
  const code = focusedRegionCode.value
  if (!code)
    return 'online'
  const cluster = clusterByCode.value.get(code)
  return cluster ? getRegionHealth(cluster) : 'online'
})

const isChinaActive = computed(() => {
  const ids = resolveHighlightCountryIds(regionClusters.value.map(c => c.code))
  return ids.has('CN')
})

const svgBoxStyle = computed(() => {
  const vp = mapViewport.value
  return {
    left: `${vp.mapLeft.toFixed(2)}px`,
    top: `${vp.mapTop.toFixed(2)}px`,
    width: `${vp.mapWidth.toFixed(2)}px`,
    height: `${vp.mapHeight.toFixed(2)}px`,
  }
})

interface RegionRate {
  up: number
  down: number
}

const regionRates = computed<Map<string, RegionRate>>(() => {
  const map = new Map<string, RegionRate>()
  for (const node of displayNodes.value) {
    if (!node.online)
      continue
    const code = getCountryCodeFromRegion(node.region)
    if (!code)
      continue
    let entry = map.get(code)
    if (!entry) {
      entry = { up: 0, down: 0 }
      map.set(code, entry)
    }
    entry.up += node.net_out || 0
    entry.down += node.net_in || 0
  }
  return map
})

function getRegionHealth(cluster: RegionCluster): RegionHealth {
  if (cluster.onlineServers === 0)
    return 'offline'
  if (cluster.onlineServers < cluster.servers)
    return 'partial'
  return 'online'
}

const PREFERRED_HUB_PRIORITY = ['CN', 'HK', 'MO', 'TW', 'JP', 'KR', 'SG']

const hubCluster = computed<RegionCluster | null>(() => {
  const clusters = regionClusters.value
  if (clusters.length === 0)
    return null

  const onlineClusters = clusters.filter(c => c.onlineServers > 0)
  const pool = onlineClusters.length > 0 ? onlineClusters : clusters

  for (const code of PREFERRED_HUB_PRIORITY) {
    const match = pool.find(c => c.code === code)
    if (match)
      return match
  }

  return pool[0] ?? null
})

const mapRegions = computed<MapRegionNode[]>(() => {
  const hubCode = hubCluster.value?.code ?? null
  return regionClusters.value.map((cluster) => {
    const rate = regionRates.value.get(cluster.code)
    return {
      code: cluster.code,
      coord: cluster.coord,
      status: getRegionHealth(cluster),
      isHub: cluster.code === hubCode,
      servers: cluster.servers,
      trafficRate: rate ? rate.up + rate.down : 0,
    }
  })
})

const mapArcs = computed<MapArcInput[]>(() => {
  const clusters = regionClusters.value
  const hub = hubCluster.value
  if (clusters.length < 2 || !hub)
    return []
  const hubOffline = hub.onlineServers === 0
  return clusters
    .filter(cluster => cluster.code !== hub.code)
    .map((cluster, index) => {
      const targetHealth = getRegionHealth(cluster)
      const status: RegionHealth = hubOffline || targetHealth === 'offline'
        ? 'offline'
        : targetHealth === 'partial'
          ? 'partial'
          : 'online'
      const rate = regionRates.value.get(cluster.code) ?? { up: 0, down: 0 }
      return {
        code: cluster.code,
        from: hub.coord,
        to: cluster.coord,
        status,
        up: status !== 'offline' ? rate.up : 0,
        down: status !== 'offline' ? rate.down : 0,
        phaseOffset: index * 0.27,
      }
    })
})

function getRenderSize() {
  const width = containerWidth.value || canvasRef.value?.clientWidth || 720
  const height = containerHeight.value || canvasRef.value?.clientHeight || 310
  return { width, height }
}

function syncEngineGeometry() {
  if (!mapEngine)
    return
  mapViewport.value = { ...mapEngine.getViewport() }
  labelLayouts.value = [...mapEngine.getLabelLayouts()]
}

function renderNow(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
  if (!mapEngine)
    return
  mapEngine.renderFrame(nowMs, {
    animateArcs: shouldAnimateArcs.value,
    animateRadar: shouldAnimateRadar.value,
    hoveredCode: hoveredCode.value,
    selectedCode: selectedRegionCode.value,
    showLabels: showRegionPills.value,
  })
}

const { pause: pauseRaf, resume: resumeRaf } = useRafFn(
  () => {
    if (!mapEngine)
      return
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    renderNow(nowMs)
  },
  { immediate: false, fpsLimit: MAP_FPS_LIMIT },
)

function startMap() {
  if (!canvasRef.value)
    return
  const { width, height } = getRenderSize()
  mapEngine = new WorldMapCanvasEngine(canvasRef.value, {
    width,
    height,
    dpr: getCappedDpr(),
    isDark: appStore.isDark,
  })
  mapEngine.setTopology(mapRegions.value, mapArcs.value)
  syncEngineGeometry()
  renderNow()

  if (documentVisibility.value === 'visible')
    resumeRaf()
}

onMounted(() => {
  startMap()
})

onBeforeUnmount(() => {
  pauseRaf()
  mapEngine?.dispose()
  mapEngine = null
})

watch(() => appStore.isDark, (isDark) => {
  if (!mapEngine)
    return
  mapEngine.setTheme(isDark)
  renderNow()
})

watch([containerWidth, containerHeight], ([width, height]) => {
  if (!mapEngine || width <= 0 || height <= 0)
    return
  mapEngine.resize(width, height, getCappedDpr())
  syncEngineGeometry()
  renderNow()
})

watch(
  () => regionClusters.value.map(clusterKey).join(','),
  () => {
    if (!mapEngine)
      return
    mapEngine.setTopology(mapRegions.value, mapArcs.value)
    syncEngineGeometry()
    renderNow()
  },
)

watch(regionRates, (rates) => {
  mapEngine?.updateRates(rates)
})

watch([shouldAnimateArcs, shouldAnimateRadar, hoveredCode, selectedRegionCode, showRegionPills], () => {
  renderNow()
})

watch(shouldRender, (visible) => {
  if (!mapEngine)
    return
  if (visible) {
    mapEngine.resetClock()
    resumeRaf()
  }
  else {
    pauseRaf()
    mapEngine.resetClock()
  }
})

function onCanvasPointerMove(event: PointerEvent) {
  if (!mapEngine || !canvasRef.value)
    return
  const rect = canvasRef.value.getBoundingClientRect()
  const localX = event.clientX - rect.left
  const localY = event.clientY - rect.top
  hoveredCode.value = mapEngine.hitTestRegion(localX, localY, 18)
}

function onCanvasPointerLeave() {
  hoveredCode.value = null
}

function onCanvasClick() {
  if (hoveredCode.value)
    toggleRegionFilter(hoveredCode.value)
}

function isRegionSelected(code: string): boolean {
  return appStore.nodeSelectedGroup === `region:${code}`
}

function toggleRegionFilter(code: string) {
  const target = `region:${code}`
  appStore.nodeSelectedGroup = appStore.nodeSelectedGroup === target ? 'all' : target
}

function rateFor(code: string): RegionRate {
  return regionRates.value.get(code) ?? { up: 0, down: 0 }
}

function healthFor(code: string): RegionHealth {
  const cluster = clusterByCode.value.get(code)
  return cluster ? getRegionHealth(cluster) : 'online'
}

function getRegionShortLabel(code: string): string {
  if (appStore.lang === 'zh-CN') {
    const zhName = getRegionDisplayNameByCode(code, 'zh')
    if (zhName && zhName.length <= 4)
      return zhName
  }
  return code
}

function getRegionFullName(code: string): string {
  return getRegionDisplayNameByCode(code, appStore.lang === 'zh-CN' ? 'zh' : 'en') || code
}

function getRegionCountLabel(code: string): string {
  const cluster = clusterByCode.value.get(code)
  if (!cluster)
    return '0'
  return cluster.onlineServers < cluster.servers
    ? `${cluster.onlineServers}/${cluster.servers}`
    : String(cluster.servers)
}

function formatCompactRate(bytesPerSec: number): string {
  const { value, unit } = formatBytesPerSecondSplit(bytesPerSec, appStore.byteDecimals)
  const shortUnit = unit.replace('/s', '').replace('B', '') || 'B'
  return `${value}${shortUnit}`
}

function formatRate(bytesPerSec: number): string {
  const { value, unit } = formatBytesPerSecondSplit(bytesPerSec, appStore.byteDecimals)
  return `${value} ${unit}`
}

function getRegionPillTitle(code: string): string {
  const region = getRegionFullName(code)
  return isRegionSelected(code)
    ? t('map.clearRegionFilter', { region })
    : t('map.filterRegion', { region })
}

const MAX_POPOVER_NODES = 6

const hoveredDetail = computed(() => {
  const code = hoveredCode.value
  if (!code || containerWidth.value < 520)
    return null
  const cluster = clusterByCode.value.get(code)
  if (!cluster)
    return null

  const layout = showRegionPills.value
    ? labelLayouts.value.find(item => item.code === code)
    : undefined
  const nodePos = mapEngine?.getNodePosition(code)
  const anchorX = layout?.labelX ?? nodePos?.x
  const anchorY = layout?.labelY ?? nodePos?.y
  if (anchorX === undefined || anchorY === undefined)
    return null

  const visibleNodes = cluster.nodes.slice(0, MAX_POPOVER_NODES)
  const extraCount = Math.max(0, cluster.nodes.length - visibleNodes.length)
  const popoverW = 246
  const estimatedH = 68 + visibleNodes.length * 22 + (extraCount > 0 ? 18 : 0)
  const pad = 12
  const anchorOffset = layout ? 26 : 16
  const left = Math.min(Math.max(anchorX - popoverW / 2, pad), Math.max(pad, containerWidth.value - popoverW - pad))
  const preferTop = anchorY - anchorOffset - estimatedH
  const top = preferTop >= pad
    ? preferTop
    : Math.min(anchorY + anchorOffset, Math.max(pad, containerHeight.value - estimatedH - pad))

  return {
    code,
    name: getRegionFullName(code),
    health: getRegionHealth(cluster),
    servers: cluster.servers,
    onlineServers: cluster.onlineServers,
    visibleNodes,
    extraCount,
    selected: isRegionSelected(code),
    style: {
      left: `${left.toFixed(1)}px`,
      top: `${top.toFixed(1)}px`,
      width: `${popoverW}px`,
    },
  }
})
</script>

<template>
  <div
    ref="containerRef"
    class="world-map-card apple-surface relative w-full h-full overflow-hidden rounded-2xl select-none"
    :class="appStore.isDark ? 'map-theme-dark' : 'map-theme-light'"
  >
    <!-- 无损中国标准视角 SVG 矢量底图（中国在左，浅色纯白 LED 背光 / 深色无白边暗夜沉影 + 零网格纯净琉璃点亮） -->
    <svg
      class="world-map-svg absolute pointer-events-none overflow-visible"
      :viewBox="svgData.viewBox"
      :style="svgBoxStyle"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <filter :id="glowOuterId" x="-10%" y="-14%" width="120%" height="128%" color-interpolation-filters="sRGB">
          <feGaussianBlur stdDeviation="20" />
        </filter>
        <filter :id="glowInnerId" x="-6%" y="-8%" width="112%" height="116%" color-interpolation-filters="sRGB">
          <feGaussianBlur stdDeviation="6.5" />
        </filter>
        <filter :id="focusGlowId" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
          <feGaussianBlur stdDeviation="3.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <!-- 双层展厅 LED 背光扩散光晕 -->
      <path
        class="world-map-glow-outer"
        :d="svgData.landPath"
        :filter="`url(#${glowOuterId})`"
      />
      <path
        class="world-map-glow-inner"
        :d="svgData.landPath"
        :filter="`url(#${glowInnerId})`"
      />

      <!-- 丝滑纯平面大陆剪影 -->
      <path
        class="world-map-land"
        :d="svgData.landPath"
        vector-effect="non-scaling-stroke"
      />

      <!-- 极淡清爽的国家分界细线（浅色细白、深色细冷灰） -->
      <path
        v-if="svgData.bordersPath"
        class="world-map-borders"
        :d="svgData.bordersPath"
        vector-effect="non-scaling-stroke"
      />

      <!-- 点亮国家：纯粹通透的琉璃冰青高亮与锐利发光国界（零网格） -->
      <path
        v-if="activeCountriesPath"
        class="world-map-active"
        :class="{
          'is-dimmed': Boolean(focusedCountryPath),
          'is-breathing': shouldAnimateArcs && !focusedCountryPath,
        }"
        :d="activeCountriesPath"
        vector-effect="non-scaling-stroke"
      />

      <!-- 悬停/选中地区：真实国家疆域高能联动暴亮 -->
      <path
        v-if="focusedCountryPath"
        class="world-map-focused"
        :class="`is-${focusedRegionHealth}`"
        :d="focusedCountryPath"
        :filter="`url(#${focusGlowId})`"
        vector-effect="non-scaling-stroke"
      />

      <!-- 官方测绘级南海九段线 -->
      <path
        v-if="svgData.maritimePath"
        class="world-map-maritime"
        :class="{ 'is-active': isChinaActive }"
        :d="svgData.maritimePath"
        vector-effect="non-scaling-stroke"
      />
    </svg>

    <!-- 独立动态态势层：枢纽双环、节点光点、弧形流光飞线、落地水波与引导细线 -->
    <canvas
      ref="canvasRef"
      class="world-map-canvas absolute inset-0 w-full h-full block z-10"
      :class="hoveredCode ? 'cursor-pointer' : ''"
      @pointermove="onCanvasPointerMove"
      @pointerleave="onCanvasPointerLeave"
      @click="onCanvasClick"
    />

    <!-- 地区透明液态玻璃全息 HUD 悬浮胶囊 -->
    <div v-if="showRegionPills" class="absolute inset-0 pointer-events-none z-20 overflow-hidden">
      <button
        v-for="layout in labelLayouts"
        :key="layout.code"
        type="button"
        class="map-region-pill pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-stretch gap-1.5 rounded-xl pl-1.5 pr-2 py-1 backdrop-blur-md backdrop-saturate-150 bg-white/36 dark:bg-zinc-950/38 ring-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_4px_14px_rgba(0,0,0,0.12)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_6px_18px_rgba(0,0,0,0.34)] transition-all duration-150 cursor-pointer tabular-nums"
        :class="[
          isRegionSelected(layout.code)
            ? 'ring-cyan-500/90 dark:ring-cyan-300/90 bg-white/76 dark:bg-zinc-950/72 scale-105 shadow-[0_0_20px_rgba(34,211,238,0.28)]'
            : hoveredCode === layout.code
              ? 'ring-cyan-500/75 dark:ring-cyan-300/80 scale-105 bg-white/74 dark:bg-zinc-950/70 z-30 shadow-[0_0_18px_rgba(34,211,238,0.24)]'
              : healthFor(layout.code) === 'offline'
                ? 'ring-rose-500/55 dark:ring-rose-400/60'
                : healthFor(layout.code) === 'partial'
                  ? 'ring-amber-500/55 dark:ring-amber-400/60'
                  : 'ring-black/12 dark:ring-white/18 hover:ring-black/25 dark:hover:ring-white/35',
          hoveredCode && hoveredCode !== layout.code ? 'opacity-35' : 'opacity-100',
        ]"
        :style="{
          left: `${layout.labelX.toFixed(1)}px`,
          top: `${layout.labelY.toFixed(1)}px`,
        }"
        :title="getRegionPillTitle(layout.code)"
        @mouseenter="hoveredCode = layout.code"
        @mouseleave="hoveredCode = null"
        @click="toggleRegionFilter(layout.code)"
      >
        <!-- 左侧 2.5px 竖向全息状态能量条 -->
        <span
          class="w-[2.5px] shrink-0 rounded-full my-[1px]"
          :class="[
            healthFor(layout.code) === 'offline'
              ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]'
              : healthFor(layout.code) === 'partial'
                ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                : 'bg-cyan-400 dark:bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.8)]',
          ]"
        />
        <div class="flex flex-col gap-0.5 min-w-0">
          <div class="flex items-center justify-between gap-1.5 leading-none whitespace-nowrap">
            <div class="flex items-center gap-1 min-w-0">
              <img
                :src="`/images/flags/${layout.code}.svg`"
                :alt="layout.code"
                class="size-3 sm:size-3.5 shrink-0 rounded-[2.5px] ring-1 ring-black/10 dark:ring-white/15"
              >
              <span class="text-[10px] sm:text-[10.5px] font-semibold text-foreground/95 tracking-[-0.01em]">
                {{ getRegionShortLabel(layout.code) }}
              </span>
            </div>
            <span
              class="rounded-full px-1.5 py-[1px] text-[9px] sm:text-[9.5px] font-semibold leading-tight"
              :class="[
                healthFor(layout.code) === 'offline'
                  ? 'bg-rose-500/18 text-rose-600 dark:text-rose-400'
                  : healthFor(layout.code) === 'partial'
                    ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                    : 'bg-emerald-500/16 text-emerald-600 dark:text-emerald-400',
              ]"
            >
              {{ getRegionCountLabel(layout.code) }}
            </span>
          </div>
          <div class="flex items-center gap-1.5 text-[9px] sm:text-[9.5px] leading-none whitespace-nowrap">
            <span class="text-emerald-600 dark:text-emerald-400 inline-flex items-center font-medium">
              <Icon icon="tabler:chevron-up" width="9" height="9" class="shrink-0 -mr-0.5" />
              {{ formatCompactRate(rateFor(layout.code).up) }}
            </span>
            <span class="text-sky-600 dark:text-sky-400 inline-flex items-center font-medium">
              <Icon icon="tabler:chevron-down" width="9" height="9" class="shrink-0 -mr-0.5" />
              {{ formatCompactRate(rateFor(layout.code).down) }}
            </span>
          </div>
        </div>
      </button>
    </div>

    <!-- 悬停地区浮出苹果毛玻璃小鸡明细卡（桌面/宽屏） -->
    <Transition
      enter-active-class="transition-all duration-150 ease-out"
      enter-from-class="opacity-0 scale-95 translate-y-1"
      enter-to-class="opacity-100 scale-100 translate-y-0"
      leave-active-class="transition-all duration-100 ease-in"
      leave-from-class="opacity-100 scale-100 translate-y-0"
      leave-to-class="opacity-0 scale-95 translate-y-1"
    >
      <div
        v-if="hoveredDetail"
        class="apple-popover pointer-events-none absolute z-40 rounded-xl p-2.5 text-xs tabular-nums"
        :style="hoveredDetail.style"
      >
        <div class="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-border/60">
          <div class="flex items-center gap-1.5 min-w-0">
            <img
              :src="`/images/flags/${hoveredDetail.code}.svg`"
              :alt="hoveredDetail.code"
              class="size-4 shrink-0 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15"
            >
            <span class="font-semibold text-foreground truncate">{{ hoveredDetail.name }}</span>
          </div>
          <span
            class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
            :class="[
              hoveredDetail.health === 'offline'
                ? 'bg-rose-500/18 text-rose-600 dark:text-rose-400'
                : hoveredDetail.health === 'partial'
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                  : 'bg-emerald-500/16 text-emerald-600 dark:text-emerald-400',
            ]"
          >
            {{ t('map.regionOnlineCount', { online: hoveredDetail.onlineServers, total: hoveredDetail.servers }) }}
          </span>
        </div>
        <div class="flex flex-col gap-1">
          <div
            v-for="node in hoveredDetail.visibleNodes"
            :key="node.uuid"
            class="flex items-center justify-between gap-2 text-[11px] leading-tight"
          >
            <div class="flex items-center gap-1.5 min-w-0">
              <span
                class="size-1.5 shrink-0 rounded-full"
                :class="node.online ? 'bg-emerald-500' : 'bg-rose-500'"
              />
              <span class="truncate text-foreground/90 font-medium">{{ node.name }}</span>
            </div>
            <span v-if="!node.online" class="shrink-0 text-[10px] font-medium text-rose-500 dark:text-rose-400">
              {{ t('common.offline') }}
            </span>
            <span v-else class="shrink-0 text-[10px] text-muted-foreground flex items-center gap-1">
              <span class="text-emerald-600 dark:text-emerald-400">↑{{ formatRate(node.net_out || 0) }}</span>
              <span class="text-sky-600 dark:text-sky-400">↓{{ formatRate(node.net_in || 0) }}</span>
            </span>
          </div>
          <div v-if="hoveredDetail.extraCount > 0" class="text-[10px] text-muted-foreground/80 pt-0.5">
            {{ t('map.moreNodes', { count: hoveredDetail.extraCount }) }}
          </div>
        </div>
        <div class="mt-1.5 pt-1 border-t border-border/40 text-[10px] text-muted-foreground/75">
          {{ hoveredDetail.selected ? t('map.clickToClearHint') : t('map.clickToFilterHint') }}
        </div>
      </div>
    </Transition>

    <!-- 左上角极简指挥态微标（选中地区时支持一键清除筛选） -->
    <div
      v-if="regionClusters.length > 0"
      class="absolute top-2.5 left-2.5 z-30 flex items-center gap-1.5"
    >
      <button
        v-if="selectedRegionCode"
        type="button"
        class="apple-control apple-control-active flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium text-cyan-700 dark:text-cyan-300 cursor-pointer leading-none"
        :title="t('map.clearRegionFilter', { region: getRegionFullName(selectedRegionCode) })"
        @click="toggleRegionFilter(selectedRegionCode)"
      >
        <img
          :src="`/images/flags/${selectedRegionCode}.svg`"
          :alt="selectedRegionCode"
          class="size-3 shrink-0 rounded-[2px] ring-1 ring-black/10 dark:ring-white/15"
        >
        <span>{{ t('map.filteringRegion', { region: getRegionFullName(selectedRegionCode) }) }}</span>
        <Icon icon="tabler:x" width="11" height="11" class="shrink-0 opacity-75" />
      </button>
      <div
        v-else
        class="apple-control pointer-events-none flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium text-muted-foreground/90 leading-none tabular-nums"
      >
        <span class="relative flex size-1.5 shrink-0">
          <span
            v-if="shouldAnimateArcs"
            class="animate-ping absolute inset-0 rounded-full bg-cyan-400 opacity-65"
          />
          <span class="relative inline-flex size-1.5 rounded-full bg-cyan-500 dark:bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.8)]" />
        </span>
        <span class="tracking-[0.06em] font-semibold text-foreground/80">LIVE</span>
        <span class="opacity-35">·</span>
        <span>{{ t('map.liveMesh', { count: regionClusters.length }) }}</span>
      </div>
    </div>

    <!-- 右上角极简毛玻璃标签开关 -->
    <button
      v-if="regionClusters.length > 0"
      type="button"
      class="apple-control absolute top-2.5 right-2.5 z-30 flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer tabular-nums leading-none"
      :title="showRegionPills ? t('map.hideLabels') : t('map.showLabels')"
      :aria-label="showRegionPills ? t('map.hideLabels') : t('map.showLabels')"
      @click="showRegionPills = !showRegionPills"
    >
      <Icon :icon="showRegionPills ? 'tabler:tag' : 'tabler:tag-off'" width="12" height="12" class="shrink-0" />
      <span v-if="showRegionPills && labelLayouts.length < regionClusters.length">
        {{ labelLayouts.length }}/{{ regionClusters.length }}
      </span>
    </button>
  </div>
</template>

<style scoped>
/* 白灰浅色展厅背光墙 */
.world-map-card.map-theme-light {
  --map-land-fill: #cdd4e0;
  --map-land-stroke: none;
  --map-border-stroke: rgba(255, 255, 255, 0.72);
  --map-glow-color: #ffffff;
  --map-glow-outer-opacity: 0.96;
  --map-glow-inner-opacity: 1;
  --map-active-fill: rgba(20, 172, 208, 0.34);
  --map-active-stroke: rgba(8, 145, 178, 0.88);
  --map-maritime-stroke: rgba(100, 116, 139, 0.38);
  --map-maritime-active: rgba(8, 145, 178, 0.78);
  background-image: linear-gradient(
    145deg,
    rgba(224, 229, 237, 0.64) 0%,
    rgba(213, 219, 230, 0.72) 55%,
    rgba(205, 212, 224, 0.78) 100%
  );
}

/* 深空黑灰暗夜沉稳质感（去毛躁白边，保留深空浮空暗影与极细锐利银灰岸线） */
.world-map-card.map-theme-dark {
  --map-land-fill: #232934;
  --map-land-stroke: rgba(148, 163, 184, 0.28);
  --map-border-stroke: rgba(148, 163, 184, 0.16);
  --map-glow-color: #020617;
  --map-glow-outer-opacity: 0.72;
  --map-glow-inner-opacity: 0.45;
  --map-active-fill: rgba(36, 198, 228, 0.36);
  --map-active-stroke: rgba(125, 240, 255, 0.88);
  --map-maritime-stroke: rgba(148, 163, 184, 0.28);
  --map-maritime-active: rgba(103, 232, 249, 0.76);
}

.world-map-glow-outer {
  fill: var(--map-glow-color);
  stroke: var(--map-glow-color);
  stroke-width: 10;
  stroke-linejoin: round;
  opacity: var(--map-glow-outer-opacity);
}

.world-map-glow-inner {
  fill: var(--map-glow-color);
  stroke: var(--map-glow-color);
  stroke-width: 3.5;
  stroke-linejoin: round;
  opacity: var(--map-glow-inner-opacity);
}

.world-map-land {
  fill: var(--map-land-fill);
  stroke: var(--map-land-stroke);
  stroke-width: 0.85;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.world-map-borders {
  fill: none;
  stroke: var(--map-border-stroke);
  stroke-width: 0.75;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.world-map-active {
  fill: var(--map-active-fill);
  stroke: var(--map-active-stroke);
  stroke-width: 1.15;
  stroke-linejoin: round;
  stroke-linecap: round;
  transition: opacity 200ms ease;
}

.world-map-active.is-dimmed {
  opacity: 0.42;
}

.world-map-active.is-breathing {
  animation: map-active-breathe 4.6s ease-in-out infinite;
}

.world-map-focused {
  stroke-width: 1.65;
  stroke-linejoin: round;
  stroke-linecap: round;
  transition:
    fill 180ms ease,
    stroke 180ms ease;
}

.world-map-card.map-theme-dark .world-map-focused.is-online {
  fill: rgba(56, 224, 250, 0.56);
  stroke: rgba(186, 250, 255, 0.98);
}

.world-map-card.map-theme-light .world-map-focused.is-online {
  fill: rgba(14, 165, 208, 0.5);
  stroke: rgba(6, 148, 184, 0.96);
}

.world-map-card.map-theme-dark .world-map-focused.is-partial {
  fill: rgba(251, 191, 36, 0.48);
  stroke: rgba(254, 240, 138, 0.96);
}

.world-map-card.map-theme-light .world-map-focused.is-partial {
  fill: rgba(245, 158, 11, 0.44);
  stroke: rgba(217, 119, 6, 0.95);
}

.world-map-card.map-theme-dark .world-map-focused.is-offline {
  fill: rgba(248, 113, 113, 0.48);
  stroke: rgba(254, 202, 202, 0.96);
}

.world-map-card.map-theme-light .world-map-focused.is-offline {
  fill: rgba(239, 68, 68, 0.44);
  stroke: rgba(220, 38, 38, 0.95);
}

@keyframes map-active-breathe {
  0%,
  100% {
    opacity: 0.92;
  }

  50% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .world-map-active.is-breathing {
    animation: none;
  }
}

.world-map-maritime {
  fill: none;
  stroke: var(--map-maritime-stroke);
  stroke-width: 0.95;
  stroke-linecap: round;
}

.world-map-maritime.is-active {
  stroke: var(--map-maritime-active);
  stroke-width: 1.1;
}

.world-map-canvas {
  contain: layout paint;
}

.map-region-pill {
  will-change: transform;
}
</style>

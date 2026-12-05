<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import type { MapArcInput, MapLabelLayout, MapRegionNode, RegionHealth } from '@/utils/worldMapRenderer'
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
import { WorldMapCanvasEngine } from '@/utils/worldMapRenderer'

const props = defineProps<{
  nodes?: NodeData[]
}>()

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
const labelLayouts = ref<MapLabelLayout[]>([])
let mapEngine: WorldMapCanvasEngine | null = null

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
      entry = { code, coord, servers: 0, onlineServers: 0 }
      map.set(code, entry)
    }
    entry.servers += 1
    if (node.online)
      entry.onlineServers += 1
  }
  return Array.from(map.values()).sort((a, b) => b.servers - a.servers)
})

const clusterByCode = computed(() => {
  const map = new Map<string, RegionCluster>()
  for (const cluster of regionClusters.value)
    map.set(cluster.code, cluster)
  return map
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

const mapRegions = computed<MapRegionNode[]>(() => {
  return regionClusters.value.map((cluster, index) => ({
    code: cluster.code,
    coord: cluster.coord,
    status: getRegionHealth(cluster),
    isHub: index === 0,
  }))
})

const mapArcs = computed<MapArcInput[]>(() => {
  const clusters = regionClusters.value
  if (clusters.length < 2)
    return []
  const hub = clusters[0]
  if (!hub)
    return []
  const hubOffline = hub.onlineServers === 0
  return clusters.slice(1).map((cluster, index) => {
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
      up: status === 'online' ? rate.up : 0,
      down: status === 'online' ? rate.down : 0,
      phaseOffset: index * 0.27,
    }
  })
})

function getRenderSize() {
  const width = containerWidth.value || canvasRef.value?.clientWidth || 720
  const height = containerHeight.value || canvasRef.value?.clientHeight || 310
  return { width, height }
}

function syncLabelLayouts() {
  if (!mapEngine)
    return
  labelLayouts.value = [...mapEngine.getLabelLayouts()]
}

function renderNow(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
  if (!mapEngine)
    return
  mapEngine.renderFrame(nowMs, {
    animateArcs: shouldAnimateArcs.value,
    animateRadar: shouldAnimateRadar.value,
    hoveredCode: hoveredCode.value,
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
  syncLabelLayouts()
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
  syncLabelLayouts()
  renderNow()
})

watch(
  () => regionClusters.value.map(clusterKey).join(','),
  () => {
    if (!mapEngine)
      return
    mapEngine.setTopology(mapRegions.value, mapArcs.value)
    syncLabelLayouts()
    renderNow()
  },
)

watch(regionRates, (rates) => {
  mapEngine?.updateRates(rates)
})

watch([shouldAnimateArcs, shouldAnimateRadar, hoveredCode], () => {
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

function formatRate(bytesPerSec: number): string {
  const { value, unit } = formatBytesPerSecondSplit(bytesPerSec, appStore.byteDecimals)
  return `${value} ${unit}`
}

function getRegionPillTitle(code: string): string {
  const region = getRegionDisplayNameByCode(code, appStore.lang === 'zh-CN' ? 'zh' : 'en') || code
  return isRegionSelected(code)
    ? t('map.clearRegionFilter', { region })
    : t('map.filterRegion', { region })
}
</script>

<template>
  <div
    ref="containerRef"
    class="world-map-card relative w-full h-full overflow-hidden rounded-lg backdrop-blur-xl backdrop-saturate-150 bg-background/40 ring-1 ring-glass-border shadow-sm select-none"
  >
    <canvas
      ref="canvasRef"
      class="world-map-canvas absolute inset-0 w-full h-full block"
      @pointermove="onCanvasPointerMove"
      @pointerleave="onCanvasPointerLeave"
    />

    <!-- 四角极简折线角标 -->
    <div class="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      <span class="absolute top-2 left-2 w-2.5 h-2.5 border-t border-l border-foreground/25 dark:border-white/35 rounded-tl-[2px]" />
      <span class="absolute top-2 right-2 w-2.5 h-2.5 border-t border-r border-foreground/25 dark:border-white/35 rounded-tr-[2px]" />
      <span class="absolute bottom-2 left-2 w-2.5 h-2.5 border-b border-l border-foreground/25 dark:border-white/35 rounded-bl-[2px]" />
      <span class="absolute bottom-2 right-2 w-2.5 h-2.5 border-b border-r border-foreground/25 dark:border-white/35 rounded-br-[2px]" />
    </div>

    <!-- 地区防重叠悬浮 HUD 网速胶囊 -->
    <div class="absolute inset-0 pointer-events-none z-20 overflow-hidden">
      <button
        v-for="layout in labelLayouts"
        :key="layout.code"
        type="button"
        class="map-region-pill pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 sm:gap-1.5 rounded-md px-1 sm:px-1.5 py-0.5 backdrop-blur-xl backdrop-saturate-150 bg-background/68 ring-1 shadow-sm transition-all duration-150 cursor-pointer tabular-nums"
        :class="[
          isRegionSelected(layout.code)
            ? 'ring-cyan-500/80 dark:ring-cyan-300/80 bg-background/90 scale-105'
            : healthFor(layout.code) !== 'online'
              ? 'ring-red-500/45 dark:ring-red-400/50'
              : hoveredCode === layout.code
                ? 'ring-foreground/45 dark:ring-white/55 scale-105 bg-background/85'
                : 'ring-glass-border-strong hover:ring-glass-border-hover',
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
        <img
          :src="`/images/flags/${layout.code}.svg`"
          :alt="layout.code"
          class="size-3 sm:size-3.5 shrink-0 rounded-[2px] shadow-xs"
        >
        <div class="flex flex-col text-[9px] sm:text-[10px] leading-[1.15] text-left whitespace-nowrap">
          <span class="text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 font-medium">
            <Icon icon="tabler:chevron-up" width="9" height="9" class="shrink-0" />
            {{ formatRate(rateFor(layout.code).up) }}
          </span>
          <span class="text-sky-600 dark:text-sky-400 flex items-center gap-0.5 font-medium">
            <Icon icon="tabler:chevron-down" width="9" height="9" class="shrink-0" />
            {{ formatRate(rateFor(layout.code).down) }}
          </span>
        </div>
      </button>
    </div>
  </div>
</template>

<style scoped>
.world-map-canvas {
  contain: layout paint;
}

.map-region-pill {
  will-change: transform;
}
</style>

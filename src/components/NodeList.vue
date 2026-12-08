<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, ref } from 'vue'
import NodePingListCell from '@/components/NodePingListCell.vue'
import TrafficProgress from '@/components/TrafficProgress.vue'
import { Badge } from '@/components/ui/badge'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { ProgressThin } from '@/components/ui/progress-thin'
import { useAppStore } from '@/stores/app'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig, formatDateTime, formatRelativeTime, formatUptimeWithFormat, getStatus } from '@/utils/helper'
import { useI18n } from '@/utils/i18n'
import { applyOfflineLast, applyPinnedFirst, getTrafficUsed, sortNodes } from '@/utils/nodeSortHelper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionCode, getRegionDisplayName } from '@/utils/regionHelper'
import { buildPriceTags, hasIPv4, hasIPv6, parseTags } from '@/utils/tagHelper'

interface ColumnConfig {
  key: string
  label: string
  width: string | number
  sortable: boolean
}

const props = defineProps<{
  nodes: NodeData[]
  transitionKey?: string
}>()

const emit = defineEmits<{ click: [node: NodeData] }>()

const rowStaggerMs = 35
const rowStaggerLimit = 12

const appStore = useAppStore()
const { t } = useI18n()
const regionLang = computed<'zh' | 'en'>(() => appStore.lang === 'zh-CN' ? 'zh' : 'en')

const columns = computed<ColumnConfig[]>(() => [
  { key: 'status', label: t('sort.status'), width: '36px', sortable: false },
  { key: 'os', label: t('sort.os'), width: '36px', sortable: false },
  { key: 'name', label: t('sort.name'), width: 'minmax(170px, 1.2fr)', sortable: true },
  { key: 'uptime', label: t('sort.uptime'), width: 'minmax(100px, 0.6fr)', sortable: true },
  { key: 'cpu', label: t('sort.cpu'), width: 'minmax(110px, 1fr)', sortable: true },
  { key: 'mem', label: t('sort.mem'), width: 'minmax(120px, 1fr)', sortable: true },
  { key: 'disk', label: t('sort.disk'), width: 'minmax(120px, 1fr)', sortable: true },
  { key: 'traffic', label: t('sort.traffic'), width: 'minmax(120px, 1fr)', sortable: true },
  { key: 'rate', label: t('sort.rate'), width: 'minmax(100px, 0.7fr)', sortable: true },
])

// <768px 时表格改为移动端紧凑行布局，避免 9 列网格横向滚动
const isDesktop = useMediaQuery('(min-width: 768px)')

const sortableColumns = computed(() => columns.value.filter(c => c.sortable))

// 移动端排序 chips：数据列之外补一个"到期"（桌面表头没有对应列）
const mobileSortOptions = computed<Pick<ColumnConfig, 'key' | 'label'>[]>(() => [
  ...sortableColumns.value.map(c => ({ key: c.key, label: c.label })),
  { key: 'expired', label: t('sort.expired') },
])

const sortKey = ref<string>('')
const sortDir = ref<1 | -1>(1)

function handleSort(col: Pick<ColumnConfig, 'key' | 'label'> & { sortable?: boolean }) {
  if (col.sortable === false)
    return
  if (sortKey.value === col.key) {
    if (sortDir.value === 1) {
      sortDir.value = -1
    }
    else {
      sortKey.value = ''
      sortDir.value = 1
    }
  }
  else {
    sortKey.value = col.key
    sortDir.value = 1
  }
}

function isIPv4Available(node: NodeData): boolean {
  return hasIPv4(node.ipv4) || appStore.addressFamilyFlags[node.uuid]?.ipv4 === true
}

function isIPv6Available(node: NodeData): boolean {
  return hasIPv6(node.ipv6) || appStore.addressFamilyFlags[node.uuid]?.ipv6 === true
}

const sortedNodes = computed(() => applyOfflineLast(applyPinnedFirst(sortNodes(props.nodes, sortKey.value, sortDir.value), appStore.pinnedNodes)))

const formatBytes = (bytes: number) => formatBytesWithConfig(bytes)
const formatBytesPerSecond = (bytes: number) => formatBytesPerSecondWithConfig(bytes)
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'hour', appStore.lang)

const columnKeys = computed(() => columns.value.map(c => c.key))

const gridStyle = computed(() => ({
  gridTemplateColumns: columns.value.map(c => c.width).join(' '),
}))

const offlineOverlayContentStyle = computed(() => {
  const keys = columnKeys.value
  const statusIndex = keys.indexOf('status')
  const regionIndex = keys.indexOf('region')
  const nameIndex = keys.indexOf('name')
  const startColumn = nameIndex !== -1
    ? nameIndex + 1
    : regionIndex !== -1
      ? regionIndex + 2
      : statusIndex === -1 ? 1 : statusIndex + 2
  return { gridColumn: `${startColumn} / -1` }
})

function getFlagSrc(region: string): string {
  return `/images/flags/${getRegionCode(region)}.svg`
}

function hasRegion(region: string | null | undefined): boolean {
  return Boolean(region?.trim())
}

function handleClick(node: NodeData) {
  emit('click', node)
}

function getRowTransitionKey(node: NodeData): string {
  return props.transitionKey ? `${props.transitionKey}-${node.uuid}` : node.uuid
}

function getRowTransitionStyle(index: number): Record<string, string> {
  return {
    '--node-row-delay': `${Math.min(index, rowStaggerLimit) * rowStaggerMs}ms`,
  }
}

function showTrafficProgress(node: NodeData): boolean {
  return node.traffic_limit > 0
}

function getTrafficUsedPercentage(node: NodeData): number {
  if (node.traffic_limit <= 0)
    return 0
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = node
  let used = 0
  switch (traffic_limit_type) {
    case 'up': used = net_total_up
      break
    case 'down': used = net_total_down
      break
    case 'min': used = Math.min(net_total_up, net_total_down)
      break
    case 'max': used = Math.max(net_total_up, net_total_down)
      break
    case 'sum':
    default:
      used = net_total_up + net_total_down
      break
  }
  return Math.min((used / node.traffic_limit) * 100, 100)
}

function formatOfflineTime(node: NodeData): string {
  return formatDateTime(node.time)
}

function getOfflineRelative(node: NodeData): string {
  const relative = formatRelativeTime(node.time, appStore.lang)
  return relative === '-' ? '' : ` ${relative}`
}

function getPriceTags(node: NodeData) {
  return buildPriceTags(node, appStore.lang)
}

function getPriceTagClass(tone: 'danger' | 'warn' | 'normal'): string {
  if (tone === 'danger')
    return 'text-red-500 font-medium'
  if (tone === 'warn')
    return 'text-amber-500'
  return 'text-muted-foreground/70'
}

function togglePin(node: NodeData) {
  appStore.togglePinnedNode(node.uuid)
}

function getCustomTags(node: NodeData): Array<string> {
  return parseTags(node.tags).map(t => t.text)
}

// 点标签直接筛选同标签节点（再点一次取消）
function filterByTag(tag: string) {
  appStore.nodeSearchText = appStore.nodeSearchText === tag ? '' : tag
}
</script>

<template>
  <div v-if="isDesktop" class="overflow-x-auto overflow-y-hidden min-w-0 p-1 -m-1">
    <div class="min-w-fit w-full flex flex-col gap-1">
      <!-- 表头 -->
      <div class="apple-surface grid px-2.5 py-2 rounded-2xl gap-2" :style="gridStyle">
        <div
          v-for="col in columns" :key="col.key"
          :class="[col.sortable ? 'cursor-pointer select-none group/col hover:text-foreground transition-colors' : '', ['status', 'os'].includes(col.key) ? 'text-center' : 'text-left']"
          @click="handleSort(col)"
        >
          <span
            class="inline-flex items-center gap-0.5 text-[11.5px] font-medium transition-colors"
            :class="col.sortable && sortKey === col.key
              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'text-muted-foreground/85 group-hover/col:text-foreground'"
          >
            <span>{{ col.label }}</span>
            <span v-if="col.sortable && sortKey === col.key" class="text-[10px] leading-none">{{ sortDir === 1 ? '↑' : '↓' }}</span>
          </span>
        </div>
      </div>

      <TransitionGroup
        :appear="!appStore.disablePageAnimation"
        :css="!appStore.disablePageAnimation"
        name="node-row-switch"
        tag="div"
        class="flex flex-col gap-1.5"
      >
        <div
          v-for="(node, index) in sortedNodes"
          :key="getRowTransitionKey(node)"
          class="apple-surface apple-surface-interactive group flex flex-col relative h-14 justify-center px-2.5 cursor-pointer rounded-2xl"
          :class="[!node.online && 'apple-surface-offline']"
          :style="getRowTransitionStyle(index)"
          @click="handleClick(node)"
        >
          <div class="grid gap-2 items-center" :style="gridStyle">
            <template v-for="col in columns" :key="col.key">
              <!-- 在线状态指示器 -->
              <div v-if="col.key === 'status'" class="flex justify-center">
                <div class="size-2 rounded-full relative" :class="[node.online ? 'bg-emerald-500' : 'bg-rose-500']">
                  <div
                    class="animate-ping absolute inset-0 rounded-full opacity-50"
                    :class="[node.online ? 'bg-emerald-500' : 'bg-rose-500']"
                  />
                </div>
              </div>

              <!-- 节点名称（标签并入第二行，不再占独立列） -->
              <div v-else-if="col.key === 'name'" class="space-y-0.5 min-w-0" :class="[!node.online && 'blur-sm opacity-30']">
                <div class="flex gap-1 items-center text-xs font-semibold">
                  <img
                    v-if="hasRegion(node.region)" :src="getFlagSrc(node.region)"
                    :alt="getRegionDisplayName(node.region, regionLang)" class="size-5 rounded-[4px] ring-1 ring-black/8 dark:ring-white/12 shrink-0"
                  >
                  <span class="truncate">{{ node.name }}</span>
                  <span v-if="isIPv4Available(node)" :title="t('node.ipv4Available')" class="shrink-0 rounded-full border border-sky-500/25 bg-sky-500/14 px-1.5 py-0.5 text-[9px] font-medium leading-none text-sky-700 dark:text-sky-300">v4</span>
                  <span v-if="isIPv6Available(node)" :title="t('node.ipv6Available')" class="shrink-0 rounded-full border border-violet-500/25 bg-violet-500/14 px-1.5 py-0.5 text-[9px] font-medium leading-none text-violet-700 dark:text-violet-300">v6</span>
                  <button
                    type="button" :aria-label="appStore.isNodePinned(node.uuid) ? t('node.unpin') : t('node.pin')" :title="appStore.isNodePinned(node.uuid) ? t('node.unpin') : t('node.pin')"
                    class="shrink-0 flex items-center transition-[color,opacity]"
                    :class="appStore.isNodePinned(node.uuid)
                      ? 'text-amber-400'
                      : 'text-muted-foreground/40 opacity-0 group-hover:opacity-100 hover:text-amber-400'"
                    @click.stop="togglePin(node)"
                  >
                    <Icon :icon="appStore.isNodePinned(node.uuid) ? 'tabler:star-filled' : 'tabler:star'" width="12" height="12" />
                  </button>
                </div>
                <div
                  v-if="getPriceTags(node).length > 0 || getCustomTags(node).length > 0"
                  class="flex gap-1 items-center overflow-hidden whitespace-nowrap"
                >
                  <span
                    v-for="(tag, tagIndex) in getPriceTags(node)" :key="`price-${tagIndex}`"
                    class="text-[11px] shrink-0"
                    :class="getPriceTagClass(tag.tone)"
                  >
                    {{ tag.text }}
                  </span>
                  <Badge
                    v-for="(tag, tagIndex) in getCustomTags(node)" :key="`tag-${tagIndex}`" variant="outline"
                    class="!text-[10px] rounded-full text-muted-foreground border-glass-border px-1.5 py-0 shrink-0 cursor-pointer transition-colors hover:text-foreground hover:border-glass-border-hover"
                    :title="t('node.filterByTag', { tag })"
                    @click.stop="filterByTag(tag)"
                  >
                    {{ tag }}
                  </Badge>
                </div>
              </div>

              <!-- 延迟/丢包 -->
              <!-- <div v-else-if="col.key === 'ping'">
              <NodePingListCell :uuid="node.uuid" :online="node.online" />
            </div> -->

              <!-- 运行时间 -->
              <div v-else-if="col.key === 'uptime'" class="flex flex-col gap-0.5">
                <span class="text-[10px] text-muted-foreground truncate">
                  {{ formatUptime(node.uptime ?? 0) }}
                </span>
                <NodePingListCell :uuid="node.uuid" :online="node.online" />
              </div>

              <!-- 操作系统 -->
              <div v-else-if="col.key === 'os'" class="flex justify-center">
                <img :src="getOSImage(node.os)" :alt="getOSName(node.os)" class="size-4">
              </div>

              <!-- CPU -->
              <div v-else-if="col.key === 'cpu'" class="min-w-0 tabular-nums">
                <div class="space-y-1">
                  <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                    <span class="shrink-0">{{ (node.cpu ?? 0).toFixed(1) }}%</span>
                    <span class="truncate opacity-70">
                      {{ (node.load ?? 0).toFixed(2) }} {{ (node.load5 ?? 0).toFixed(2) }} {{ (node.load15 ?? 0).toFixed(2) }}
                    </span>
                  </div>
                  <ProgressThin :percentage="node.cpu ?? 0" :status="getStatus(node.cpu ?? 0)" :height="4" />
                </div>
              </div>

              <!-- 内存 -->
              <div v-else-if="col.key === 'mem'" class="min-w-0 tabular-nums">
                <div class="space-y-1">
                  <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                    <span class="shrink-0">{{ ((node.ram ?? 0) / (node.mem_total || 1) * 100).toFixed(1) }}%</span>
                    <span class="truncate opacity-70">
                      {{ formatBytes(node.ram ?? 0) }} / {{ formatBytes(node.mem_total ?? 0) }}
                    </span>
                  </div>
                  <ProgressThin
                    :percentage="(node.ram ?? 0) / (node.mem_total || 1) * 100"
                    :status="getStatus((node.ram ?? 0) / (node.mem_total || 1) * 100)" :height="4"
                  />
                </div>
              </div>

              <!-- 硬盘 -->
              <div v-else-if="col.key === 'disk'" class="min-w-0 tabular-nums">
                <div class="space-y-1">
                  <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                    <span class="shrink-0">{{ ((node.disk ?? 0) / (node.disk_total || 1) * 100).toFixed(1) }}%</span>
                    <span class="truncate opacity-70">
                      {{ formatBytes(node.disk ?? 0) }} / {{ formatBytes(node.disk_total ?? 0) }}
                    </span>
                  </div>
                  <ProgressThin
                    :percentage="(node.disk ?? 0) / (node.disk_total || 1) * 100"
                    :status="getStatus((node.disk ?? 0) / (node.disk_total || 1) * 100)" :height="4"
                  />
                </div>
              </div>

              <!-- 流量 -->
              <div v-else-if="col.key === 'traffic'" class="min-w-0 tabular-nums">
                <DataTooltip placement="top" class="flex items-center gap-2" content-class="mb-1.5">
                  <div class="space-y-1 w-full">
                    <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                      <template v-if="showTrafficProgress(node)">
                        <span class="shrink-0">{{ getTrafficUsedPercentage(node).toFixed(1) }}%</span>
                        <span class="truncate opacity-70">
                          {{ formatBytes(getTrafficUsed(node)) }} / {{ formatBytes(node.traffic_limit) }}
                        </span>
                      </template>
                      <template v-else>
                        <span class="shrink-0">{{ formatBytes(getTrafficUsed(node)) }}</span>
                        <span class="opacity-70">∞</span>
                      </template>
                    </div>
                    <TrafficProgress
                      :upload="node.net_total_up ?? 0" :download="node.net_total_down ?? 0"
                      :traffic-limit="node.traffic_limit" :traffic-limit-type="(node.traffic_limit_type || 'sum')"
                      height="4px"
                    />
                  </div>
                  <template #content>
                    <span class="flex flex-row gap-0.5 items-center whitespace-nowrap">
                      <Icon icon="tabler:chevron-up" width="12" height="12" />
                      {{ formatBytes(node.net_total_up ?? 0) }}
                    </span>
                    <span class="flex flex-row gap-0.5 items-center whitespace-nowrap">
                      <Icon icon="tabler:chevron-down" width="12" height="12" />
                      {{ formatBytes(node.net_total_down ?? 0) }}
                    </span>
                  </template>
                </DataTooltip>
              </div>

              <!-- 速率 -->
              <div v-else-if="col.key === 'rate'">
                <div class="text-[10px] flex flex-col tabular-nums">
                  <span class="text-emerald-600 dark:text-emerald-400 flex flex-row gap-1 items-center">
                    <Icon icon="tabler:chevron-up" width="12" height="12" />
                    {{ formatBytesPerSecond(node.net_out ?? 0) }}
                  </span>
                  <span class="text-sky-600 dark:text-sky-400 flex flex-row gap-1 items-center">
                    <Icon icon="tabler:chevron-down" width="12" height="12" />
                    {{ formatBytesPerSecond(node.net_in ?? 0) }}
                  </span>
                </div>
              </div>
            </template>
          </div>

          <div
            v-if="!node.online" class="absolute inset-0 z-2 p-2 rounded-2xl flex items-center pointer-events-none"
            aria-hidden="true"
          >
            <div class="grid gap-2 items-center w-full" :style="gridStyle">
              <div class="flex items-center" :style="offlineOverlayContentStyle">
                <div class="apple-offline-badge inline-flex items-center gap-2 rounded-full px-3 py-1 max-w-full">
                  <span class="size-1.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_6px_rgba(244,63,94,0.65)]" />
                  <span class="text-xs font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                    {{ t('common.offline') }}{{ getOfflineRelative(node) }}
                  </span>
                  <span class="text-xs font-medium text-foreground truncate">{{ node.name }}</span>
                  <span class="text-[11px] text-muted-foreground shrink-0 tabular-nums">{{ formatOfflineTime(node) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </TransitionGroup>
    </div>
  </div>

  <!-- 移动端：紧凑行布局，全部信息纵向排布，无横向滚动 -->
  <div v-else class="flex flex-col gap-2 min-w-0">
    <!-- 排序 chips -->
    <div class="sort-chips scroll-fade-x flex gap-1.5 overflow-x-auto pr-3">
      <button
        v-for="col in mobileSortOptions" :key="col.key" type="button"
        class="apple-control shrink-0 h-6.5 px-2.5 rounded-full text-[11px] font-medium cursor-pointer"
        :class="[sortKey === col.key ? 'apple-control-active text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground']"
        @click="handleSort(col)"
      >
        {{ col.label }}{{ sortKey === col.key ? (sortDir === 1 ? ' ↑' : ' ↓') : '' }}
      </button>
    </div>

    <TransitionGroup
      :appear="!appStore.disablePageAnimation"
      :css="!appStore.disablePageAnimation"
      name="node-row-switch"
      tag="div"
      class="flex flex-col gap-2"
    >
      <div
        v-for="(node, index) in sortedNodes"
        :key="getRowTransitionKey(node)"
        class="apple-surface apple-surface-interactive relative p-3 cursor-pointer rounded-2xl"
        :class="[!node.online && 'apple-surface-offline']"
        :style="getRowTransitionStyle(index)"
        @click="handleClick(node)"
      >
        <div class="flex flex-col gap-1.5" :class="[!node.online && 'blur-sm opacity-30']">
          <!-- 第一行：状态 + 旗帜 + 系统 + 名称 | 实时速率 -->
          <div class="flex items-center gap-2 min-w-0">
            <div class="size-2 rounded-full relative shrink-0" :class="[node.online ? 'bg-emerald-500' : 'bg-rose-500']">
              <div
                class="animate-ping absolute inset-0 rounded-full opacity-50"
                :class="[node.online ? 'bg-emerald-500' : 'bg-rose-500']"
              />
            </div>
            <img
              v-if="hasRegion(node.region)" :src="getFlagSrc(node.region)"
              :alt="getRegionDisplayName(node.region, regionLang)" class="size-5 rounded-[4px] ring-1 ring-black/8 dark:ring-white/12 shrink-0"
            >
            <img :src="getOSImage(node.os)" :alt="getOSName(node.os)" class="size-4 shrink-0">
            <span class="truncate text-xs font-semibold flex-1 min-w-0">{{ node.name }}</span>
            <span v-if="isIPv4Available(node)" :title="t('node.ipv4Available')" class="shrink-0 rounded border border-sky-500/25 bg-sky-500/15 px-1 py-0.5 text-[9px] font-medium leading-none text-sky-700 dark:text-sky-300">v4</span>
            <span v-if="isIPv6Available(node)" :title="t('node.ipv6Available')" class="shrink-0 rounded border border-violet-500/25 bg-violet-500/15 px-1 py-0.5 text-[9px] font-medium leading-none text-violet-700 dark:text-violet-300">v6</span>
            <button
              type="button" :aria-label="appStore.isNodePinned(node.uuid) ? t('node.unpin') : t('node.pin')" :title="appStore.isNodePinned(node.uuid) ? t('node.unpin') : t('node.pin')"
              class="shrink-0 flex items-center p-0.5"
              :class="appStore.isNodePinned(node.uuid) ? 'text-amber-400' : 'text-muted-foreground/30'"
              @click.stop="togglePin(node)"
            >
              <Icon :icon="appStore.isNodePinned(node.uuid) ? 'tabler:star-filled' : 'tabler:star'" width="13" height="13" />
            </button>
            <span class="text-[10px] shrink-0 flex items-center gap-1.5 tabular-nums">
              <span class="text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                <Icon icon="tabler:chevron-up" width="12" height="12" />
                {{ formatBytesPerSecond(node.net_out ?? 0) }}
              </span>
              <span class="text-sky-600 dark:text-sky-400 flex items-center gap-0.5">
                <Icon icon="tabler:chevron-down" width="12" height="12" />
                {{ formatBytesPerSecond(node.net_in ?? 0) }}
              </span>
            </span>
          </div>

          <!-- 第二行：价格/自定义标签（有则显示） -->
          <div
            v-if="getPriceTags(node).length > 0 || getCustomTags(node).length > 0"
            class="flex gap-1 items-center overflow-hidden whitespace-nowrap"
          >
            <span
              v-for="(tag, tagIndex) in getPriceTags(node)" :key="`price-${tagIndex}`"
              class="text-[11px] shrink-0"
              :class="getPriceTagClass(tag.tone)"
            >
              {{ tag.text }}
            </span>
            <Badge
              v-for="(tag, tagIndex) in getCustomTags(node)" :key="`tag-${tagIndex}`" variant="outline"
              class="!text-[10px] rounded text-muted-foreground border-border/70 dark:border-white/[0.16] px-1 py-0 shrink-0 cursor-pointer transition-colors hover:text-foreground hover:border-glass-border-hover"
              :title="t('node.filterByTag', { tag })"
              @click.stop="filterByTag(tag)"
            >
              {{ tag }}
            </Badge>
          </div>

          <!-- 第三行：四个迷你仪表 -->
          <div class="grid grid-cols-4 gap-2">
            <div class="space-y-1 min-w-0">
              <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                <span class="shrink-0">{{ t('node.cpu') }}</span>
                <span class="truncate">{{ (node.cpu ?? 0).toFixed(0) }}%</span>
              </div>
              <ProgressThin :percentage="node.cpu ?? 0" :status="getStatus(node.cpu ?? 0)" :height="4" />
            </div>
            <div class="space-y-1 min-w-0">
              <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                <span class="shrink-0">{{ t('node.memory') }}</span>
                <span class="truncate">{{ ((node.ram ?? 0) / (node.mem_total || 1) * 100).toFixed(0) }}%</span>
              </div>
              <ProgressThin
                :percentage="(node.ram ?? 0) / (node.mem_total || 1) * 100"
                :status="getStatus((node.ram ?? 0) / (node.mem_total || 1) * 100)" :height="4"
              />
            </div>
            <div class="space-y-1 min-w-0">
              <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                <span class="shrink-0">{{ t('node.disk') }}</span>
                <span class="truncate">{{ ((node.disk ?? 0) / (node.disk_total || 1) * 100).toFixed(0) }}%</span>
              </div>
              <ProgressThin
                :percentage="(node.disk ?? 0) / (node.disk_total || 1) * 100"
                :status="getStatus((node.disk ?? 0) / (node.disk_total || 1) * 100)" :height="4"
              />
            </div>
            <div class="space-y-1 min-w-0">
              <div class="text-[10px] text-muted-foreground flex items-center justify-between gap-1">
                <span class="shrink-0">{{ t('node.traffic') }}</span>
                <span v-if="showTrafficProgress(node)" class="truncate">{{ getTrafficUsedPercentage(node).toFixed(0) }}%</span>
                <span v-else class="truncate">{{ formatBytes(getTrafficUsed(node)) }}</span>
              </div>
              <TrafficProgress
                :upload="node.net_total_up ?? 0" :download="node.net_total_down ?? 0"
                :traffic-limit="node.traffic_limit" :traffic-limit-type="(node.traffic_limit_type || 'sum')"
                height="4px"
              />
            </div>
          </div>

          <!-- 第四行：运行时间 + ping 诊断条 -->
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-[10px] text-muted-foreground shrink-0">
              {{ formatUptime(node.uptime ?? 0) }}
            </span>
            <div class="flex-1 min-w-0">
              <NodePingListCell :uuid="node.uuid" :online="node.online" />
            </div>
          </div>
        </div>

        <div
          v-if="!node.online" class="absolute inset-0 z-2 p-2 rounded-2xl flex items-center justify-center pointer-events-none"
          aria-hidden="true"
        >
          <div class="apple-offline-badge flex flex-col items-center gap-0.5 rounded-2xl px-3.5 py-2 text-center max-w-[92%]">
            <div class="flex items-center gap-1.5 text-xs font-semibold max-w-full">
              <span class="size-1.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_6px_rgba(244,63,94,0.65)]" />
              <span class="text-rose-600 dark:text-rose-400 shrink-0">{{ t('common.offline') }}{{ getOfflineRelative(node) }}</span>
              <span class="text-foreground truncate">{{ node.name }}</span>
            </div>
            <div class="text-[10.5px] text-muted-foreground tabular-nums">
              {{ formatOfflineTime(node) }}
            </div>
          </div>
        </div>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.sort-chips {
  scrollbar-width: none;
}

.sort-chips::-webkit-scrollbar {
  display: none;
}

.node-row-switch-enter-active,
.node-row-switch-leave-active {
  transition:
    opacity 170ms ease,
    transform 210ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 170ms ease;
}

.node-row-switch-enter-active {
  transition-delay: var(--node-row-delay, 0ms);
}

.node-row-switch-move {
  transition: transform 210ms cubic-bezier(0.22, 1, 0.36, 1);
}

.node-row-switch-enter-from {
  opacity: 0;
  transform: translateY(8px);
  filter: blur(3px);
}

.node-row-switch-leave-to {
  opacity: 0;
  transform: translateY(-5px);
  filter: blur(2px);
}

/* 移动端进场不做 filter blur（同 HomeView 卡片过渡） */
@media (max-width: 767px) {
  .node-row-switch-enter-from,
  .node-row-switch-leave-to {
    filter: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .node-row-switch-enter-active,
  .node-row-switch-leave-active,
  .node-row-switch-move {
    transition: none;
    transition-delay: 0ms;
  }

  .node-row-switch-enter-from,
  .node-row-switch-leave-to {
    opacity: 1;
    transform: none;
    filter: none;
  }
}
</style>

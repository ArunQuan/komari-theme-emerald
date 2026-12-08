<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import NodeEarthGlobe from '@/components/NodeEarthGlobe.vue'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { ProgressThin } from '@/components/ui/progress-thin'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { getCountryCodeFromRegion } from '@/utils/geoHelper'
import { formatBytesPerSecondSplit, formatBytesSplit, getStatus } from '@/utils/helper'
import { useI18n } from '@/utils/i18n'

const props = defineProps<{
  nodes?: NodeData[]
  globeNodes?: NodeData[]
  transitionKey?: string
}>()
const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()
const exchangeRates = ref(financeHelper.DEFAULT_EXCHANGE_RATES)
const exchangeRateBaseCurrency = ref<CurrencyCode>('CNY')
const excludeFreeNodes = ref(true)
const financeRateCurrencies: CurrencyCode[] = ['CNY', 'USD', 'HKD', 'EUR', 'GBP', 'JPY']
const summaryNodes = computed(() => props.nodes ?? nodesStore.nodes)
const summaryTransitionKey = computed(() => props.transitionKey ?? summaryNodes.value.map(node => node.uuid).join('|'))
const metricSwitchTransitionProps = computed(() => ({
  ...(appStore.disablePageAnimation
    ? { css: false }
    : { name: 'metric-switch', mode: 'out-in' as const }),
}))

const openFinanceCard = ref(false)
let financeTriggerEl: HTMLElement | null = null
let financePopupEl: HTMLElement | null = null
const financePopupStyle = ref({
  top: '0px',
  left: '0px',
  width: '320px',
})

function setFinanceTriggerEl(el: unknown): void {
  financeTriggerEl = el instanceof HTMLElement ? el : null
}

function setFinancePopupEl(el: unknown): void {
  financePopupEl = el instanceof HTMLElement ? el : null
}

function updateFinancePopupPosition(): void {
  if (!financeTriggerEl || typeof window === 'undefined')
    return
  const rect = financeTriggerEl.getBoundingClientRect()
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight
  const margin = 12
  const popupWidth = Math.min(352, Math.max(240, viewportW - margin * 2))
  const preferredLeft = rect.left + rect.width / 2 - popupWidth / 2
  const left = Math.min(Math.max(preferredLeft, margin), viewportW - popupWidth - margin)
  const estimatedHeight = financePopupEl?.offsetHeight || 176
  const spaceBelow = viewportH - rect.bottom - margin
  const top = spaceBelow >= estimatedHeight || rect.top < estimatedHeight + margin
    ? Math.min(rect.bottom + 8, viewportH - estimatedHeight - margin)
    : Math.max(margin, rect.top - estimatedHeight - 8)
  financePopupStyle.value = {
    top: `${Math.max(margin, top)}px`,
    left: `${left}px`,
    width: `${popupWidth}px`,
  }
}

function toggleFinanceCard(): void {
  openFinanceCard.value = !openFinanceCard.value
  if (openFinanceCard.value)
    nextTick(updateFinancePopupPosition)
}

function handleFinanceOutsideClick(event: MouseEvent): void {
  if (!openFinanceCard.value)
    return
  const target = event.target as Node | null
  if (!target)
    return
  if (financeTriggerEl?.contains(target) || financePopupEl?.contains(target))
    return
  openFinanceCard.value = false
}

function handleFinanceKeydown(event: KeyboardEvent): void {
  if (openFinanceCard.value && event.key === 'Escape')
    openFinanceCard.value = false
}

function handleFinanceViewportChange(): void {
  if (openFinanceCard.value)
    updateFinancePopupPosition()
}

function getMetricSwitchStyle(index: number): Record<string, string> {
  return {
    '--metric-switch-delay': `${index * 35}ms`,
  }
}

function setExchangeRateBaseCurrency(event: Event): void {
  const target = event.target as HTMLSelectElement
  exchangeRateBaseCurrency.value = financeHelper.normalizeCurrency(target.value)
  financeHelper.setStoredFinanceCurrency(exchangeRateBaseCurrency.value)
}

const totalSpeed = computed(() => {
  const onlineNodes = summaryNodes.value.filter(node => node.online)
  const up = onlineNodes.reduce((sum, node) => sum + (node.net_out || 0), 0)
  const down = onlineNodes.reduce((sum, node) => sum + (node.net_in || 0), 0)
  return { up, down }
})

const totalTraffic = computed(() => {
  const up = summaryNodes.value.reduce((sum, node) => sum + (node.net_total_up || 0), 0)
  const down = summaryNodes.value.reduce((sum, node) => sum + (node.net_total_down || 0), 0)
  return { up, down }
})

// ==================== 连接数汇总 ====================
const totalConnections = computed(() => {
  const onlineNodes = summaryNodes.value.filter(node => node.online)
  const tcp = onlineNodes.reduce((sum, node) => sum + (node.connections || 0), 0)
  const udp = onlineNodes.reduce((sum, node) => sum + (node.connections_udp || 0), 0)
  return { tcp, udp, total: tcp + udp }
})

const nodeStatusSummary = computed(() => {
  const total = summaryNodes.value.length
  const online = summaryNodes.value.filter(node => node.online).length
  const offline = total - online
  const rate = total > 0 ? ((online / total) * 100).toFixed(1) : '0.0'
  return { total, online, offline, rate }
})

const regionSummary = computed(() => {
  const regions = new Set<string>()

  for (const node of summaryNodes.value) {
    const region = node.region?.trim()
    if (!region)
      continue

    const code = getCountryCodeFromRegion(region)
    regions.add(code ? `code:${code}` : `region:${region.toLocaleLowerCase()}`)
  }

  return regions.size
})

function formatNumber(num: number): string {
  if (num >= 100000) {
    return `${(num / 1000).toFixed(1)}K`
  }
  return num.toLocaleString(appStore.lang)
}

const formattedTrafficUp = computed(() => formatBytesSplit(totalTraffic.value.up, appStore.byteDecimals))
const formattedTrafficDown = computed(() => formatBytesSplit(totalTraffic.value.down, appStore.byteDecimals))
const totalTrafficTooltip = computed(() => formatBytesSplit(totalTraffic.value.up + totalTraffic.value.down, appStore.byteDecimals))

const formattedSpeedUp = computed(() => formatBytesPerSecondSplit(totalSpeed.value.up, appStore.byteDecimals))
const formattedSpeedDown = computed(() => formatBytesPerSecondSplit(totalSpeed.value.down, appStore.byteDecimals))

// ==================== 内存 / 硬盘 汇总 ====================
// 离线节点的 ram / disk 为 0，不影响 used 求和；mem_total / disk_total 是静态库存信息，按全量统计
const totalMemory = computed(() => {
  let used = 0
  let total = 0
  for (const node of summaryNodes.value) {
    used += node.ram || 0
    total += node.mem_total || 0
  }
  return { used, total }
})

const totalDisk = computed(() => {
  let used = 0
  let total = 0
  for (const node of summaryNodes.value) {
    used += node.disk || 0
    total += node.disk_total || 0
  }
  return { used, total }
})

const formattedMemoryUsed = computed(() => formatBytesSplit(totalMemory.value.used, appStore.byteDecimals))
const formattedMemoryTotal = computed(() => formatBytesSplit(totalMemory.value.total, appStore.byteDecimals))
const memoryPercent = computed(() => totalMemory.value.total > 0 ? Math.min(100, (totalMemory.value.used / totalMemory.value.total) * 100) : 0)
const memoryStatus = computed(() => getStatus(memoryPercent.value))
const formattedDiskUsed = computed(() => formatBytesSplit(totalDisk.value.used, appStore.byteDecimals))
const formattedDiskTotal = computed(() => formatBytesSplit(totalDisk.value.total, appStore.byteDecimals))
const diskPercent = computed(() => totalDisk.value.total > 0 ? Math.min(100, (totalDisk.value.used / totalDisk.value.total) * 100) : 0)
const diskStatus = computed(() => getStatus(diskPercent.value))

const remainingValueCNY = computed(() => {
  return financeHelper.calculateTotalRemainingValueCNY(summaryNodes.value, exchangeRates.value, excludeFreeNodes.value)
})
const targetExchangeRate = computed(() => exchangeRates.value[exchangeRateBaseCurrency.value] || 1)
const remainingValue = computed(() => {
  return remainingValueCNY.value * targetExchangeRate.value
})
const formattedRemainingValue = computed(() => {
  return financeHelper.formatFinanceAmount(remainingValue.value, exchangeRateBaseCurrency.value, appStore.lang)
})
const totalValueCNY = computed(() => {
  return financeHelper.calculateTotalValueCNY(summaryNodes.value, exchangeRates.value, excludeFreeNodes.value)
})
const totalValue = computed(() => {
  return totalValueCNY.value * targetExchangeRate.value
})
const formattedTotalValue = computed(() => {
  return financeHelper.formatFinanceAmount(totalValue.value, exchangeRateBaseCurrency.value, appStore.lang)
})
const monthlyAverageCostCNY = computed(() => {
  return financeHelper.calculateTotalMonthlyAverageCostCNY(summaryNodes.value, exchangeRates.value, excludeFreeNodes.value)
})
const monthlyAverageCost = computed(() => {
  return monthlyAverageCostCNY.value * targetExchangeRate.value
})
const formattedMonthlyAverageCost = computed(() => {
  return financeHelper.formatFinanceAmount(monthlyAverageCost.value, exchangeRateBaseCurrency.value, appStore.lang)
})
const financeSummaryItems = computed(() => [
  {
    key: 'total',
    label: t('summary.totalValue'),
    icon: 'tabler:wallet',
    value: formattedTotalValue.value.value,
    symbol: formattedTotalValue.value.symbol,
    currency: formattedTotalValue.value.currency,
  },
  {
    key: 'monthly',
    label: t('summary.monthlyCost'),
    icon: 'tabler:receipt-2',
    value: formattedMonthlyAverageCost.value.value,
    symbol: formattedMonthlyAverageCost.value.symbol,
    currency: `${formattedMonthlyAverageCost.value.currency}${t('common.perMonthShort')}`,
  },
  {
    key: 'remaining',
    label: t('summary.remainingValue'),
    icon: 'tabler:coins',
    value: formattedRemainingValue.value.value,
    symbol: formattedRemainingValue.value.symbol,
    currency: formattedRemainingValue.value.currency,
  },
])
const exchangeRateRows = computed(() => financeRateCurrencies.map((currency) => {
  const baseRate = exchangeRates.value[exchangeRateBaseCurrency.value] || 1
  const targetRate = exchangeRates.value[currency] || 1
  const rate = targetRate / baseRate

  return {
    currency,
    baseCurrency: exchangeRateBaseCurrency.value,
    baseSymbol: financeHelper.CURRENCY_SYMBOLS[exchangeRateBaseCurrency.value],
    targetSymbol: financeHelper.CURRENCY_SYMBOLS[currency],
    rate: new Intl.NumberFormat(appStore.lang, {
      maximumFractionDigits: 6,
      minimumFractionDigits: 6,
    }).format(rate),
  }
}))
const showEarth = computed(() => !appStore.hideEarth)
const summaryCardCount = computed(() => appStore.summaryCards.length)
const hasSummaryCards = computed(() => summaryCardCount.value > 0)
const isSpaciousCards = computed(() => showEarth.value && summaryCardCount.value > 0 && summaryCardCount.value <= 6)

const EARTH_DESKTOP_ROW_CLASSES: Record<number, string> = {
  1: 'md:grid-cols-1 md:grid-rows-1',
  2: 'md:grid-cols-1 md:grid-rows-2',
  3: 'md:grid-cols-2 md:grid-rows-2',
  4: 'md:grid-cols-2 md:grid-rows-2',
  5: 'md:grid-cols-2 md:grid-rows-3',
  6: 'md:grid-cols-2 md:grid-rows-3',
  7: 'md:grid-cols-2 md:grid-rows-4',
  8: 'md:grid-cols-2 md:grid-rows-4',
}

const EARTH_TABLET_COL_CLASSES: Record<number, string> = {
  1: 'grid-cols-1 sm:grid-cols-1',
  2: 'grid-cols-2 sm:grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3',
  6: 'grid-cols-2 sm:grid-cols-3',
  7: 'grid-cols-2 sm:grid-cols-4',
  8: 'grid-cols-2 sm:grid-cols-4',
}

const NO_EARTH_GRID_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-6',
  7: 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-7',
  8: 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8',
}

const wrapperClass = computed(() => {
  if (showEarth.value && hasSummaryCards.value) {
    return 'p-4 grid grid-cols-1 md:grid-cols-[348px_minmax(0,1fr)] lg:grid-cols-[392px_minmax(0,1fr)] xl:grid-cols-[432px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)] gap-3 h-auto items-stretch'
  }
  return 'p-4 grid grid-cols-1 gap-2.5 h-auto'
})
const mapContainerClass = 'w-full h-[220px] sm:h-[280px] md:h-[388px] lg:h-[436px] xl:h-[476px] 2xl:h-[508px]'
const cardGridClass = computed(() => {
  const count = Math.min(8, Math.max(1, summaryCardCount.value))
  if (showEarth.value) {
    const tabletCols = EARTH_TABLET_COL_CLASSES[count] ?? 'grid-cols-2 sm:grid-cols-4'
    const desktopGrid = EARTH_DESKTOP_ROW_CLASSES[count] ?? 'md:grid-cols-2 md:grid-rows-4'
    return `w-full md:h-[388px] lg:h-[436px] xl:h-[476px] 2xl:h-[508px] grid ${tabletCols} ${desktopGrid} gap-2.5`
  }
  const noEarthCols = NO_EARTH_GRID_CLASSES[count] ?? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8'
  return `col-span-1 grid ${noEarthCols} gap-2.5`
})

const cardContentClass = computed(() =>
  isSpaciousCards.value
    ? 'h-full !px-4 !py-3 xl:!py-3.5'
    : 'h-full !px-3.5 !py-2.5 xl:!py-3',
)

const metricValueClass = computed(() =>
  isSpaciousCards.value
    ? 'text-xl md:text-[26px] font-semibold leading-none tracking-[-0.028em]'
    : 'text-xl md:text-[23px] font-semibold leading-none tracking-[-0.025em]',
)

function getCardPositionClass(index: number): string {
  const count = summaryCardCount.value
  const isLast = index === count - 1
  if (showEarth.value) {
    const classes = ['min-h-[84px] md:min-h-0']
    // 奇数张（>=3）时最后一张横跨整行，彻底避免底部缺角留白
    if (isLast && count >= 3 && count % 2 === 1) {
      classes.push(count === 3 ? 'col-span-2 sm:col-span-1 md:col-span-2' : 'col-span-2 md:col-span-2')
    }
    return classes.join(' ')
  }
  const classes = ['col-span-1 min-h-18 md:min-h-28']
  if (isLast && count >= 3 && count % 2 === 1) {
    classes.push(count === 3 ? 'max-sm:col-span-2' : 'max-sm:col-span-2 sm:col-span-2 xl:col-span-1')
  }
  return classes.join(' ')
}

onMounted(async () => {
  document.addEventListener('click', handleFinanceOutsideClick, true)
  document.addEventListener('keydown', handleFinanceKeydown)
  window.addEventListener('resize', handleFinanceViewportChange)
  window.addEventListener('scroll', handleFinanceViewportChange, true)

  exchangeRateBaseCurrency.value = financeHelper.getStoredFinanceCurrency()
  excludeFreeNodes.value = financeHelper.shouldExcludeFreeNodes()

  const { rates } = await financeHelper.getDailyExchangeRates()
  exchangeRates.value = rates
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleFinanceOutsideClick, true)
  document.removeEventListener('keydown', handleFinanceKeydown)
  window.removeEventListener('resize', handleFinanceViewportChange)
  window.removeEventListener('scroll', handleFinanceViewportChange, true)
})
</script>

<template>
  <div v-if="hasSummaryCards || showEarth" :class="wrapperClass">
    <div v-if="hasSummaryCards" :class="cardGridClass">
      <template v-for="(cardType, idx) in appStore.summaryCards" :key="cardType">
        <!-- 节点状态（在线 / 离线数量） -->
        <CardX
          v-if="cardType === 'nodes'"
          :bordered="false"
          class="group relative overflow-hidden h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div
            class="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full blur-2xl transition-opacity duration-300"
            :class="nodeStatusSummary.offline > 0 ? 'bg-rose-500/12 dark:bg-rose-500/14' : 'bg-emerald-500/10 dark:bg-emerald-500/12'"
          />
          <div class="relative flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.nodeStatus') }}</span>
              <span
                class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] shrink-0 transition-colors duration-200 group-hover:border-glass-border-hover"
                :class="nodeStatusSummary.offline > 0 ? 'text-rose-500/80 dark:text-rose-400/85' : 'text-emerald-600/75 dark:text-emerald-400/80'"
              >
                <Icon icon="tabler:activity" :width="14" :height="14" />
              </span>
            </div>
            <DataTooltip
              as="span" placement="top"
              :content="t('summary.nodeStatusTooltip', { total: nodeStatusSummary.total, rate: nodeStatusSummary.rate })"
              class="min-w-0" content-class="whitespace-pre px-2 py-1 left-0 -translate-x-0 leading-normal"
            >
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`nodes-${summaryTransitionKey}`"
                  class="flex items-baseline gap-1.5 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <div class="flex items-baseline gap-1 min-w-0">
                    <span :class="metricValueClass">
                      {{ nodeStatusSummary.online }}
                    </span>
                    <span class="text-[10.5px] xl:text-[11px] font-medium text-muted-foreground/80 whitespace-nowrap">{{ t('summary.nodeOnlineShort') }}</span>
                  </div>
                  <span class="text-xs font-medium text-muted-foreground/35">/</span>
                  <div class="flex items-baseline gap-1 min-w-0">
                    <span
                      :class="[metricValueClass, nodeStatusSummary.offline > 0 ? 'text-rose-500 dark:text-rose-400' : 'text-muted-foreground/75']"
                    >
                      {{ nodeStatusSummary.offline }}
                    </span>
                    <span class="text-[10.5px] xl:text-[11px] font-medium text-muted-foreground/80 whitespace-nowrap">{{ t('summary.nodeOfflineShort') }}</span>
                  </div>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 内存用量 -->
        <CardX
          v-else-if="cardType === 'memory'"
          :bordered="false"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.memoryUsage') }}</span>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="text-[11px] font-medium tabular-nums text-muted-foreground/80">{{ memoryPercent.toFixed(0) }}%</span>
                <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200">
                  <Icon icon="tabler:cpu-2" :width="14" :height="14" />
                </span>
              </div>
            </div>
            <div class="flex flex-col gap-1.5 min-w-0">
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`memory-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span :class="metricValueClass">
                    {{ formattedMemoryUsed.value }}
                  </span>
                  <span class="text-[10.5px] md:text-[11px] font-medium text-muted-foreground/80 truncate">
                    {{ formattedMemoryUsed.unit }} / {{ formattedMemoryTotal.value }} {{ formattedMemoryTotal.unit }}
                  </span>
                </div>
              </Transition>
              <ProgressThin :percentage="memoryPercent" :status="memoryStatus" :height="3" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
            </div>
          </div>
        </CardX>

        <!-- 硬盘用量 -->
        <CardX
          v-else-if="cardType === 'disk'"
          :bordered="false"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.diskUsage') }}</span>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="text-[11px] font-medium tabular-nums text-muted-foreground/80">{{ diskPercent.toFixed(0) }}%</span>
                <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200">
                  <Icon icon="tabler:server-2" :width="14" :height="14" />
                </span>
              </div>
            </div>
            <div class="flex flex-col gap-1.5 min-w-0">
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`disk-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span :class="metricValueClass">{{ formattedDiskUsed.value }}</span>
                  <span class="text-[10.5px] md:text-[11px] font-medium text-muted-foreground/80 truncate">
                    {{ formattedDiskUsed.unit }} / {{ formattedDiskTotal.value }} {{ formattedDiskTotal.unit }}
                  </span>
                </div>
              </Transition>
              <ProgressThin :percentage="diskPercent" :status="diskStatus" :height="3" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
            </div>
          </div>
        </CardX>

        <!-- 剩余价值 -->
        <div
          v-else-if="cardType === 'finance'"
          :ref="setFinanceTriggerEl"
          class="relative w-full h-full"
          :class="getCardPositionClass(idx)"
          :title="t('summary.financeTitle')"
        >
          <CardX
            :bordered="false"
            class="group h-full cursor-pointer apple-surface apple-surface-interactive rounded-2xl"
            :content-class="cardContentClass" @click="toggleFinanceCard"
          >
            <div class="flex h-full flex-col justify-between gap-1">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.remainingValue') }}</span>
                <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200 shrink-0">
                  <Icon icon="tabler:cash" :width="14" :height="14" />
                </span>
              </div>
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`remaining-value-${summaryTransitionKey}`"
                  class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span :class="metricValueClass">
                    {{ formattedRemainingValue.symbol }}{{ formattedRemainingValue.value }}
                  </span>
                  <span class="block cursor-help truncate text-[11px] font-medium text-muted-foreground/80">
                    {{ formattedRemainingValue.currency }}
                  </span>
                </div>
              </Transition>
            </div>
          </CardX>
          <Teleport to="body">
            <Transition
              enter-active-class="transition-all duration-150 ease-out"
              enter-from-class="opacity-0 scale-95 -translate-y-1"
              enter-to-class="opacity-100 scale-100 translate-y-0"
              leave-active-class="transition-all duration-100 ease-in"
              leave-from-class="opacity-100 scale-100 translate-y-0"
              leave-to-class="opacity-0 scale-95 -translate-y-1"
            >
              <div
                v-if="openFinanceCard"
                :ref="setFinancePopupEl"
                class="fixed z-50"
                :style="financePopupStyle"
              >
                <CardX
                  :bordered="false"
                  class="group apple-popover rounded-2xl transition-all"
                  content-class="!p-4" @click="openFinanceCard = false"
                >
                  <div class="flex min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto">
                    <div class="shrink-0 grid grid-cols-3 gap-2">
                      <div v-for="item in financeSummaryItems" :key="item.key" class="min-w-0">
                        <div class="flex items-center text-[11px] font-medium text-muted-foreground/85">
                          {{ item.label }}
                        </div>
                        <div class="flex min-w-0 mt-1 items-baseline truncate tabular-nums">
                          <span class="shrink-0 text-xs mr-0.5 font-semibold leading-none text-muted-foreground">
                            {{ item.symbol }}
                          </span>
                          <span class="text-sm md:text-lg font-semibold leading-none tracking-[-0.02em]">
                            {{ item.value }}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div class="shrink-0 flex flex-col gap-1.5 border-t border-border/60 pt-2.5">
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1 text-[11px] font-medium text-muted-foreground/85">
                          {{ t('summary.exchangeRates') }}
                        </div>
                        <select
                          :value="exchangeRateBaseCurrency"
                          class="shrink-0 rounded-full border border-glass-border bg-background/70 px-2 py-0.5 text-[10px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus:text-foreground"
                          :aria-label="t('summary.switchBaseCurrency')" @click.stop @change.stop="setExchangeRateBaseCurrency"
                        >
                          <option v-for="currency in financeRateCurrencies" :key="currency" :value="currency">
                            {{ currency }}
                          </option>
                        </select>
                      </div>
                      <div class="grid grid-cols-2 gap-y-1 gap-x-4 tabular-nums">
                        <div
                          v-for="row in exchangeRateRows" :key="row.currency"
                          class="text-[11px] flex items-center justify-between"
                        >
                          <span class="text-muted-foreground">
                            {{ row.currency }}
                          </span>
                          <span>
                            {{ row.targetSymbol }}{{ row.rate }}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardX>
              </div>
            </Transition>
          </Teleport>
        </div>

        <!-- 累计流量 -->
        <CardX
          v-else-if="cardType === 'traffic'"
          :bordered="false"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.totalTraffic') }}</span>
              <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200 shrink-0">
                <Icon icon="tabler:arrows-up-down" :width="14" :height="14" />
              </span>
            </div>
            <DataTooltip
              as="span" placement="top"
              :content="`↑ ${formattedTrafficUp.value} ${formattedTrafficUp.unit}\n↓ ${formattedTrafficDown.value} ${formattedTrafficDown.unit}`"
              class="min-w-0" content-class="whitespace-pre px-2 py-1 left-0 -translate-x-0 leading-normal"
            >
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`traffic-${summaryTransitionKey}`" class="flex flex-col gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <div class="flex items-baseline gap-1 min-w-0">
                    <span class="inline-block" :class="metricValueClass">
                      {{ totalTrafficTooltip.value }}
                    </span>
                    <span class="inline-block text-[11px] font-medium text-muted-foreground/80">
                      {{ totalTrafficTooltip.unit }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1.5 text-[10px] font-medium leading-none truncate">
                    <span class="text-emerald-600/85 dark:text-emerald-400/85 truncate">↑ {{ formattedTrafficUp.value }} {{ formattedTrafficUp.unit }}</span>
                    <span class="text-muted-foreground/35 shrink-0">·</span>
                    <span class="text-sky-600/85 dark:text-sky-400/85 truncate">↓ {{ formattedTrafficDown.value }} {{ formattedTrafficDown.unit }}</span>
                  </div>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 实时上行 -->
        <CardX
          v-else-if="cardType === 'speedUp'"
          :bordered="false"
          class="group relative overflow-hidden h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-emerald-500/10 dark:bg-emerald-500/12 blur-2xl" />
          <div class="relative flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.speedUp') }}</span>
              <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-600/80 dark:text-emerald-400/85 group-hover:text-emerald-500 group-hover:border-emerald-500/35 transition-colors duration-200 shrink-0">
                <Icon icon="tabler:chevrons-up" :width="14" :height="14" />
              </span>
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`speed-up-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span :class="metricValueClass">{{ formattedSpeedUp.value }}</span>
                <span class="text-[11px] font-medium text-emerald-600/85 dark:text-emerald-400/85">{{ formattedSpeedUp.unit }}</span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 实时下行 -->
        <CardX
          v-else-if="cardType === 'speedDown'"
          :bordered="false"
          class="group relative overflow-hidden h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-sky-500/10 dark:bg-sky-500/12 blur-2xl" />
          <div class="relative flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.speedDown') }}</span>
              <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/[0.07] text-sky-600/80 dark:text-sky-400/85 group-hover:text-sky-500 group-hover:border-sky-500/35 transition-colors duration-200 shrink-0">
                <Icon icon="tabler:chevrons-down" :width="14" :height="14" />
              </span>
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`speed-down-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span :class="metricValueClass">
                  {{ formattedSpeedDown.value }}
                </span>
                <span class="text-[11px] font-medium text-sky-600/85 dark:text-sky-400/85">{{ formattedSpeedDown.unit }}</span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 连接数 -->
        <CardX
          v-else-if="cardType === 'connections'"
          :bordered="false"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.connections') }}</span>
              <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200 shrink-0">
                <Icon icon="tabler:network" :width="14" :height="14" />
              </span>
            </div>
            <DataTooltip
              as="span" placement="top"
              :content="`TCP: ${totalConnections.tcp.toLocaleString(appStore.lang)}\nUDP: ${totalConnections.udp.toLocaleString(appStore.lang)}`"
              class="min-w-0" content-class="whitespace-pre px-2 py-1 left-0 -translate-x-0 leading-normal"
            >
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`connections-${summaryTransitionKey}`" class="flex flex-col gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <div class="flex items-baseline gap-1 min-w-0">
                    <span :class="metricValueClass">
                      {{ formatNumber(totalConnections.total) }}
                    </span>
                    <span class="text-[10.5px] font-medium text-muted-foreground/75">TCP+UDP</span>
                  </div>
                  <div class="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground/75 leading-none truncate">
                    <span class="truncate">TCP {{ formatNumber(totalConnections.tcp) }}</span>
                    <span class="text-muted-foreground/35 shrink-0">·</span>
                    <span class="truncate">UDP {{ formatNumber(totalConnections.udp) }}</span>
                  </div>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 地区分布（简洁纯数字，不放国旗） -->
        <CardX
          v-else-if="cardType === 'regions'"
          :bordered="false"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          :class="getCardPositionClass(idx)"
          :content-class="cardContentClass"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ t('summary.regions') }}</span>
              <span class="inline-flex size-6.5 items-center justify-center rounded-lg border border-glass-border/80 bg-foreground/[0.035] dark:bg-white/[0.045] text-muted-foreground/65 group-hover:text-foreground/85 group-hover:border-glass-border-hover transition-colors duration-200 shrink-0">
                <Icon icon="tabler:map-pin" :width="14" :height="14" />
              </span>
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`regions-${summaryTransitionKey}`"
                  class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span :class="metricValueClass">
                    {{ regionSummary }}
                  </span>
                  <span class="text-[11px] font-medium text-muted-foreground/80">
                    {{ regionSummary === 1 ? t('summary.regionUnitSingular') : t('summary.regionUnitPlural') }}
                  </span>
                </div>
              </Transition>
            </div>
          </div>
        </CardX>
      </template>
    </div>

    <div v-if="showEarth" :class="mapContainerClass">
      <NodeEarthGlobe :nodes="globeNodes" />
    </div>
  </div>
</template>

<style scoped>
.metric-switch-enter-active,
.metric-switch-leave-active {
  transition:
    opacity 160ms ease,
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 180ms ease;
}

.metric-switch-enter-active {
  transition-delay: var(--metric-switch-delay, 0ms);
}

.metric-switch-enter-from {
  opacity: 0;
  transform: translateY(6px);
  filter: blur(3px);
}

.metric-switch-leave-to {
  opacity: 0;
  transform: translateY(-4px);
  filter: blur(2px);
}

@media (prefers-reduced-motion: reduce) {
  .metric-switch-enter-active,
  .metric-switch-leave-active {
    transition: none;
    transition-delay: 0ms;
  }

  .metric-switch-enter-from,
  .metric-switch-leave-to {
    opacity: 1;
    transform: none;
    filter: none;
  }
}
</style>

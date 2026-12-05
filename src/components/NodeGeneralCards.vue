<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import NodeEarthGlobe from '@/components/NodeEarthGlobe.vue'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { getCountryCodeFromRegion } from '@/utils/geoHelper'
import { formatBytesPerSecondSplit, formatBytesSplit } from '@/utils/helper'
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
const formattedDiskUsed = computed(() => formatBytesSplit(totalDisk.value.used, appStore.byteDecimals))
const formattedDiskTotal = computed(() => formatBytesSplit(totalDisk.value.total, appStore.byteDecimals))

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
const wrapperClass = computed(() => showEarth.value
  ? 'p-4 grid grid-cols-1 md:grid-cols-[348px_minmax(0,1fr)] lg:grid-cols-[392px_minmax(0,1fr)] xl:grid-cols-[432px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)] gap-3 h-auto items-stretch'
  : 'p-4 grid grid-cols-1 gap-2 h-auto')
const mapContainerClass = 'w-full h-[220px] sm:h-[280px] md:h-[388px] lg:h-[436px] xl:h-[476px] 2xl:h-[508px]'
const cardGridClass = computed(() => showEarth.value
  ? 'w-full md:h-[388px] lg:h-[436px] xl:h-[476px] 2xl:h-[508px] grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 md:grid-rows-4 gap-2'
  : 'col-span-1 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2')

function getCardPositionClass(): string {
  if (showEarth.value)
    return 'min-h-[84px] md:min-h-0'
  return 'col-span-1 min-h-18 md:min-h-28'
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
  <div :class="wrapperClass">
    <div :class="cardGridClass">
      <template v-for="(cardType, idx) in appStore.summaryCards" :key="cardType">
        <!-- 节点状态（在线 / 离线数量） -->
        <CardX
          v-if="cardType === 'nodes'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.nodeStatus') }}</span>
              <Icon
                icon="tabler:activity" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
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
                    <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                      {{ nodeStatusSummary.online }}
                    </span>
                    <span class="text-[10px] xl:text-xs font-medium text-muted-foreground whitespace-nowrap">{{ t('summary.nodeOnlineShort') }}</span>
                  </div>
                  <span class="text-xs font-medium text-muted-foreground/45">/</span>
                  <div class="flex items-baseline gap-1 min-w-0">
                    <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                      {{ nodeStatusSummary.offline }}
                    </span>
                    <span class="text-[10px] xl:text-xs font-medium text-muted-foreground whitespace-nowrap">{{ t('summary.nodeOfflineShort') }}</span>
                  </div>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 内存用量 -->
        <CardX
          v-else-if="cardType === 'memory'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.memoryUsage') }}</span>
              <Icon
                icon="tabler:cpu-2" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`memory-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                  {{ formattedMemoryUsed.value }}
                </span>
                <span class="text-[10px] md:text-xs font-medium text-muted-foreground truncate">
                  {{ formattedMemoryUsed.unit }} / {{ formattedMemoryTotal.value }} {{ formattedMemoryTotal.unit }}
                </span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 硬盘用量 -->
        <CardX
          v-else-if="cardType === 'disk'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.diskUsage') }}</span>
              <Icon
                icon="tabler:server-2" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`disk-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">{{ formattedDiskUsed.value
                }}</span>
                <span class="text-[10px] md:text-xs font-medium text-muted-foreground truncate">
                  {{ formattedDiskUsed.unit }} / {{ formattedDiskTotal.value }} {{ formattedDiskTotal.unit }}
                </span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 剩余价值 -->
        <div
          v-else-if="cardType === 'finance'"
          :ref="setFinanceTriggerEl"
          class="relative w-full h-full"
          :class="getCardPositionClass()"
          :title="t('summary.financeTitle')"
        >
          <CardX
            hoverable
            class="group h-full cursor-pointer backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
            content-class="h-full !p-3" @click="toggleFinanceCard"
          >
            <div class="flex h-full flex-col justify-between gap-1">
              <div class="flex items-start justify-between">
                <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.remainingValue') }}</span>
                <Icon
                  icon="tabler:cash" :width="20" :height="20"
                  class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
                />
              </div>
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`remaining-value-${summaryTransitionKey}`"
                  class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                    {{ formattedRemainingValue.symbol }}{{ formattedRemainingValue.value }}
                  </span>
                  <span class="block cursor-help truncate text-[11px] md:text-xs font-medium text-muted-foreground">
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
                  hoverable
                  class="group bg-popover/90 rounded-lg shadow-xl border-none backdrop-blur-xl backdrop-saturate-150 ring-1 ring-glass-border-strong transition-all"
                  content-class="!p-4" @click="openFinanceCard = false"
                >
                  <div class="flex min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto">
                    <div class="shrink-0 grid grid-cols-3 gap-2">
                      <div v-for="item in financeSummaryItems" :key="item.key" class="min-w-0">
                        <div class="flex items-center text-xs font-medium text-muted-foreground">
                          {{ item.label }}
                        </div>
                        <div class="flex min-w-0 mt-1 items-baseline truncate tabular-nums">
                          <span class="shrink-0 text-xs mr-0.5 font-semibold leading-none text-muted-foreground">
                            {{ item.symbol }}
                          </span>
                          <span class="text-sm md:text-lg font-bold leading-none tracking-tight">
                            {{ item.value }}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div class="shrink-0 flex flex-col gap-1.5 border-t border-border/50 pt-2.5">
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1 text-xs font-medium tracking-wider text-muted-foreground">
                          {{ t('summary.exchangeRates') }}
                        </div>
                        <select
                          :value="exchangeRateBaseCurrency"
                          class="shrink-0 rounded-sm border border-border/70 bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus:text-foreground"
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
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.totalTraffic') }}</span>
              <Icon
                icon="tabler:download" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <DataTooltip
              as="span" placement="top"
              :content="`↑ ${formattedTrafficUp.value} ${formattedTrafficUp.unit}\n↓ ${formattedTrafficDown.value} ${formattedTrafficDown.unit}`"
              class="min-w-0" content-class="whitespace-pre px-2 py-1 left-0 -translate-x-0 leading-normal"
            >
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`traffic-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span class="inline-block text-lg md:text-2xl font-bold leading-none tracking-tight">
                    {{ totalTrafficTooltip.value }}
                  </span>
                  <span class="inline-block text-[11px] md:text-xs font-medium text-muted-foreground">
                    {{ totalTrafficTooltip.unit }}
                  </span>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 实时上行 -->
        <CardX
          v-else-if="cardType === 'speedUp'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.speedUp') }}</span>
              <Icon
                icon="tabler:chevrons-up" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`speed-up-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">{{ formattedSpeedUp.value
                }}</span>
                <span class="text-[11px] md:text-xs font-medium text-muted-foreground">{{ formattedSpeedUp.unit }}</span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 实时下行 -->
        <CardX
          v-else-if="cardType === 'speedDown'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.speedDown') }}</span>
              <Icon
                icon="tabler:chevrons-down" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <Transition v-bind="metricSwitchTransitionProps">
              <div
                :key="`speed-down-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                :style="getMetricSwitchStyle(idx)"
              >
                <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                  {{ formattedSpeedDown.value }}
                </span>
                <span class="text-[11px] md:text-xs font-medium text-muted-foreground">{{ formattedSpeedDown.unit
                }}</span>
              </div>
            </Transition>
          </div>
        </CardX>

        <!-- 连接数 -->
        <CardX
          v-else-if="cardType === 'connections'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.connections') }}</span>
              <Icon
                icon="tabler:network" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <DataTooltip
              as="span" placement="top"
              :content="`TCP: ${totalConnections.tcp.toLocaleString(appStore.lang)}\nUDP: ${totalConnections.udp.toLocaleString(appStore.lang)}`"
              class="min-w-0" content-class="whitespace-pre px-2 py-1 left-0 -translate-x-0 leading-normal"
            >
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`connections-${summaryTransitionKey}`" class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                    {{ formatNumber(totalConnections.total) }}
                  </span>
                  <span class="text-[11px] md:text-xs font-medium text-muted-foreground">TCP+UDP</span>
                </div>
              </Transition>
            </DataTooltip>
          </div>
        </CardX>

        <!-- 地区分布 -->
        <CardX
          v-else-if="cardType === 'regions'"
          hoverable
          class="group h-full backdrop-blur-xl backdrop-saturate-150 bg-background/40 border-none hover:bg-background/60 ring-1 ring-glass-border hover:ring-glass-border-hover shadow-sm rounded-lg transition-all glass-hover-blur"
          :class="getCardPositionClass()"
          content-class="h-full !p-3"
        >
          <div class="flex h-full flex-col justify-between gap-1">
            <div class="flex items-start justify-between">
              <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ t('summary.regions') }}</span>
              <Icon
                icon="tabler:map-pin" :width="20" :height="20"
                class="text-slate-500/20 group-hover:text-slate-500 transition-colors"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1">
              <Transition v-bind="metricSwitchTransitionProps">
                <div
                  :key="`regions-${summaryTransitionKey}`"
                  class="flex items-baseline gap-1 min-w-0 tabular-nums"
                  :style="getMetricSwitchStyle(idx)"
                >
                  <span class="text-lg md:text-2xl font-bold leading-none tracking-tight">
                    {{ regionSummary }}
                  </span>
                  <span class="text-[11px] md:text-xs font-medium text-muted-foreground">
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

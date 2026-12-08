<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { computed } from 'vue'
import PingBars from '@/components/PingBars.vue'
import { Badge } from '@/components/ui/badge'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { ProgressThin } from '@/components/ui/progress-thin'
import { useNodePingDisplay } from '@/composables/useNodePingDisplay'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig, formatDateTime, formatRelativeTime, formatUptimeWithFormat, getStatus } from '@/utils/helper'
import { useI18n } from '@/utils/i18n'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionCode, getRegionDisplayName } from '@/utils/regionHelper'
import { buildPriceTags, getExpireStatus, hasIPv4, hasIPv6, parseTags } from '@/utils/tagHelper'

const props = defineProps<{ node: NodeData }>()

const emit = defineEmits<{ click: [] }>()

type NodePing = NonNullable<NodeData['ping']>[string]

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()

const networkProviders = computed(() => [
  { key: 'telecom', label: t('node.providerTelecom'), fullName: t('node.providerTelecomFull'), keywords: ['电信', 'telecom', 'chinatelecom', 'china telecom'] },
  { key: 'unicom', label: t('node.providerUnicom'), fullName: t('node.providerUnicomFull'), keywords: ['联通', 'unicom', 'chinaunicom', 'china unicom'] },
  { key: 'mobile', label: t('node.providerMobile'), fullName: t('node.providerMobileFull'), keywords: ['移动', 'mobile', 'chinamobile', 'china mobile'] },
])
const previewAddressFamilies = import.meta.env.DEV && typeof window !== 'undefined'
  ? new URLSearchParams(window.location.search).get('previewAddressFamilies')
  : null
const previewAddressFamily = computed(() => {
  if (previewAddressFamilies !== 'demo')
    return null
  const nodeIndex = nodesStore.nodes.findIndex(node => node.uuid === props.node.uuid)
  return ['both', 'ipv4', 'ipv6'][Math.max(0, nodeIndex) % 3]
})
const showIPv4 = computed(() => hasIPv4(props.node.ipv4)
  || appStore.addressFamilyFlags[props.node.uuid]?.ipv4 === true
  || previewAddressFamily.value === 'both'
  || previewAddressFamily.value === 'ipv4')
const showIPv6 = computed(() => hasIPv6(props.node.ipv6)
  || appStore.addressFamilyFlags[props.node.uuid]?.ipv6 === true
  || previewAddressFamily.value === 'both'
  || previewAddressFamily.value === 'ipv6')

const formatBytes = (bytes: number) => formatBytesWithConfig(bytes, appStore.byteDecimals)
function formatCompactBytes(bytes: number) {
  const formatted = formatBytes(bytes)
  const separator = formatted.indexOf(' ')
  if (separator < 0)
    return formatted.replaceAll(' ', '')

  const numericText = formatted.slice(0, separator)
  const unit = formatted.slice(separator + 1)
  const numericValue = Number(numericText)
  if (!Number.isFinite(numericValue) || !unit)
    return formatted.replaceAll(' ', '')

  const value = numericValue >= 1000 ? String(Math.round(numericValue)) : numericText
  return `${value}${unit}`
}
const formatBytesPerSecond = (bytes: number) => formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals)
function formatCompactBytesPerSecond(bytes: number) {
  const formatted = formatBytesPerSecond(bytes)
  if (!formatted.endsWith('/s'))
    return formatted.replaceAll(' ', '')

  const valueAndUnit = formatted.slice(0, -2)
  const separator = valueAndUnit.indexOf(' ')
  if (separator < 0)
    return formatted.replaceAll(' ', '')

  const numericText = valueAndUnit.slice(0, separator)
  const unit = valueAndUnit.slice(separator + 1)
  const numericValue = Number(numericText)
  if (!Number.isFinite(numericValue) || !unit)
    return formatted.replaceAll(' ', '')

  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const unitIndex = units.indexOf(unit)
  const nextUnit = units[unitIndex + 1]
  if (numericValue >= 1000 && nextUnit) {
    const nextValue = numericValue / 1024
    return `${Number(nextValue.toFixed(1))}${nextUnit}/s`
  }

  const value = numericValue >= 100 ? String(Math.round(numericValue)) : numericText
  return `${value}${unit}/s`
}
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'hour', appStore.lang)
function formatOnlineTime(seconds: number) {
  const uptime = formatUptimeWithFormat(seconds, 'day', appStore.lang)
  return appStore.lang === 'zh-CN'
    ? `在线${uptime.replaceAll(' ', '')}`
    : `Up ${uptime}`
}
const regionLang = computed<'zh' | 'en'>(() => appStore.lang === 'zh-CN' ? 'zh' : 'en')
const offlineTime = computed(() => formatDateTime(props.node.time))

const cpuStatus = computed(() => getStatus(props.node.cpu ?? 0))
const memPercentage = computed(() => (props.node.ram ?? 0) / (props.node.mem_total || 1) * 100)
const memStatus = computed(() => getStatus(memPercentage.value))
const diskPercentage = computed(() => (props.node.disk ?? 0) / (props.node.disk_total || 1) * 100)
const diskStatus = computed(() => getStatus(diskPercentage.value))

function showTrafficProgress(node: NodeData): boolean {
  return node.traffic_limit > 0
}

const trafficUsedPercentage = computed(() => {
  if (props.node.traffic_limit <= 0)
    return 0
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = props.node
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
  return Math.min((used / props.node.traffic_limit) * 100, 100)
})

const trafficUsed = computed(() => {
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = props.node
  switch (traffic_limit_type) {
    case 'up': return net_total_up
    case 'down': return net_total_down
    case 'min': return Math.min(net_total_up, net_total_down)
    case 'max': return Math.max(net_total_up, net_total_down)
    case 'sum':
    default: return net_total_up + net_total_down
  }
})

const priceTags = computed(() => buildPriceTags(props.node, appStore.lang))
const remainingText = computed(() => priceTags.value[0]?.text ?? t('node.remainingFallback'))
const priceText = computed(() => priceTags.value[1]?.text ?? '')
const remainingCompactText = computed(() => {
  const text = remainingText.value
  if (appStore.lang === 'zh-CN')
    return (text.startsWith('剩余 ') ? text.slice('剩余 '.length) : text).replaceAll(' ', '')

  const suffix = ' days left'
  return text.endsWith(suffix) ? `${text.slice(0, -suffix.length)}d` : text
})
const remainingHeaderText = computed(() => {
  if (appStore.lang !== 'zh-CN')
    return remainingCompactText.value

  return ['长期', '已过期'].includes(remainingCompactText.value)
    ? remainingCompactText.value
    : `剩余${remainingCompactText.value}`
})
const remainingValueText = computed(() => {
  const { price, expired_at: expiredAt, billing_cycle: billingCycle, currency } = props.node
  const priceValue = Number(price)
  const cycleDays = Number(billingCycle)
  if (!Number.isFinite(priceValue) || priceValue <= 0 || !expiredAt)
    return ''

  const expiry = new Date(expiredAt).getTime()
  const remainingMs = expiry - Date.now()
  if (!Number.isFinite(expiry) || remainingMs <= 0 || !Number.isFinite(cycleDays) || cycleDays <= 0)
    return `${financeHelper.CURRENCY_SYMBOLS[financeHelper.normalizeCurrency(currency)]}0.00`

  // Keep the remaining value in the node's original currency, so no exchange-rate request is needed per card.
  const amount = getExpireStatus(expiredAt) === 'long_term'
    ? priceValue
    : priceValue * remainingMs / (cycleDays * 24 * 60 * 60 * 1000)
  const symbol = financeHelper.CURRENCY_SYMBOLS[financeHelper.normalizeCurrency(currency)]
  return `${symbol}${new Intl.NumberFormat(appStore.lang, { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(amount)}`
})
const hasFinanceSummary = computed(() => Boolean(props.node.expired_at || priceText.value))
const expireStatus = computed(() => getExpireStatus(props.node.expired_at))
const financeGroupPillClass = computed(() => {
  if (!props.node.expired_at)
    return 'border-glass-border bg-foreground/[0.035] dark:bg-white/[0.045]'
  if (expireStatus.value === 'expired' || expireStatus.value === 'critical')
    return 'border-rose-500/35 bg-rose-500/[0.09]'
  if (expireStatus.value === 'warning')
    return 'border-amber-500/35 bg-amber-500/[0.09]'
  return 'border-glass-border bg-foreground/[0.035] dark:bg-white/[0.045]'
})
const remainingAccentClass = computed(() => {
  if (!props.node.expired_at)
    return 'text-muted-foreground'
  if (expireStatus.value === 'expired' || expireStatus.value === 'critical')
    return 'text-rose-600 dark:text-rose-400 font-semibold'
  if (expireStatus.value === 'warning')
    return 'text-amber-600 dark:text-amber-400 font-semibold'
  return 'text-muted-foreground'
})
const trafficStatus = computed(() => showTrafficProgress(props.node) ? getStatus(trafficUsedPercentage.value) : 'success')
const metricColumnCount = computed(() => Number(appStore.showNodeConnections) + 2)

const isPinned = computed(() => appStore.isNodePinned(props.node.uuid))
const offlineRelative = computed(() => formatRelativeTime(props.node.time, appStore.lang))

const customTags = computed(() => parseTags(props.node.tags).map(t => t.text))

const providerPings = computed(() => {
  const pingEntries = Object.entries(props.node.ping ?? {})

  return networkProviders.value.map((provider) => {
    const match = pingEntries.find(([, ping]) => {
      const name = String(ping.name ?? '').toLowerCase()
      return provider.keywords.some(keyword => name.includes(keyword))
    })
    const taskId = match ? Number(match[0]) : null

    return {
      ...provider,
      taskId: Number.isSafeInteger(taskId) ? taskId : null,
      stats: match?.[1] ?? null,
    }
  })
})

const hasProviderPing = computed(() => providerPings.value.some(provider => provider.stats !== null))

const providerPingDisplays = [
  useNodePingDisplay(() => props.node.uuid, {
    taskId: () => providerPings.value[0]?.taskId ?? null,
  }),
  useNodePingDisplay(() => props.node.uuid, {
    taskId: () => providerPings.value[1]?.taskId ?? null,
  }),
  useNodePingDisplay(() => props.node.uuid, {
    taskId: () => providerPings.value[2]?.taskId ?? null,
  }),
] as const

function formatProviderLatency(ping: NodePing | null): string {
  if (!ping)
    return '-'

  const latency = Number.isFinite(ping.avg) && ping.avg >= 0 ? ping.avg : ping.latest
  if (!Number.isFinite(latency) || latency < 0)
    return t('node.packetLoss')
  return `${Math.round(latency)} ms`
}

function formatProviderLoss(ping: NodePing | null): string {
  if (!ping || !Number.isFinite(ping.loss))
    return '-'
  return `${ping.loss.toFixed(1)}%`
}

function getProviderFallbackBars(provider: typeof providerPings.value[number], metric: 'latency' | 'loss') {
  const ping = provider.stats
  const value = metric === 'latency'
    ? ping && Number.isFinite(ping.avg) && ping.avg >= 0 ? ping.avg : null
    : ping && Number.isFinite(ping.loss) ? ping.loss : null
  const className = value === null
    ? 'bg-muted-foreground/10'
    : metric === 'latency'
      ? value <= 60
        ? 'bg-emerald-600/90'
        : value <= 100
          ? 'bg-green-400/80'
          : value <= 160
            ? 'bg-lime-400/80'
            : value <= 200
              ? 'bg-yellow-400/80'
              : 'bg-rose-500/80'
      : value <= 1
        ? 'bg-emerald-600/90'
        : value <= 3
          ? 'bg-green-400/90'
          : value <= 6
            ? 'bg-lime-400/90'
            : value <= 9
              ? 'bg-yellow-400/90'
              : 'bg-rose-500/80'

  return Array.from({ length: 12 }, (_, index) => ({
    key: `${provider.label}-${metric}-${index}`,
    className,
    tooltip: metric === 'latency'
      ? `${provider.label} ${formatProviderLatency(ping)}`
      : `${provider.label} ${formatProviderLoss(ping)}`,
  }))
}

function getProviderHistoryBars(provider: typeof providerPings.value[number], providerIndex: number, metric: 'latency' | 'loss') {
  const display = providerPingDisplays[providerIndex]
  if (display?.pingStats.hasData.value)
    return metric === 'latency' ? display.latencyRenderBars.value : display.lossRenderBars.value

  return getProviderFallbackBars(provider, metric)
}

const isCompact = computed(() => appStore.cardDensity === 'compact')

// 点标签直接筛选同标签节点（再点一次取消）
function filterByTag(tag: string) {
  appStore.nodeSearchText = appStore.nodeSearchText === tag ? '' : tag
}

function hasRegion(region: string | null | undefined): boolean {
  return Boolean(region?.trim())
}
</script>

<template>
  <CardX
    :bordered="false"
    tabindex="0"
    class="node-card apple-surface apple-surface-interactive w-full cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
    :class="[!props.node.online && 'apple-surface-offline']"
    :header-class="`max-md:px-3 max-md:py-2.5 ${isCompact ? 'md:px-3 md:py-2' : ''}`"
    :content-class="`max-md:p-3 max-md:pt-0 ${isCompact ? 'md:p-3 md:pt-0' : ''}`"
    @click="emit('click')"
    @keydown.enter.self="emit('click')"
  >
    <template #header>
      <div class="flex gap-2 min-w-0 items-center">
        <DataTooltip
          placement="right"
          :content="formatUptime(props.node.uptime ?? 0)"
          class="size-2 rounded-full"
          :class="[props.node.online ? 'bg-emerald-500 shadow-[0_0_7px_rgba(16,185,129,0.55)]' : 'bg-rose-500 shadow-[0_0_7px_rgba(244,63,94,0.55)]']"
          content-class="whitespace-nowrap"
        >
          <div
            class="animate-ping absolute inset-0 rounded-full opacity-50"
            :class="[props.node.online ? 'bg-emerald-500' : 'bg-rose-500']"
          />
        </DataTooltip>
        <div class="flex min-w-0 flex-1 items-center gap-1">
          <span class="min-w-0 truncate text-sm font-semibold tracking-[-0.015em] leading-none">{{ props.node.name }}</span>
          <span v-if="showIPv4" :title="t('node.ipv4Available')" class="shrink-0 rounded-full border border-sky-500/25 bg-sky-500/14 px-1.5 py-0.5 text-[9px] font-medium leading-none text-sky-700 dark:text-sky-300">v4</span>
          <span v-if="showIPv6" :title="t('node.ipv6Available')" class="shrink-0 rounded-full border border-violet-500/25 bg-violet-500/14 px-1.5 py-0.5 text-[9px] font-medium leading-none text-violet-700 dark:text-violet-300">v6</span>
        </div>
      </div>
    </template>

    <template #header-extra>
      <div class="flex gap-2 items-center">
        <button
          type="button" :aria-label="isPinned ? t('node.unpin') : t('node.pin')" :title="isPinned ? t('node.unpin') : t('node.pin')"
          class="flex items-center transition-colors"
          :class="isPinned ? 'text-amber-400' : 'text-muted-foreground/40 hover:text-amber-400'"
          @click.stop="appStore.togglePinnedNode(props.node.uuid)"
        >
          <Icon :icon="isPinned ? 'tabler:star-filled' : 'tabler:star'" width="14" height="14" />
        </button>
        <img :src="getOSImage(props.node.os)" :alt="getOSName(props.node.os)" class="size-4">
        <img
          v-if="hasRegion(props.node.region)" :src="`/images/flags/${getRegionCode(props.node.region)}.svg`"
          :alt="getRegionDisplayName(props.node.region, regionLang)" class="size-5 shrink-0 rounded-[4px] ring-1 ring-black/8 dark:ring-white/12"
        >
      </div>
    </template>

    <template #default>
      <div class="flex flex-col gap-1.5">
        <div
          v-if="appStore.showNodeUptime || priceText || hasFinanceSummary"
          class="flex flex-wrap items-center gap-1.5 overflow-hidden text-[10.5px] text-muted-foreground leading-none"
        >
          <span
            v-if="appStore.showNodeUptime"
            class="inline-flex max-w-full shrink-0 items-center gap-1 truncate rounded-full border border-glass-border bg-foreground/[0.035] dark:bg-white/[0.045] px-2 py-0.5 font-medium tabular-nums"
          >
            <Icon icon="tabler:clock" width="10" height="10" class="shrink-0 opacity-65" />
            <span>{{ formatOnlineTime(props.node.uptime ?? 0) }}</span>
          </span>
          <span
            v-if="priceText || hasFinanceSummary"
            class="inline-flex max-w-full min-w-0 items-center gap-1 truncate rounded-full border px-2 py-0.5 font-medium tabular-nums"
            :class="financeGroupPillClass"
          >
            <span v-if="priceText" class="shrink-0">{{ priceText }}</span>
            <span v-if="priceText && hasFinanceSummary" class="opacity-35 shrink-0">·</span>
            <span
              v-if="hasFinanceSummary && remainingValueText"
              class="shrink-0 text-foreground/80"
              :title="t('node.remainingValueTitle', { value: remainingValueText })"
            >{{ remainingValueText }}</span>
            <span v-if="hasFinanceSummary && remainingValueText" class="opacity-35 shrink-0">·</span>
            <span
              v-if="hasFinanceSummary"
              class="truncate"
              :class="remainingAccentClass"
              :title="remainingText"
            >{{ remainingHeaderText }}</span>
          </span>
        </div>
        <div class="relative flex flex-col gap-1.5">
          <div
            v-if="!props.node.online"
            class="absolute inset-0 flex items-center justify-center z-1 pointer-events-none px-3" aria-hidden="true"
          >
            <div class="apple-offline-badge flex flex-col items-center gap-0.5 rounded-2xl px-3.5 py-2 text-center max-w-full">
              <div class="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                <span class="size-1.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_6px_rgba(244,63,94,0.65)]" />
                <span class="truncate">{{ t('common.offline') }}{{ offlineRelative !== '-' ? ` · ${offlineRelative}` : '' }}</span>
              </div>
              <div class="text-[10.5px] font-medium text-muted-foreground tabular-nums">
                {{ offlineTime }}
              </div>
            </div>
          </div>
          <div class="flex flex-col gap-1.5 transition-[filter,opacity] duration-200" :class="[!props.node.online ? 'blur-[2px] opacity-40' : '']">
            <div class="gap-x-3 gap-y-2 grid grid-cols-2">
              <!-- CPU -->
              <div class="flex flex-col gap-0.5">
                <div class="w-full text-[11px] font-medium flex flex-row items-center justify-between">
                  <span class="text-muted-foreground/85">
                    {{ t('node.cpu') }}
                  </span>
                  <span class="text-[11px] font-semibold tabular-nums tracking-tight text-foreground">{{ (props.node.cpu ?? 0).toFixed(1) }}%</span>
                </div>
                <ProgressThin :percentage="props.node.cpu ?? 0" :status="cpuStatus" :height="4" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
                <div class="text-[10px] text-muted-foreground/80 tabular-nums tracking-tight truncate">
                  {{ props.node.load.toFixed(2) ?? 0 }}, {{ props.node.load5.toFixed(2) ?? 0 }}, {{
                    props.node.load15.toFixed(2) ?? 0 }} ({{ props.node.cpu_cores }}c)
                </div>
              </div>

              <!-- 内存 -->
              <div class="flex flex-col gap-0.5">
                <div class="w-full text-[11px] font-medium flex flex-row items-center justify-between">
                  <span class="text-muted-foreground/85">
                    {{ t('node.memory') }}
                  </span>
                  <span class="text-[11px] font-semibold tabular-nums tracking-tight text-foreground">{{ memPercentage.toFixed(1) }}%</span>
                </div>
                <ProgressThin :percentage="memPercentage" :status="memStatus" :height="4" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
                <div class="text-[10px] text-muted-foreground/80 tabular-nums tracking-tight truncate">
                  {{ formatBytes(props.node.ram ?? 0) }} / {{ formatBytes(props.node.mem_total ?? 0) }}
                </div>
              </div>

              <!-- 硬盘 -->
              <div class="flex flex-col gap-0.5">
                <div class="w-full text-[11px] font-medium flex flex-row items-center justify-between">
                  <span class="text-muted-foreground/85">
                    {{ t('node.disk') }}
                  </span>
                  <span class="text-[11px] font-semibold tabular-nums tracking-tight text-foreground">{{ diskPercentage.toFixed(1) }}%</span>
                </div>
                <ProgressThin :percentage="diskPercentage" :status="diskStatus" :height="4" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
                <div class="text-[10px] text-muted-foreground/80 tabular-nums tracking-tight truncate">
                  {{ formatBytes(props.node.disk ?? 0) }} / {{ formatBytes(props.node.disk_total ?? 0) }}
                </div>
              </div>

              <!-- 流量进度条 -->
              <div class="flex flex-col gap-0.5">
                <div class="w-full text-[11px] font-medium flex flex-row items-center justify-between">
                  <span class="text-muted-foreground/85">
                    {{ t('node.traffic') }}
                  </span>
                  <span class="text-[11px] font-semibold tabular-nums tracking-tight text-foreground">{{ trafficUsedPercentage.toFixed(1) }}%</span>
                </div>
                <ProgressThin :percentage="trafficUsedPercentage" :status="trafficStatus" :height="4" class="bg-foreground/[0.08] dark:bg-white/[0.1]" />
                <div class="text-[10px] text-muted-foreground/80 tabular-nums tracking-tight truncate">
                  {{ formatBytes(trafficUsed) }} /
                  <template v-if="showTrafficProgress(node)">
                    {{ formatBytes(props.node.traffic_limit) }}
                  </template>
                  <template v-else>
                    ∞
                  </template>
                </div>
              </div>
            </div>
            <div class="grid gap-1.5" :style="{ gridTemplateColumns: `repeat(${metricColumnCount}, minmax(0, 1fr))` }">
              <div
                class="apple-subtile min-w-0 flex flex-col justify-center gap-0.5 px-2 py-1.5 rounded-xl"
                :title="t('node.realtimeSpeed')"
              >
                <div class="flex min-w-0 flex-col text-[11px] font-medium leading-4 tabular-nums">
                  <div class="flex min-w-0 items-center gap-1 whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    <Icon icon="tabler:chevron-up" width="12" height="12" class="shrink-0" />
                    <span class="min-w-0 truncate" :title="formatBytesPerSecond(props.node.net_out ?? 0)">{{ formatCompactBytesPerSecond(props.node.net_out ?? 0) }}</span>
                  </div>
                  <div class="flex min-w-0 items-center gap-1 whitespace-nowrap text-sky-600 dark:text-sky-400">
                    <Icon icon="tabler:chevron-down" width="12" height="12" class="shrink-0" />
                    <span class="min-w-0 truncate" :title="formatBytesPerSecond(props.node.net_in ?? 0)">{{ formatCompactBytesPerSecond(props.node.net_in ?? 0) }}</span>
                  </div>
                </div>
              </div>
              <div
                class="apple-subtile min-w-0 flex flex-col justify-center gap-0.5 px-2 py-1.5 rounded-xl"
                :title="t('node.totalTraffic')"
              >
                <div class="flex min-w-0 flex-col text-[11px] font-medium leading-4 tabular-nums">
                  <div class="flex min-w-0 items-center gap-0.5 whitespace-nowrap text-muted-foreground">
                    <Icon icon="tabler:upload" width="10" height="10" class="shrink-0 text-muted-foreground/80" />
                    <span class="min-w-0 truncate" :title="formatBytes(props.node.net_total_up ?? 0)">{{ formatCompactBytes(props.node.net_total_up ?? 0) }}</span>
                  </div>
                  <div class="flex min-w-0 items-center gap-0.5 whitespace-nowrap text-muted-foreground">
                    <Icon icon="tabler:download" width="10" height="10" class="shrink-0 text-muted-foreground/80" />
                    <span class="min-w-0 truncate" :title="formatBytes(props.node.net_total_down ?? 0)">{{ formatCompactBytes(props.node.net_total_down ?? 0) }}</span>
                  </div>
                </div>
              </div>
              <div
                v-if="appStore.showNodeConnections"
                class="apple-subtile min-w-0 flex flex-col justify-center gap-0.5 px-2 py-1.5 rounded-xl"
                :title="t('node.connections')"
              >
                <div class="text-[11px] leading-4 text-muted-foreground flex flex-col tabular-nums">
                  <div class="flex flex-row items-center gap-1">
                    <span class="text-[10px] font-medium text-muted-foreground/70">TCP</span>
                    {{ (props.node.connections ?? 0).toLocaleString() }}
                  </div>
                  <div class="flex flex-row items-center gap-1">
                    <span class="text-[10px] font-medium text-muted-foreground/70">UDP</span>
                    {{ (props.node.connections_udp ?? 0).toLocaleString() }}
                  </div>
                </div>
              </div>
            </div>
            <div
              v-if="hasProviderPing"
              class="apple-subtile rounded-xl px-2.5 py-1.5 flex flex-col gap-1.5"
            >
              <div
                v-for="(provider, providerIndex) in providerPings" :key="provider.key"
                class="grid grid-cols-2 gap-2.5"
              >
                <div
                  class="group/panel min-w-0"
                  :title="t('node.latencyProviderTitle', { provider: provider.fullName })"
                >
                  <div class="mb-0.5 flex items-center justify-between gap-1 text-[10px] font-medium leading-none tabular-nums">
                    <span class="shrink-0 text-muted-foreground">{{ provider.label }}</span>
                    <span class="truncate text-right font-medium text-foreground/85">{{ formatProviderLatency(provider.stats) }}</span>
                  </div>
                  <div class="h-1.5 opacity-80 transition-opacity group-hover/panel:opacity-100">
                    <PingBars :bars="getProviderHistoryBars(provider, providerIndex, 'latency')" />
                  </div>
                </div>
                <div
                  class="group/panel min-w-0"
                  :title="t('node.lossProviderTitle', { provider: provider.fullName })"
                >
                  <div class="mb-0.5 flex items-center justify-between gap-1 text-[10px] font-medium leading-none tabular-nums">
                    <span class="shrink-0 text-muted-foreground">{{ t('node.packetLoss') }}</span>
                    <span class="truncate text-right font-medium text-foreground/85">{{ formatProviderLoss(provider.stats) }}</span>
                  </div>
                  <div class="h-1.5 opacity-80 transition-opacity group-hover/panel:opacity-100">
                    <PingBars :bars="getProviderHistoryBars(provider, providerIndex, 'loss')" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-if="customTags.length > 0" class="flex shrink-0 flex-wrap gap-1 items-center">
          <Badge
            v-for="(tag, index) in customTags" :key="index" variant="outline"
            class="!text-[10.5px] rounded-full text-muted-foreground border-glass-border bg-foreground/[0.03] dark:bg-white/[0.04] px-2 cursor-pointer transition-colors hover:text-foreground hover:border-glass-border-hover"
            :title="t('node.filterByTag', { tag })"
            @click.stop="filterByTag(tag)"
          >
            {{ tag }}
          </Badge>
        </div>
      </div>
    </template>
  </CardX>
</template>

<style scoped>
.node-card {
  position: relative;
}
</style>

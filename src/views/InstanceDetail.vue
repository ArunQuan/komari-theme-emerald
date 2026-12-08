<script setup lang="ts">
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from '@/components/ui/button'
import { CardX } from '@/components/ui/card-x'
import { Empty } from '@/components/ui/empty'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig, formatDateTime, formatUptimeWithFormat } from '@/utils/helper'
import { useI18n } from '@/utils/i18n'
import { applyOfflineLast, applyPinnedFirst } from '@/utils/nodeSortHelper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionCode, getRegionDisplayName } from '@/utils/regionHelper'
import { getBillingCycleText, getExpireStatus, getExpireText } from '@/utils/tagHelper'

const LoadChart = defineAsyncComponent(() => import('@/components/LoadChart.vue'))
const PingChart = defineAsyncComponent(() => import('@/components/PingChart.vue'))

const route = useRoute()
const router = useRouter()

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()
const regionLang = computed<'zh' | 'en'>(() => appStore.lang === 'zh-CN' ? 'zh' : 'en')
const exchangeRates = ref(financeHelper.DEFAULT_EXCHANGE_RATES)
const financeBaseCurrency = ref<CurrencyCode>('CNY')

onMounted(async () => {
  window.scrollTo({ top: 0, behavior: 'instant' })
  financeBaseCurrency.value = financeHelper.getStoredFinanceCurrency()

  const { rates } = await financeHelper.getDailyExchangeRates()
  exchangeRates.value = rates
})

const formatBytes = (bytes: number) => formatBytesWithConfig(bytes, appStore.byteDecimals)
const formatBytesPerSecond = (bytes: number) => formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals)
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'minute', appStore.lang)

const data = computed(() => nodesStore.nodes.find(node => node.uuid === route.params.id))

// 上一台/下一台：顺序与首页默认一致（置顶在前、离线垫底）
const orderedNodes = computed(() => applyOfflineLast(applyPinnedFirst([...nodesStore.nodes], appStore.pinnedNodes)))
const currentIndex = computed(() => orderedNodes.value.findIndex(node => node.uuid === route.params.id))
const prevNode = computed(() => currentIndex.value > 0 ? orderedNodes.value[currentIndex.value - 1] : null)
const nextNode = computed(() => currentIndex.value > -1 && currentIndex.value < orderedNodes.value.length - 1
  ? orderedNodes.value[currentIndex.value + 1]
  : null)

function switchNode(node: { uuid: string } | null | undefined) {
  if (node)
    router.replace({ name: 'instance-detail', params: { id: node.uuid } })
}

function handleKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
    return
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable))
    return
  if (e.key === 'ArrowLeft')
    switchNode(prevNode.value)
  else if (e.key === 'ArrowRight')
    switchNode(nextNode.value)
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))

// 组件在同路由不同参数间复用，切换节点时回到顶部
watch(() => route.params.id, () => {
  window.scrollTo({ top: 0, behavior: 'instant' })
})

interface InfoItem {
  key: string
  label: string
  value: string | undefined
  icon?: string
}

interface MetricCard {
  key: string
  label: string
  value: string
  unit?: string
  icon: string
  valueClass?: string
}

const EXPIRES_IN_SUFFIX_REGEX = /^(\d+)\s*(天|days?)$/i
const CURRENCY_SUFFIX_REGEX = /^(\S.*\S)\s+([A-Z]{3})$/

function formatFinanceMetricValue(amountCNY: number, currency: CurrencyCode): string {
  const targetRate = exchangeRates.value[currency] || 1
  const formattedValue = financeHelper.formatFinanceAmount(amountCNY * targetRate, currency, appStore.lang)
  return `${formattedValue.symbol}${formattedValue.value} ${formattedValue.currency}`
}

function splitMetricValue(value: string): { value: string, unit?: string } {
  const cycleIndex = value.indexOf(' / ')
  if (cycleIndex > -1) {
    return {
      value: value.slice(0, cycleIndex),
      unit: value.slice(cycleIndex),
    }
  }

  const expiresInMatch = value.match(EXPIRES_IN_SUFFIX_REGEX)
  if (expiresInMatch) {
    return {
      value: expiresInMatch[1] ?? value,
      unit: expiresInMatch[2] ?? undefined,
    }
  }

  const currencyMatch = value.match(CURRENCY_SUFFIX_REGEX)
  if (currencyMatch) {
    return {
      value: currencyMatch[1] ?? value,
      unit: currencyMatch[2] ?? undefined,
    }
  }

  return { value }
}

const nodePriceText = computed(() => {
  if (!data.value)
    return '-'

  const priceCNY = financeHelper.calculateValueCNY(data.value, exchangeRates.value)
  if (priceCNY <= 0)
    return formatFinanceMetricValue(0, financeBaseCurrency.value)

  return `${formatFinanceMetricValue(priceCNY, financeBaseCurrency.value)} / ${getBillingCycleText(data.value.billing_cycle, appStore.lang)}`
})

const monthlyAverageCostText = computed(() => {
  if (!data.value)
    return '-'

  if (Number(data.value.billing_cycle) <= 0)
    return t('common.notApplicable')

  const monthlyAverageCost = financeHelper.calculateMonthlyAverageCostCNY(data.value, exchangeRates.value)
  return `${formatFinanceMetricValue(monthlyAverageCost, financeBaseCurrency.value)} ${t('common.perMonthSpaced')}`
})

const remainingTimeText = computed(() => {
  if (!data.value?.expired_at)
    return '-'

  return getExpireText(data.value.expired_at, appStore.lang)
})

const remainingValueText = computed(() => {
  if (!data.value)
    return '-'

  const remainingValueCNY = financeHelper.calculateRemainingValueCNY(data.value, exchangeRates.value)
  return formatFinanceMetricValue(remainingValueCNY, financeBaseCurrency.value)
})

const remainingTimeValueClass = computed(() => {
  if (!data.value?.expired_at)
    return ''

  const status = getExpireStatus(data.value.expired_at)
  if (status === 'expired' || status === 'critical')
    return 'text-destructive'
  if (status === 'warning')
    return 'text-orange-600 dark:text-orange-400'
  if (status === 'long_term')
    return 'text-muted-foreground'
  return 'text-emerald-600 dark:text-emerald-400'
})

const hasFinanceInfo = computed(() => {
  if (!data.value)
    return false
  const hasPrice = Number(data.value.price) > 0
  const expiryYear = data.value.expired_at ? new Date(data.value.expired_at).getFullYear() : 0
  return hasPrice || expiryYear > 1970
})

const metricCards = computed<MetricCard[]>(() => {
  if (!data.value)
    return []

  if (!hasFinanceInfo.value) {
    const cpuVal = (data.value.cpu ?? 0).toFixed(1)
    const memVal = ((data.value.ram ?? 0) / (data.value.mem_total || 1) * 100).toFixed(1)
    const diskVal = ((data.value.disk ?? 0) / (data.value.disk_total || 1) * 100).toFixed(1)
    return [
      {
        key: 'cpu',
        label: t('detail.cpuLoad'),
        value: cpuVal,
        unit: '%',
        icon: 'tabler:cpu',
      },
      {
        key: 'mem',
        label: t('detail.memUsage'),
        value: memVal,
        unit: '%',
        icon: 'tabler:cpu-2',
      },
      {
        key: 'disk',
        label: t('detail.diskUsage'),
        value: diskVal,
        unit: '%',
        icon: 'tabler:database',
      },
      {
        key: 'uptime',
        label: t('detail.uptimeDuration'),
        value: data.value.online ? formatUptimeWithFormat(data.value.uptime ?? 0, 'hour', appStore.lang) : t('common.offline'),
        icon: 'tabler:clock',
        valueClass: data.value.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive',
      },
    ]
  }

  const nodePrice = splitMetricValue(nodePriceText.value)
  const monthlyAverageCost = splitMetricValue(monthlyAverageCostText.value)
  const remainingTime = splitMetricValue(remainingTimeText.value)
  const remainingValue = splitMetricValue(remainingValueText.value)

  return [
    {
      key: 'price',
      label: t('detail.nodePrice'),
      value: nodePrice.value,
      unit: nodePrice.unit,
      icon: 'tabler:cash',
    },
    {
      key: 'monthly',
      label: t('detail.monthlyCost'),
      value: monthlyAverageCost.value,
      unit: monthlyAverageCost.unit,
      icon: 'tabler:receipt-2',
    },
    {
      key: 'remainingTime',
      label: t('detail.remainingTime'),
      value: remainingTime.value,
      unit: remainingTime.unit,
      icon: 'tabler:calendar-dollar',
      valueClass: remainingTimeValueClass.value,
    },
    {
      key: 'remainingValue',
      label: t('detail.remainingValue'),
      value: remainingValue.value,
      unit: remainingValue.unit,
      icon: 'tabler:coins',
    },
  ]
})

const hardwareInfo = computed<InfoItem[]>(() => [
  { key: 'cpu', label: 'CPU', value: data.value ? `${data.value.cpu_name} (x${data.value.cpu_cores})` : '-', icon: 'tabler:cpu' },
  { key: 'arch', label: t('detail.arch'), value: data.value?.arch ?? '-', icon: 'tabler:binary-tree-2' },
  { key: 'virt', label: t('detail.virtualization'), value: data.value?.virtualization ?? '-', icon: 'tabler:server-2' },
  { key: 'gpu', label: 'GPU', value: data.value?.gpu_name || '-', icon: 'tabler:device-desktop-analytics' },
])

const systemInfo = computed<InfoItem[]>(() => [
  { key: 'os', label: t('detail.os'), value: data.value?.os ?? '-', icon: 'tabler:device-desktop' },
  { key: 'kernel', label: t('detail.kernelVersion'), value: data.value?.kernel_version ?? '-', icon: 'tabler:code' },
  { key: 'uptime', label: t('detail.uptime'), value: formatUptime(data.value?.uptime ?? 0), icon: 'tabler:clock' },
  { key: 'reported', label: t('detail.lastReported'), value: formatDateTime(data.value?.time), icon: 'tabler:clock-check' },
])

const storageInfo = computed<InfoItem[]>(() => [
  { key: 'mem', label: t('detail.memory'), value: formatBytes(data.value?.mem_total ?? 0), icon: 'tabler:cpu-2' },
  { key: 'swap', label: t('detail.swap'), value: formatBytes(data.value?.swap_total ?? 0), icon: 'tabler:arrows-exchange' },
  { key: 'disk', label: t('detail.disk'), value: formatBytes(data.value?.disk_total ?? 0), icon: 'tabler:database' },
])

const trafficUsed = computed(() => {
  const node = data.value
  if (!node)
    return 0

  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = node
  switch (traffic_limit_type) {
    case 'up':
      return net_total_up
    case 'down':
      return net_total_down
    case 'min':
      return Math.min(net_total_up, net_total_down)
    case 'max':
      return Math.max(net_total_up, net_total_down)
    case 'sum':
    default:
      return net_total_up + net_total_down
  }
})

const hasTrafficLimit = computed(() => (data.value?.traffic_limit ?? 0) > 0)

const trafficUsedPercentage = computed(() => {
  const trafficLimit = data.value?.traffic_limit ?? 0
  if (trafficLimit <= 0)
    return 0

  return Math.min((trafficUsed.value / trafficLimit) * 100, 100)
})

const trafficUsageText = computed(() => {
  if (!hasTrafficLimit.value)
    return t('common.unlimitedTraffic')

  return `${formatBytes(trafficUsed.value)} / ${formatBytes(data.value?.traffic_limit ?? 0)}`
})

const trafficProgressStyle = computed(() => ({
  width: `${trafficUsedPercentage.value}%`,
}))
</script>

<template>
  <div class="instance-detail space-y-4">
    <div v-if="!data" class="p-4">
      <CardX>
        <Empty :description="t('detail.notFound')">
          <template #extra>
            <Button @click="router.push('/')">
              {{ t('common.backHome') }}
            </Button>
          </template>
        </Empty>
      </CardX>
    </div>

    <template v-else>
      <div class="px-4 flex gap-3 items-center">
        <Button variant="ghost" size="icon-sm" class="apple-control size-8 rounded-full text-foreground/80 hover:text-foreground" :aria-label="t('common.backHome')" @click="router.push('/')">
          <Icon icon="tabler:arrow-left" :width="16" :height="16" />
        </Button>
        <div class="text-lg font-semibold tracking-[-0.02em] flex gap-2 items-center min-w-0">
          <img
            :src="`/images/flags/${getRegionCode(data.region)}.svg`" :alt="getRegionDisplayName(data.region, regionLang)"
            class="size-6 shrink-0 rounded-[4px] ring-1 ring-black/8 dark:ring-white/12"
          >
          <span class="truncate">{{ data.name }}</span>
        </div>
        <span
          class="apple-control inline-flex items-center gap-1.5 h-6.5 px-2.5 rounded-full text-[11px] font-medium shrink-0"
          :class="data.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'"
        >
          <span class="relative flex size-1.5 shrink-0">
            <span
              class="animate-ping absolute inset-0 rounded-full opacity-60"
              :class="data.online ? 'bg-emerald-500' : 'bg-rose-500'"
            />
            <span
              class="relative inline-flex size-1.5 rounded-full"
              :class="data.online ? 'bg-emerald-500' : 'bg-rose-500'"
            />
          </span>
          {{ data.online ? t('common.online') : t('common.offline') }}
        </span>
        <div class="ml-auto flex items-center gap-1.5 shrink-0">
          <span v-if="currentIndex > -1" class="text-xs text-muted-foreground mr-1 tabular-nums">
            {{ currentIndex + 1 }} / {{ orderedNodes.length }}
          </span>
          <Button
            variant="ghost" size="icon-sm" class="apple-control size-8 rounded-full text-foreground/80 hover:text-foreground"
            :disabled="!prevNode" :title="prevNode ? t('detail.prevNode', { name: prevNode.name }) : t('detail.firstNode')"
            @click="switchNode(prevNode)"
          >
            <Icon icon="tabler:chevron-left" :width="16" :height="16" />
          </Button>
          <Button
            variant="ghost" size="icon-sm" class="apple-control size-8 rounded-full text-foreground/80 hover:text-foreground"
            :disabled="!nextNode" :title="nextNode ? t('detail.nextNode', { name: nextNode.name }) : t('detail.lastNode')"
            @click="switchNode(nextNode)"
          >
            <Icon icon="tabler:chevron-right" :width="16" :height="16" />
          </Button>
        </div>
      </div>

      <div class="px-4 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <CardX
          v-for="item in metricCards" :key="item.key" :bordered="false" size="small"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          content-class="h-full !px-3.5 !py-3"
        >
          <div class="flex h-full min-h-10 md:min-h-18 flex-col justify-between gap-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11.5px] font-medium tracking-[0.01em] text-muted-foreground/85">{{ item.label }}</span>
              <Icon
                :icon="item.icon" :width="18" :height="18"
                class="text-muted-foreground/45 transition-colors duration-200 group-hover:text-foreground/75"
              />
            </div>
            <div class="min-w-0 space-y-1">
              <div
                class="flex min-w-0 items-baseline gap-1 truncate font-semibold leading-none tracking-[-0.025em] tabular-nums"
                :class="item.valueClass"
              >
                <span class="truncate text-base sm:text-2xl">{{ item.value }}</span>
                <span v-if="item.unit" class="shrink-0 text-[11px] font-medium text-muted-foreground sm:text-xs">
                  {{ item.unit }}
                </span>
              </div>
            </div>
          </div>
        </CardX>
      </div>

      <div class="px-4 gap-3.5 grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-4">
        <CardX
          :title="t('detail.hardwareInfo')" :bordered="false" size="small"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
        >
          <div class="gap-2.5 grid grid-cols-3">
            <div
              v-for="(item, index) in hardwareInfo" :key="item.key"
              class="apple-subtile min-w-0 flex flex-col gap-1 rounded-xl p-2.5" :class="!index && 'col-span-3'"
            >
              <div class="flex min-w-0 gap-1 items-center text-muted-foreground/85">
                <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" class="shrink-0" />
                <span class="text-xs truncate">{{ item.label }}</span>
              </div>
              <span class="text-xs sm:text-sm font-medium break-words">{{ item.value }}</span>
            </div>
          </div>
        </CardX>

        <CardX
          :title="t('detail.systemInfo')" :bordered="false" size="small"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
        >
          <div class="gap-2.5 grid grid-cols-1 sm:grid-cols-2">
            <div
              v-for="item in systemInfo" :key="item.key"
              class="apple-subtile min-w-0 flex flex-col gap-1 rounded-xl p-2.5"
            >
              <div class="flex min-w-0 gap-1 items-center text-muted-foreground/85">
                <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" class="shrink-0" />
                <span class="text-xs truncate">{{ item.label }}</span>
              </div>
              <div class="flex min-w-0 gap-2 items-center">
                <img
                  v-if="item.key === 'os'" :src="getOSImage(data.os)" :alt="getOSName(data.os)"
                  class="size-5 shrink-0"
                >
                <span class="text-xs sm:text-sm font-medium break-words">
                  {{ item.value }}
                </span>
              </div>
            </div>
          </div>
        </CardX>

        <CardX
          :title="t('detail.storageInfo')" :bordered="false" size="small"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
        >
          <div class="gap-2.5 grid grid-cols-3">
            <div
              v-for="item in storageInfo" :key="item.key"
              class="apple-subtile min-w-0 flex flex-col gap-1 rounded-xl p-2.5"
            >
              <div class="flex min-w-0 gap-1 items-center text-muted-foreground/85">
                <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" class="shrink-0" />
                <span class="text-xs truncate">{{ item.label }}</span>
              </div>
              <span class="text-xs sm:text-sm font-medium break-words tabular-nums">{{ item.value }}</span>
            </div>
          </div>
        </CardX>

        <CardX
          :title="t('detail.networkInfo')" :bordered="false" size="small"
          class="group h-full apple-surface apple-surface-interactive rounded-2xl"
          content-class="pt-0"
        >
          <div class="gap-2.5 grid grid-cols-1 sm:grid-cols-2">
            <div class="apple-subtile relative min-w-0 overflow-hidden rounded-xl p-2.5">
              <div
                v-if="hasTrafficLimit"
                class="absolute inset-y-0 left-0 rounded-xl bg-primary/10 pointer-events-none transition-[width] duration-300 ease-out"
                :style="trafficProgressStyle"
              />
              <div class="relative flex flex-col gap-1.5 tabular-nums">
                <div class="flex flex-wrap gap-1 items-center text-muted-foreground/85">
                  <Icon icon="tabler:arrows-up-down" :width="14" :height="14" class="shrink-0" />
                  <span class="text-xs">{{ t('detail.totalTraffic') }}</span>
                  <div class="flex-1" />
                  <span class="text-[11px] font-medium text-foreground/70">↑ {{
                    formatBytes(data?.net_total_up ?? 0) }} / ↓ {{ formatBytes(data?.net_total_down ?? 0) }}</span>
                </div>
                <span class="text-xs sm:text-sm font-medium break-words">
                  {{ trafficUsageText }}
                </span>
              </div>
            </div>
            <div class="apple-subtile min-w-0 flex flex-col gap-1 rounded-xl p-2.5 tabular-nums">
              <div class="flex min-w-0 gap-1 items-center text-muted-foreground/85">
                <Icon icon="tabler:gauge" :width="14" :height="14" class="shrink-0" />
                <span class="text-xs truncate">{{ t('detail.networkSpeed') }}</span>
              </div>
              <span class="text-xs sm:text-sm font-medium break-words flex flex-row flex-wrap items-center gap-1.5">
                <span class="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                  <Icon icon="tabler:chevron-up" width="12" height="12" />
                  {{ formatBytesPerSecond(data?.net_out ?? 0) }}
                </span>
                <span class="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400">
                  <Icon icon="tabler:chevron-down" width="12" height="12" />
                  {{ formatBytesPerSecond(data?.net_in ?? 0) }}
                </span>
              </span>
            </div>
          </div>
        </CardX>
      </div>

      <LoadChart :key="data.uuid" :uuid="data.uuid" class="px-4" />
      <PingChart :key="data.uuid" :uuid="data.uuid" class="px-4" />
    </template>
  </div>
</template>

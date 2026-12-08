import type { MaybeRefOrGetter } from 'vue'
import { useThrottleFn } from '@vueuse/core'
import { computed, onScopeDispose, ref, shallowRef, toValue, watch } from 'vue'
import { parseIsoTimeMs } from '@/utils/helper'
import { getSharedRpc } from '@/utils/rpc'

export interface NodePingHistoryPoint {
  time: string
  latency: number | null
  loss: number | null
}

export interface NodePingStatsState {
  avgLatency: number
  avgLoss: number
  avgVolatility: number
  history: NodePingHistoryPoint[]
  hasData: boolean
}

export interface PingRecord {
  client: string
  task_id: number
  time: string
  value: number
}

export interface TimedPingRecord extends PingRecord {
  timestamp: number
}

interface SharedPingRecordsResponse {
  records?: PingRecord[]
}

export interface SharedPingRecordsState {
  recordsByClient: Map<string, TimedPingRecord[]>
  recordsByClientTask: Map<string, Map<number, TimedPingRecord[]>>
  statsCache: Map<string, NodePingStatsState>
}

interface SharedPingRecordsEntry {
  data: ReturnType<typeof shallowRef<SharedPingRecordsState | null>>
  loading: ReturnType<typeof ref<boolean>>
  error: ReturnType<typeof ref<string | null>>
  promise: Promise<void> | null
  refreshTimer: ReturnType<typeof setInterval> | null
  subscribers: number
  lastFetchedAt: number
}

const HISTORY_BUCKET_COUNT = 20
const CACHE_VERSION = 8
const CACHE_KEY_PREFIX = 'komari-theme-meridian:node-ping-stats'
const FULL_LOSS_EPSILON = 1e-6
const PING_RECORD_REFRESH_INTERVAL_MS = 60_000
const sharedPingRecordsCache = new Map<number, SharedPingRecordsEntry>()
type TaskIdFilter = number | null | undefined

function createEmptyStats(): NodePingStatsState {
  return {
    avgLatency: 0,
    avgLoss: 0,
    avgVolatility: 0,
    history: [],
    hasData: false,
  }
}

function average(values: number[]): number {
  if (!values.length)
    return 0
  let sum = 0
  for (let i = 0; i < values.length; i++)
    sum += values[i]!
  return sum / values.length
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function getCacheKey(uuid: string, hours: number, taskId: TaskIdFilter): string {
  const taskKey = taskId === undefined ? 'all' : taskId === null ? 'none' : taskId
  return `${CACHE_KEY_PREFIX}:${uuid}:${hours}:${taskKey}`
}

function isValidHistoryPoint(value: unknown): value is NodePingHistoryPoint {
  if (!value || typeof value !== 'object')
    return false
  const point = value as Record<string, unknown>
  return typeof point.time === 'string'
    && (point.latency === null || typeof point.latency === 'number')
    && (point.loss === null || typeof point.loss === 'number')
}

function isValidStatsState(value: unknown): value is NodePingStatsState {
  if (!value || typeof value !== 'object')
    return false
  const state = value as Record<string, unknown>
  return typeof state.avgLatency === 'number'
    && typeof state.avgLoss === 'number'
    && typeof state.avgVolatility === 'number'
    && typeof state.hasData === 'boolean'
    && Array.isArray(state.history)
    && state.history.every(isValidHistoryPoint)
}

function readStatsCache(uuid: string, hours: number, taskId: TaskIdFilter): NodePingStatsState | null {
  if (typeof window === 'undefined')
    return null
  try {
    const raw = window.localStorage.getItem(getCacheKey(uuid, hours, taskId))
    if (!raw)
      return null
    const parsed = JSON.parse(raw) as { version?: number, stats?: unknown }
    if (parsed.version !== CACHE_VERSION || !isValidStatsState(parsed.stats))
      return null
    return parsed.stats
  }
  catch {
    return null
  }
}

function writeStatsCache(uuid: string, hours: number, taskId: TaskIdFilter, value: NodePingStatsState): void {
  if (typeof window === 'undefined')
    return
  try {
    window.localStorage.setItem(
      getCacheKey(uuid, hours, taskId),
      JSON.stringify({
        version: CACHE_VERSION,
        updatedAt: new Date().toISOString(),
        stats: value,
      }),
    )
  }
  catch {
  }
}

function getSharedPingRecordsEntry(hours: number): SharedPingRecordsEntry {
  let entry = sharedPingRecordsCache.get(hours)
  if (!entry) {
    entry = {
      data: shallowRef<SharedPingRecordsState | null>(null),
      loading: ref(false),
      error: ref<string | null>(null),
      promise: null,
      refreshTimer: null,
      subscribers: 0,
      lastFetchedAt: 0,
    }
    sharedPingRecordsCache.set(hours, entry)
  }
  return entry
}

/**
 * 一次性预解析时间戳、按节点排序，并顺带拆出 O(1) 可查的 (client, task_id) 已排序索引，
 * 避免每个节点/运营商重复 new Date()、重复排序与全量 filter。
 */
export function buildPingStatsIndex(records: PingRecord[]): SharedPingRecordsState {
  const recordsByClient = new Map<string, TimedPingRecord[]>()
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!
    if (!record.client)
      continue
    const timestamp = parseIsoTimeMs(record.time)
    if (!Number.isFinite(timestamp))
      continue

    let list = recordsByClient.get(record.client)
    if (!list) {
      list = []
      recordsByClient.set(record.client, list)
    }
    list.push({
      client: record.client,
      task_id: record.task_id,
      time: record.time,
      value: record.value,
      timestamp,
    })
  }

  const recordsByClientTask = new Map<string, Map<number, TimedPingRecord[]>>()
  for (const [client, clientRecords] of recordsByClient) {
    clientRecords.sort((a, b) => a.timestamp - b.timestamp)
    const taskMap = new Map<number, TimedPingRecord[]>()
    for (let i = 0; i < clientRecords.length; i++) {
      const rec = clientRecords[i]!
      let taskList = taskMap.get(rec.task_id)
      if (!taskList) {
        taskList = []
        taskMap.set(rec.task_id, taskList)
      }
      taskList.push(rec)
    }
    recordsByClientTask.set(client, taskMap)
  }

  return { recordsByClient, recordsByClientTask, statsCache: new Map() }
}

async function loadSharedPingRecords(entry: SharedPingRecordsEntry, hours: number): Promise<void> {
  if (entry.promise)
    return entry.promise

  const rpc = getSharedRpc()
  entry.loading.value = true
  entry.error.value = null

  entry.promise = (async () => {
    try {
      const result = await rpc.getClient().call<SharedPingRecordsResponse>('common:getRecords', {
        type: 'ping',
        hours,
        // 默认最多返回 4000 条所有节点共享的记录，会使单节点的历史柱条出现空白。
        maxCount: -1,
      })

      entry.data.value = buildPingStatsIndex(result?.records ?? [])
      entry.lastFetchedAt = Date.now()
    }
    catch (err) {
      entry.error.value = err instanceof Error ? err.message : '获取 Ping 历史失败'
      throw err
    }
    finally {
      entry.loading.value = false
      entry.promise = null
    }
  })()

  return entry.promise
}

function retainSharedPingRecordsEntry(hours: number): () => void {
  const entry = getSharedPingRecordsEntry(hours)
  entry.subscribers += 1
  if (!entry.refreshTimer) {
    entry.refreshTimer = setInterval(() => {
      void loadSharedPingRecords(entry, hours).catch(() => {})
    }, PING_RECORD_REFRESH_INTERVAL_MS)
  }

  let released = false
  return () => {
    if (released)
      return
    released = true
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0 && entry.refreshTimer) {
      clearInterval(entry.refreshTimer)
      entry.refreshTimer = null
    }
  }
}

// O(N) 计算相邻样本间隔中位数；单任务路径免去 Map 分配
function estimateSampleIntervalMs(sortedRecords: TimedPingRecord[], singleTask: boolean): number {
  const gaps: number[] = []
  if (singleTask) {
    for (let i = 1; i < sortedRecords.length; i++) {
      const gap = sortedRecords[i]!.timestamp - sortedRecords[i - 1]!.timestamp
      if (gap > 0)
        gaps.push(gap)
    }
  }
  else {
    const lastByTask = new Map<number, number>()
    for (let i = 0; i < sortedRecords.length; i++) {
      const rec = sortedRecords[i]!
      const prev = lastByTask.get(rec.task_id)
      if (prev !== undefined) {
        const gap = rec.timestamp - prev
        if (gap > 0)
          gaps.push(gap)
      }
      lastByTask.set(rec.task_id, rec.timestamp)
    }
  }
  if (!gaps.length)
    return 0
  gaps.sort((a, b) => a - b)
  return gaps[Math.floor(gaps.length / 2)] ?? 0
}

function buildPingHistory(sortedRecords: TimedPingRecord[], singleTask: boolean): NodePingHistoryPoint[] {
  const len = sortedRecords.length
  if (!len)
    return []

  const firstTime = sortedRecords[0]!.timestamp
  const lastTime = sortedRecords[len - 1]!.timestamp
  // 桶宽必须不小于探测周期，否则桶与采样点产生拍频，周期性出现空桶（灰色 N/A）。
  const sampleIntervalMs = estimateSampleIntervalMs(sortedRecords, singleTask)
  const minBucketMs = sampleIntervalMs * 1.2
  let bucketCount = Math.min(HISTORY_BUCKET_COUNT, len)
  if (minBucketMs > 0)
    bucketCount = Math.max(1, Math.min(bucketCount, Math.floor((lastTime - firstTime) / minBucketMs) + 1))
  const bucketSize = Math.max(1, (lastTime - firstTime) / bucketCount)

  let cursor = 0
  const history: NodePingHistoryPoint[] = Array.from({ length: bucketCount })
  for (let index = 0; index < bucketCount; index++) {
    const startTime = firstTime + bucketSize * index
    const endTime = index === bucketCount - 1 ? lastTime + 1 : startTime + bucketSize
    let count = 0
    let successCount = 0
    let latencySum = 0
    while (cursor < len && sortedRecords[cursor]!.timestamp < endTime) {
      const record = sortedRecords[cursor++]!
      if (record.timestamp < startTime)
        continue
      count += 1
      if (record.value >= 0) {
        successCount += 1
        latencySum += record.value
      }
    }
    history[index] = {
      time: new Date(startTime).toISOString(),
      latency: successCount ? latencySum / successCount : null,
      loss: count ? (count - successCount) / count * 100 : null,
    }
  }
  return history
}

function getPercentileFromSorted(sorted: number[], percentile: number): number | null {
  const len = sorted.length
  if (!len)
    return null
  const position = Math.min(len - 1, Math.max(0, (len - 1) * percentile))
  const lowerIndex = Math.floor(position)
  const upperIndex = Math.ceil(position)
  const lowerValue = sorted[lowerIndex]
  const upperValue = sorted[upperIndex]
  if (lowerValue === undefined || upperValue === undefined)
    return null
  return lowerIndex === upperIndex
    ? lowerValue
    : lowerValue + (upperValue - lowerValue) * (position - lowerIndex)
}

function summarizeSingleTask(records: TimedPingRecord[]): {
  avgLatency: number
  loss: number
  volatility: number | null
  hasValid: boolean
} {
  const validValues: number[] = []
  let latencySum = 0
  for (let i = 0; i < records.length; i++) {
    const value = records[i]!.value
    if (value >= 0) {
      validValues.push(value)
      latencySum += value
    }
  }
  if (!validValues.length)
    return { avgLatency: 0, loss: 0, volatility: null, hasValid: false }

  let volatility: number | null = null
  if (validValues.length > 1) {
    validValues.sort((a, b) => a - b)
    const p50 = getPercentileFromSorted(validValues, 0.5)
    const p99 = getPercentileFromSorted(validValues, 0.99)
    if (isFiniteNumber(p50) && isFiniteNumber(p99) && p50 > FULL_LOSS_EPSILON)
      volatility = p99 / p50
  }

  return {
    avgLatency: latencySum / validValues.length,
    loss: (records.length - validValues.length) / records.length * 100,
    volatility,
    hasValid: true,
  }
}

export function computePingStats(sortedRecords: TimedPingRecord[], includeAllLossTasks = false): NodePingStatsState {
  if (!sortedRecords.length)
    return createEmptyStats()

  // 单任务路径（三网卡片高频路径）：输入已按单 task 过滤并按时间排好序
  if (includeAllLossTasks) {
    const history = buildPingHistory(sortedRecords, true)
    const taskSummary = summarizeSingleTask(sortedRecords)
    if (taskSummary.hasValid) {
      return {
        avgLatency: taskSummary.avgLatency,
        avgLoss: taskSummary.loss,
        avgVolatility: taskSummary.volatility ?? 0,
        history,
        hasData: true,
      }
    }
    const historyLatencyValues = history.map(p => p.latency).filter(isFiniteNumber)
    const historyLossValues = history.map(p => p.loss).filter(isFiniteNumber)
    return {
      avgLatency: average(historyLatencyValues),
      avgLoss: average(historyLossValues),
      avgVolatility: 0,
      history,
      hasData: history.length > 0,
    }
  }

  // 全任务路径：筛出至少有一次成功样本的任务
  const taskRecords = new Map<number, TimedPingRecord[]>()
  const taskSuccessCount = new Map<number, number>()
  for (let i = 0; i < sortedRecords.length; i++) {
    const rec = sortedRecords[i]!
    let list = taskRecords.get(rec.task_id)
    if (!list) {
      list = []
      taskRecords.set(rec.task_id, list)
    }
    list.push(rec)
    if (rec.value >= 0)
      taskSuccessCount.set(rec.task_id, (taskSuccessCount.get(rec.task_id) ?? 0) + 1)
  }

  let includedCount = 0
  for (const [taskId] of taskRecords) {
    if ((taskSuccessCount.get(taskId) ?? 0) > 0)
      includedCount++
    else
      taskRecords.delete(taskId)
  }
  if (!includedCount)
    return createEmptyStats()

  const filteredRecords = taskRecords.size === taskSuccessCount.size
    ? sortedRecords
    : sortedRecords.filter(r => taskRecords.has(r.task_id))
  const history = buildPingHistory(filteredRecords, false)

  const latencyValues: number[] = []
  const taskLossValues: number[] = []
  const volatilityValues: number[] = []
  for (const recordsByTask of taskRecords.values()) {
    const summary = summarizeSingleTask(recordsByTask)
    if (!summary.hasValid)
      continue
    latencyValues.push(summary.avgLatency)
    taskLossValues.push(summary.loss)
    if (summary.volatility !== null)
      volatilityValues.push(summary.volatility)
  }

  const historyLatencyValues = history.map(p => p.latency).filter(isFiniteNumber)
  const historyLossValues = history.map(p => p.loss).filter(isFiniteNumber)
  return {
    avgLatency: latencyValues.length ? average(latencyValues) : average(historyLatencyValues),
    avgLoss: taskLossValues.length ? average(taskLossValues) : average(historyLossValues),
    avgVolatility: average(volatilityValues),
    history,
    hasData: history.length > 0 || latencyValues.length > 0 || taskLossValues.length > 0,
  }
}

export function useNodePingStats(
  uuid: MaybeRefOrGetter<string>,
  options?: {
    hours?: MaybeRefOrGetter<number>
    enabled?: MaybeRefOrGetter<boolean>
    /** Explicit null disables this task view; undefined keeps the all-task view. */
    taskId?: MaybeRefOrGetter<number | null | undefined>
  },
) {
  const loading = ref(false)
  const error = ref<string | null>(null)

  const resolved = computed(() => ({
    uuid: toValue(uuid),
    hours: Math.max(1, Math.floor(toValue(options?.hours) ?? 24)),
    enabled: toValue(options?.enabled) ?? true,
    taskId: toValue(options?.taskId),
  }))

  let activeHours: number | null = null
  let releaseSharedRecords: (() => void) | null = null

  function syncSharedRecordsSubscription(hours: number | null): void {
    if (activeHours === hours)
      return
    releaseSharedRecords?.()
    releaseSharedRecords = null
    activeHours = null
    if (hours === null)
      return
    releaseSharedRecords = retainSharedPingRecordsEntry(hours)
    activeHours = hours
  }

  onScopeDispose(() => {
    syncSharedRecordsSubscription(null)
  })

  const stats = computed<NodePingStatsState>(() => {
    const { uuid: nodeUuid, hours, enabled, taskId } = resolved.value
    if (!enabled || !nodeUuid.trim() || taskId === null)
      return createEmptyStats()

    const entry = getSharedPingRecordsEntry(hours)
    const state = entry.data.value
    if (!state)
      return readStatsCache(nodeUuid, hours, taskId) ?? createEmptyStats()

    const cacheKey = `${nodeUuid}:${taskId ?? 'all'}`
    const cachedStats = state.statsCache.get(cacheKey)
    if (cachedStats)
      return cachedStats

    const records = taskId === undefined
      ? (state.recordsByClient.get(nodeUuid) ?? [])
      : (state.recordsByClientTask.get(nodeUuid)?.get(taskId) ?? [])
    if (!records.length)
      return readStatsCache(nodeUuid, hours, taskId) ?? createEmptyStats()

    const computedStats = computePingStats(records, taskId !== undefined)
    state.statsCache.set(cacheKey, computedStats)
    return computedStats
  })

  watch(
    resolved,
    async (next, _previous, onCleanup) => {
      let cancelled = false
      onCleanup(() => {
        cancelled = true
      })

      const { uuid: nodeUuid, hours, enabled, taskId } = next
      if (!enabled || !nodeUuid.trim() || taskId === null) {
        syncSharedRecordsSubscription(null)
        loading.value = false
        error.value = null
        return
      }

      syncSharedRecordsSubscription(hours)
      const entry = getSharedPingRecordsEntry(hours)
      const shouldLoadRecords = !entry.data.value
        || Date.now() - entry.lastFetchedAt >= PING_RECORD_REFRESH_INTERVAL_MS

      if (!shouldLoadRecords) {
        loading.value = false
        error.value = null
        return
      }

      const shouldShowLoading = !entry.data.value
      loading.value = shouldShowLoading
      error.value = null

      try {
        await loadSharedPingRecords(entry, hours)
      }
      catch (err) {
        if (!cancelled && shouldShowLoading)
          error.value = err instanceof Error ? err.message : '获取 Ping 历史失败'
      }
      finally {
        if (!cancelled)
          loading.value = false
      }
    },
    { immediate: true },
  )

  const persistStats = useThrottleFn(
    (nodeUuid: string, hours: number, taskId: TaskIdFilter, value: NodePingStatsState) => {
      writeStatsCache(nodeUuid, hours, taskId, value)
    },
    30_000,
    true,
    true,
  )

  watch(stats, (value) => {
    if (!value.hasData)
      return
    const { uuid: nodeUuid, hours, enabled, taskId } = resolved.value
    if (enabled && nodeUuid.trim() && taskId !== null)
      persistStats(nodeUuid, hours, taskId, value)
  })

  return {
    stats,
    loading,
    error,
    history: computed(() => stats.value.history),
    avgLatency: computed(() => stats.value.avgLatency),
    avgLoss: computed(() => stats.value.avgLoss),
    avgVolatility: computed(() => stats.value.avgVolatility),
    hasData: computed(() => stats.value.hasData),
  }
}

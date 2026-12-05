/**
 * 数据处理工具函数（高性能原生时间戳 + O(N) 滑动窗口实现）
 */

import { parseIsoTimeMs } from '@/utils/helper'

/** 负载记录格式 */
export interface RecordFormat {
  client: string
  time: string
  cpu: number | null
  gpu: number | null
  gpu_usage: number | null
  gpu_memory: number | null
  gpu_detailed?: {
    [index: number]: {
      usage: number | null
      memory: number | null
      temperature: number | null
      device_index?: number
      device_name?: string
      mem_total?: number
      mem_used?: number
    }
  }
  ram: number | null
  ram_total: number | null
  swap: number | null
  swap_total: number | null
  load: number | null
  temp: number | null
  disk: number | null
  disk_total: number | null
  net_in: number | null
  net_out: number | null
  net_total_up: number | null
  net_total_down: number | null
  process: number | null
  connections: number | null
  connections_udp: number | null
}

type AnyRecord = Record<string, any>

function createNullTemplate(obj: unknown): unknown {
  if (obj === null || obj === undefined || typeof obj === 'number')
    return null
  if (typeof obj === 'string' || typeof obj === 'boolean')
    return obj
  if (Array.isArray(obj))
    return obj.map(createNullTemplate)
  if (typeof obj === 'object') {
    const res: Record<string, unknown> = {}
    for (const k in obj as Record<string, unknown>) {
      if (k === 'updated_at' || k === 'time')
        continue
      res[k] = createNullTemplate((obj as Record<string, unknown>)[k])
    }
    return res
  }
  return null
}

/**
 * 填充缺失的时间点
 */
export function fillMissingTimePoints<T extends { time?: string, updated_at?: string }>(
  data: T[],
  intervalSec: number = 10,
  totalSeconds: number | null = 180,
  matchToleranceSec?: number,
): T[] {
  if (!data.length)
    return []

  const timedData = data.map(item => ({ item, timeMs: parseIsoTimeMs(item.time ?? item.updated_at) }))
  timedData.sort((a, b) => a.timeMs - b.timeMs)

  const firstItem = timedData[0]
  const lastItem = timedData.at(-1)
  if (!firstItem || !lastItem)
    return []

  const end = lastItem.timeMs
  const interval = intervalSec * 1000
  const start = totalSeconds !== null && totalSeconds > 0
    ? end - totalSeconds * 1000 + interval
    : firstItem.timeMs

  const nullTemplate = createNullTemplate(lastItem.item) as T
  const matchToleranceMs = (matchToleranceSec ?? intervalSec) * 1000
  const count = start <= end ? Math.floor((end - start) / interval) + 1 : 0
  const filled: T[] = Array.from({ length: count })

  let dataIdx = 0
  const timedLen = timedData.length
  for (let i = 0, t = start; i < count; i++, t += interval) {
    const minAcceptable = t - matchToleranceMs
    while (dataIdx < timedLen && timedData[dataIdx]!.timeMs < minAcceptable)
      dataIdx++

    const currentData = timedData[dataIdx]
    const iso = new Date(t).toISOString()
    if (currentData && Math.abs(currentData.timeMs - t) <= matchToleranceMs)
      filled[i] = { ...currentData.item, time: iso }
    else
      filled[i] = { ...nullTemplate, time: iso } as T
  }

  return filled
}

/**
 * 线性插值填充相邻有效点之间的 null 值
 */
export function interpolateNullsLinear(
  rows: AnyRecord[],
  keys: string[],
  options?:
    | number
    | {
      maxGapMs?: number
      maxGapMultiplier?: number
      minCapMs?: number
      maxCapMs?: number
    },
): AnyRecord[] {
  const rowCount = rows?.length ?? 0
  if (rowCount === 0 || !keys.length)
    return rows

  const times = new Float64Array(rowCount)
  const out: AnyRecord[] = Array.from({ length: rowCount })
  for (let i = 0; i < rowCount; i++) {
    const r = rows[i]
    times[i] = r ? parseIsoTimeMs(r.time ?? r.updated_at) : Number.NaN
    out[i] = r ? { ...r } : {}
  }

  const opts = typeof options === 'number' ? { maxGapMs: options } : (options ?? {})
  const maxGapMsUnified = opts.maxGapMs
  const multiplier = opts.maxGapMultiplier ?? 6
  const minCap = opts.minCapMs ?? 2 * 60_000
  const maxCap = opts.maxCapMs ?? 30 * 60_000

  for (const key of keys) {
    const validIdx: number[] = []
    for (let i = 0; i < rowCount; i++) {
      const v = rows[i]?.[key]
      if (typeof v === 'number' && Number.isFinite(v))
        validIdx.push(i)
    }
    if (validIdx.length < 2)
      continue

    let perKeyMaxGap = maxGapMsUnified
    if (perKeyMaxGap === undefined) {
      const gaps: number[] = []
      for (let s = 0; s < validIdx.length - 1; s++) {
        const t0 = times[validIdx[s]!]!
        const t1 = times[validIdx[s + 1]!]!
        if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0)
          gaps.push(t1 - t0)
      }
      if (!gaps.length)
        continue
      gaps.sort((a, b) => a - b)
      const median = gaps[Math.floor(gaps.length / 2)]!
      perKeyMaxGap = Math.max(minCap, Math.min(maxCap, median * multiplier))
    }

    for (let s = 0; s < validIdx.length - 1; s++) {
      const i0 = validIdx[s]!
      const i1 = validIdx[s + 1]!
      if (i1 <= i0 + 1)
        continue
      const t0 = times[i0]!
      const t1 = times[i1]!
      if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0)
        continue
      const span = t1 - t0
      if (perKeyMaxGap && span > perKeyMaxGap)
        continue

      const v0 = rows[i0]![key] as number
      const v1 = rows[i1]![key] as number
      const dv = v1 - v0
      for (let j = i0 + 1; j < i1; j++) {
        const outRow = out[j]
        if (outRow)
          outRow[key] = v0 + dv * ((times[j]! - t0) / span)
      }
    }
  }

  return out
}

/**
 * EWMA 峰值裁剪：O(N) 滑动窗口突变检测 + 就地 EWMA 平滑
 */
export function cutPeakValues(
  data: AnyRecord[],
  keys: string[],
  alpha: number = 0.3,
  windowSize: number = 15,
  spikeThreshold: number = 0.3,
): AnyRecord[] {
  const n = data?.length ?? 0
  if (n === 0)
    return data

  const out: AnyRecord[] = Array.from({ length: n })
  for (let i = 0; i < n; i++) {
    const row = data[i]
    out[i] = row ? { ...row } : {}
  }

  const halfWindow = Math.floor(windowSize / 2)
  const vals = new Float64Array(n)
  const present = new Uint8Array(n)
  const oneMinusAlpha = 1 - alpha

  for (const key of keys) {
    for (let i = 0; i < n; i++) {
      const v = out[i]?.[key]
      if (typeof v === 'number') {
        vals[i] = v
        present[i] = 1
      }
      else {
        vals[i] = 0
        present[i] = 0
      }
    }

    // 第一步：O(N) 滑动窗口检测并移除突变值（保持与原左到右就地更新一致）
    let winSum = 0
    let winCount = 0
    const initEnd = Math.min(n - 1, halfWindow)
    for (let j = 0; j <= initEnd; j++) {
      if (present[j]) {
        winSum += vals[j]!
        winCount++
      }
    }

    for (let i = 0; i < n; i++) {
      if (i > 0) {
        const dropIdx = i - halfWindow - 1
        if (dropIdx >= 0 && present[dropIdx]) {
          winSum -= vals[dropIdx]!
          winCount--
          if (winCount === 0)
            winSum = 0
        }
        const addIdx = i + halfWindow
        if (addIdx < n && present[addIdx]) {
          winSum += vals[addIdx]!
          winCount++
        }
      }

      if (!present[i])
        continue

      const v = vals[i]!
      const neighborCount = winCount - 1
      if (neighborCount >= 2) {
        const neighborMean = (winSum - v) / neighborCount
        const isSpike = neighborMean > 0
          ? Math.abs(v - neighborMean) / neighborMean > spikeThreshold
          : Math.abs(v) > 10
        if (isSpike) {
          present[i] = 0
          winSum -= v
          winCount--
          if (winCount === 0)
            winSum = 0
        }
      }
    }

    // 第二步：就地 EWMA 平滑与填充
    let ewma: number | null = null
    for (let i = 0; i < n; i++) {
      const row = out[i]
      if (!row)
        continue
      if (present[i]) {
        const v = vals[i]!
        ewma = ewma === null ? v : alpha * v + oneMinusAlpha * ewma
        row[key] = ewma
      }
      else if (ewma !== null) {
        row[key] = ewma
      }
      else if (row[key] != null) {
        row[key] = null
      }
    }
  }

  return out
}

import type { GeometryCollection, Topology } from 'topojson-specification'
import { feature, mesh } from 'topojson-client'
import worldAtlasRaw from 'world-atlas/countries-110m.json'

export type RegionHealth = 'online' | 'partial' | 'offline'

export interface MapRegionNode {
  code: string
  coord: [number, number] // [lat, lon]
  status: RegionHealth
  isHub: boolean
}

export interface MapArcInput {
  code: string
  from: [number, number] // [lat, lon]
  to: [number, number] // [lat, lon]
  status: RegionHealth
  up: number
  down: number
  phaseOffset: number
}

export interface MapLabelLayout {
  code: string
  nodeX: number
  nodeY: number
  labelX: number
  labelY: number
  hasLeader: boolean
}

export interface MapRenderFlags {
  animateArcs: boolean
  animateRadar: boolean
  hoveredCode?: string | null
}

interface WorldTopology extends Topology {
  objects: {
    countries: GeometryCollection
    land: GeometryCollection
  }
}

type RingCoords = number[][]
type PolygonCoords = RingCoords[]

interface CountryGeoFeature {
  id: string
  polygons: PolygonCoords[]
}

interface ProjectedPoint {
  x: number
  y: number
}

interface MapViewport {
  width: number
  height: number
  mapLeft: number
  mapTop: number
  mapWidth: number
  mapHeight: number
}

interface ArcFlightState {
  phase: number
  prevPhase: number
  rippleAge: number
}

interface ResolvedArc {
  code: string
  status: RegionHealth
  up: number
  down: number
  p0: ProjectedPoint
  ctrl: ProjectedPoint
  p2: ProjectedPoint
}

interface ResolvedNode {
  code: string
  status: RegionHealth
  isHub: boolean
  x: number
  y: number
}

interface CachedMapLayers {
  baseCanvas: HTMLCanvasElement
  sweepCanvas: HTMLCanvasElement
  sweepBufferCanvas: HTMLCanvasElement
}

const worldAtlas = worldAtlasRaw as unknown as WorldTopology

// 经典中文世界地图（太平洋居中，大西洋西经 30° 切分）：欧非在最左、中国/东亚居左中焦点、北美/美国在右侧
const LON_START = -30
const LON_END = 330
const LON_SPAN = LON_END - LON_START
const LAT_MIN = -55
const LAT_MAX = 83.5
const MAP_INTRINSIC_ASPECT = 2.40

// 飞线速度与波形参数（帧差积分状态机，网速刷新零闪烁）
const ARC_TAIL_LENGTH = 0.78
const ARC_SEGMENTS = 32
const ARC_RIPPLE_DURATION = 1.15
const ARC_BASE_SPEED = 0.24
const ARC_MAX_SPEED = 1.22

// ISO-3166 alpha-2 到 world-atlas numeric ID 映射（高亮活跃服务器所在国家及中国）
const ISO2_TO_NUMERIC: Record<string, string[]> = {
  CN: ['156', '158'],
  HK: ['156'],
  MO: ['156'],
  TW: ['158'],
  US: ['840'],
  JP: ['392'],
  GB: ['826'],
  DE: ['276'],
  SG: ['702'],
  FR: ['250'],
  NL: ['528'],
  KR: ['410'],
  RU: ['643'],
  CA: ['124'],
  AU: ['036'],
  IN: ['356'],
  BR: ['076'],
  TR: ['792'],
  VN: ['704'],
  TH: ['764'],
  MY: ['458'],
  ID: ['360'],
  PH: ['608'],
  AE: ['784'],
  CH: ['756'],
  SE: ['752'],
  PL: ['616'],
  IT: ['380'],
  ES: ['724'],
  UA: ['804'],
  FI: ['246'],
  NO: ['578'],
  IE: ['372'],
  LU: ['442'],
  CZ: ['203'],
  AT: ['040'],
  ZA: ['710'],
  AR: ['032'],
  CL: ['152'],
  MX: ['484'],
}

// 典型区域优先避让至邻近海面空白处（适配中国在左中、美国在右的太平洋居中视角）
const PREFERRED_REGION_OFFSETS: Record<string, readonly [number, number]> = {
  US: [-78, 28], // 北美西南广阔太平洋海域
  CA: [-68, -28],
  GB: [42, -30], // 英国位于左侧靠边，往东北北海/挪威海避让不碰左边界
  IE: [48, 24],
  FR: [-44, 30],
  NL: [52, -26],
  DE: [52, 34], // 德国偏东南方向
  CH: [52, 36],
  IT: [50, 34],
  CN: [-64, -26],
  HK: [-56, 38], // 南海/印度洋海域
  MO: [-58, 42],
  TW: [60, 26],
  SG: [-54, 28],
  JP: [76, -14], // 日本以东开阔太平洋海域
  KR: [68, -32],
  AU: [68, 22],
}

let cachedCountries: CountryGeoFeature[] | null = null
let cachedLandPolygons: PolygonCoords[] | null = null
let cachedInternalBorders: number[][][] | null = null
let cachedCoastLines: number[][][] | null = null

function projectLatRaw(lat: number): number {
  // 正弦自然球面压缩：高纬自然收窄省空间且 83.5° 内零截断压扁，彻底杜绝顶部水平黑线
  const rad = (lat * Math.PI) / 180
  return Math.sin(rad * 0.92)
}

const RAW_Y_TOP = projectLatRaw(LAT_MAX)
const RAW_Y_BOTTOM = projectLatRaw(LAT_MIN)
const RAW_Y_SPAN = RAW_Y_TOP - RAW_Y_BOTTOM

function isAntarcticaLine(line: number[][]): boolean {
  if (line.length === 0)
    return true
  let maxLat = -90
  for (const pt of line) {
    if (pt[1]! > maxLat)
      maxLat = pt[1]!
  }
  return maxLat < -58
}

function isAntarcticaPolygon(polygon: PolygonCoords): boolean {
  const outer = polygon[0]
  if (!outer || outer.length === 0)
    return true
  return isAntarcticaLine(outer)
}

/**
 * 将经度映射到 [LON_START, LON_END)（即 [-30°, +330°)）
 */
function wrapLonToView(lon: number): number {
  let wrapped = lon
  while (wrapped < LON_START)
    wrapped += 360
  while (wrapped >= LON_END)
    wrapped -= 360
  return wrapped
}

/**
 * 将经纬度点链连续展开（消除跨 ±180° 的 360° 跳变，使俄罗斯等跨日期变更线轮廓自然合并）
 */
function unwrapLonCoords(coords: number[][]): number[][] {
  if (coords.length === 0)
    return []
  const result: number[][] = [[coords[0]![0]!, coords[0]![1]!]]
  for (let i = 1; i < coords.length; i++) {
    const prevLon = result[i - 1]![0]!
    let lon = coords[i]![0]!
    while (lon - prevLon > 180)
      lon -= 360
    while (lon - prevLon < -180)
      lon += 360
    result.push([lon, coords[i]![1]!])
  }
  return result
}

/**
 * Sutherland-Hodgman 单侧经度半平面裁剪，确保跨切线多边形在 fill / clip 时 100% 闭合零拉线
 */
function clipRingHalfPlane(
  ring: number[][],
  boundary: number,
  keepGreaterOrEqual: boolean,
): number[][] {
  if (ring.length === 0)
    return []
  const isInside = (lon: number) => keepGreaterOrEqual ? lon >= boundary : lon <= boundary
  const output: number[][] = []
  let prev = ring.at(-1)!
  let prevIn = isInside(prev[0]!)

  for (const curr of ring) {
    const currIn = isInside(curr[0]!)
    if (currIn !== prevIn) {
      const denom = curr[0]! - prev[0]!
      const t = Math.abs(denom) < 1e-9 ? 0 : (boundary - prev[0]!) / denom
      const lat = prev[1]! + t * (curr[1]! - prev[1]!)
      output.push([boundary, lat])
    }
    if (currIn)
      output.push(curr)
    prev = curr
    prevIn = currIn
  }
  return output
}

/**
 * 将原始多边形环按 [LON_START, LON_END] 精确切分为零跨屏撕裂的一个或多个闭合环
 */
function clipRingToLonRange(ring: number[][]): number[][][] {
  if (ring.length < 3)
    return []
  const unwrapped = unwrapLonCoords(ring)
  // 若 GeoJSON 末尾闭合点与首点经度相差 360°，说明为包裹极点的退化环，跳过
  const first = unwrapped[0]!
  const last = unwrapped.at(-1)!
  if (Math.abs(last[0]! - first[0]!) > 180)
    return []

  let minLon = Number.POSITIVE_INFINITY
  let maxLon = Number.NEGATIVE_INFINITY
  for (const pt of unwrapped) {
    if (pt[0]! < minLon)
      minLon = pt[0]!
    if (pt[0]! > maxLon)
      maxLon = pt[0]!
  }

  const clippedRings: number[][][] = []
  for (const shift of [-360, 0, 360]) {
    if (maxLon + shift <= LON_START || minLon + shift >= LON_END)
      continue
    const shifted = unwrapped.map(pt => [pt[0]! + shift, pt[1]!])
    let clipped = clipRingHalfPlane(shifted, LON_START, true)
    clipped = clipRingHalfPlane(clipped, LON_END, false)
    if (clipped.length >= 3)
      clippedRings.push(clipped)
  }
  return clippedRings
}

/**
 * 将折线（国界/海岸线）按 [LON_START, LON_END] 裁剪为若干连续折线段，不产生跨屏拉线与人工边框竖线
 */
function clipLineStringToLonRange(line: number[][]): number[][][] {
  if (line.length < 2)
    return []
  const unwrapped = unwrapLonCoords(line)
  let minLon = Number.POSITIVE_INFINITY
  let maxLon = Number.NEGATIVE_INFINITY
  for (const pt of unwrapped) {
    if (pt[0]! < minLon)
      minLon = pt[0]!
    if (pt[0]! > maxLon)
      maxLon = pt[0]!
  }

  const segments: number[][][] = []
  for (const shift of [-360, 0, 360]) {
    if (maxLon + shift < LON_START || minLon + shift > LON_END)
      continue
    let current: number[][] = []
    for (let i = 1; i < unwrapped.length; i++) {
      const x0 = unwrapped[i - 1]![0]! + shift
      const y0 = unwrapped[i - 1]![1]!
      const x1 = unwrapped[i]![0]! + shift
      const y1 = unwrapped[i]![1]!

      // 线段裁剪至 [LON_START, LON_END]
      let t0 = 0
      let t1 = 1
      const dx = x1 - x0
      if (Math.abs(dx) < 1e-9) {
        if (x0 < LON_START || x0 > LON_END) {
          if (current.length >= 2)
            segments.push(current)
          current = []
          continue
        }
      }
      else {
        const pMin = (LON_START - x0) / dx
        const pMax = (LON_END - x0) / dx
        const enter = Math.min(pMin, pMax)
        const exit = Math.max(pMin, pMax)
        t0 = Math.max(0, enter)
        t1 = Math.min(1, exit)
      }

      if (t0 <= t1) {
        const ax = x0 + t0 * dx
        const ay = y0 + t0 * (y1 - y0)
        const bx = x0 + t1 * dx
        const by = y0 + t1 * (y1 - y0)
        if (current.length === 0) {
          current.push([ax, ay], [bx, by])
        }
        else {
          const tail = current.at(-1)!
          if (Math.abs(tail[0]! - ax) < 1e-6 && Math.abs(tail[1]! - ay) < 1e-6) {
            current.push([bx, by])
          }
          else {
            if (current.length >= 2)
              segments.push(current)
            current = [[ax, ay], [bx, by]]
          }
        }
        if (t1 < 1) {
          if (current.length >= 2)
            segments.push(current)
          current = []
        }
      }
      else if (current.length >= 2) {
        segments.push(current)
        current = []
      }
    }
    if (current.length >= 2)
      segments.push(current)
  }
  return segments
}

function clipPolygonsToView(polygons: PolygonCoords[]): PolygonCoords[] {
  const out: PolygonCoords[] = []
  for (const poly of polygons) {
    const nextRings: RingCoords[] = []
    for (const ring of poly) {
      const parts = clipRingToLonRange(ring)
      for (const part of parts)
        nextRings.push(part)
    }
    if (nextRings.length > 0)
      out.push(nextRings)
  }
  return out
}

function ensureGeoCache() {
  if (cachedCountries && cachedLandPolygons && cachedInternalBorders && cachedCoastLines)
    return

  const collection = feature(worldAtlas, worldAtlas.objects.countries)
  const countries: CountryGeoFeature[] = []
  for (const item of collection.features) {
    const geom = item.geometry
    if (!geom)
      continue
    const id = item.id !== undefined ? String(item.id).padStart(3, '0') : ''
    if (id === '010')
      continue
    if (geom.type === 'Polygon') {
      const clipped = clipPolygonsToView([geom.coordinates as PolygonCoords])
      if (clipped.length > 0)
        countries.push({ id, polygons: clipped })
    }
    else if (geom.type === 'MultiPolygon') {
      const clipped = clipPolygonsToView(geom.coordinates as PolygonCoords[])
      if (clipped.length > 0)
        countries.push({ id, polygons: clipped })
    }
  }
  cachedCountries = countries

  const landFeature = feature(worldAtlas, worldAtlas.objects.land)
  const landPolygons: PolygonCoords[] = []
  const appendGeom = (geom: { type: string, coordinates?: unknown }) => {
    if (geom.type === 'Polygon') {
      const poly = geom.coordinates as PolygonCoords
      if (!isAntarcticaPolygon(poly)) {
        for (const clipped of clipPolygonsToView([poly]))
          landPolygons.push(clipped)
      }
    }
    else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates as PolygonCoords[]) {
        if (!isAntarcticaPolygon(poly)) {
          for (const clipped of clipPolygonsToView([poly]))
            landPolygons.push(clipped)
        }
      }
    }
  }
  for (const f of landFeature.features) {
    if (f.geometry)
      appendGeom(f.geometry as { type: string, coordinates?: unknown })
  }
  cachedLandPolygons = landPolygons

  const internalMesh = mesh(worldAtlas, worldAtlas.objects.countries, (a, b) => a !== b)
  const clippedInternal: number[][][] = []
  if (internalMesh.type === 'MultiLineString') {
    for (const line of internalMesh.coordinates) {
      if (isAntarcticaLine(line))
        continue
      for (const seg of clipLineStringToLonRange(line))
        clippedInternal.push(seg)
    }
  }
  cachedInternalBorders = clippedInternal

  const coastMesh = mesh(worldAtlas, worldAtlas.objects.land)
  const clippedCoast: number[][][] = []
  if (coastMesh.type === 'MultiLineString') {
    for (const line of coastMesh.coordinates) {
      if (isAntarcticaLine(line))
        continue
      for (const seg of clipLineStringToLonRange(line))
        clippedCoast.push(seg)
    }
  }
  cachedCoastLines = clippedCoast
}

function resolveHighlightCountryIds(activeCodes: string[]): Set<string> {
  const ids = new Set<string>()
  for (const code of activeCodes) {
    const mapped = ISO2_TO_NUMERIC[code.toUpperCase()]
    if (mapped) {
      for (const id of mapped)
        ids.add(id)
    }
  }
  return ids
}

function computeViewport(width: number, height: number): MapViewport {
  const padX = Math.max(12, Math.min(22, width * 0.016))
  const padTop = Math.max(12, Math.min(18, height * 0.04))
  const padBottom = Math.max(10, Math.min(16, height * 0.035))
  const availW = Math.max(1, width - padX * 2)
  const availH = Math.max(1, height - padTop - padBottom)

  let mapWidth = availW
  let mapHeight = mapWidth / MAP_INTRINSIC_ASPECT
  if (mapHeight > availH) {
    mapHeight = availH
    mapWidth = mapHeight * MAP_INTRINSIC_ASPECT
  }
  const mapLeft = (width - mapWidth) * 0.5
  const mapTop = padTop + (availH - mapHeight) * 0.52
  return { width, height, mapLeft, mapTop, mapWidth, mapHeight }
}

function projectClippedCoord(lat: number, shiftedLon: number, vp: MapViewport): ProjectedPoint {
  const u = (shiftedLon - LON_START) / LON_SPAN
  const v = (RAW_Y_TOP - projectLatRaw(lat)) / RAW_Y_SPAN
  return {
    x: vp.mapLeft + u * vp.mapWidth,
    y: vp.mapTop + v * vp.mapHeight,
  }
}

function projectCoord(lat: number, lon: number, vp: MapViewport): ProjectedPoint {
  return projectClippedCoord(lat, wrapLonToView(lon), vp)
}

function tracePolygons(
  ctx: CanvasRenderingContext2D,
  polygons: PolygonCoords[],
  vp: MapViewport,
) {
  ctx.beginPath()
  for (const polygon of polygons) {
    for (const ring of polygon) {
      if (ring.length < 2)
        continue
      const start = projectClippedCoord(ring[0]![1]!, ring[0]![0]!, vp)
      ctx.moveTo(start.x, start.y)
      for (let i = 1; i < ring.length; i++) {
        const pt = projectClippedCoord(ring[i]![1]!, ring[i]![0]!, vp)
        ctx.lineTo(pt.x, pt.y)
      }
      ctx.closePath()
    }
  }
}

function traceLineStrings(
  ctx: CanvasRenderingContext2D,
  lines: number[][][],
  vp: MapViewport,
) {
  ctx.beginPath()
  for (const line of lines) {
    if (line.length < 2)
      continue
    const start = projectClippedCoord(line[0]![1]!, line[0]![0]!, vp)
    ctx.moveTo(start.x, start.y)
    for (let i = 1; i < line.length; i++) {
      const pt = projectClippedCoord(line[i]![1]!, line[i]![0]!, vp)
      ctx.lineTo(pt.x, pt.y)
    }
  }
}

function evaluateQuadratic(p0: ProjectedPoint, ctrl: ProjectedPoint, p2: ProjectedPoint, t: number): ProjectedPoint {
  const inv = 1 - t
  return {
    x: inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p2.x,
    y: inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p2.y,
  }
}

function computeArcControlPoint(
  p0: ProjectedPoint,
  p2: ProjectedPoint,
  vp: MapViewport,
): ProjectedPoint {
  const dx = p2.x - p0.x
  const dy = p2.y - p0.y
  const dist = Math.hypot(dx, dy)
  const midX = (p0.x + p2.x) * 0.5
  const midY = (p0.y + p2.y) * 0.5
  const lift = Math.min(Math.max(dist * 0.28, 34), vp.height * 0.43)
  return {
    x: midX + dy * 0.05,
    y: Math.max(14, midY - lift),
  }
}

function computeArcSpeed(upBytesPerSec: number, downBytesPerSec: number): number {
  const totalBytesPerSec = Math.max(0, upBytesPerSec + downBytesPerSec)
  if (totalBytesPerSec <= 1024)
    return ARC_BASE_SPEED
  const speedBoost = Math.log10(totalBytesPerSec / 1024) * 0.14
  return Math.min(ARC_MAX_SPEED, ARC_BASE_SPEED + speedBoost)
}

/**
 * 绘制精密蜂巢式点阵（奇数行错位 0.5 步长，比僵硬方格更细腻有科幻全息质感）
 */
function drawHexDotMatrix(
  ctx: CanvasRenderingContext2D,
  vp: MapViewport,
  stepX: number,
  stepY: number,
  radius: number,
  fillStyle: string | CanvasGradient,
) {
  ctx.fillStyle = fillStyle
  ctx.beginPath()
  const startX = Math.floor(vp.mapLeft / stepX) * stepX
  const endX = vp.mapLeft + vp.mapWidth + stepX
  const startY = Math.floor(vp.mapTop / stepY) * stepY
  const endY = vp.mapTop + vp.mapHeight + stepY
  let row = 0
  for (let y = startY; y <= endY; y += stepY) {
    const offset = (row & 1) === 1 ? stepX * 0.5 : 0
    for (let x = startX + offset; x <= endX; x += stepX) {
      ctx.moveTo(x + radius, y)
      ctx.arc(x, y, radius, 0, Math.PI * 2)
    }
    row += 1
  }
  ctx.fill()
}

/**
 * 绘制科幻全息大屏底图 + 全息扫描高光点阵层（离线一次渲染，60fps 零重绘开销）
 */
function renderHoloMapLayers(
  vp: MapViewport,
  dpr: number,
  isDark: boolean,
  activeCountryCodes: string[],
): CachedMapLayers {
  ensureGeoCache()
  const pixelW = Math.max(1, Math.round(vp.width * dpr))
  const pixelH = Math.max(1, Math.round(vp.height * dpr))

  const baseCanvas = document.createElement('canvas')
  baseCanvas.width = pixelW
  baseCanvas.height = pixelH
  const ctx = baseCanvas.getContext('2d')!
  ctx.scale(dpr, dpr)

  // 1) 背景全透明，完全交由外层同款毛玻璃容器透出主题流体/自定义壁纸（仅加极轻柔边缘暗角增强立体层次）
  if (isDark) {
    const cx = vp.width * 0.5
    const cy = vp.height * 0.48
    const maxR = Math.hypot(vp.width * 0.65, vp.height * 0.72)
    const vignette = ctx.createRadialGradient(cx, cy, vp.height * 0.18, cx, cy, maxR)
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
    vignette.addColorStop(0.75, 'rgba(0, 0, 0, 0.06)')
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.16)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, vp.width, vp.height)
  }

  // 2) 极简稀疏黑白经纬引导虚线与微准星
  ctx.save()
  const guideColor = isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.05)'
  const eqColor = isDark ? 'rgba(255, 255, 255, 0.085)' : 'rgba(15, 23, 42, 0.09)'

  ctx.lineWidth = 0.7
  ctx.setLineDash([2, 6])
  for (let lon = 0; lon <= 300; lon += 60) {
    const pt = projectClippedCoord(0, lon, vp)
    ctx.strokeStyle = guideColor
    ctx.beginPath()
    ctx.moveTo(Math.round(pt.x) + 0.5, 12)
    ctx.lineTo(Math.round(pt.x) + 0.5, vp.height - 12)
    ctx.stroke()
  }
  for (let lat = -30; lat <= 60; lat += 30) {
    const pt = projectClippedCoord(lat, 0, vp)
    ctx.strokeStyle = lat === 0 ? eqColor : guideColor
    ctx.beginPath()
    ctx.moveTo(12, Math.round(pt.y) + 0.5)
    ctx.lineTo(vp.width - 12, Math.round(pt.y) + 0.5)
    ctx.stroke()
  }
  ctx.setLineDash([])

  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.16)'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  for (let lon = 0; lon <= 300; lon += 60) {
    for (let lat = -30; lat <= 60; lat += 30) {
      const pt = projectClippedCoord(lat, lon, vp)
      ctx.moveTo(pt.x - 2.8, pt.y)
      ctx.lineTo(pt.x + 2.8, pt.y)
      ctx.moveTo(pt.x, pt.y - 2.8)
      ctx.lineTo(pt.x, pt.y + 2.8)
    }
  }
  ctx.stroke()
  ctx.restore()

  const countries = cachedCountries!
  const landPolygons = cachedLandPolygons!
  const highlightIds = resolveHighlightCountryIds(activeCountryCodes)

  // 点阵间距随画布尺寸自适配，巨幕放大后依然保持细腻清晰的黄金密度
  const stepX = Math.max(4.4, Math.min(6.0, vp.mapWidth / 184))
  const stepY = stepX * 0.88
  const baseDotR = Math.max(1.0, Math.min(1.36, stepX * 0.235))

  // 3) 陆地极薄黑白沉稳基底（平时克制低对比，留足雷达掠过点亮的纵向呼吸感）
  ctx.save()
  ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.032)' : 'rgba(15, 23, 42, 0.035)'
  tracePolygons(ctx, landPolygons, vp)
  ctx.fill()
  ctx.restore()

  // 4) 核心主角：沉稳微暗态黑白极简点阵大陆（暗色淡银白，亮色淡石墨灰）
  ctx.save()
  tracePolygons(ctx, landPolygons, vp)
  ctx.clip()

  const dotGrad = ctx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    dotGrad.addColorStop(0, 'rgba(255, 255, 255, 0.25)')
    dotGrad.addColorStop(0.55, 'rgba(228, 228, 231, 0.19)')
    dotGrad.addColorStop(1, 'rgba(180, 184, 194, 0.15)')
  }
  else {
    dotGrad.addColorStop(0, 'rgba(24, 24, 27, 0.22)')
    dotGrad.addColorStop(0.55, 'rgba(39, 39, 42, 0.17)')
    dotGrad.addColorStop(1, 'rgba(63, 63, 70, 0.13)')
  }
  drawHexDotMatrix(ctx, vp, stepX, stepY, baseDotR, dotGrad)
  ctx.restore()

  // 5) 已点亮国家（有服务器所在国）：参考图同款琉璃冰湖青蓝（基态沉稳通透，雷达扫过时璀璨亮起）
  ctx.save()
  ctx.beginPath()
  for (const country of countries) {
    if (!highlightIds.has(country.id))
      continue
    for (const polygon of country.polygons) {
      for (const ring of polygon) {
        if (ring.length < 2)
          continue
        const start = projectClippedCoord(ring[0]![1]!, ring[0]![0]!, vp)
        ctx.moveTo(start.x, start.y)
        for (let i = 1; i < ring.length; i++) {
          const pt = projectClippedCoord(ring[i]![1]!, ring[i]![0]!, vp)
          ctx.lineTo(pt.x, pt.y)
        }
        ctx.closePath()
      }
    }
  }
  ctx.clip()

  const baseTealFill = ctx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    baseTealFill.addColorStop(0, 'rgba(20, 158, 188, 0.30)')
    baseTealFill.addColorStop(1, 'rgba(11, 122, 150, 0.24)')
  }
  else {
    baseTealFill.addColorStop(0, 'rgba(20, 158, 188, 0.30)')
    baseTealFill.addColorStop(1, 'rgba(13, 134, 162, 0.24)')
  }
  ctx.fillStyle = baseTealFill
  ctx.fillRect(vp.mapLeft, vp.mapTop, vp.mapWidth, vp.mapHeight)

  const activeDotGrad = ctx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    activeDotGrad.addColorStop(0, 'rgba(92, 218, 238, 0.44)')
    activeDotGrad.addColorStop(1, 'rgba(34, 182, 210, 0.32)')
  }
  else {
    activeDotGrad.addColorStop(0, 'rgba(12, 126, 154, 0.36)')
    activeDotGrad.addColorStop(1, 'rgba(16, 148, 178, 0.28)')
  }
  drawHexDotMatrix(ctx, vp, stepX, stepY, baseDotR * 1.06, activeDotGrad)
  ctx.restore()

  // 6) 沉稳底层国界与海岸细线（未点亮为极简黑白灰，已点亮国家配参考图同款清晰冰青描边）
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.075)' : 'rgba(24, 24, 27, 0.14)'
  ctx.lineWidth = 0.6
  traceLineStrings(ctx, cachedInternalBorders!, vp)
  ctx.stroke()

  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(24, 24, 27, 0.22)'
  ctx.lineWidth = 0.75
  traceLineStrings(ctx, cachedCoastLines!, vp)
  ctx.stroke()

  ctx.strokeStyle = isDark ? 'rgba(79, 209, 232, 0.56)' : 'rgba(16, 156, 186, 0.62)'
  ctx.lineWidth = 1.0
  for (const country of countries) {
    if (!highlightIds.has(country.id))
      continue
    tracePolygons(ctx, country.polygons, vp)
    ctx.stroke()
  }
  ctx.restore()

  // 7) 预渲染“雷达点亮完整陆地层”（海洋 100% 全透明！普通陆地极简黑白点亮，已点亮国家绽放参考图琉璃冰湖青蓝）
  const sweepCanvas = document.createElement('canvas')
  sweepCanvas.width = pixelW
  sweepCanvas.height = pixelH
  const sCtx = sweepCanvas.getContext('2d')!
  sCtx.scale(dpr, dpr)

  // 7a) 点亮态普通陆地（黑白极简）
  sCtx.save()
  tracePolygons(sCtx, landPolygons, vp)
  sCtx.clip()
  sCtx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.075)' : 'rgba(9, 9, 11, 0.055)'
  sCtx.fillRect(vp.mapLeft, vp.mapTop, vp.mapWidth, vp.mapHeight)
  const brightDotGrad = sCtx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    brightDotGrad.addColorStop(0, 'rgba(255, 255, 255, 0.86)')
    brightDotGrad.addColorStop(0.55, 'rgba(228, 228, 231, 0.70)')
    brightDotGrad.addColorStop(1, 'rgba(180, 184, 194, 0.56)')
  }
  else {
    brightDotGrad.addColorStop(0, 'rgba(9, 9, 11, 0.68)')
    brightDotGrad.addColorStop(0.55, 'rgba(24, 24, 27, 0.54)')
    brightDotGrad.addColorStop(1, 'rgba(63, 63, 70, 0.42)')
  }
  drawHexDotMatrix(sCtx, vp, stepX, stepY, baseDotR * 1.12, brightDotGrad)
  sCtx.restore()

  // 7b) 点亮态活跃国家：参考图同款通透琉璃冰湖青蓝填充（#149eb8 ~ #0e8aa6）+ 浅冰青微点阵
  sCtx.save()
  sCtx.beginPath()
  for (const country of countries) {
    if (!highlightIds.has(country.id))
      continue
    for (const polygon of country.polygons) {
      for (const ring of polygon) {
        if (ring.length < 2)
          continue
        const start = projectClippedCoord(ring[0]![1]!, ring[0]![0]!, vp)
        sCtx.moveTo(start.x, start.y)
        for (let i = 1; i < ring.length; i++) {
          const pt = projectClippedCoord(ring[i]![1]!, ring[i]![0]!, vp)
          sCtx.lineTo(pt.x, pt.y)
        }
        sCtx.closePath()
      }
    }
  }
  sCtx.clip()
  const brightTealFill = sCtx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    brightTealFill.addColorStop(0, 'rgba(24, 168, 198, 0.62)')
    brightTealFill.addColorStop(1, 'rgba(14, 132, 162, 0.52)')
  }
  else {
    brightTealFill.addColorStop(0, 'rgba(20, 164, 194, 0.56)')
    brightTealFill.addColorStop(1, 'rgba(14, 138, 168, 0.46)')
  }
  sCtx.fillStyle = brightTealFill
  sCtx.fillRect(vp.mapLeft, vp.mapTop, vp.mapWidth, vp.mapHeight)

  const brightActiveGrad = sCtx.createLinearGradient(vp.mapLeft, vp.mapTop, vp.mapLeft, vp.mapTop + vp.mapHeight)
  if (isDark) {
    brightActiveGrad.addColorStop(0, 'rgba(162, 240, 252, 0.72)')
    brightActiveGrad.addColorStop(1, 'rgba(79, 209, 232, 0.54)')
  }
  else {
    brightActiveGrad.addColorStop(0, 'rgba(12, 118, 146, 0.46)')
    brightActiveGrad.addColorStop(1, 'rgba(16, 142, 170, 0.36)')
  }
  drawHexDotMatrix(sCtx, vp, stepX, stepY, baseDotR * 1.12, brightActiveGrad)
  sCtx.restore()

  // 7c) 点亮态海岸轮廓 + 参考图同款晶莹冰青亮边（#4fd1e8）
  sCtx.save()
  sCtx.lineJoin = 'round'
  sCtx.lineCap = 'round'
  sCtx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(24, 24, 27, 0.26)'
  sCtx.lineWidth = 0.7
  traceLineStrings(sCtx, cachedInternalBorders!, vp)
  sCtx.stroke()

  if (isDark) {
    sCtx.shadowColor = 'rgba(255, 255, 255, 0.45)'
    sCtx.shadowBlur = 6
    sCtx.strokeStyle = 'rgba(255, 255, 255, 0.62)'
    sCtx.lineWidth = 0.95
  }
  else {
    sCtx.strokeStyle = 'rgba(24, 24, 27, 0.48)'
    sCtx.lineWidth = 0.85
  }
  traceLineStrings(sCtx, cachedCoastLines!, vp)
  sCtx.stroke()

  if (isDark) {
    sCtx.shadowColor = 'rgba(56, 217, 245, 0.80)'
    sCtx.shadowBlur = 8
    sCtx.strokeStyle = 'rgba(103, 232, 249, 0.96)'
    sCtx.lineWidth = 1.35
  }
  else {
    sCtx.shadowColor = 'rgba(14, 165, 196, 0.30)'
    sCtx.shadowBlur = 3
    sCtx.strokeStyle = 'rgba(34, 205, 232, 0.95)'
    sCtx.lineWidth = 1.25
  }
  for (const country of countries) {
    if (!highlightIds.has(country.id))
      continue
    tracePolygons(sCtx, country.polygons, vp)
    sCtx.stroke()
  }
  sCtx.restore()

  // 复用离屏合成缓冲（每帧用 destination-in 蒙版合成余晖，零 GC 分配）
  const sweepBufferCanvas = document.createElement('canvas')
  sweepBufferCanvas.width = pixelW
  sweepBufferCanvas.height = pixelH

  return { baseCanvas, sweepCanvas, sweepBufferCanvas }
}

/**
 * 为多个地区网速胶囊计算零重叠、不出界、尽量避开大陆与弧线的智能布局
 */
function computeSmartLabelLayouts(
  nodes: ResolvedNode[],
  vp: MapViewport,
): MapLabelLayout[] {
  const pillW = vp.width < 460 ? 68 : vp.width < 560 ? 76 : 84
  const pillH = vp.width < 460 ? 30 : 32
  const pad = vp.width < 460 ? 6 : 12

  const baseCandidates: ReadonlyArray<readonly [dx: number, dy: number]> = [
    [66, -24],
    [-66, -24],
    [66, 28],
    [-66, 28],
    [0, -38],
    [0, 38],
    [80, 0],
    [-80, 0],
    [78, -44],
    [-78, -44],
    [78, 44],
    [-78, 44],
  ]

  const placedRects: Array<{ x: number, y: number, w: number, h: number }> = []
  const layouts: MapLabelLayout[] = []
  const sorted = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)

  for (const node of sorted) {
    const offsetScale = Math.max(0.76, Math.min(1, vp.mapWidth / 760))
    const rawPreferred = PREFERRED_REGION_OFFSETS[node.code]
    const preferred: readonly [number, number] | undefined = rawPreferred
      ? [rawPreferred[0] * offsetScale, rawPreferred[1] * offsetScale]
      : undefined
    const candidates = preferred ? [preferred, ...baseCandidates] : baseCandidates

    let bestCx = Math.min(Math.max(node.x, pad + pillW / 2), vp.width - pad - pillW / 2)
    let bestCy = Math.min(Math.max(node.y - 34, pad + pillH / 2), vp.height - pad - pillH / 2)
    let bestScore = Number.POSITIVE_INFINITY

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const [dx, dy] = candidates[cIdx]!
      const cx = Math.min(Math.max(node.x + dx, pad + pillW / 2), vp.width - pad - pillW / 2)
      const cy = Math.min(Math.max(node.y + dy, pad + pillH / 2), vp.height - pad - pillH / 2)
      const rx = cx - pillW / 2
      const ry = cy - pillH / 2

      let penalty = cIdx * 8 + Math.hypot(cx - node.x, cy - node.y) * 0.12

      for (const rect of placedRects) {
        const ox = Math.max(0, Math.min(rx + pillW + 6, rect.x + rect.w) - Math.max(rx - 6, rect.x))
        const oy = Math.max(0, Math.min(ry + pillH + 6, rect.y + rect.h) - Math.max(ry - 6, rect.y))
        if (ox > 0 && oy > 0)
          penalty += ox * oy * 16
      }

      for (const other of nodes) {
        if (
          other.x >= rx - 10
          && other.x <= rx + pillW + 10
          && other.y >= ry - 10
          && other.y <= ry + pillH + 10
        ) {
          penalty += 2200
        }
      }

      if (penalty < bestScore) {
        bestScore = penalty
        bestCx = cx
        bestCy = cy
      }
    }

    placedRects.push({
      x: bestCx - pillW / 2,
      y: bestCy - pillH / 2,
      w: pillW,
      h: pillH,
    })

    const dist = Math.hypot(bestCx - node.x, bestCy - node.y)
    layouts.push({
      code: node.code,
      nodeX: node.x,
      nodeY: node.y,
      labelX: bestCx,
      labelY: bestCy,
      hasLeader: dist > 26,
    })
  }

  return layouts
}

export class WorldMapCanvasEngine {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private viewport: MapViewport
  private dpr: number
  private isDark: boolean

  private cachedLayers: CachedMapLayers | null = null
  private layersKey = ''

  private rawRegions: MapRegionNode[] = []
  private rawArcs: MapArcInput[] = []
  private resolvedNodes: ResolvedNode[] = []
  private resolvedArcs: ResolvedArc[] = []
  private labelLayouts: MapLabelLayout[] = []

  private flightStates = new Map<string, ArcFlightState>()
  private lastFrameMs: number | null = null
  private hudAngle = 0
  private radarPulse = 0
  private sweepProgress = 0.18

  constructor(
    canvas: HTMLCanvasElement,
    options: { width: number, height: number, dpr: number, isDark: boolean },
  ) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx)
      throw new Error('Failed to acquire 2D canvas context for WorldMapCanvasEngine')
    this.ctx = ctx
    this.dpr = options.dpr
    this.isDark = options.isDark
    this.viewport = computeViewport(Math.max(1, options.width), Math.max(1, options.height))
    this.syncCanvasBackingSize()
  }

  private syncCanvasBackingSize() {
    const targetW = Math.max(1, Math.round(this.viewport.width * this.dpr))
    const targetH = Math.max(1, Math.round(this.viewport.height * this.dpr))
    if (this.canvas.width !== targetW)
      this.canvas.width = targetW
    if (this.canvas.height !== targetH)
      this.canvas.height = targetH
  }

  private rebuildResolvedGeometry() {
    this.resolvedNodes = this.rawRegions.map((region) => {
      const pt = projectCoord(region.coord[0], region.coord[1], this.viewport)
      return {
        code: region.code,
        status: region.status,
        isHub: region.isHub,
        x: pt.x,
        y: pt.y,
      }
    })

    const nextStates = new Map<string, ArcFlightState>()
    this.resolvedArcs = this.rawArcs.map((arc) => {
      const p0 = projectCoord(arc.from[0], arc.from[1], this.viewport)
      const p2 = projectCoord(arc.to[0], arc.to[1], this.viewport)
      const ctrl = computeArcControlPoint(p0, p2, this.viewport)
      const prev = this.flightStates.get(arc.code)
      if (prev) {
        nextStates.set(arc.code, prev)
      }
      else {
        const initPhase = ((arc.phaseOffset % 1) + 1) % 1
        nextStates.set(arc.code, {
          phase: initPhase,
          prevPhase: initPhase,
          rippleAge: -1,
        })
      }
      return {
        code: arc.code,
        status: arc.status,
        up: arc.up,
        down: arc.down,
        p0,
        ctrl,
        p2,
      }
    })
    this.flightStates = nextStates
    this.labelLayouts = computeSmartLabelLayouts(this.resolvedNodes, this.viewport)
  }

  private ensureLayers() {
    const activeKey = this.rawRegions.map(r => r.code).sort().join(',')
    const key = `${Math.round(this.viewport.width)}x${Math.round(this.viewport.height)}@${this.dpr.toFixed(2)}:${this.isDark ? 'd' : 'l'}:${activeKey}`
    if (this.cachedLayers && this.layersKey === key)
      return
    this.cachedLayers = renderHoloMapLayers(
      this.viewport,
      this.dpr,
      this.isDark,
      this.rawRegions.map(r => r.code),
    )
    this.layersKey = key
  }

  setTopology(regions: MapRegionNode[], arcs: MapArcInput[]) {
    this.rawRegions = regions
    this.rawArcs = arcs
    this.rebuildResolvedGeometry()
    this.ensureLayers()
  }

  updateRates(rates: Map<string, { up: number, down: number }>) {
    for (const arc of this.resolvedArcs) {
      if (arc.status !== 'online')
        continue
      const rate = rates.get(arc.code)
      arc.up = rate ? rate.up : 0
      arc.down = rate ? rate.down : 0
    }
  }

  setTheme(isDark: boolean) {
    if (this.isDark === isDark)
      return
    this.isDark = isDark
    this.ensureLayers()
  }

  resize(width: number, height: number, dpr: number) {
    const safeW = Math.max(1, width)
    const safeH = Math.max(1, height)
    if (
      Math.abs(this.viewport.width - safeW) < 0.5
      && Math.abs(this.viewport.height - safeH) < 0.5
      && Math.abs(this.dpr - dpr) < 0.01
    ) {
      return
    }
    this.dpr = dpr
    this.viewport = computeViewport(safeW, safeH)
    this.syncCanvasBackingSize()
    this.rebuildResolvedGeometry()
    this.ensureLayers()
  }

  getLabelLayouts(): MapLabelLayout[] {
    return this.labelLayouts
  }

  hitTestRegion(localX: number, localY: number, radius = 16): string | null {
    let bestCode: string | null = null
    let bestDist = radius
    for (const node of this.resolvedNodes) {
      const d = Math.hypot(localX - node.x, localY - node.y)
      if (d <= bestDist) {
        bestDist = d
        bestCode = node.code
      }
    }
    return bestCode
  }

  resetClock() {
    this.lastFrameMs = null
  }

  renderFrame(nowMs: number, flags: MapRenderFlags) {
    this.ensureLayers()

    const dtSec = this.lastFrameMs === null
      ? 0
      : Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000))
    this.lastFrameMs = nowMs

    if (flags.animateRadar) {
      this.hudAngle = (this.hudAngle + dtSec * 0.24) % (Math.PI * 2)
      this.radarPulse = (this.radarPulse + dtSec * 0.34) % 1
      // 柔和雷达扫描周期（~8.5s 一轮：从左扫到右，余晖丝滑滑出右边缘后再开启新一轮）
      this.sweepProgress = (this.sweepProgress + dtSec * 0.12) % 1
    }

    const ctx = this.ctx
    const { width, height } = this.viewport
    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    // 1) 粘贴沉稳底图（背景、稀疏引导线与微暗陆地基态）
    if (this.cachedLayers)
      ctx.drawImage(this.cachedLayers.baseCanvas, 0, 0, width, height)

    // 2) 纯陆地雷达荧光余晖层（无海洋长方形框！雷达扫过瞬间点亮大陆点阵，过去后拖出绵长柔光余晖逐渐变暗）
    if (this.cachedLayers) {
      if (flags.animateRadar) {
        this.drawLandRadarPhosphor(ctx, this.cachedLayers)
      }
      else {
        // 静态模式下以舒适均匀亮度展示完整世界版图
        ctx.save()
        ctx.globalAlpha = 0.68
        ctx.drawImage(this.cachedLayers.sweepCanvas, 0, 0, width, height)
        ctx.restore()
      }
    }

    // 3) 中心枢纽全息双环刻度 HUD
    this.drawHubHoloReticle(ctx, flags.animateRadar)

    // 4) 极细科技引导折线
    this.drawLabelLeaders(ctx, flags.hoveredCode ?? null)

    // 5) 在线淡雅底轨 + 离线柔和红轨 + 动态翠绿渐细飞线 + 双层落地水波
    this.drawArcsAndRipples(ctx, dtSec, flags)

    // 6) 精密几何节点锚点
    this.drawRegionNodes(ctx, flags.hoveredCode ?? null)

    ctx.restore()
  }

  /**
   * 纯陆地荧光雷达余晖（Phosphor Decay）：
   * 仅作用于真实陆地点阵与海岸轮廓（海洋 100% 透明无任何长方形色块），
   * 雷达波锋面经过时大陆璀璨点亮，锋面过去后随长尾余晖平滑渐暗回沉稳底态。
   */
  private drawLandRadarPhosphor(ctx: CanvasRenderingContext2D, layers: CachedMapLayers) {
    const { width, height, mapLeft, mapWidth } = this.viewport
    const trailLen = Math.max(260, mapWidth * 0.44)
    const leadFeather = 28
    const totalTravel = mapWidth + trailLen + leadFeather * 2
    const headX = mapLeft - leadFeather + this.sweepProgress * totalTravel
    const tailX = headX - trailLen
    const frontEndX = headX + leadFeather

    if (frontEndX < 0 || tailX > width)
      return

    const bufCtx = layers.sweepBufferCanvas.getContext('2d')
    if (!bufCtx)
      return

    bufCtx.save()
    bufCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    bufCtx.globalCompositeOperation = 'source-over'
    bufCtx.clearRect(0, 0, width, height)
    bufCtx.drawImage(layers.sweepCanvas, 0, 0, width, height)

    // destination-in 余晖衰减蒙版：尾部彻底渐隐 → 中段平滑变暗 → 波峰 100% 点亮 → 前沿 28px 柔羽化无硬边
    bufCtx.globalCompositeOperation = 'destination-in'
    const maskGrad = bufCtx.createLinearGradient(tailX, 0, frontEndX, 0)
    maskGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0)')
    maskGrad.addColorStop(0.22, 'rgba(0, 0, 0, 0.08)')
    maskGrad.addColorStop(0.48, 'rgba(0, 0, 0, 0.28)')
    maskGrad.addColorStop(0.74, 'rgba(0, 0, 0, 0.66)')
    maskGrad.addColorStop(0.92, 'rgba(0, 0, 0, 1.0)')
    maskGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)')
    bufCtx.fillStyle = maskGrad
    bufCtx.fillRect(0, 0, width, height)
    bufCtx.restore()

    ctx.drawImage(layers.sweepBufferCanvas, 0, 0, width, height)
  }

  private drawHubHoloReticle(ctx: CanvasRenderingContext2D, animateRadar: boolean) {
    const hub = this.resolvedNodes.find(n => n.isHub)
    if (!hub)
      return

    const rOuter = Math.max(24, Math.min(44, this.viewport.mapWidth * 0.05))
    const rInner = rOuter * 0.62
    const rgb = this.isDark ? '103, 232, 249' : '6, 182, 212'

    ctx.save()
    // 内圈反向微旋 4 段科幻弧框
    ctx.save()
    ctx.translate(hub.x, hub.y)
    ctx.rotate(-this.hudAngle * 0.7)
    ctx.strokeStyle = `rgba(${rgb}, ${this.isDark ? 0.34 : 0.34})`
    ctx.lineWidth = 1.0
    for (let i = 0; i < 4; i++) {
      const a0 = i * (Math.PI / 2) + 0.18
      const a1 = a0 + Math.PI / 2 - 0.36
      ctx.beginPath()
      ctx.arc(0, 0, rInner, a0, a1)
      ctx.stroke()
    }
    ctx.restore()

    // 外圈正向微旋细虚线环
    ctx.save()
    ctx.translate(hub.x, hub.y)
    ctx.rotate(this.hudAngle)
    ctx.strokeStyle = `rgba(${rgb}, ${this.isDark ? 0.24 : 0.26})`
    ctx.lineWidth = 0.85
    ctx.setLineDash([3, 6])
    ctx.beginPath()
    ctx.arc(0, 0, rOuter, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // 克制冰青脉冲雷达扩圈
    if (animateRadar) {
      const pulseR = 6 + this.radarPulse * (rOuter * 1.35 - 6)
      const alpha = (1 - this.radarPulse) * (this.isDark ? 0.26 : 0.26)
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`
      ctx.lineWidth = 0.95
      ctx.beginPath()
      ctx.arc(hub.x, hub.y, pulseR, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawLabelLeaders(ctx: CanvasRenderingContext2D, hoveredCode: string | null) {
    ctx.save()
    for (const layout of this.labelLayouts) {
      if (!layout.hasLeader)
        continue
      const isHovered = hoveredCode === layout.code
      const elbowX = layout.nodeX + (layout.labelX - layout.nodeX) * 0.45
      const elbowY = layout.labelY
      ctx.strokeStyle = isHovered
        ? (this.isDark ? 'rgba(103, 232, 249, 0.84)' : 'rgba(6, 182, 212, 0.85)')
        : (this.isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(24, 24, 27, 0.26)')
      ctx.lineWidth = isHovered ? 1.15 : 0.8
      ctx.beginPath()
      ctx.moveTo(layout.nodeX, layout.nodeY)
      ctx.lineTo(elbowX, elbowY)
      ctx.lineTo(layout.labelX, layout.labelY)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawArcsAndRipples(
    ctx: CanvasRenderingContext2D,
    dtSec: number,
    flags: MapRenderFlags,
  ) {
    const hoveredCode = flags.hoveredCode ?? null

    for (const arc of this.resolvedArcs) {
      const isHovered = hoveredCode === arc.code
      // 1) 离线 / 部分离线地区（如 HK）：不绘制飞线与轨道，仅在地图节点处亮起警示红点
      if (arc.status !== 'online')
        continue

      // 2) 在线弧线极淡冰青静态轨迹底轨
      ctx.save()
      ctx.lineCap = 'round'
      ctx.strokeStyle = this.isDark
        ? (isHovered ? 'rgba(103, 232, 249, 0.50)' : 'rgba(103, 232, 249, 0.16)')
        : (isHovered ? 'rgba(6, 182, 212, 0.52)' : 'rgba(6, 182, 212, 0.22)')
      ctx.lineWidth = isHovered ? 1.55 : 1.0
      ctx.beginPath()
      ctx.moveTo(arc.p0.x, arc.p0.y)
      ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
      ctx.stroke()
      ctx.restore()

      // 3) 关闭页面动画时的静态冰青弧线
      if (!flags.animateArcs) {
        ctx.save()
        const grad = ctx.createLinearGradient(arc.p0.x, arc.p0.y, arc.p2.x, arc.p2.y)
        grad.addColorStop(0, this.isDark ? 'rgba(34, 211, 238, 0.20)' : 'rgba(165, 243, 252, 0.35)')
        grad.addColorStop(0.55, this.isDark ? 'rgba(103, 232, 249, 0.78)' : 'rgba(34, 211, 238, 0.85)')
        grad.addColorStop(1, this.isDark ? '#e6fcff' : '#069ec2')
        ctx.strokeStyle = grad
        ctx.lineWidth = isHovered ? 2.4 : 1.75
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(arc.p0.x, arc.p0.y)
        ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
        ctx.stroke()
        ctx.restore()
        continue
      }

      // 4) 逐帧 dtSec 积分状态机（网速变化不闪烁、不跳变）
      let state = this.flightStates.get(arc.code)
      if (!state) {
        state = { phase: 0, prevPhase: 0, rippleAge: -1 }
        this.flightStates.set(arc.code, state)
      }

      const speed = computeArcSpeed(arc.up, arc.down)
      state.prevPhase = state.phase
      state.phase += speed * dtSec

      if (state.phase >= 1 + ARC_TAIL_LENGTH)
        state.phase -= 1 + ARC_TAIL_LENGTH

      if (state.prevPhase < 1 && state.phase >= 1) {
        state.rippleAge = 0
      }
      else if (state.rippleAge >= 0) {
        state.rippleAge += dtSec
        if (state.rippleAge > ARC_RIPPLE_DURATION)
          state.rippleAge = -1
      }

      const headT = Math.min(1, state.phase)
      const tailT = Math.max(0, state.phase - ARC_TAIL_LENGTH)

      // 绘制在线同色系冰青流光渐细飞线：暗色亮青→冰白前端，亮色天冰青→晶莹宝石亮青前端（清澈通透不发黑）
      if (headT > tailT + 0.005) {
        const span = headT - tailT
        const widthBoost = isHovered ? 1.22 : 1.0
        ctx.save()
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        let prevPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, tailT)
        for (let i = 1; i <= ARC_SEGMENTS; i++) {
          const frac = i / ARC_SEGMENTS
          const t = tailT + span * frac
          const currPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, t)

          const width = (0.35 + (frac ** 1.15) * 2.6) * widthBoost
          const alpha = (frac ** 1.42) * (this.isDark ? 0.98 : 0.96)

          if (this.isDark) {
            // 暗色：#22d3ee (34, 211, 238) → #e6fcff (230, 252, 255)
            const r = Math.round(34 + (frac ** 1.6) * 196)
            const g = Math.round(211 + frac * 41)
            const b = Math.round(238 + frac * 17)
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          }
          else {
            // 亮色提亮清透版：#a5f3fc (165, 243, 252) → #22d3ee → #069ec2 (6, 158, 194)，前端晶莹透亮绝不发黑
            const r = Math.round(165 - frac * 159)
            const g = Math.round(243 - frac * 85)
            const b = Math.round(252 - frac * 58)
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          }
          ctx.lineWidth = width
          ctx.beginPath()
          ctx.moveTo(prevPt.x, prevPt.y)
          ctx.lineTo(currPt.x, currPt.y)
          ctx.stroke()
          prevPt = currPt
        }
        ctx.restore()
      }

      // 落地双层冰青水波圆圈
      if (state.rippleAge >= 0) {
        const progress = state.rippleAge / ARC_RIPPLE_DURATION
        this.drawLandingRipple(ctx, arc.p2.x, arc.p2.y, progress)
      }
    }
  }

  private drawLandingRipple(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number) {
    const ringRgb = this.isDark ? '103, 232, 249' : '6, 182, 212'
    const drawWave = (p: number, maxR: number, maxAlpha: number) => {
      if (p <= 0 || p >= 1)
        return
      const eased = 1 - (1 - p) ** 2.4
      const r = 3.2 + eased * maxR
      const alpha = (1 - p) * (1 - p) * maxAlpha
      ctx.save()
      ctx.strokeStyle = `rgba(${ringRgb}, ${alpha.toFixed(3)})`
      ctx.lineWidth = Math.max(0.75, 2.0 * (1 - p))
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    drawWave(progress, 22, this.isDark ? 0.90 : 0.84)
    drawWave((progress - 0.18) / 0.82, 16, this.isDark ? 0.65 : 0.60)
  }

  private drawRegionNodes(ctx: CanvasRenderingContext2D, hoveredCode: string | null) {
    for (const node of this.resolvedNodes) {
      const isHovered = hoveredCode === node.code
      const isOffline = node.status !== 'online'
      const coreR = (node.isHub ? 4.0 : isOffline ? 3.6 : 3.0) + (isHovered ? 1.1 : 0)
      const haloR = (node.isHub ? 18 : isOffline ? 16 : 13) + (isHovered ? 5 : 0)

      ctx.save()
      const glow = ctx.createRadialGradient(node.x, node.y, 0.5, node.x, node.y, haloR)
      if (isOffline) {
        glow.addColorStop(0, this.isDark ? 'rgba(248, 113, 113, 0.92)' : 'rgba(239, 68, 68, 0.60)')
        glow.addColorStop(0.45, this.isDark ? 'rgba(239, 68, 68, 0.34)' : 'rgba(239, 68, 68, 0.18)')
        glow.addColorStop(1, 'rgba(239, 68, 68, 0)')
      }
      else {
        glow.addColorStop(0, this.isDark ? 'rgba(103, 232, 249, 0.90)' : 'rgba(6, 182, 212, 0.52)')
        glow.addColorStop(0.45, this.isDark ? 'rgba(34, 211, 238, 0.30)' : 'rgba(6, 182, 212, 0.18)')
        glow.addColorStop(1, 'rgba(34, 211, 238, 0)')
      }
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(node.x, node.y, haloR, 0, Math.PI * 2)
      ctx.fill()

      // 节点本体圆点：离线醒目纯红，在线晶莹冰青亮核
      ctx.fillStyle = isOffline
        ? (this.isDark ? '#f87171' : '#ef4444')
        : (this.isDark ? '#67e8f9' : '#06b6d4')
      ctx.beginPath()
      ctx.arc(node.x, node.y, coreR, 0, Math.PI * 2)
      ctx.fill()

      // 莹白内核微点
      ctx.fillStyle = isOffline ? '#fee2e2' : '#ffffff'
      ctx.beginPath()
      ctx.arc(node.x, node.y, coreR * 0.48, 0, Math.PI * 2)
      ctx.fill()

      if (isOffline) {
        ctx.strokeStyle = this.isDark ? 'rgba(248, 113, 113, 0.72)' : 'rgba(239, 68, 68, 0.65)'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.arc(node.x, node.y, coreR + 3.0, 0, Math.PI * 2)
        ctx.stroke()
      }
      else if (node.isHub) {
        ctx.strokeStyle = this.isDark ? 'rgba(224, 249, 255, 0.84)' : 'rgba(6, 182, 212, 0.80)'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.arc(node.x, node.y, coreR + 2.8, 0, Math.PI * 2)
        ctx.stroke()
      }

      ctx.restore()
    }
  }

  dispose() {
    this.cachedLayers = null
    this.flightStates.clear()
    this.resolvedNodes = []
    this.resolvedArcs = []
    this.labelLayouts = []
  }
}

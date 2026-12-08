import worldPacificSvgRaw from '@/assets/world-pacific-svg.json'

export type RegionHealth = 'online' | 'partial' | 'offline'

export interface MapRegionNode {
  code: string
  coord: [number, number] // [lat, lon]
  status: RegionHealth
  isHub: boolean
  servers: number
  trafficRate?: number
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
  selectedCode?: string | null
  showLabels?: boolean
}

export interface MapViewport {
  width: number
  height: number
  mapLeft: number
  mapTop: number
  mapWidth: number
  mapHeight: number
}

export interface WorldMapSvgData {
  viewBox: string
  landPath: string
  bordersPath: string
  maritimePath: string
}

interface MillerPacificAsset {
  source: string
  viewBox: {
    x: number
    y: number
    width: number
    height: number
  }
  projection: {
    type: 'miller'
    lonStart: number
    lonEnd: number
    latMin: number
    latMax: number
  }
  landPath: string
  bordersPath: string
  maritimePath: string
  countries: Record<string, string>
}

interface ProjectedPoint {
  x: number
  y: number
}

interface ArcFlightState {
  phase: number
  prevPhase: number
  rippleAge: number
  returnPhase: number
  returnPrevPhase: number
  hubRippleAge: number
  sparkSeed: number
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
  servers: number
  trafficRate: number
  x: number
  y: number
}

const mapAsset = worldPacificSvgRaw as unknown as MillerPacificAsset
const MAP_VB = mapAsset.viewBox
const MAP_PROJ = mapAsset.projection
const MAP_INTRINSIC_ASPECT = MAP_VB.width / MAP_VB.height
const LON_SPAN = MAP_PROJ.lonEnd - MAP_PROJ.lonStart

function millerY(latDeg: number): number {
  const clamped = Math.max(-82, Math.min(82, latDeg))
  const phi = (clamped * Math.PI) / 180
  return 1.25 * Math.asinh(Math.tan(0.8 * phi))
}

const MILLER_Y_TOP = millerY(MAP_PROJ.latMax)
const MILLER_Y_BOTTOM = millerY(MAP_PROJ.latMin)
const MILLER_Y_SPAN = MILLER_Y_TOP - MILLER_Y_BOTTOM

// 飞线速度与波形参数（帧差积分状态机，网速刷新零闪烁）
const ARC_TAIL_LENGTH = 0.72
const ARC_RETURN_TAIL_LENGTH = 0.24
const ARC_SEGMENTS = 32
const ARC_RETURN_SEGMENTS = 12
const ARC_RIPPLE_DURATION = 1.25
const ARC_HUB_PULSE_DURATION = 0.55
const ARC_BASE_SPEED = 0.25
const ARC_MAX_SPEED = 1.24
const LANDING_SPARK_COUNT = 7

// 港澳台高亮时与所属中国主版图保持视觉一致（中国标准视角底图中台湾已原生并入 CN）
const EXTRA_HIGHLIGHT_MAP: Record<string, string[]> = {
  HK: ['HK', 'CN'],
  MO: ['MO', 'CN'],
  TW: ['CN'],
}

// 典型区域优先避让至邻近海面空白处
const PREFERRED_REGION_OFFSETS: Record<string, readonly [number, number]> = {
  US: [-74, 24],
  CA: [68, -22],
  GB: [-54, -22],
  IE: [-64, 18],
  FR: [-56, 26],
  NL: [16, -38],
  DE: [56, 30],
  CH: [52, 36],
  IT: [50, 34],
  CN: [-68, -20],
  HK: [-60, 28],
  MO: [-62, 38],
  TW: [60, 26],
  SG: [-56, 24],
  JP: [74, -14],
  KR: [68, -32],
  AU: [68, 20],
}

let cachedSvgData: WorldMapSvgData | null = null

export function getWorldMapSvgData(): WorldMapSvgData {
  if (cachedSvgData)
    return cachedSvgData
  cachedSvgData = {
    viewBox: `${MAP_VB.x} ${MAP_VB.y} ${MAP_VB.width} ${MAP_VB.height}`,
    landPath: mapAsset.landPath,
    bordersPath: mapAsset.bordersPath,
    maritimePath: mapAsset.maritimePath,
  }
  return cachedSvgData
}

export function resolveHighlightCountryIds(activeCodes: string[]): Set<string> {
  const ids = new Set<string>()
  for (const raw of activeCodes) {
    const code = raw.toUpperCase()
    if (!code)
      continue
    ids.add(code)
    const extra = EXTRA_HIGHLIGHT_MAP[code]
    if (extra) {
      for (const id of extra)
        ids.add(id)
    }
  }
  return ids
}

export function buildActiveCountriesSvgPath(activeCodes: string[]): string {
  if (activeCodes.length === 0)
    return ''
  const ids = resolveHighlightCountryIds(activeCodes)
  const parts: string[] = []
  for (const id of ids) {
    const d = mapAsset.countries[id]
    if (d)
      parts.push(d)
  }
  return parts.join('')
}

export function buildRegionSvgPath(code: string | null | undefined): string {
  if (!code)
    return ''
  return buildActiveCountriesSvgPath([code])
}

export function computeViewport(width: number, height: number): MapViewport {
  // 尽量拉满平面大框，同时四边留出均匀安全距离让 LED 背光柔和扩散不触边
  const padX = Math.max(12, Math.min(20, width * 0.016))
  const padTop = Math.max(10, Math.min(16, height * 0.03))
  const padBottom = Math.max(10, Math.min(16, height * 0.03))
  const availW = Math.max(1, width - padX * 2)
  const availH = Math.max(1, height - padTop - padBottom)

  let mapWidth = availW
  let mapHeight = mapWidth / MAP_INTRINSIC_ASPECT
  if (mapHeight > availH) {
    mapHeight = availH
    mapWidth = mapHeight * MAP_INTRINSIC_ASPECT
  }
  const mapLeft = (width - mapWidth) * 0.5
  const mapTop = padTop + (availH - mapHeight) * 0.5
  return { width, height, mapLeft, mapTop, mapWidth, mapHeight }
}

function projectCoord(lat: number, lon: number, vp: MapViewport): ProjectedPoint {
  let wrappedLon = lon
  while (wrappedLon < MAP_PROJ.lonStart)
    wrappedLon += 360
  while (wrappedLon >= MAP_PROJ.lonEnd)
    wrappedLon -= 360

  const u = (wrappedLon - MAP_PROJ.lonStart) / LON_SPAN
  const v = (MILLER_Y_TOP - millerY(lat)) / MILLER_Y_SPAN
  return {
    x: vp.mapLeft + u * vp.mapWidth,
    y: vp.mapTop + v * vp.mapHeight,
  }
}

function evaluateQuadratic(p0: ProjectedPoint, ctrl: ProjectedPoint, p2: ProjectedPoint, t: number): ProjectedPoint {
  const inv = 1 - t
  return {
    x: inv * inv * p0.x + 2 * inv * t * ctrl.x + t * t * p2.x,
    y: inv * inv * p0.y + 2 * inv * t * ctrl.y + t * t * p2.y,
  }
}

function evaluateQuadraticTangent(p0: ProjectedPoint, ctrl: ProjectedPoint, p2: ProjectedPoint, t: number): ProjectedPoint {
  const inv = 1 - t
  return {
    x: 2 * inv * (ctrl.x - p0.x) + 2 * t * (p2.x - ctrl.x),
    y: 2 * inv * (ctrl.y - p0.y) + 2 * t * (p2.y - ctrl.y),
  }
}

function computeArcControlPoint(
  p0: ProjectedPoint,
  p2: ProjectedPoint,
  vp: MapViewport,
  layerOffset = 0,
): ProjectedPoint {
  const dx = p2.x - p0.x
  const dy = p2.y - p0.y
  const dist = Math.hypot(dx, dy)
  const midX = (p0.x + p2.x) * 0.5
  const midY = (p0.y + p2.y) * 0.5

  if (Math.abs(dx) < Math.abs(dy) * 0.55) {
    const sideBend = Math.min(Math.max(dist * 0.24, 22), 56) + layerOffset * 0.65
    const dir = p2.x >= vp.mapLeft + vp.mapWidth * 0.5 ? -1 : 1
    return {
      x: Math.min(Math.max(midX + dir * sideBend, 18), vp.width - 18),
      y: Math.min(Math.max(midY - dist * 0.08, 18), vp.height - 18),
    }
  }

  const desiredLift = Math.min(Math.max(dist * 0.23, 28), vp.height * 0.36)
  const maxLiftAbove = Math.max(18, midY - 18)
  const lift = Math.min(desiredLift, maxLiftAbove) + layerOffset
  const ctrlY = Math.min(Math.max(midY - lift, 16), vp.height - 18)
  return {
    x: midX + dy * 0.06,
    y: ctrlY,
  }
}

function computeArcSpeed(upBytesPerSec: number, downBytesPerSec: number): number {
  const totalBytesPerSec = Math.max(0, upBytesPerSec + downBytesPerSec)
  if (totalBytesPerSec <= 1024)
    return ARC_BASE_SPEED
  const speedBoost = Math.log10(totalBytesPerSec / 1024) * 0.14
  return Math.min(ARC_MAX_SPEED, ARC_BASE_SPEED + speedBoost)
}

function getLabelPriority(node: ResolvedNode): number {
  const healthBoost = node.status === 'offline' ? 1_000_000 : node.status === 'partial' ? 500_000 : 0
  const serverScore = node.servers * 1000
  const trafficScore = Math.min(900, Math.log10(Math.max(1, node.trafficRate)) * 90)
  return healthBoost + serverScore + trafficScore + (node.isHub ? 200 : 0)
}

function computeSmartLabelLayouts(
  nodes: ResolvedNode[],
  vp: MapViewport,
): MapLabelLayout[] {
  const pillW = vp.width < 460 ? 74 : vp.width < 560 ? 82 : 90
  const pillH = vp.width < 460 ? 31 : 34
  const pad = vp.width < 460 ? 6 : 12
  const maxLabels = vp.width < 460 ? 5 : vp.width < 760 ? 6 : 8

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

  const placedRects: Array<{ x: number, y: number, w: number, h: number }> = [
    { x: Math.max(0, vp.width - 72), y: 4, w: 68, h: 34 },
    { x: 6, y: 4, w: 146, h: 32 },
  ]
  const layouts: MapLabelLayout[] = []

  const selectedNodes = nodes.length <= maxLabels
    ? [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)
    : [...nodes]
        .sort((a, b) => getLabelPriority(b) - getLabelPriority(a))
        .slice(0, maxLabels)

  for (const node of selectedNodes) {
    const offsetScale = Math.max(0.76, Math.min(1, vp.mapWidth / 760))
    const rawPreferred = PREFERRED_REGION_OFFSETS[node.code]
    const preferred: readonly [number, number] | undefined = rawPreferred
      ? [rawPreferred[0] * offsetScale, rawPreferred[1] * offsetScale]
      : undefined
    const candidates = preferred ? [preferred, ...baseCandidates] : baseCandidates

    let bestCx = Math.min(Math.max(node.x, pad + pillW / 2), vp.width - pad - pillW / 2)
    let bestCy = Math.min(Math.max(node.y - 34, pad + pillH / 2), vp.height - pad - pillH / 2)
    let bestScore = Number.POSITIVE_INFINITY
    let bestOverlapArea = Number.POSITIVE_INFINITY

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const [dx, dy] = candidates[cIdx]!
      const cx = Math.min(Math.max(node.x + dx, pad + pillW / 2), vp.width - pad - pillW / 2)
      const cy = Math.min(Math.max(node.y + dy, pad + pillH / 2), vp.height - pad - pillH / 2)
      const rx = cx - pillW / 2
      const ry = cy - pillH / 2

      let penalty = cIdx * 8 + Math.hypot(cx - node.x, cy - node.y) * 0.12
      let overlapArea = 0

      for (const rect of placedRects) {
        const ox = Math.max(0, Math.min(rx + pillW + 6, rect.x + rect.w) - Math.max(rx - 6, rect.x))
        const oy = Math.max(0, Math.min(ry + pillH + 6, rect.y + rect.h) - Math.max(ry - 6, rect.y))
        if (ox > 0 && oy > 0) {
          overlapArea += ox * oy
          penalty += ox * oy * 16
        }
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
        bestOverlapArea = overlapArea
      }
    }

    if (nodes.length > maxLabels && bestOverlapArea > 120)
      continue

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

  private rawRegions: MapRegionNode[] = []
  private rawArcs: MapArcInput[] = []
  private resolvedNodes: ResolvedNode[] = []
  private resolvedArcs: ResolvedArc[] = []
  private labelLayouts: MapLabelLayout[] = []

  private flightStates = new Map<string, ArcFlightState>()
  private hitPulseByCode = new Map<string, number>()
  private lastFrameMs: number | null = null
  private hudAngle = 0
  private radarPulse = 0
  private dashOffset = 0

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
        servers: region.servers,
        trafficRate: region.trafficRate ?? 0,
        x: pt.x,
        y: pt.y,
      }
    })

    const nextStates = new Map<string, ArcFlightState>()
    const rawProjected = this.rawArcs.map(arc => ({
      arc,
      p0: projectCoord(arc.from[0], arc.from[1], this.viewport),
      p2: projectCoord(arc.to[0], arc.to[1], this.viewport),
    }))

    const layerOffsets = new Map<string, number>()
    for (const side of ['left', 'right'] as const) {
      const group = rawProjected
        .filter(({ p0, p2 }) => {
          const dx = p2.x - p0.x
          const dy = p2.y - p0.y
          if (Math.abs(dx) < Math.abs(dy) * 0.55)
            return false
          return side === 'left' ? dx < 0 : dx >= 0
        })
        .sort((a, b) => a.p2.y - b.p2.y || a.p2.x - b.p2.x)

      if (group.length > 1) {
        const center = (group.length - 1) / 2
        const step = Math.min(18, Math.max(10, this.viewport.height * 0.032))
        group.forEach((item, idx) => {
          layerOffsets.set(item.arc.code, (center - idx) * step)
        })
      }
    }

    this.resolvedArcs = rawProjected.map(({ arc, p0, p2 }) => {
      const ctrl = computeArcControlPoint(p0, p2, this.viewport, layerOffsets.get(arc.code) ?? 0)
      const prev = this.flightStates.get(arc.code)
      if (prev) {
        nextStates.set(arc.code, prev)
      }
      else {
        const initPhase = ((arc.phaseOffset % 1) + 1) % 1
        const initReturnPhase = ((initPhase + 0.52) % 1)
        nextStates.set(arc.code, {
          phase: initPhase,
          prevPhase: initPhase,
          rippleAge: -1,
          returnPhase: initReturnPhase,
          returnPrevPhase: initReturnPhase,
          hubRippleAge: -1,
          sparkSeed: Math.round(initPhase * 100) + 1,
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

  setTopology(regions: MapRegionNode[], arcs: MapArcInput[]) {
    this.rawRegions = regions
    this.rawArcs = arcs
    this.rebuildResolvedGeometry()
  }

  updateRates(rates: Map<string, { up: number, down: number }>) {
    for (const arc of this.resolvedArcs) {
      if (arc.status === 'offline')
        continue
      const rate = rates.get(arc.code)
      arc.up = rate ? rate.up : 0
      arc.down = rate ? rate.down : 0
    }
  }

  setTheme(isDark: boolean) {
    this.isDark = isDark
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
  }

  getViewport(): MapViewport {
    return this.viewport
  }

  getLabelLayouts(): MapLabelLayout[] {
    return this.labelLayouts
  }

  getNodePosition(code: string): ProjectedPoint | null {
    const node = this.resolvedNodes.find(item => item.code === code)
    return node ? { x: node.x, y: node.y } : null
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
    const dtSec = this.lastFrameMs === null
      ? 0
      : Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000))
    this.lastFrameMs = nowMs

    if (flags.animateRadar) {
      this.hudAngle = (this.hudAngle + dtSec * 0.28) % (Math.PI * 2)
      this.radarPulse = (this.radarPulse + dtSec * 0.36) % 1
    }
    if (flags.animateArcs) {
      this.dashOffset = (this.dashOffset + dtSec * 16) % 240
    }

    const focusCode = flags.hoveredCode ?? flags.selectedCode ?? null
    this.hitPulseByCode.clear()

    const ctx = this.ctx
    const { width, height } = this.viewport
    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    this.drawHubHoloReticle(ctx, flags.animateRadar)

    if (flags.showLabels !== false)
      this.drawLabelLeaders(ctx, focusCode)

    this.drawArcsAndRipples(ctx, dtSec, flags, focusCode)
    this.drawRegionNodes(ctx, focusCode)

    ctx.restore()
  }

  private drawHubHoloReticle(ctx: CanvasRenderingContext2D, animateRadar: boolean) {
    const hub = this.resolvedNodes.find(n => n.isHub)
    if (!hub)
      return

    const rOuter = Math.max(26, Math.min(46, this.viewport.mapWidth * 0.052))
    const rInner = rOuter * 0.60
    const rgb = hub.status === 'offline'
      ? (this.isDark ? '248, 113, 113' : '239, 68, 68')
      : hub.status === 'partial'
        ? (this.isDark ? '251, 191, 36' : '217, 119, 6')
        : (this.isDark ? '103, 232, 249' : '6, 182, 212')

    ctx.save()
    ctx.translate(hub.x, hub.y)

    // 柔光全息雷达扇形扫描光束（超克制透明度，不遮挡大陆与标签）
    if (animateRadar) {
      const sweepAngle = this.hudAngle * 1.45
      const sweepSpan = Math.PI * 0.26
      const sweepR = rOuter * 1.45
      ctx.save()
      ctx.rotate(sweepAngle)
      const slices = 10
      for (let s = 0; s < slices; s++) {
        const frac0 = s / slices
        const frac1 = (s + 1) / slices
        const a0 = -sweepSpan * (1 - frac0)
        const a1 = -sweepSpan * (1 - frac1)
        const alpha = (frac1 ** 1.8) * (this.isDark ? 0.13 : 0.11)
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.arc(0, 0, sweepR, a0, a1)
        ctx.closePath()
        ctx.fill()
      }
      // 扫描前沿极细激光线
      const beamGrad = ctx.createLinearGradient(0, 0, sweepR, 0)
      beamGrad.addColorStop(0, `rgba(${rgb}, ${this.isDark ? 0.45 : 0.36})`)
      beamGrad.addColorStop(1, `rgba(${rgb}, 0)`)
      ctx.strokeStyle = beamGrad
      ctx.lineWidth = 1.05
      ctx.beginPath()
      ctx.moveTo(4, 0)
      ctx.lineTo(sweepR, 0)
      ctx.stroke()
      ctx.restore()
    }

    // 内层四象限全息弧
    ctx.save()
    ctx.rotate(-this.hudAngle * 0.72)
    ctx.strokeStyle = `rgba(${rgb}, ${this.isDark ? 0.42 : 0.42})`
    ctx.lineWidth = 1.15
    for (let i = 0; i < 4; i++) {
      const a0 = i * (Math.PI / 2) + 0.2
      const a1 = a0 + Math.PI / 2 - 0.4
      ctx.beginPath()
      ctx.arc(0, 0, rInner, a0, a1)
      ctx.stroke()
    }
    ctx.restore()

    // 外层虚线航标环 + 12 枚精密刻度齿
    ctx.save()
    ctx.rotate(this.hudAngle)
    ctx.strokeStyle = `rgba(${rgb}, ${this.isDark ? 0.30 : 0.32})`
    ctx.lineWidth = 0.9
    ctx.setLineDash([3, 6])
    ctx.beginPath()
    ctx.arc(0, 0, rOuter, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])

    ctx.strokeStyle = `rgba(${rgb}, ${this.isDark ? 0.42 : 0.40})`
    ctx.lineWidth = 0.9
    for (let t = 0; t < 12; t++) {
      const angle = (t / 12) * Math.PI * 2
      const tickLen = t % 3 === 0 ? 4.2 : 2.1
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      ctx.beginPath()
      ctx.moveTo(c * (rOuter - 1), s * (rOuter - 1))
      ctx.lineTo(c * (rOuter + tickLen), s * (rOuter + tickLen))
      ctx.stroke()
    }
    ctx.restore()

    if (animateRadar) {
      const pulseR = 6 + this.radarPulse * (rOuter * 1.48 - 6)
      const alpha = (1 - this.radarPulse) * (this.isDark ? 0.30 : 0.28)
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`
      ctx.lineWidth = 1.05
      ctx.beginPath()
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawLabelLeaders(ctx: CanvasRenderingContext2D, focusCode: string | null) {
    ctx.save()
    for (const layout of this.labelLayouts) {
      if (!layout.hasLeader)
        continue
      const isFocused = focusCode === layout.code
      const isDimmed = Boolean(focusCode && !isFocused)
      const dx = layout.labelX - layout.nodeX
      const dy = layout.labelY - layout.nodeY
      const dist = Math.hypot(dx, dy)
      const startGap = Math.min(7, dist * 0.25)
      const sx = dist > 0 ? layout.nodeX + (dx / dist) * startGap : layout.nodeX
      const sy = dist > 0 ? layout.nodeY + (dy / dist) * startGap : layout.nodeY
      const elbowX = layout.nodeX + dx * 0.42
      const elbowY = layout.labelY

      ctx.globalAlpha = isDimmed ? 0.20 : 1
      ctx.strokeStyle = isFocused
        ? (this.isDark ? 'rgba(103, 232, 249, 0.92)' : 'rgba(6, 182, 212, 0.92)')
        : (this.isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(24, 24, 27, 0.24)')
      ctx.lineWidth = isFocused ? 1.35 : 0.85
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(elbowX, elbowY)
      ctx.lineTo(layout.labelX, layout.labelY)
      ctx.stroke()

      // 起点微锚点与折角科技节点
      ctx.fillStyle = isFocused
        ? (this.isDark ? 'rgba(165, 243, 252, 0.98)' : 'rgba(6, 182, 212, 0.98)')
        : (this.isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(24, 24, 27, 0.36)')
      ctx.beginPath()
      ctx.arc(sx, sy, isFocused ? 2.0 : 1.3, 0, Math.PI * 2)
      ctx.fill()

      ctx.beginPath()
      ctx.arc(elbowX, elbowY, isFocused ? 1.8 : 1.15, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawArcsAndRipples(
    ctx: CanvasRenderingContext2D,
    dtSec: number,
    flags: MapRenderFlags,
    focusCode: string | null,
  ) {
    const hub = this.resolvedNodes.find(n => n.isHub)
    const isHubFocused = Boolean(hub && focusCode === hub.code)

    for (const arc of this.resolvedArcs) {
      const isFocused = focusCode === arc.code || isHubFocused
      const isDimmed = Boolean(focusCode && !isFocused)
      const isPartial = arc.status === 'partial'
      const totalRate = Math.max(0, arc.up + arc.down)
      const trafficBoost = totalRate > 1024 ? Math.min(0.45, Math.log10(totalRate / 1024) * 0.12) : 0

      if (arc.status === 'offline') {
        ctx.save()
        ctx.globalAlpha = isDimmed ? 0.20 : 1
        ctx.lineCap = 'round'
        ctx.setLineDash([4, 6])
        ctx.strokeStyle = this.isDark
          ? (isFocused ? 'rgba(248, 113, 113, 0.68)' : 'rgba(248, 113, 113, 0.24)')
          : (isFocused ? 'rgba(239, 68, 68, 0.65)' : 'rgba(239, 68, 68, 0.25)')
        ctx.lineWidth = isFocused ? 1.6 : 1.0
        ctx.beginPath()
        ctx.moveTo(arc.p0.x, arc.p0.y)
        ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
        ctx.stroke()
        ctx.restore()
        continue
      }

      // 1) 外层极淡能量弧辉光衬底（悬停/高流量更清晰立体）
      const railRgb = isPartial
        ? (this.isDark ? '251, 191, 36' : '217, 119, 6')
        : (this.isDark ? '56, 217, 245' : '6, 182, 212')

      ctx.save()
      ctx.globalAlpha = isDimmed ? 0.16 : 1
      ctx.lineCap = 'round'
      ctx.strokeStyle = `rgba(${railRgb}, ${isFocused ? (this.isDark ? 0.24 : 0.20) : (this.isDark ? 0.10 : 0.08)})`
      ctx.lineWidth = (isFocused ? 5.6 : 3.4) + trafficBoost * 2.2
      ctx.beginPath()
      ctx.moveTo(arc.p0.x, arc.p0.y)
      ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
      ctx.stroke()

      // 2) 主细实轨 + 微流光虚线能量刻度轨
      ctx.strokeStyle = `rgba(${railRgb}, ${isFocused ? (this.isDark ? 0.72 : 0.70) : (this.isDark ? 0.28 : 0.26)})`
      ctx.lineWidth = (isFocused ? 1.75 : 1.05) + trafficBoost * 0.45
      ctx.beginPath()
      ctx.moveTo(arc.p0.x, arc.p0.y)
      ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
      ctx.stroke()

      if (flags.animateArcs) {
        ctx.setLineDash([2.5, 10])
        ctx.lineDashOffset = -this.dashOffset * (isFocused ? 1.45 : 0.9)
        ctx.strokeStyle = `rgba(${railRgb}, ${isFocused ? (this.isDark ? 0.85 : 0.78) : (this.isDark ? 0.34 : 0.28)})`
        ctx.lineWidth = isFocused ? 1.4 : 0.95
        ctx.beginPath()
        ctx.moveTo(arc.p0.x, arc.p0.y)
        ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.restore()

      if (!flags.animateArcs) {
        ctx.save()
        ctx.globalAlpha = isDimmed ? 0.24 : 1
        const grad = ctx.createLinearGradient(arc.p0.x, arc.p0.y, arc.p2.x, arc.p2.y)
        if (isPartial) {
          grad.addColorStop(0, this.isDark ? 'rgba(245, 158, 11, 0.24)' : 'rgba(253, 230, 138, 0.42)')
          grad.addColorStop(0.55, this.isDark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(245, 158, 11, 0.86)')
          grad.addColorStop(1, this.isDark ? '#fef3c7' : '#d97706')
        }
        else {
          grad.addColorStop(0, this.isDark ? 'rgba(34, 211, 238, 0.22)' : 'rgba(165, 243, 252, 0.38)')
          grad.addColorStop(0.55, this.isDark ? 'rgba(103, 232, 249, 0.80)' : 'rgba(34, 211, 238, 0.86)')
          grad.addColorStop(1, this.isDark ? '#e6fcff' : '#069ec2')
        }
        ctx.strokeStyle = grad
        ctx.lineWidth = isFocused ? 2.5 : 1.8
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(arc.p0.x, arc.p0.y)
        ctx.quadraticCurveTo(arc.ctrl.x, arc.ctrl.y, arc.p2.x, arc.p2.y)
        ctx.stroke()
        ctx.restore()
        continue
      }

      let state = this.flightStates.get(arc.code)
      if (!state) {
        state = {
          phase: 0,
          prevPhase: 0,
          rippleAge: -1,
          returnPhase: 0.5,
          returnPrevPhase: 0.5,
          hubRippleAge: -1,
          sparkSeed: 1,
        }
        this.flightStates.set(arc.code, state)
      }

      // 正向主彗星相位推进（枢纽 -> 地区）
      const speed = computeArcSpeed(arc.up, arc.down)
      state.prevPhase = state.phase
      state.phase += speed * dtSec
      if (state.phase >= 1 + ARC_TAIL_LENGTH)
        state.phase -= 1 + ARC_TAIL_LENGTH

      if (state.prevPhase < 1 && state.phase >= 1) {
        state.rippleAge = 0
        state.sparkSeed = (state.sparkSeed + 1) % 97
      }
      else if (state.rippleAge >= 0) {
        state.rippleAge += dtSec
        if (state.rippleAge > ARC_RIPPLE_DURATION)
          state.rippleAge = -1
      }

      // 反向回传光粒相位推进（地区 -> 枢纽，代表下行数据回包）
      const returnSpeed = computeArcSpeed(arc.down, arc.up * 0.5) * 0.86
      state.returnPrevPhase = state.returnPhase
      state.returnPhase += returnSpeed * dtSec
      if (state.returnPhase >= 1 + ARC_RETURN_TAIL_LENGTH)
        state.returnPhase -= 1 + ARC_RETURN_TAIL_LENGTH

      if (state.returnPrevPhase < 1 && state.returnPhase >= 1) {
        state.hubRippleAge = 0
      }
      else if (state.hubRippleAge >= 0) {
        state.hubRippleAge += dtSec
        if (state.hubRippleAge > ARC_HUB_PULSE_DURATION)
          state.hubRippleAge = -1
      }

      // 3) 绘制反向翡翠绿回传微光脉冲（t 从 1 飞向 0）
      const retHeadProgress = Math.min(1, state.returnPhase)
      const retTailProgress = Math.max(0, state.returnPhase - ARC_RETURN_TAIL_LENGTH)
      if (retHeadProgress > retTailProgress + 0.01) {
        const retSpan = retHeadProgress - retTailProgress
        ctx.save()
        ctx.globalAlpha = isDimmed ? 0.16 : (isFocused ? 0.96 : 0.78)
        ctx.lineCap = 'round'
        let prevPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, 1 - retTailProgress)
        for (let i = 1; i <= ARC_RETURN_SEGMENTS; i++) {
          const frac = i / ARC_RETURN_SEGMENTS
          const t = 1 - (retTailProgress + retSpan * frac)
          const currPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, t)
          const alpha = (frac ** 1.6) * (this.isDark ? 0.84 : 0.78)
          ctx.strokeStyle = this.isDark
            ? `rgba(52, 211, 153, ${alpha.toFixed(3)})`
            : `rgba(16, 185, 129, ${alpha.toFixed(3)})`
          ctx.lineWidth = (0.35 + frac * 1.45) * (isFocused ? 1.2 : 1)
          ctx.beginPath()
          ctx.moveTo(prevPt.x, prevPt.y)
          ctx.lineTo(currPt.x, currPt.y)
          ctx.stroke()
          prevPt = currPt
        }
        // 回传光粒头部小翠玉亮珠
        if (state.returnPhase <= 1) {
          const headPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, 1 - retHeadProgress)
          const pearlR = isFocused ? 7.5 : 5.8
          const pearlGlow = ctx.createRadialGradient(headPt.x, headPt.y, 0.4, headPt.x, headPt.y, pearlR)
          pearlGlow.addColorStop(0, this.isDark ? 'rgba(209, 250, 229, 0.95)' : 'rgba(16, 185, 129, 0.90)')
          pearlGlow.addColorStop(0.42, this.isDark ? 'rgba(52, 211, 153, 0.42)' : 'rgba(16, 185, 129, 0.30)')
          pearlGlow.addColorStop(1, 'rgba(16, 185, 129, 0)')
          ctx.fillStyle = pearlGlow
          ctx.beginPath()
          ctx.arc(headPt.x, headPt.y, pearlR, 0, Math.PI * 2)
          ctx.fill()

          ctx.fillStyle = this.isDark ? '#ecfdf5' : '#ffffff'
          ctx.beginPath()
          ctx.arc(headPt.x, headPt.y, isFocused ? 1.85 : 1.45, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }

      // 4) 绘制正向双层量子彗星（外层离子柔光 + 核心流光束 + 切向白炽彗核）
      const headT = Math.min(1, state.phase)
      const tailT = Math.max(0, state.phase - ARC_TAIL_LENGTH)

      if (headT > tailT + 0.005) {
        const span = headT - tailT
        const widthBoost = (isFocused ? 1.28 : 1.0) + trafficBoost * 0.35
        ctx.save()
        ctx.globalAlpha = isDimmed ? 0.22 : 1
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        // 外层宽离子辉光拖尾
        let bloomPrev = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, tailT)
        const bloomSteps = 12
        for (let i = 1; i <= bloomSteps; i++) {
          const frac = i / bloomSteps
          const t = tailT + span * frac
          const currPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, t)
          const bloomAlpha = (frac ** 1.7) * (this.isDark ? 0.26 : 0.18)
          ctx.strokeStyle = `rgba(${railRgb}, ${bloomAlpha.toFixed(3)})`
          ctx.lineWidth = (2.4 + frac * 4.4) * widthBoost
          ctx.beginPath()
          ctx.moveTo(bloomPrev.x, bloomPrev.y)
          ctx.lineTo(currPt.x, currPt.y)
          ctx.stroke()
          bloomPrev = currPt
        }

        // 高清 32 段核心流光
        let prevPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, tailT)
        for (let i = 1; i <= ARC_SEGMENTS; i++) {
          const frac = i / ARC_SEGMENTS
          const t = tailT + span * frac
          const currPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, t)

          const width = (0.4 + (frac ** 1.12) * 2.75) * widthBoost
          const alpha = (frac ** 1.38) * (this.isDark ? 0.99 : 0.96)

          if (isPartial) {
            if (this.isDark) {
              const r = Math.round(245 + frac * 10)
              const g = Math.round(158 + frac * 90)
              const b = Math.round(11 + (frac ** 1.4) * 214)
              ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
            }
            else {
              const r = Math.round(253 - frac * 36)
              const g = Math.round(230 - frac * 111)
              const b = Math.round(138 - frac * 132)
              ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
            }
          }
          else if (this.isDark) {
            const r = Math.round(34 + (frac ** 1.45) * 216)
            const g = Math.round(211 + frac * 44)
            const b = Math.round(238 + frac * 17)
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          }
          else {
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

        // 彗星白炽核心 + 切向拉长辉光 + 微星芒
        if (state.phase <= 1) {
          const headPt = evaluateQuadratic(arc.p0, arc.ctrl, arc.p2, headT)
          const tangent = evaluateQuadraticTangent(arc.p0, arc.ctrl, arc.p2, headT)
          const angle = Math.atan2(tangent.y, tangent.x)
          this.drawCometHead(ctx, headPt.x, headPt.y, angle, isPartial, isFocused)
        }
        ctx.restore()
      }

      // 5) 落地特效：瞬态十字星芒耀斑 + 三层透视冲击波 + 星尘微粒飞溅
      if (state.rippleAge >= 0) {
        const progress = state.rippleAge / ARC_RIPPLE_DURATION
        const hitPulse = Math.max(0, 1 - progress * 2.6)
        if (hitPulse > 0) {
          const prevPulse = this.hitPulseByCode.get(arc.code) ?? 0
          if (hitPulse > prevPulse)
            this.hitPulseByCode.set(arc.code, hitPulse)
        }
        ctx.save()
        ctx.globalAlpha = isDimmed ? 0.24 : 1
        this.drawLandingImpact(ctx, arc.p2.x, arc.p2.y, progress, isPartial, state.sparkSeed)
        ctx.restore()
      }

      // 反向脉冲回到枢纽时触发轻微中心回响
      if (hub && state.hubRippleAge >= 0) {
        const p = state.hubRippleAge / ARC_HUB_PULSE_DURATION
        const prevHubPulse = this.hitPulseByCode.get(hub.code) ?? 0
        const hubBoost = Math.max(0, 1 - p) * 0.45
        if (hubBoost > prevHubPulse)
          this.hitPulseByCode.set(hub.code, hubBoost)
      }
    }
  }

  private drawCometHead(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    isPartial: boolean,
    isFocused: boolean,
  ) {
    const glowR = isFocused ? 13 : 10
    const haloRgb = isPartial
      ? (this.isDark ? '251, 191, 36' : '217, 119, 6')
      : (this.isDark ? '125, 240, 255' : '6, 182, 212')

    ctx.save()
    ctx.translate(x, y)

    const halo = ctx.createRadialGradient(0, 0, 0.5, 0, 0, glowR)
    halo.addColorStop(0, this.isDark ? 'rgba(255, 255, 255, 0.96)' : `rgba(${haloRgb}, 0.95)`)
    halo.addColorStop(0.32, `rgba(${haloRgb}, ${this.isDark ? 0.62 : 0.48})`)
    halo.addColorStop(1, `rgba(${haloRgb}, 0)`)
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(0, 0, glowR, 0, Math.PI * 2)
    ctx.fill()

    // 沿飞行切线方向拉伸的高能白炽彗核
    ctx.rotate(angle)
    ctx.fillStyle = this.isDark ? '#ffffff' : '#f0fdff'
    ctx.beginPath()
    ctx.ellipse(0, 0, isFocused ? 4.8 : 3.9, isFocused ? 1.95 : 1.55, 0, 0, Math.PI * 2)
    ctx.fill()

    // 极细十字微星芒
    const spike = isFocused ? 8.5 : 6.4
    ctx.strokeStyle = this.isDark ? 'rgba(255, 255, 255, 0.72)' : `rgba(${haloRgb}, 0.72)`
    ctx.lineWidth = 0.85
    ctx.beginPath()
    ctx.moveTo(-spike * 0.75, 0)
    ctx.lineTo(spike, 0)
    ctx.moveTo(0, -spike * 0.55)
    ctx.lineTo(0, spike * 0.55)
    ctx.stroke()

    ctx.restore()
  }

  private drawLandingImpact(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    progress: number,
    isPartial = false,
    sparkSeed = 1,
  ) {
    const ringRgb = isPartial
      ? (this.isDark ? '251, 191, 36' : '217, 119, 6')
      : (this.isDark ? '103, 232, 249' : '6, 182, 212')
    const hotCoreRgb = isPartial
      ? (this.isDark ? '254, 243, 199' : '245, 158, 11')
      : (this.isDark ? '236, 254, 255' : '6, 182, 212')

    // 1) 命中瞬间 0~0.28 的十字星芒耀斑爆闪（Impact Flare）
    if (progress < 0.28) {
      const fp = progress / 0.28
      const flareAlpha = (1 - fp) ** 1.4
      const flareSize = 7 + (1 - (1 - fp) ** 2) * 16

      ctx.save()
      ctx.translate(x, y)

      const flashGlow = ctx.createRadialGradient(0, 0, 0.5, 0, 0, flareSize * 0.95)
      flashGlow.addColorStop(0, `rgba(255, 255, 255, ${(flareAlpha * 0.95).toFixed(3)})`)
      flashGlow.addColorStop(0.4, `rgba(${ringRgb}, ${(flareAlpha * 0.55).toFixed(3)})`)
      flashGlow.addColorStop(1, `rgba(${ringRgb}, 0)`)
      ctx.fillStyle = flashGlow
      ctx.beginPath()
      ctx.arc(0, 0, flareSize * 0.95, 0, Math.PI * 2)
      ctx.fill()

      // 十字主星芒 + 45° 微副星芒
      ctx.strokeStyle = `rgba(${hotCoreRgb}, ${(flareAlpha * 0.92).toFixed(3)})`
      ctx.lineWidth = Math.max(0.7, 1.8 * (1 - fp))
      ctx.beginPath()
      ctx.moveTo(-flareSize, 0)
      ctx.lineTo(flareSize, 0)
      ctx.moveTo(0, -flareSize)
      ctx.lineTo(0, flareSize)
      ctx.stroke()

      const diag = flareSize * 0.52
      ctx.strokeStyle = `rgba(${ringRgb}, ${(flareAlpha * 0.65).toFixed(3)})`
      ctx.lineWidth = Math.max(0.55, 1.15 * (1 - fp))
      ctx.beginPath()
      ctx.moveTo(-diag, -diag)
      ctx.lineTo(diag, diag)
      ctx.moveTo(diag, -diag)
      ctx.lineTo(-diag, diag)
      ctx.stroke()
      ctx.restore()
    }

    // 2) 三层错峰微透视能量冲击波（椭圆透视压扁 0.74 增强空间质感）
    const drawWave = (p: number, maxR: number, maxAlpha: number, dashed = false) => {
      if (p <= 0 || p >= 1)
        return
      const eased = 1 - (1 - p) ** 2.5
      const r = 3.5 + eased * maxR
      const alpha = (1 - p) * (1 - p) * maxAlpha
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1, 0.74)
      ctx.strokeStyle = `rgba(${ringRgb}, ${alpha.toFixed(3)})`
      ctx.lineWidth = Math.max(0.75, (dashed ? 1.35 : 2.3) * (1 - p))
      if (dashed)
        ctx.setLineDash([3.5, 4.5])
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    drawWave(progress, 26, this.isDark ? 0.94 : 0.86, false)
    drawWave((progress - 0.14) / 0.86, 20, this.isDark ? 0.68 : 0.62, false)
    drawWave((progress - 0.24) / 0.76, 32, this.isDark ? 0.48 : 0.44, true)

    // 3) 星尘微粒飞溅（Spark Burst，7 颗沿径向带阻尼减速消散）
    if (progress < 0.72) {
      const sp = progress / 0.72
      const easedDist = 1 - (1 - sp) ** 2.6
      const sparkAlpha = (1 - sp) ** 1.55 * (this.isDark ? 0.92 : 0.82)
      ctx.save()
      ctx.translate(x, y)
      for (let i = 0; i < LANDING_SPARK_COUNT; i++) {
        const jitter = Math.sin(sparkSeed * 12.9898 + i * 78.233) * 0.26
        const angle = (i / LANDING_SPARK_COUNT) * Math.PI * 2 + jitter + sparkSeed * 0.37
        const reach = (16 + ((i * 5 + sparkSeed * 3) % 11)) * easedDist
        const tailReach = Math.max(0, reach - 4.5 * (1 - sp))
        const cosA = Math.cos(angle)
        const sinA = Math.sin(angle)
        const px = cosA * reach
        const py = sinA * reach * 0.78
        const tx = cosA * tailReach
        const ty = sinA * tailReach * 0.78

        // 微短飞溅拖丝
        ctx.strokeStyle = `rgba(${ringRgb}, ${(sparkAlpha * 0.55).toFixed(3)})`
        ctx.lineWidth = Math.max(0.5, 1.15 * (1 - sp))
        ctx.beginPath()
        ctx.moveTo(tx, ty)
        ctx.lineTo(px, py)
        ctx.stroke()

        // 晶莹微粒光点
        ctx.fillStyle = `rgba(${hotCoreRgb}, ${sparkAlpha.toFixed(3)})`
        ctx.beginPath()
        ctx.arc(px, py, Math.max(0.55, 1.55 * (1 - sp * 0.65)), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  private drawRegionNodes(ctx: CanvasRenderingContext2D, focusCode: string | null) {
    for (const node of this.resolvedNodes) {
      const isFocused = focusCode === node.code
      const isDimmed = Boolean(focusCode && !isFocused && !node.isHub)
      const isOffline = node.status === 'offline'
      const isPartial = node.status === 'partial'
      const hitBoost = this.hitPulseByCode.get(node.code) ?? 0
      const countBoost = Math.min(2.2, Math.log2(Math.max(1, node.servers)) * 0.78)
      const coreR = (node.isHub ? 4.0 : 2.9) + countBoost + (isFocused ? 1.25 : 0) + hitBoost * 1.15
      const haloR = (node.isHub ? 19 : 13) + countBoost * 3.4 + (isFocused ? 6.5 : 0) + hitBoost * 6.5

      ctx.save()
      ctx.globalAlpha = isDimmed ? 0.40 : 1
      const glow = ctx.createRadialGradient(node.x, node.y, 0.5, node.x, node.y, haloR)
      if (isOffline) {
        glow.addColorStop(0, this.isDark ? 'rgba(248, 113, 113, 0.94)' : 'rgba(239, 68, 68, 0.64)')
        glow.addColorStop(0.45, this.isDark ? 'rgba(239, 68, 68, 0.36)' : 'rgba(239, 68, 68, 0.20)')
        glow.addColorStop(1, 'rgba(239, 68, 68, 0)')
      }
      else if (isPartial) {
        glow.addColorStop(0, this.isDark ? 'rgba(251, 191, 36, 0.94)' : 'rgba(217, 119, 6, 0.58)')
        glow.addColorStop(0.45, this.isDark ? 'rgba(245, 158, 11, 0.35)' : 'rgba(245, 158, 11, 0.20)')
        glow.addColorStop(1, 'rgba(245, 158, 11, 0)')
      }
      else {
        glow.addColorStop(0, this.isDark ? 'rgba(103, 232, 249, 0.94)' : 'rgba(6, 182, 212, 0.56)')
        glow.addColorStop(0.45, this.isDark ? 'rgba(34, 211, 238, 0.34)' : 'rgba(6, 182, 212, 0.20)')
        glow.addColorStop(1, 'rgba(34, 211, 238, 0)')
      }
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(node.x, node.y, haloR, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = isOffline
        ? (this.isDark ? '#f87171' : '#ef4444')
        : isPartial
          ? (this.isDark ? '#fbbf24' : '#f59e0b')
          : (this.isDark ? '#67e8f9' : '#06b6d4')
      ctx.beginPath()
      ctx.arc(node.x, node.y, coreR, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = isOffline ? '#fee2e2' : isPartial ? '#fef3c7' : '#ffffff'
      ctx.beginPath()
      ctx.arc(node.x, node.y, coreR * (0.48 + hitBoost * 0.14), 0, Math.PI * 2)
      ctx.fill()

      // 悬停/选中锁定目标：外圈精密旋转准星环
      if (isFocused) {
        const lockR = coreR + 6.2
        ctx.save()
        ctx.translate(node.x, node.y)
        ctx.rotate(this.hudAngle * 1.8)
        ctx.strokeStyle = isOffline
          ? (this.isDark ? 'rgba(248, 113, 113, 0.90)' : 'rgba(239, 68, 68, 0.85)')
          : isPartial
            ? (this.isDark ? 'rgba(251, 191, 36, 0.92)' : 'rgba(217, 119, 6, 0.88)')
            : (this.isDark ? 'rgba(165, 243, 252, 0.92)' : 'rgba(6, 182, 212, 0.88)')
        ctx.lineWidth = 1.25
        for (let q = 0; q < 4; q++) {
          const a0 = q * (Math.PI / 2) + 0.25
          const a1 = a0 + Math.PI / 2 - 0.5
          ctx.beginPath()
          ctx.arc(0, 0, lockR, a0, a1)
          ctx.stroke()
        }
        ctx.restore()
      }

      if (isOffline) {
        ctx.strokeStyle = this.isDark ? 'rgba(248, 113, 113, 0.76)' : 'rgba(239, 68, 68, 0.68)'
        ctx.lineWidth = 1.15
        ctx.beginPath()
        ctx.arc(node.x, node.y, coreR + 3.0, 0, Math.PI * 2)
        ctx.stroke()
      }
      else if (isPartial) {
        ctx.strokeStyle = this.isDark ? 'rgba(251, 191, 36, 0.82)' : 'rgba(217, 119, 6, 0.74)'
        ctx.lineWidth = 1.15
        ctx.beginPath()
        ctx.arc(node.x, node.y, coreR + 3.0, 0, Math.PI * 2)
        ctx.stroke()
      }
      else if (node.isHub) {
        ctx.strokeStyle = this.isDark ? 'rgba(224, 249, 255, 0.86)' : 'rgba(6, 182, 212, 0.82)'
        ctx.lineWidth = 1.15
        ctx.beginPath()
        ctx.arc(node.x, node.y, coreR + 2.8, 0, Math.PI * 2)
        ctx.stroke()
      }

      ctx.restore()
    }
  }

  dispose() {
    this.flightStates.clear()
    this.hitPulseByCode.clear()
    this.resolvedNodes = []
    this.resolvedArcs = []
    this.labelLayouts = []
  }
}

import type { Ref } from 'vue'
import { useDocumentVisibility, useElementVisibility } from '@vueuse/core'
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useAppStore } from '@/stores/app'
import { createScrollFreeze, perfTier } from '@/utils/perfTier'

const VERTEX_SHADER = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`

export interface FullscreenShaderOptions {
  label: string
  getFragmentShader: (isMobile: boolean) => string
  mobileDpr: number
  mobileFps?: number
  desktopPowerPreference?: WebGLPowerPreference
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
  label: string,
): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader)
    return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn(`[${label}] Shader compile error:`, gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

/**
 * 复用全屏 WebGL 背景着色器的上下文初始化、帧率限制、滚动冻结、低配冻结和 Resize 缓存，
 * 避免每帧读取 canvas.clientWidth/clientHeight 引起强制布局回流。
 */
export function useFullscreenShader(
  canvasRef: Ref<HTMLCanvasElement | undefined>,
  options: FullscreenShaderOptions,
) {
  const appStore = useAppStore()
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
  const scrollFreeze = createScrollFreeze()
  const documentVisibility = useDocumentVisibility()
  const elementVisible = useElementVisibility(canvasRef)

  let gl: WebGLRenderingContext | null = null
  let program: WebGLProgram | null = null
  let animationId = 0
  let startTime = 0
  let lastFrameTime = 0
  let lowTierPainted = false
  let needsResize = true
  let uTimeLoc: WebGLUniformLocation | null = null
  let uResLoc: WebGLUniformLocation | null = null
  let uDarkLoc: WebGLUniformLocation | null = null

  function getFrameInterval(): number {
    if (isMobile)
      return 1000 / (options.mobileFps ?? 30)
    return perfTier.value === 'medium' ? 1000 / 30 : 1000 / 60
  }

  watch(() => appStore.isDark, () => {
    lowTierPainted = false
  })

  function handleWindowResize() {
    lowTierPainted = false
    needsResize = true
  }

  function initWebGL(): boolean {
    const canvas = canvasRef.value
    if (!canvas)
      return false

    gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
      powerPreference: isMobile ? 'low-power' : (options.desktopPowerPreference ?? 'default'),
    })
    if (!gl)
      return false

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER, options.label)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, options.getFragmentShader(isMobile), options.label)
    if (!vs || !fs)
      return false

    program = gl.createProgram()
    if (!program)
      return false

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(`[${options.label}] Program link error:`, gl.getProgramInfoLog(program))
      return false
    }

    gl.useProgram(program)
    uTimeLoc = gl.getUniformLocation(program, 'iTime')
    uResLoc = gl.getUniformLocation(program, 'iResolution')
    uDarkLoc = gl.getUniformLocation(program, 'isDark')

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const posAttr = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(posAttr)
    gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0)
    return true
  }

  function syncCanvasSize() {
    const canvas = canvasRef.value
    if (!canvas || !needsResize)
      return
    needsResize = false

    const dpr = isMobile ? options.mobileDpr : 1.0
    const width = Math.floor(canvas.clientWidth * dpr)
    const height = Math.floor(canvas.clientHeight * dpr)
    if (width <= 0 || height <= 0) {
      needsResize = true
      return
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      gl?.viewport(0, 0, width, height)
    }
  }

  function render(now: number) {
    if (!gl || !program)
      return

    animationId = requestAnimationFrame(render)
    if (documentVisibility.value !== 'visible' || !elementVisible.value)
      return

    if (perfTier.value === 'low') {
      if (lowTierPainted)
        return
      lowTierPainted = true
    }
    else if (scrollFreeze.isFrozen() || now - lastFrameTime < getFrameInterval()) {
      return
    }
    lastFrameTime = now

    syncCanvasSize()
    const canvas = canvasRef.value
    if (!canvas || canvas.width <= 0 || canvas.height <= 0)
      return

    gl.uniform1f(uTimeLoc, (now - startTime) / 1000.0)
    gl.uniform2f(uResLoc, canvas.width, canvas.height)
    gl.uniform1f(uDarkLoc, appStore.isDark ? 1.0 : 0.0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  onMounted(() => {
    startTime = performance.now()
    lastFrameTime = 0
    needsResize = true
    window.addEventListener('resize', handleWindowResize)
    if (initWebGL())
      animationId = requestAnimationFrame(render)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', handleWindowResize)
    scrollFreeze.dispose()
    if (animationId) {
      cancelAnimationFrame(animationId)
      animationId = 0
    }
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      gl = null
    }
  })
}

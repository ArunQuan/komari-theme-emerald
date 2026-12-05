<script setup lang="ts">
import { ref } from 'vue'
import { useFullscreenShader } from '@/composables/useFullscreenShader'

const canvasRef = ref<HTMLCanvasElement>()

// Mobile: 20 bubbles + early discard; Desktop: 40 bubbles (original)
function getFragmentShader(isMobile: boolean): string {
  const bubbleCount = isMobile ? 20 : 40
  const earlySkip = isMobile ? 'if (dis > rad * 1.2) continue;' : ''
  return `
precision mediump float;

uniform float iTime;
uniform vec2 iResolution;
uniform float isDark;

void main() {
  vec2 uv = -1.0 + 2.0 * gl_FragCoord.xy / iResolution.xy;
  uv.x *= iResolution.x / iResolution.y;

  vec3 lightBg = vec3(0.96 + 0.04 * uv.y);
  vec3 darkBg = vec3(0.08 + 0.03 * uv.y);
  vec3 color = mix(lightBg, darkBg, isDark);

  for (int i = 0; i < ${bubbleCount}; i++) {
    float pha = sin(float(i) * 546.13 + 1.0) * 0.5 + 0.5;
    float siz = pow(sin(float(i) * 651.74 + 5.0) * 0.5 + 0.5, 4.0);
    float pox = sin(float(i) * 321.55 + 4.1) * iResolution.x / iResolution.y;

    float rad = 0.1 + 0.5 * siz;
    vec2 pos = vec2(pox, -1.0 - rad + (2.0 + 2.0 * rad) * mod(pha + 0.1 * iTime * (0.2 + 0.8 * siz), 1.0));
    float dis = length(uv - pos);

    ${earlySkip}

    // Light mode: warm orange to cool blue
    vec3 col = mix(vec3(0.94, 0.3, 0.0), vec3(0.1, 0.4, 0.8), 0.5 + 0.5 * sin(float(i) * 1.2 + 1.9));
    // Dark mode: deep blue to teal, much lower saturation to stay subtle
    vec3 darkCol = mix(vec3(0.12, 0.2, 0.45), vec3(0.08, 0.3, 0.35), 0.5 + 0.5 * sin(float(i) * 1.2 + 1.9));
    col = mix(col, darkCol, isDark);

    float f = dis / rad;
    f = sqrt(clamp(1.0 - f * f, 0.0, 1.0));

    vec3 contribution = col.zyx * (1.0 - smoothstep(rad * 0.95, rad, dis)) * f;
    // Light: subtract for depth; Dark: add gently (0.2 instead of 0.4)
    color = mix(color - contribution * 0.8, color + contribution * 0.2, isDark);
  }

  color *= sqrt(1.5 - 0.5 * length(uv));
  gl_FragColor = vec4(color, 1.0);
}
`
}

useFullscreenShader(canvasRef, {
  label: 'ShaderBackground',
  getFragmentShader,
  mobileDpr: 0.35,
  desktopPowerPreference: 'default',
})
</script>

<template>
  <canvas
    ref="canvasRef"
    class="absolute inset-0 w-full h-full"
    aria-hidden="true"
  />
</template>

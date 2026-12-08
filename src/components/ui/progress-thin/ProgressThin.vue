<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { computed } from 'vue'
import { cn } from '@/lib/utils'

interface Props {
  percentage?: number
  status?: 'default' | 'success' | 'warning' | 'error' | 'info'
  height?: number | string
  class?: HTMLAttributes['class']
}

const props = withDefaults(defineProps<Props>(), {
  percentage: 0,
  status: 'default',
  height: 4,
})

const clamped = computed(() => Math.max(0, Math.min(100, Number(props.percentage) || 0)))

const heightStyle = computed(() => ({
  height: typeof props.height === 'number' ? `${props.height}px` : props.height,
}))

const statusClass = computed(() => {
  switch (props.status) {
    case 'success': return 'bg-gradient-to-r from-emerald-500 to-teal-400 dark:from-emerald-500 dark:to-teal-300 shadow-[0_0_8px_rgba(16,185,129,0.28)]'
    case 'warning': return 'bg-gradient-to-r from-amber-500 to-yellow-400 dark:from-amber-400 dark:to-yellow-300 shadow-[0_0_8px_rgba(245,158,11,0.28)]'
    case 'error': return 'bg-gradient-to-r from-rose-500 to-orange-400 dark:from-rose-500 dark:to-red-400 shadow-[0_0_8px_rgba(244,63,94,0.3)]'
    case 'info': return 'bg-gradient-to-r from-sky-500 to-cyan-400 dark:from-sky-400 dark:to-cyan-300 shadow-[0_0_8px_rgba(14,165,233,0.26)]'
    default: return 'bg-gradient-to-r from-foreground/75 to-foreground/55'
  }
})
</script>

<template>
  <div
    :class="cn('relative w-full overflow-hidden rounded-full bg-foreground/[0.08] dark:bg-white/[0.1] shadow-[inset_0_0.5px_1px_rgba(0,0,0,0.12)]', props.class)"
    :style="heightStyle"
  >
    <div
      class="h-full rounded-full transition-[width] duration-300 ease-out"
      :class="statusClass"
      :style="{ width: `${clamped}%` }"
    />
  </div>
</template>

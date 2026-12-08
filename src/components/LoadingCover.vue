<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '@/stores/app'
import { useI18n } from '@/utils/i18n'

const appStore = useAppStore()
const { t } = useI18n()
const isDark = computed(() => appStore.isDark)
</script>

<template>
  <div
    class="loading-cover flex items-center inset-0 justify-center fixed z-20 backdrop-blur-md transition-colors"
    :class="isDark ? 'bg-[#0f1014]/62' : 'bg-[#f2f3f6]/76'"
  >
    <div class="apple-popover flex items-center gap-3 rounded-2xl px-5 py-3.5 text-foreground">
      <span
        class="inline-block size-5 animate-spin rounded-full border-2"
        style="border-color: color-mix(in srgb, currentColor 18%, transparent); border-top-color: currentColor;"
      />
      <span class="text-xs font-medium tracking-[0.01em] text-muted-foreground">{{ t('common.loading') }}...</span>
    </div>
  </div>
</template>

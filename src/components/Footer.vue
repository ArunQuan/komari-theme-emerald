<script setup lang="ts">
import type { VersionInfo } from '@/utils/api'
import { computed, onMounted, ref } from 'vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAppStore } from '@/stores/app'
import { getSharedApi } from '@/utils/api'

const appStore = useAppStore()
const api = getSharedApi()

const buildVersion = __BUILD_VERSION__
const buildGitHash = __BUILD_GIT_HASH__

const serverVersion = ref<VersionInfo | null>(null)

onMounted(async () => {
  try {
    serverVersion.value = await api.getVersion()
  }
  catch {
    // 静默失败
  }
})

const formattedServerVersion = computed(() => serverVersion.value?.version ?? null)

const showIcp = computed(() => appStore.icpEnabled && appStore.icpNumber)
const showPolice = computed(() => appStore.policeEnabled && appStore.policeNumber)
const showFiling = computed(() => showIcp.value || showPolice.value)
</script>

<template>
  <footer
    class="flex flex-col gap-2 sm:flex-row sm:gap-4 sm:items-center sm:justify-between px-4 pt-5 mt-2 transition-[max-width] duration-200"
    :class="[appStore.containerWidthClass, appStore.visitorInfoCardEnabled ? 'pb-16 sm:pb-14' : 'pb-5']"
  >
    <div class="flex flex-col gap-1.5 items-center text-xs text-muted-foreground/85 border-t border-glass-border/75 pt-4 sm:flex-1 sm:flex-row sm:justify-between">
      <div class="flex gap-1 items-center">
        Powered by
        <DataTooltip
          as="span"
          placement="top"
          :content="formattedServerVersion ?? ''"
        >
          <a
            href="https://github.com/komari-monitor/komari" target="_blank" rel="noopener noreferrer"
            class="transition-colors hover:text-foreground"
          >
            <span class="font-medium text-foreground/90">Komari Monitor</span>
          </a>
        </DataTooltip>
      </div>
      <div class="flex flex-wrap justify-center gap-1.5 items-center">
        <span>Theme by</span>
        <DataTooltip
          as="span"
          placement="top"
          :content="`v${buildVersion}\n${buildGitHash}`"
        >
          <a
            href="https://github.com/ArunQuan/komari-theme-emerald" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
          >
            <span class="font-medium text-foreground/90">Komari Emerald Compact</span>
            <span class="rounded-full border border-glass-border bg-foreground/[0.04] dark:bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium leading-none tabular-nums text-muted-foreground">v{{ buildVersion }}</span>
          </a>
        </DataTooltip>
      </div>
    </div>

    <div v-if="showFiling" class="flex flex-wrap gap-2 items-center justify-center sm:flex-shrink-0">
      <a
        v-if="showIcp" :href="appStore.icpUrl" target="_blank" rel="noopener noreferrer"
        class="transition-opacity hover:opacity-70"
      >
        <span class="text-xs text-muted-foreground">{{ appStore.icpNumber || '' }}</span>
      </a>
      <span v-if="showIcp && showPolice" class="opacity-50 text-xs text-muted-foreground">·</span>
      <template v-if="showPolice">
        <a
          v-if="appStore.policeUrl" :href="appStore.policeUrl" target="_blank" rel="noopener noreferrer"
          class="transition-opacity hover:opacity-70"
        >
          <span class="text-xs text-muted-foreground">{{ appStore.policeNumber || '' }}</span>
        </a>
        <span v-else class="text-xs text-muted-foreground">{{ appStore.policeNumber || '' }}</span>
      </template>
    </div>
  </footer>
</template>

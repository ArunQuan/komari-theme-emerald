<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, inject, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { useI18n } from '@/utils/i18n'

const router = useRouter()
const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()

const isScrolled = inject<ReturnType<typeof ref<boolean>>>('isScrolled', ref(false))

const siteFavicon = ref('/favicon.ico')

const actionButtons = computed(() => {
  const buttons = [
    {
      title: t('header.switchLanguage'),
      icon: 'tabler:language',
      action: 'toggleLang',
    },
    {
      title: appStore.offlineNotifyEnabled ? t('header.offlineNotifyOn') : t('header.offlineNotifyOff'),
      icon: appStore.offlineNotifyEnabled ? 'tabler:bell-ringing' : 'tabler:bell-off',
      action: 'toggleOfflineNotify',
    },
    {
      title: appStore.themeMode === 'auto'
        ? t('header.themeAuto')
        : appStore.themeMode === 'light'
          ? t('header.themeLight')
          : t('header.themeDark'),
      icon: appStore.themeMode === 'auto' ? 'tabler:brightness-half' : appStore.themeMode === 'light' ? 'tabler:sun' : 'tabler:moon',
      action: 'toggleTheme',
    },
  ]

  if (appStore.isLoggedIn || !appStore.hideAdminEntryWhenLoggedOut) {
    buttons.push({
      title: t('header.adminPanel'),
      icon: 'tabler:settings',
      action: 'jumpToSetting',
    })
  }
  return buttons
})

async function toggleOfflineNotify() {
  if (appStore.offlineNotifyEnabled) {
    appStore.offlineNotifyEnabled = false
    window.$message?.info(t('header.notifyDisabledToast'))
    return
  }
  if (typeof Notification === 'undefined') {
    window.$message?.error(t('header.notifyUnsupportedToast'))
    return
  }
  let permission = Notification.permission
  if (permission === 'default')
    permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    window.$message?.warning(t('header.notifyDeniedToast'))
    return
  }
  appStore.offlineNotifyEnabled = true
  window.$message?.success(t('header.notifyEnabledToast'))
}

function handleButtonClick(action: string) {
  switch (action) {
    case 'toggleLang':
      appStore.toggleLang()
      break
    case 'toggleTheme':
      appStore.updateThemeMode()
      break
    case 'toggleOfflineNotify':
      toggleOfflineNotify()
      break
    case 'jumpToSetting':
      location.href = '/admin'
      break
  }
}

const sitename = computed(() => appStore.publicSettings?.sitename || 'Komari Monitor')

const liveStatus = computed(() => {
  const total = nodesStore.nodes.length
  if (total === 0)
    return null
  const online = nodesStore.nodes.filter(n => n.online).length
  const offline = total - online
  const rate = ((online / total) * 100).toFixed(1)
  const tone = offline === 0 ? 'healthy' : online > 0 ? 'degraded' : 'down'
  const label = offline === 0
    ? t('header.liveStatusAllOnline')
    : t('header.liveStatusCount', { online, total })
  return {
    total,
    online,
    offline,
    rate,
    tone,
    label,
    compactLabel: `${online}/${total}`,
    tooltip: t('header.liveStatusTooltip', { rate }),
  }
})

function handleStatusClick() {
  appStore.nodeSelectedGroup = 'all'
  appStore.nodeSearchText = ''
  if (router.currentRoute.value.path !== '/')
    router.push('/')
}
</script>

<template>
  <div
    class="transition-all duration-200 top-0 sticky z-30 border-b border-transparent"
    :class="isScrolled ? 'apple-header-scrolled' : 'bg-transparent'"
  >
    <div class="px-4 flex-between gap-2 h-14 transition-[max-width] duration-200" :class="appStore.containerWidthClass">
      <div class="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer group" @click="router.push('/')">
          <Avatar class="size-8 shrink-0 ring-1 ring-glass-border shadow-xs transition-transform duration-200 group-hover:scale-[1.03]">
            <AvatarImage :src="siteFavicon" :alt="sitename" />
            <AvatarFallback>{{ sitename.slice(0, 1) }}</AvatarFallback>
          </Avatar>
          <h3 class="m-0 text-base sm:text-[17px] font-semibold tracking-[-0.02em] truncate">
            {{ sitename }}
          </h3>
        </div>
        <TooltipProvider v-if="liveStatus" :delay-duration="200">
          <Tooltip>
            <TooltipTrigger as-child>
              <button
                type="button"
                class="apple-control inline-flex items-center gap-1.5 h-6.5 px-2.5 rounded-full text-[11px] font-medium shrink-0 cursor-pointer tabular-nums text-foreground/85 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/45"
                :aria-label="liveStatus.tooltip"
                @click="handleStatusClick"
              >
                <span class="relative flex size-1.5 shrink-0">
                  <span
                    class="animate-ping absolute inset-0 rounded-full opacity-60"
                    :class="liveStatus.tone === 'healthy' ? 'bg-emerald-500' : liveStatus.tone === 'degraded' ? 'bg-amber-500' : 'bg-rose-500'"
                  />
                  <span
                    class="relative inline-flex size-1.5 rounded-full"
                    :class="liveStatus.tone === 'healthy' ? 'bg-emerald-500' : liveStatus.tone === 'degraded' ? 'bg-amber-500' : 'bg-rose-500'"
                  />
                </span>
                <span class="hidden sm:inline">{{ liveStatus.label }}</span>
                <span class="sm:hidden">{{ liveStatus.compactLabel }}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{{ liveStatus.tooltip }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      <TooltipProvider :delay-duration="200">
        <div class="apple-control rounded-full p-1 flex items-center gap-0.5 shrink-0">
          <Tooltip v-for="button in actionButtons" :key="button.action">
            <TooltipTrigger as-child>
              <Button
                variant="ghost"
                size="icon-sm"
                class="size-7 rounded-full text-foreground/75 hover:text-foreground hover:bg-foreground/[0.08] dark:hover:bg-white/[0.11] transition-colors"
                :aria-label="button.title"
                @click="handleButtonClick(button.action)"
              >
                <Icon :icon="button.icon" :width="16" :height="16" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{{ button.title }}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, inject, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/stores/app'
import { useI18n } from '@/utils/i18n'

const router = useRouter()
const appStore = useAppStore()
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
</script>

<template>
  <div
    class="transition-all duration-200 top-0 sticky z-30 border-b border-transparent"
    :class="isScrolled ? '!border-glass-border-strong bg-background/80 shadow-xs backdrop-blur-xl backdrop-saturate-150' : 'bg-transparent'"
  >
    <div class="px-4 flex-between gap-2 h-14 transition-[max-width] duration-200" :class="appStore.containerWidthClass">
      <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer" @click="router.push('/')">
        <Avatar class="size-8 shrink-0">
          <AvatarImage :src="siteFavicon" :alt="sitename" />
          <AvatarFallback>{{ sitename.slice(0, 1) }}</AvatarFallback>
        </Avatar>
        <h3 class="m-0 text-base sm:text-lg font-semibold truncate">
          {{ sitename }}
        </h3>
      </div>
      <TooltipProvider :delay-duration="200">
        <div class="flex items-center gap-2 shrink-0">
          <Tooltip v-for="button in actionButtons" :key="button.action">
            <TooltipTrigger as-child>
              <Button variant="ghost" size="icon-sm" :aria-label="button.title" @click="handleButtonClick(button.action)">
                <Icon :icon="button.icon" :width="18" :height="18" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{{ button.title }}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </div>
  </div>
</template>

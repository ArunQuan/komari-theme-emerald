<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import { Toaster } from '@/components/ui/sonner'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { useI18n } from '@/utils/i18n'
import { destroyInitManager, initApp } from '@/utils/init'
import { initPerfTier } from '@/utils/perfTier'
import Background from './components/Background.vue'
import ConnectionBanner from './components/ConnectionBanner.vue'
import Footer from './components/Footer.vue'
import Header from './components/Header.vue'
import LoadingCover from './components/LoadingCover.vue'
import Provider from './components/Provider.vue'

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { t } = useI18n()

const isReady = ref(false)

watchEffect(() => {
  document.documentElement.classList.toggle('no-glass', !appStore.enableGlassEffect)
})

// 节点掉线/恢复浏览器通知：首个非空快照只记录基线不通知
const lastOnlineState = new Map<string, boolean>()
let onlineStateSeeded = false

watch(
  () => nodesStore.nodes.map(node => `${node.uuid}:${node.online ? 1 : 0}`).join(','),
  () => {
    const nodes = nodesStore.nodes
    if (!onlineStateSeeded) {
      if (!nodes.length)
        return
      for (const node of nodes)
        lastOnlineState.set(node.uuid, node.online)
      onlineStateSeeded = true
      return
    }
    const canNotify = appStore.offlineNotifyEnabled
      && typeof Notification !== 'undefined'
      && Notification.permission === 'granted'
    for (const node of nodes) {
      const prev = lastOnlineState.get(node.uuid)
      if (prev !== undefined && prev !== node.online && canNotify) {
        // eslint-disable-next-line no-new
        new Notification(
          node.online
            ? t('app.nodeBackOnline', { name: node.name })
            : t('app.nodeOffline', { name: node.name }),
          {
            body: `${appStore.publicSettings?.sitename || 'Komari Monitor'} · ${new Date().toLocaleTimeString(appStore.lang)}`,
            icon: '/favicon.ico',
            tag: `komari-node-${node.uuid}`,
          },
        )
      }
      lastOnlineState.set(node.uuid, node.online)
    }
  },
)

// 浏览器标题实时显示在线数
watchEffect(() => {
  const sitename = appStore.publicSettings?.sitename || 'Komari Monitor'
  const total = nodesStore.nodes.length
  if (total > 0) {
    const online = nodesStore.nodes.filter(node => node.online).length
    document.title = t('app.titleOnline', { sitename, online, total })
  }
  else {
    document.title = sitename
  }
})

onMounted(async () => {
  try {
    await initApp()
    await nextTick()
    isReady.value = true
  }
  catch (error) {
    console.error('[App] Initialization failed:', error)
    isReady.value = true
  }
  // 进场动画结束后再探帧率，避免开场负载导致误判
  window.setTimeout(() => {
    initPerfTier()
  }, 2500)
})

onUnmounted(() => {
  destroyInitManager()
})
</script>

<template>
  <Provider>
    <Background />
    <div v-if="appStore.enableGlassEffect && !(appStore.backgroundEnabled && appStore.currentBackgroundUrl)" class="glass-orbs" aria-hidden="true">
      <div class="glass-orb glass-orb-1" />
      <div class="glass-orb glass-orb-2" />
      <div class="glass-orb glass-orb-3" />
    </div>
    <Transition
      enter-active-class="transition-all duration-100 ease-out" enter-from-class="opacity-0 backdrop-blur-0"
      enter-to-class="opacity-100 backdrop-blur-sm" leave-active-class="transition-all duration-100 ease-in"
      leave-from-class="opacity-100 backdrop-blur-sm" leave-to-class="opacity-0 backdrop-blur-0"
    >
      <LoadingCover v-if="appStore.loading" />
    </Transition>
    <Header />
    <ConnectionBanner />
    <main v-if="!appStore.loading" class="relative z-10 min-h-screen overflow-x-clip">
      <div class="transition-[max-width] duration-200" :class="appStore.containerWidthClass">
        <RouterView v-slot="{ Component }">
          <Transition
            :css="!appStore.disablePageAnimation"
            enter-active-class="transition-all duration-150 ease-out"
            enter-from-class="opacity-0 translate-y-1.5" enter-to-class="opacity-100 translate-y-0"
            leave-active-class="transition-all duration-120 ease-in" leave-from-class="opacity-100 translate-y-0"
            leave-to-class="opacity-0 -translate-y-1" mode="out-in"
          >
            <KeepAlive :include="['HomeView']">
              <component :is="Component" />
            </KeepAlive>
          </Transition>
        </RouterView>
      </div>
    </main>
    <Footer v-if="!appStore.loading" />
    <Toaster rich-colors close-button position="top-center" />
  </Provider>
</template>

<style>
.glass-orbs {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
}

.glass-orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(110px);
}

.glass-orb-1 {
  width: 54vw;
  height: 54vh;
  top: -16%;
  left: -8%;
  background: oklch(1 0 0 / 0.85);
  animation: orb-float-1 22s ease-in-out infinite alternate;
}

.glass-orb-2 {
  width: 48vw;
  height: 48vh;
  bottom: -12%;
  right: -8%;
  background: oklch(0.865 0.002 260 / 0.45);
  animation: orb-float-2 26s ease-in-out infinite alternate;
}

.glass-orb-3 {
  width: 42vw;
  height: 42vh;
  top: 24%;
  left: 34%;
  background: oklch(0.92 0.002 260 / 0.42);
  animation: orb-float-3 30s ease-in-out infinite alternate;
}

.dark .glass-orb-1 {
  background: oklch(0.48 0.003 260 / 0.14);
}

.dark .glass-orb-2 {
  background: oklch(0.36 0.003 260 / 0.14);
}

.dark .glass-orb-3 {
  background: oklch(0.56 0.002 260 / 0.09);
}

@keyframes orb-float-1 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(8%, 12%) scale(1.1);
  }
  100% {
    transform: translate(-5%, 8%) scale(0.95);
  }
}

@keyframes orb-float-2 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(-10%, -8%) scale(1.08);
  }
  100% {
    transform: translate(5%, -12%) scale(0.98);
  }
}

@keyframes orb-float-3 {
  0% {
    transform: translate(0, 0) scale(1);
  }
  50% {
    transform: translate(12%, -6%) scale(1.05);
  }
  100% {
    transform: translate(-8%, 10%) scale(1.02);
  }
}
</style>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useDebounceFn } from '@vueuse/core'
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import MarkdownRenderer from '@/components/MarkdownRenderer.vue'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getCountryCodeFromRegion } from '@/utils/geoHelper'
import { isNodeInGroup, parseNodeGroups } from '@/utils/groupHelper'
import { useI18n } from '@/utils/i18n'
import { applyOfflineLast, applyPinnedFirst, NODE_SORT_OPTIONS, sortNodes } from '@/utils/nodeSortHelper'
import { getRegionDisplayName, isRegionMatch } from '@/utils/regionHelper'

defineOptions({ name: 'HomeView' })

const NodeCard = defineAsyncComponent(() => import('@/components/NodeCard.vue'))
const NodeGeneralCards = defineAsyncComponent(() => import('@/components/NodeGeneralCards.vue'))
const NodeList = defineAsyncComponent(() => import('@/components/NodeList.vue'))
const VisitorInfoCard = defineAsyncComponent(() => import('@/components/VisitorInfoCard.vue'))

const nodeItemStaggerMs = 35
const nodeItemStaggerLimit = 12

const appStore = useAppStore()
const nodesStore = useNodesStore()
const router = useRouter()
const { t } = useI18n()

onActivated(() => {
  if (appStore.homeScrollPosition > 0) {
    nextTick(() => {
      window.scrollTo({ top: appStore.homeScrollPosition, behavior: 'instant' })
    })
  }
})

onDeactivated(() => {
  appStore.homeScrollPosition = window.scrollY
})

// 搜索词在 appStore（标签点击筛选需要跨组件写入）
const debouncedSearchText = ref('')

const updateDebouncedSearch = useDebounceFn((value: string) => {
  debouncedSearchText.value = value
}, 300)

watch(() => appStore.nodeSearchText, (value) => {
  updateDebouncedSearch(value)
}, { immediate: true })

interface HomeTabItem {
  tab: string
  name: string
  count: number
  flagCode?: string
}

const groups = computed<HomeTabItem[]>(() => [
  { tab: t('home.allNodes'), name: 'all', count: nodesStore.nodes.length },
  ...nodesStore.groups.map(g => ({
    tab: g,
    name: g,
    count: nodesStore.nodes.filter(node => isNodeInGroup(node.group, g)).length,
  })),
])

// 按国家/地区聚合（使用原生 SVG 国旗替代系统 Emoji，彻底避免 Windows 显示干瘪双字母缩写）
const regionGroups = computed<HomeTabItem[]>(() => {
  const regionLang = appStore.lang === 'zh-CN' ? 'zh' : 'en'
  const regionMap = new Map<string, { emoji: string, name: string, count: number }>()
  for (const node of nodesStore.nodes) {
    const code = getCountryCodeFromRegion(node.region)
    if (!code)
      continue
    const emoji = node.region.trim()
    if (!regionMap.has(code)) {
      regionMap.set(code, { emoji, name: getRegionDisplayName(emoji, regionLang), count: 0 })
    }
    regionMap.get(code)!.count++
  }
  // 按节点数量降序排列
  return Array.from(regionMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([code, info]) => ({ tab: info.name, name: `region:${code}`, flagCode: code, count: info.count }))
})

const allTabs = computed<HomeTabItem[]>(() => [
  ...groups.value,
  ...regionGroups.value,
])

watch(
  () => [nodesStore.groups, regionGroups.value] as const,
  ([gs]) => {
    const cur = appStore.nodeSelectedGroup
    if (cur === 'all')
      return
    if (cur.startsWith('region:')) {
      // region tab 失效时回退
      if (!regionGroups.value.some(r => r.name === cur)) {
        appStore.nodeSelectedGroup = 'all'
      }
      return
    }
    if (!gs.includes(cur)) {
      appStore.nodeSelectedGroup = 'all'
    }
  },
  { immediate: true },
)

function isNodeMatchSearch(node: typeof nodesStore.nodes[number], search: string): boolean {
  if (!search.trim())
    return true
  const lowerSearch = search.toLowerCase().trim()
  if (node.name.toLowerCase().includes(lowerSearch))
    return true
  if (node.region && isRegionMatch(node.region, search))
    return true
  if (node.os && node.os.toLowerCase().includes(lowerSearch))
    return true
  if (parseNodeGroups(node.group).some(group => group.toLowerCase().includes(lowerSearch)))
    return true
  if (node.tags && node.tags.toLowerCase().includes(lowerSearch))
    return true
  if (node.remark && node.remark.toLowerCase().includes(lowerSearch))
    return true
  return false
}

const groupNodeList = computed(() => {
  const selected = appStore.nodeSelectedGroup
  if (selected.startsWith('region:')) {
    const code = selected.slice(7) // "region:US" → "US"
    return nodesStore.nodes.filter(node => getCountryCodeFromRegion(node.region) === code)
  }
  return nodesStore.nodes.filter(node => isNodeInGroup(node.group, selected))
})

// 卡片视图的排序（列表视图由 NodeList 自己的表头/chips 排序）
const cardSortKey = ref('')
const cardSortDir = ref<1 | -1>(1)
const mobileSearchOpen = ref(false)
const mobileSearchRef = ref<HTMLElement>()
const desktopSearchRef = ref<HTMLElement>()
const desktopSearchFocused = ref(false)
const hasActiveFilters = computed(() => appStore.nodeSelectedGroup !== 'all' || Boolean(appStore.nodeSearchText.trim()))

function resetFilters() {
  appStore.nodeSelectedGroup = 'all'
  appStore.nodeSearchText = ''
  mobileSearchOpen.value = false
}

function focusSearchInput() {
  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 640
  if (isMobileViewport) {
    mobileSearchOpen.value = true
    nextTick(() => {
      mobileSearchRef.value?.querySelector('input')?.focus()
    })
    return
  }
  desktopSearchRef.value?.querySelector('input')?.focus()
}

function handleSearchEscape(event?: KeyboardEvent) {
  event?.preventDefault()
  if (appStore.nodeSearchText) {
    appStore.nodeSearchText = ''
    return
  }
  const activeEl = document.activeElement
  if (activeEl instanceof HTMLElement)
    activeEl.blur()
  desktopSearchRef.value?.querySelector('input')?.blur()
  mobileSearchRef.value?.querySelector('input')?.blur()
  mobileSearchOpen.value = false
}

function handleGlobalKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  const activeEl = document.activeElement as HTMLElement | null
  const desktopInput = desktopSearchRef.value?.querySelector('input')
  const mobileInput = mobileSearchRef.value?.querySelector('input')

  // 搜索框聚焦时按 Escape：有词先清空，空词直接失焦收起
  if (event.key === 'Escape' || event.code === 'Escape') {
    if (
      (activeEl && (activeEl === desktopInput || activeEl === mobileInput))
      || (target && (target === desktopInput || target === mobileInput))
    ) {
      handleSearchEscape(event)
    }
    return
  }

  const isEditable = target
    && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)

  // Cmd+K / Ctrl+K 全局呼出节点搜索
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    focusSearchInput()
    return
  }

  // 非输入态下按 `/` 快速聚焦搜索
  if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditable) {
    event.preventDefault()
    focusSearchInput()
  }
}

let globalKeydownBound = false

function bindGlobalKeydown() {
  if (globalKeydownBound)
    return
  window.addEventListener('keydown', handleGlobalKeydown, true)
  globalKeydownBound = true
}

function unbindGlobalKeydown() {
  if (!globalKeydownBound)
    return
  window.removeEventListener('keydown', handleGlobalKeydown, true)
  globalKeydownBound = false
}

onMounted(bindGlobalKeydown)
onBeforeUnmount(unbindGlobalKeydown)
onActivated(bindGlobalKeydown)
onDeactivated(unbindGlobalKeydown)

function toggleMobileSearch() {
  mobileSearchOpen.value = !mobileSearchOpen.value
  if (mobileSearchOpen.value) {
    nextTick(() => {
      const input = mobileSearchRef.value?.querySelector('input')
      input?.focus()
    })
  }
}

function handleCardSort(key: string) {
  if (cardSortKey.value === key) {
    if (cardSortDir.value === 1) {
      cardSortDir.value = -1
    }
    else {
      cardSortKey.value = ''
      cardSortDir.value = 1
    }
  }
  else {
    cardSortKey.value = key
    cardSortDir.value = 1
  }
}

// 紧凑密度下收窄卡片最小宽度，同屏多排一列
const cardGridMinWidth = computed(() =>
  appStore.cardDensity === 'compact' ? Math.min(appStore.nodeCardMinWidth, 250) : appStore.nodeCardMinWidth,
)

const pageWidthIcon = computed(() => {
  if (appStore.pageWidthMode === 'full')
    return 'tabler:arrows-maximize'
  if (appStore.pageWidthMode === 'standard')
    return 'tabler:arrows-minimize'
  return 'tabler:arrows-horizontal'
})

const pageWidthLabel = computed(() => {
  if (appStore.pageWidthMode === 'full')
    return t('home.pageWidthFull')
  if (appStore.pageWidthMode === 'standard')
    return t('home.pageWidthStandard')
  return t('home.pageWidthWide')
})

const nodeList = computed(() => {
  let filtered = groupNodeList.value
  if (debouncedSearchText.value.trim()) {
    filtered = filtered.filter(n => isNodeMatchSearch(n, debouncedSearchText.value))
  }
  if (appStore.nodeViewMode === 'card')
    return applyOfflineLast(applyPinnedFirst(sortNodes(filtered, cardSortKey.value, cardSortDir.value), appStore.pinnedNodes))
  return filtered
})

function handleNodeClick(node: typeof nodesStore.nodes[number]) {
  router.push({ name: 'instance-detail', params: { id: node.uuid } })
}

function getNodeItemTransitionKey(node: typeof nodesStore.nodes[number]): string {
  return `${appStore.nodeSelectedGroup}-${node.uuid}`
}

function getNodeItemTransitionStyle(index: number): Record<string, string> {
  return {
    '--node-item-delay': `${Math.min(index, nodeItemStaggerLimit) * nodeItemStaggerMs}ms`,
  }
}
</script>

<template>
  <div class="home-view">
    <div v-if="appStore.alertEnabled && appStore.alertContent" class="alert px-4">
      <Alert class="apple-surface border-none rounded-2xl">
        <AlertTitle v-if="appStore.alertTitle">
          {{ appStore.alertTitle }}
        </AlertTitle>
        <AlertDescription>
          <MarkdownRenderer :content="appStore.alertContent" />
        </AlertDescription>
      </Alert>
    </div>

    <NodeGeneralCards
      v-if="!appStore.hideGeneralCard"
      :nodes="groupNodeList"
      :globe-nodes="groupNodeList"
      :transition-key="appStore.nodeSelectedGroup"
    />

    <VisitorInfoCard v-if="appStore.visitorInfoCardEnabled" />

    <div class="node-info p-4 pt-0 flex flex-col gap-3.5 relative z-1 pointer-events-none" :class="!!appStore.hideGeneralCard && 'pt-4'">
      <div class="nodes">
        <Tabs v-model="appStore.nodeSelectedGroup" class="w-full flex-col gap-3.5">
          <div class="flex gap-2 items-center flex-nowrap">
            <div class="tabs-scroll scroll-fade-x min-w-0 flex-1 overflow-x-auto rounded-full pointer-events-none pr-3">
              <TabsList class="apple-segmented w-max h-9 p-[3px] rounded-full pointer-events-auto">
                <TabsTrigger
                  v-for="g in allTabs" :key="g.name" :value="g.name"
                  class="apple-segmented-trigger h-7 flex-none shrink-0 gap-1.5 text-xs font-medium px-3 border-none shadow-none rounded-full"
                >
                  <img
                    v-if="g.flagCode"
                    :src="`/images/flags/${g.flagCode}.svg`"
                    :alt="g.tab"
                    class="size-3.5 shrink-0 rounded-[2.5px] object-cover ring-1 ring-black/10 dark:ring-white/15"
                  >
                  <span>{{ g.tab }}</span>
                  <span class="text-[10px] opacity-55 -ml-0.5 tabular-nums">{{ g.count }}</span>
                </TabsTrigger>
              </TabsList>
            </div>
            <div class="search flex gap-1.5 items-center shrink-0 pointer-events-auto">
              <div class="apple-segmented rounded-full p-[3px] h-9 flex items-center gap-0.5">
                <Button
                  variant="ghost" size="icon" :aria-label="t('home.cardView')" :title="t('home.cardView')"
                  class="size-7 rounded-full border-none shadow-none text-muted-foreground hover:text-foreground hover:bg-transparent"
                  :class="[appStore.nodeViewMode === 'card' ? 'apple-control-active !text-emerald-600 dark:!text-emerald-400' : '']"
                  @click="appStore.nodeViewMode = 'card'"
                >
                  <Icon icon="tabler:layout-grid" :width="14" :height="14" />
                </Button>
                <Button
                  variant="ghost" size="icon" :aria-label="t('home.listView')" :title="t('home.listView')"
                  class="size-7 rounded-full border-none shadow-none text-muted-foreground hover:text-foreground hover:bg-transparent"
                  :class="[appStore.nodeViewMode === 'list' ? 'apple-control-active !text-emerald-600 dark:!text-emerald-400' : '']"
                  @click="appStore.nodeViewMode = 'list'"
                >
                  <Icon icon="tabler:table" :width="14" :height="14" />
                </Button>
              </div>
              <Button
                v-if="appStore.nodeViewMode === 'card'"
                variant="ghost" size="icon"
                :aria-label="appStore.cardDensity === 'compact' ? t('home.densityComfortable') : t('home.densityCompact')"
                :title="appStore.cardDensity === 'compact' ? t('home.densityComfortable') : t('home.densityCompact')"
                class="apple-control size-9 rounded-full shadow-none text-muted-foreground hover:text-foreground"
                :class="[appStore.cardDensity === 'compact' ? 'apple-control-active !text-emerald-600 dark:!text-emerald-400' : '']"
                @click="appStore.toggleCardDensity()"
              >
                <Icon :icon="appStore.cardDensity === 'compact' ? 'tabler:baseline-density-small' : 'tabler:baseline-density-medium'" :width="15" :height="15" />
              </Button>
              <Button
                variant="ghost" size="icon"
                :aria-label="pageWidthLabel"
                :title="pageWidthLabel"
                class="apple-control hidden lg:inline-flex size-9 rounded-full shadow-none text-muted-foreground hover:text-foreground"
                :class="[appStore.pageWidthMode !== 'standard' ? 'apple-control-active !text-emerald-600 dark:!text-emerald-400' : '']"
                @click="appStore.cyclePageWidthMode()"
              >
                <Icon :icon="pageWidthIcon" :width="15" :height="15" />
              </Button>
              <Button
                variant="ghost" size="icon" :aria-label="t('home.searchNodes')" :title="t('home.searchNodes')"
                class="apple-control sm:hidden size-9 rounded-full shadow-none text-muted-foreground hover:text-foreground"
                :class="[(mobileSearchOpen || appStore.nodeSearchText) ? 'apple-control-active !text-emerald-600 dark:!text-emerald-400' : '']"
                @click="toggleMobileSearch"
              >
                <Icon icon="tabler:search" :width="15" :height="15" />
              </Button>
              <div ref="desktopSearchRef" class="hidden sm:block relative shrink-0 h-9">
                <Input
                  v-model="appStore.nodeSearchText"
                  :placeholder="desktopSearchFocused ? t('home.searchPlaceholder') : t('home.searchShort')"
                  :title="t('home.searchShortcutHint')"
                  class="apple-control shadow-none w-9 h-9 rounded-full text-xs placeholder:text-transparent lg:w-38 xl:w-44 lg:pl-8.5 lg:pr-8 lg:placeholder:text-muted-foreground/75 focus:!w-56 md:focus:!w-64 focus:!pl-8.5 focus:!pr-7.5 focus:placeholder:!text-muted-foreground focus-visible:ring-0"
                  :class="[appStore.nodeSearchText ? '!w-56 md:!w-64 !pl-8.5 !pr-7.5' : '']"
                  @focus="desktopSearchFocused = true"
                  @blur="desktopSearchFocused = false"
                  @keydown.esc.stop.prevent="handleSearchEscape"
                />
                <Icon
                  icon="tabler:search" :width="15" :height="15"
                  class="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground"
                />
                <kbd
                  v-if="!appStore.nodeSearchText && !desktopSearchFocused"
                  class="hidden lg:inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 h-5 min-w-5 px-1 rounded-md border border-glass-border bg-foreground/[0.045] dark:bg-white/[0.06] text-[10px] font-medium text-muted-foreground/80 pointer-events-none select-none font-mono"
                >/</kbd>
                <button
                  v-if="appStore.nodeSearchText" type="button" :aria-label="t('home.clearSearch')"
                  class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  @click="appStore.nodeSearchText = ''"
                >
                  <Icon icon="tabler:x" :width="13" :height="13" />
                </button>
              </div>
            </div>
          </div>
          <!-- 移动端独立搜索行 -->
          <div
            v-if="mobileSearchOpen || appStore.nodeSearchText"
            ref="mobileSearchRef"
            class="relative sm:hidden -mt-1 pointer-events-auto"
          >
            <Input
              v-model="appStore.nodeSearchText" :placeholder="t('home.searchPlaceholder')"
              class="apple-control w-full h-9 pl-8.5 pr-7.5 shadow-none rounded-full text-xs focus-visible:ring-0"
              @keydown.esc.stop.prevent="handleSearchEscape"
            />
            <Icon
              icon="tabler:search" :width="15" :height="15"
              class="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground"
            />
            <button
              v-if="appStore.nodeSearchText" type="button" :aria-label="t('home.clearSearch')"
              class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              @click="appStore.nodeSearchText = ''"
            >
              <Icon icon="tabler:x" :width="13" :height="13" />
            </button>
          </div>
          <!-- 卡片视图排序 chips -->
          <div v-if="appStore.nodeViewMode === 'card'" class="sort-chips scroll-fade-x flex gap-1.5 overflow-x-auto -mt-1 pr-3 pointer-events-auto">
            <button
              v-for="opt in NODE_SORT_OPTIONS" :key="opt.key" type="button"
              class="apple-control shrink-0 h-6.5 px-2.5 rounded-full text-[11px] font-medium cursor-pointer"
              :class="[cardSortKey === opt.key ? 'apple-control-active text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground hover:text-foreground']"
              @click="handleCardSort(opt.key)"
            >
              {{ t(opt.labelKey) }}{{ cardSortKey === opt.key ? (cardSortDir === 1 ? ' ↑' : ' ↓') : '' }}
            </button>
          </div>
          <TabsContent v-for="g in allTabs" :key="g.name" :value="g.name" class="pointer-events-auto">
            <TransitionGroup
              v-if="nodeList.length !== 0 && appStore.nodeViewMode === 'card'"
              :appear="!appStore.disablePageAnimation"
              :css="!appStore.disablePageAnimation"
              name="node-card-switch"
              tag="div"
              class="grid grid-cols-1"
              :class="appStore.cardDensity === 'compact' ? 'gap-2' : 'gap-3'"
              :style="{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${cardGridMinWidth}px, 100%), 1fr))` }"
            >
              <div
                v-for="(node, index) in nodeList"
                :key="getNodeItemTransitionKey(node)"
                class="min-w-0"
                :style="getNodeItemTransitionStyle(index)"
              >
                <NodeCard :node="node" @click="handleNodeClick(node)" />
              </div>
            </TransitionGroup>
            <NodeList
              v-else-if="nodeList.length !== 0 && appStore.nodeViewMode === 'list'"
              :nodes="nodeList"
              :transition-key="appStore.nodeSelectedGroup"
              @click="handleNodeClick"
            />
            <div v-else class="apple-surface rounded-2xl text-muted-foreground text-center py-10 px-4">
              <Empty :description="hasActiveFilters ? t('home.noMatchingNodes') : t('home.noNodes')">
                <template v-if="hasActiveFilters" #extra>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="apple-control rounded-full px-4 text-xs font-medium text-foreground/85 hover:text-foreground"
                    @click="resetFilters"
                  >
                    <Icon icon="tabler:rotate-2" :width="14" :height="14" class="mr-1" />
                    {{ t('home.resetFilters') }}
                  </Button>
                </template>
              </Empty>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tabs-scroll,
.sort-chips {
  scrollbar-width: none;
}

.tabs-scroll::-webkit-scrollbar,
.sort-chips::-webkit-scrollbar {
  display: none;
}

.node-card-switch-enter-active,
.node-card-switch-leave-active {
  transition:
    opacity 180ms ease,
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 180ms ease;
}

.node-card-switch-enter-active {
  transition-delay: var(--node-item-delay, 0ms);
}

.node-card-switch-move {
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.node-card-switch-enter-from {
  opacity: 0;
  transform: translateY(10px) scale(0.985);
  filter: blur(3px);
}

.node-card-switch-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.99);
  filter: blur(2px);
}

/* 移动端进场不做 filter blur：打开瞬间 GPU 最挤，模糊过渡纯增负担 */
@media (max-width: 767px) {
  .node-card-switch-enter-from,
  .node-card-switch-leave-to {
    filter: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .node-card-switch-enter-active,
  .node-card-switch-leave-active,
  .node-card-switch-move {
    transition: none;
    transition-delay: 0ms;
  }

  .node-card-switch-enter-from,
  .node-card-switch-leave-to {
    opacity: 1;
    transform: none;
    filter: none;
  }
}
</style>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useDebounceFn } from '@vueuse/core'
import { computed, defineAsyncComponent, nextTick, onActivated, onDeactivated, ref, watch } from 'vue'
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

const groups = computed(() => [
  { tab: t('home.allNodes'), name: 'all', count: nodesStore.nodes.length },
  ...nodesStore.groups.map(g => ({
    tab: g,
    name: g,
    count: nodesStore.nodes.filter(node => isNodeInGroup(node.group, g)).length,
  })),
])

// 按国家/地区聚合
const regionGroups = computed(() => {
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
    .map(([code, info]) => ({ tab: `${info.emoji} ${info.name}`, name: `region:${code}`, code, count: info.count }))
})

const allTabs = computed(() => [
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
      <Alert class="border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 rounded-lg ring-1 ring-glass-border shadow-sm">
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

    <div class="node-info p-4 pt-0 flex flex-col gap-4 relative z-1 pointer-events-none" :class="!!appStore.hideGeneralCard && 'pt-4'">
      <div class="nodes">
        <Tabs v-model="appStore.nodeSelectedGroup" class="w-full flex-col gap-4">
          <div class="flex gap-2 items-center flex-nowrap">
            <div class="tabs-scroll min-w-0 flex-1 overflow-x-auto rounded-sm pointer-events-none">
              <TabsList class="w-max h-8 backdrop-blur-xl backdrop-saturate-150 bg-background/40 rounded-lg ring-1 ring-glass-border shadow-sm pointer-events-auto">
                <TabsTrigger
                  v-for="g in allTabs" :key="g.name" :value="g.name"
                  class="h-6.5 flex-none shrink-0 text-xs border-none data-[state=active]:text-emerald-600 dark:data-[state=active]:text-emerald-400 shadow-none rounded-sm"
                >
                  {{ g.tab }}
                  <span class="text-[10px] opacity-50 -ml-0.5">{{ g.count }}</span>
                </TabsTrigger>
              </TabsList>
            </div>
            <div class="search flex gap-2 items-center shrink-0 pointer-events-auto">
              <Button
                variant="outline" size="icon" :aria-label="t('home.cardView')" :title="t('home.cardView')"
                class="w-8 h-8 border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 shadow-none hover:bg-background/60 rounded-lg ring-1 ring-glass-border hover:ring-glass-border-hover"
                :class="[appStore.nodeViewMode === 'card' ? '!text-emerald-600 dark:!text-emerald-400 !bg-background' : '']"
                @click="appStore.nodeViewMode = 'card'"
              >
                <Icon icon="tabler:layout-grid" :width="14" :height="14" />
              </Button>
              <Button
                variant="outline" size="icon" :aria-label="t('home.listView')" :title="t('home.listView')"
                class="w-8 h-8 border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 shadow-none hover:bg-background/60 rounded-lg ring-1 ring-glass-border hover:ring-glass-border-hover"
                :class="[appStore.nodeViewMode === 'list' ? '!text-emerald-600 dark:!text-emerald-400 !bg-background' : '']"
                @click="appStore.nodeViewMode = 'list'"
              >
                <Icon icon="tabler:table" :width="14" :height="14" />
              </Button>
              <Button
                v-if="appStore.nodeViewMode === 'card'"
                variant="outline" size="icon"
                :aria-label="appStore.cardDensity === 'compact' ? t('home.densityComfortable') : t('home.densityCompact')"
                :title="appStore.cardDensity === 'compact' ? t('home.densityComfortable') : t('home.densityCompact')"
                class="w-8 h-8 border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 shadow-none hover:bg-background/60 rounded-lg ring-1 ring-glass-border hover:ring-glass-border-hover"
                :class="[appStore.cardDensity === 'compact' ? '!text-emerald-600 dark:!text-emerald-400 !bg-background' : '']"
                @click="appStore.toggleCardDensity()"
              >
                <Icon :icon="appStore.cardDensity === 'compact' ? 'tabler:baseline-density-small' : 'tabler:baseline-density-medium'" :width="14" :height="14" />
              </Button>
              <Button
                variant="outline" size="icon"
                :aria-label="pageWidthLabel"
                :title="pageWidthLabel"
                class="hidden lg:inline-flex w-8 h-8 border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 shadow-none hover:bg-background/60 rounded-lg ring-1 ring-glass-border hover:ring-glass-border-hover"
                :class="[appStore.pageWidthMode !== 'standard' ? '!text-emerald-600 dark:!text-emerald-400 !bg-background' : '']"
                @click="appStore.cyclePageWidthMode()"
              >
                <Icon :icon="pageWidthIcon" :width="14" :height="14" />
              </Button>
              <Button
                variant="outline" size="icon" :aria-label="t('home.searchNodes')" :title="t('home.searchNodes')"
                class="sm:hidden w-8 h-8 border-none backdrop-blur-xl backdrop-saturate-150 bg-background/40 shadow-none hover:bg-background/60 rounded-lg ring-1 ring-glass-border hover:ring-glass-border-hover"
                :class="[(mobileSearchOpen || appStore.nodeSearchText) ? '!text-emerald-600 dark:!text-emerald-400 !bg-background' : '']"
                @click="toggleMobileSearch"
              >
                <Icon icon="tabler:search" :width="14" :height="14" />
              </Button>
              <div class="hidden sm:block relative shrink-0 h-8">
                <Input
                  v-model="appStore.nodeSearchText" :placeholder="t('home.searchPlaceholder')"
                  class="transition-all duration-200 placeholder:text-transparent border-none shadow-none w-8 h-8 backdrop-blur-xl backdrop-saturate-150 bg-background/40 rounded-lg ring-1 ring-glass-border hover:!bg-background/60 focus:w-48 md:focus:w-56 focus:pl-7.5 focus:pr-7 focus:placeholder:text-muted-foreground focus:!bg-background/60 focus:ring-glass-border-hover"
                  :class="[appStore.nodeSearchText ? '!w-48 md:!w-56 !pl-7.5 !pr-7 !bg-background/60' : '']"
                />
                <Icon
                  icon="tabler:search" :width="14" :height="14"
                  class="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <button
                  v-if="appStore.nodeSearchText" type="button" :aria-label="t('home.clearSearch')"
                  class="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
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
              class="w-full h-8 pl-7.5 pr-7 border-none shadow-none backdrop-blur-xl backdrop-saturate-150 bg-background/55 rounded-lg ring-1 ring-glass-border-strong focus:!bg-background/70"
            />
            <Icon
              icon="tabler:search" :width="14" :height="14"
              class="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground"
            />
            <button
              v-if="appStore.nodeSearchText" type="button" :aria-label="t('home.clearSearch')"
              class="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              @click="appStore.nodeSearchText = ''"
            >
              <Icon icon="tabler:x" :width="13" :height="13" />
            </button>
          </div>
          <!-- 卡片视图排序 chips -->
          <div v-if="appStore.nodeViewMode === 'card'" class="sort-chips flex gap-1 overflow-x-auto -mt-1 pointer-events-auto">
            <button
              v-for="opt in NODE_SORT_OPTIONS" :key="opt.key" type="button"
              class="shrink-0 h-6 px-2 rounded-md text-[11px] backdrop-blur-xl bg-background/40 ring-1 ring-glass-border transition-colors hover:bg-background/60 hover:ring-glass-border-hover"
              :class="[cardSortKey === opt.key ? 'text-emerald-600 dark:text-emerald-400 bg-background/70' : 'text-muted-foreground']"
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
            <div v-else class="text-muted-foreground text-center py-8">
              <Empty :description="t('home.noNodes')" />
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

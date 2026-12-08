import type { IconifyJSON } from '@iconify/vue'
import { addCollection } from '@iconify/vue'
import offlineIconsRaw from '@/assets/offline-icons.json'

interface OfflineIconBundle {
  lucide: IconifyJSON
  tabler: IconifyJSON
}

let initialized = false

/**
 * 同步注册全站精确裁剪的 68 个离线图标（lucide + tabler，gzip ~5 KB）。
 * 首屏渲染零等待、零 api.iconify.design 境外 CDN 请求，弱网与离线环境同样 0ms 瞬出。
 */
export function setupIconify(): void {
  if (initialized)
    return
  const bundle = offlineIconsRaw as unknown as OfflineIconBundle
  addCollection(bundle.lucide)
  addCollection(bundle.tabler)
  initialized = true
}

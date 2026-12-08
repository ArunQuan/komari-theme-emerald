<h1 align="center">Komari Meridian · 经纬</h1>
<p align="center">
  面向 Komari Monitor 的 Apple Liquid Glass 液态玻璃 × 太平洋全息态势世界地图主题
</p>
<p align="center">
  基于 Vue 3 + Vite 7 + reka-ui + Tailwind CSS v4 打造的全新独立主题
</p>

![Komari Meridian Preview](/docs/preview.png)

## 主题简介

**Komari Meridian（经纬）** 是一款专为 [Komari Monitor](https://github.com/komari-monitor/komari) 打造的现代高质感服务器监控主题。整体视觉融合 **Apple Liquid Glass（液态玻璃）** 极简材质体系与**太平洋中心无损全息世界态势地图**，兼顾全天候深色盯屏的沉稳高级感与浅色白灰展厅的清透呼吸感。

本主题灵感与早期基础架构借鉴自 [Tokinx/komari-theme-emerald](https://github.com/Tokinx/komari-theme-emerald)，在此基础上对视觉体系、地图渲染引擎、交互体验与工程架构进行了彻底重构与全新设计，以独立主题短名 `KomariMeridian` 发布（可与其它主题共存不冲突）。

## 核心特性

- **Apple Liquid Glass 双模式设计体系**
  - **深空钛灰（默认深色）**：沉稳克制的深空石墨底、顶部微镜面高光、无白边暗夜沉影地图，适合长时间挂屏。
  - **建筑白灰（浅色模式）**：通透干净的冷灰白展厅风，搭配纯白 LED 背光地图与柔和层级阴影。
  - 全站渐变柔光进度条、同心圆角玻璃微底座、国旗 1px 锐利微描边、高定毛玻璃离线状态铭牌。
- **权威中国标准视角无损 SVG 世界地图 + 科幻光学态势引擎**
  - 基于 Natural Earth 10m 中国标准视角预编译原生无损 SVG（含完整藏南/阿克赛钦/台湾/海南/港澳与官方南海九段线），清洗 1,640+ 碎岛零杂点，采用 Miller Cylindrical 太平洋中心平直投影（中国居左、美洲居右、零椭圆变形）。
  - **双层能量彗星飞线 + 双向回传光粒**：主彗星从枢纽飞向各地区（外层离子辉光 + 白炽切向彗核），同轨反向飞回翡翠绿回传微光粒，速度与实时上下行吞吐动态联动。
  - **落地瞬态特效与枢纽全息雷达**：光弹触达瞬间触发十字星芒耀斑、三层错峰微透视冲击波、7 颗星尘微粒飞溅与节点心跳增亮；核心枢纽配有 12 刻度精密航标环与柔光雷达扇扫。
  - **疆域联动暴亮 & 全息 HUD 胶囊**：悬停或选中任意地区，对应国家真实 SVG 版图瞬间流光高亮、跨洋航线与折角引线激光锁定、节点套上旋转准星并浮出明细卡；透明液态玻璃地区胶囊带左侧发光状态条且智能避让 0 重叠，顶部两角配备 `LIVE` 互联态势微标与标签显隐开关。
- **左侧总览卡片 1～8 张任意组合自适应铺满**
  - 后台可自由增删与排序总览卡片（`regions` / `nodes` / `memory` / `disk` / `traffic` / `connections` / `finance` / `speedUp` / `speedDown`），无论选择 8 张、6 张（自动 `3×2` 大号舒展布局）、4 张还是 3/5/7 奇数张（末卡自动横跨整行），均与右侧地图 0px 精准齐平、彻底零留白零缺角。
- **顶级控制台交互效率与跨端适配**
  - 顶栏集成全球实时在线态势呼吸胶囊（移动端自动紧凑展示）。
  - 首页支持 `/` 与 `⌘K` / `Ctrl+K` 全局快捷键一键搜索、`Esc` 清空并收起、SVG 彩色国旗地区筛选栏、卡片/列表/密度/三态页宽切换、筛选无结果一键重置。
  - 底部灵动岛访客条支持展开查看来源/设备并**一键复制访客 IP**；移动端零横向溢出、自适应画质分级与减弱动画支持。

## 安装与使用

1. 前往 [Releases 页面](https://github.com/ArunQuan/komari-theme-emerald/releases) 下载最新的 `komari-theme-meridian-build-*.zip`
2. 登录 Komari Monitor 后台 → `设置` → `主题管理`
3. 点击 `上传主题`，选择下载的 `komari-theme-meridian-build-*.zip` 并启用 **`Komari Meridian`**
4. 刷新监控首页即可体验（支持在后台 `Komari Meridian 设置` 中自定义总览卡片数量、宽屏模式、公告、背景等）

## 环境要求

- Node.js：`^20.19.0` 或 `>=22.12.0`
- Bun：`1.4.4`（与 `packageManager` 及 CI 保持一致）

## 本地开发与构建

```bash
# 安装依赖（冻结锁文件）
bun install --frozen-lockfile

# 启动本地开发预览（内置演示节点与 HTTP 快照模拟 API）
bun run dev

# 只读代码规范检查
bun run lint:check

# 完整校验 + 类型检查 + 生产构建 + 生成可导入主题 ZIP
bun run check

# 本地预览生产构建（内置模拟数据，无开发工具浮标）
bun run preview
```

## 技术栈

| 类别     | 技术                                      |
| -------- | ----------------------------------------- |
| 框架     | Vue 3 + TypeScript                        |
| 构建工具 | Vite 7                                    |
| UI 组件  | reka-ui（shadcn-vue 风格组件）            |
| 样式方案 | Tailwind CSS v4 + tw-animate-css          |
| 状态管理 | Pinia 3                                   |
| 路由     | Vue Router 5                              |
| 世界地图 | 预编译无损 Miller SVG + 60fps Canvas 引擎 |
| 图表     | ECharts 6 (`vue-echarts`)                 |
| 图标提示 | `@iconify/vue` (`tabler:*`), `vue-sonner` |
| 代码规范 | ESLint (`@antfu/eslint-config`)           |

## 致谢（Credits）

本主题在开发过程中深受以下优秀开源项目启发与支持，谨致诚挚谢意：

- **[komari-theme-emerald](https://github.com/Tokinx/komari-theme-emerald)**（by Tokinx）— 本主题借鉴的核心灵感与早期参考实现
- **[Komari Monitor](https://github.com/komari-monitor/komari)** — 轻量高效的服务器监控系统
- **[Komari Naive](https://github.com/tonyliuzj/komari-naive)** — 早期主题底层架构参考
- **[Natural Earth](https://www.naturalearthdata.com/)** — 公共领域地理矢量数据
- Vue 3、Vite、Tailwind CSS、reka-ui、ECharts、Tabler Icons 等开源社区生态

## License

[MIT](./LICENSE)

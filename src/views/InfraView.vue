<template>
  <section class="infra-view page-surface" :class="{ 'has-outer-ring': hasOuterRing }">
    <PageHeading class="infra-heading" title="Infra" :icon="Cpu" />
    <p v-if="snapshotSummary" class="infra-snapshot-note" :class="{ 'is-stale': snapshotMeta.stale }" role="status">
      {{ snapshotSummary }}
    </p>
      <div v-if="isConsole" class="console-infra" aria-label="Infrastructure status">
        <header class="console-infra__summary">
          <strong>{{ onlineCount }} online</strong>
          <strong :class="{ 'has-errors': offlineCount > 0 }">{{ offlineCount }} offline</strong>
          <span v-if="checkingCount">{{ checkingCount }} checking</span>
          <span v-if="unavailableCount">{{ unavailableCount }} unavailable</span>
          <span>{{ totalCount }} endpoints</span>
        </header>
        <div class="console-infra__list" role="list">
          <component
            :is="item.url ? 'a' : 'div'"
            v-for="item in serviceItems"
            :key="item.key || item.name"
            class="console-infra__row"
            :href="item.url || undefined"
            :target="item.url ? '_blank' : undefined"
            :rel="item.url ? 'noopener noreferrer' : undefined"
            role="listitem"
          >
            <span class="console-infra__state" :class="statusClass(item.url)" :title="statusTitle(item.url)">{{ statusLabel(item.url) }}</span>
            <strong>{{ item.name }}</strong>
            <time v-if="item.date" :datetime="item.date">{{ formatDate(item.date) }}</time>
            <code>{{ item.url || 'local / unavailable' }}</code>
          </component>
        </div>
      </div>
      <div
        v-else
        class="infra-orbit"
        :class="{ 'has-outer-ring': hasOuterRing }"
        :style="{
          '--node-count': String(servicePoints.length),
        }"
      >
        <div class="infra-core" aria-label="Infra status summary">
          <img class="infra-core__orbit" :src="orbitImg" alt="" />
          <img class="infra-core__sphere" :src="sphereImg" alt="" />
          <div class="infra-core__text">
            <p>{{ t('infra.summary.endpoints', { count: totalCount }) }}</p>
            <div class="infra-core__counts">
              <span>{{ t('infra.summary.online', { count: onlineCount }) }}</span>
              <span class="infra-core__counts--offline">{{ t('infra.summary.offline', { count: offlineCount }) }}</span>
              <span v-if="checkingCount">{{ t('infra.summary.checking', { count: checkingCount }) }}</span>
              <span v-if="unavailableCount">{{ t('infra.summary.unavailable', { count: unavailableCount }) }}</span>
            </div>
          </div>
        </div>

        <div class="infra-ring">
          <div
            v-for="layer in ringLayers"
            :key="layer.ring"
            class="infra-ring__layer"
            :class="`is-${layer.ring}-ring`"
            :ref="(el) => layerEls[layer.ring] = el"
          >
            <span
              v-for="point in layer.points"
              :key="'line-' + (point.item.key || point.item.name)"
              class="infra-line"
              :class="`is-${point.ring}-ring`"
              :style="lineStyle(point)"
            />
            <component
              :is="point.item.url ? 'a' : 'span'"
              v-for="point in layer.points"
              :key="point.item.key || point.item.name"
              class="infra-node"
              :class="[
                statusClass(point.item.url),
                infraKeyClass(point.item),
                `is-${point.ring}-ring`,
                `is-${point.labelSide}-side`,
                { 'is-clickable': point.item.url },
              ]"
              :style="point.style"
              :href="point.item.url || undefined"
              :target="point.item.url ? '_blank' : undefined"
              :rel="point.item.url ? 'noopener noreferrer' : undefined"
              :aria-disabled="point.item.url ? undefined : 'true'"
              :data-point-index="point.index"
            >
              <span class="infra-node__inner">
                <span class="infra-node__orb">
                  <img class="infra-node__orb-ring" :src="rings[point.index % rings.length]" alt="" />
                  <span class="infra-node__icon-frame">
                    <img :src="infraIconSrc(point.item, point.index)" class="infra-node__icon-img" alt="" />
                  </span>
                </span>
                <span class="infra-node__text">
                  <strong>{{ point.item.name }}</strong>
                  <time v-if="point.item.date" class="infra-node__date" :datetime="point.item.date">
                    <el-icon class="infra-node__date-icon"><Calendar /></el-icon>
                    {{ formatDate(point.item.date) }}
                  </time>
                  <em v-if="statusLabel(point.item.url)" :class="statusClass(point.item.url)" :title="statusTitle(point.item.url)">
                    {{ statusLabel(point.item.url) }}
                  </em>
                </span>
              </span>
            </component>
          </div>
        </div>
      </div>

      <div v-if="!isConsole" class="infra-mobile-list" aria-label="Infra endpoint list">
        <article
          v-for="item in visibleServiceItems"
          :key="item.key || item.name"
          class="infra-mobile-item card-overflow-host"
          :class="[infraKeyClass(item), { 'is-clickable': item.url, 'has-overflow-badge': serviceOverflowCount(item) > 0 }]"
          :role="item.url ? 'link' : undefined"
          :tabindex="item.url ? 0 : undefined"
          @click="openInfra(item, $event)"
          @keydown.enter.prevent="openInfra(item, $event)"
          @keydown.space.prevent="openInfra(item, $event)"
        >
          <div class="infra-mobile-item__main">
            <span class="infra-mobile-item__icon">
              <span class="infra-mobile-item__icon-frame">
                <img :src="infraIconSrc(item)" class="infra-mobile-item__icon-img" alt="" />
              </span>
            </span>
            <div class="infra-mobile-item__info">
              <div class="infra-mobile-item__topline">
                <h2>{{ item.name }}</h2>
                <time v-if="item.date" class="infra-mobile-item__date" :datetime="item.date">
                  <el-icon class="infra-mobile-item__date-icon"><Calendar /></el-icon>
                  {{ formatDate(item.date) }}
                </time>
              </div>
              <p v-if="statusLabel(item.url)" :class="statusClass(item.url)" :title="statusTitle(item.url)">
                {{ statusLabel(item.url) }}
              </p>
            </div>
          </div>
          <a v-if="item.url" :href="item.url" target="_blank" rel="noopener noreferrer" @click.stop>Open</a>
          <span
            v-if="serviceOverflowCount(item) > 0"
            class="card-overflow-badge"
            aria-hidden="true"
          >
            +{{ serviceOverflowCount(item) }}
          </span>
        </article>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Cpu, Calendar } from '@element-plus/icons-vue'
import PageHeading from '../components/content/PageHeading.vue'
import { infra } from '../data/site/infra.ts'
import { isProbeableUrl, useUrlStatus } from '../composables/useUrlStatus'
import { hiddenCardCount, limitCardGroup, overflowCountForItem } from '../utils/cardGroups'
import { useDisplayModePreference } from '../composables/useDisplayModePreference'
const { t } = useI18n()
const { isConsole } = useDisplayModePreference()
const infraAsset = (name) => `/capture-assets/infra/${name}`
const sphereImg = infraAsset('qiu.png')
const orbitImg = infraAsset('y-bg.png')
const c1 = infraAsset('c1.png')
const c2 = infraAsset('c2.png')
const c3 = infraAsset('c3.png')
const c4 = infraAsset('c4.png')
const c5 = infraAsset('c5.png')
const c6 = infraAsset('c6.png')
const rings = [c1, c2, c3, c4, c5, c6]
const STATUS_REFRESH_INTERVAL_MS = 60_000
const FULL_CIRCLE = Math.PI * 2
const INNER_RING_LIMIT = 8
const ORBIT_START_ANGLE = -Math.PI / 2
const STACKED_INNER_RADIUS = 25
const OUTER_RING_RADIUS = 33
const ORBIT_ROTATION_DURATION_MS = 1_200_000
const OUTER_RING_VERTICAL_INSET = 2
const OUTER_RING_HORIZONTAL_PUSH = 20
let refreshTimer
let sideTicker
const layerEls = { inner: null, outer: null }

const serviceItems = computed(() =>
  (infra.value || [])
    .slice()
    .sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0))
)
const visibleServiceItems = computed(() => limitCardGroup(serviceItems.value))
const serviceItemsHiddenCount = computed(() => hiddenCardCount(serviceItems.value))

const { statusMap, snapshotMeta, checkUrls } = useUrlStatus()
const nowMs = ref(Date.now())

const probeableServiceItems = computed(() => serviceItems.value.filter((item) => isProbeableUrl(item.url)))
const totalCount = computed(() => probeableServiceItems.value.length)
const hasOuterRing = computed(() => serviceItems.value.length > INNER_RING_LIMIT)

const servicePoints = computed(() => {
  const items = serviceItems.value
  const total = items.length
  const hasOuter = total > INNER_RING_LIMIT
  const innerCount = hasOuter ? INNER_RING_LIMIT : Math.max(total, 1)
  const innerRadius = hasOuter ? STACKED_INNER_RADIUS : total <= 6 ? 30 : 33
  const outerCount = Math.max(total - INNER_RING_LIMIT, 0)

  return items.map((item, index) => {
    const isOuter = hasOuter && index >= INNER_RING_LIMIT
    const ringIndex = isOuter ? index - INNER_RING_LIMIT : index
    const baseAngle = isOuter
      ? outerRingAngle(ringIndex, outerCount)
      : ORBIT_START_ANGLE + (ringIndex * FULL_CIRCLE) / innerCount
    const cos = Math.cos(baseAngle)
    const sin = Math.sin(baseAngle)
    // 外环用平滑椭圆路径：横向半径 33+20，纵向半径 33-2，避免经过上下顶点时位置跳变。
    const radiusX = isOuter ? OUTER_RING_RADIUS + OUTER_RING_HORIZONTAL_PUSH : innerRadius
    const radiusY = isOuter ? OUTER_RING_RADIUS - OUTER_RING_VERTICAL_INSET : innerRadius
    const dx = cos * radiusX
    const dy = sin * radiusY
    const x = 50 + dx
    const y = 50 + dy
    return {
      item,
      index,
      ring: isOuter ? 'outer' : 'inner',
      baseAngle,
      labelSide: cos < 0 ? 'left' : 'right',
      angle: Math.atan2(dy, dx),
      radius: Math.sqrt(dx * dx + dy * dy),
      style: {
        left: `${x}%`,
        top: `${y}%`,
      },
    }
  })
})

const ringLayers = computed(() => {
  const layers = [
    {
      ring: 'inner',
      points: servicePoints.value.filter((point) => point.ring === 'inner'),
    },
  ]
  const outerPoints = servicePoints.value.filter((point) => point.ring === 'outer')
  if (outerPoints.length) {
    layers.push({
      ring: 'outer',
      points: outerPoints,
    })
  }
  return layers
})

function outerRingAngle(ringIndex, outerCount) {
  return ORBIT_START_ANGLE + (ringIndex * FULL_CIRCLE) / Math.max(outerCount, 1)
}

watch(
  serviceItems,
  (items) => refreshStatuses(items),
  { immediate: true }
)

onMounted(() => {
  nowMs.value = Date.now()
  refreshTimer = window.setInterval(() => {
    nowMs.value = Date.now()
    refreshStatuses(serviceItems.value, true)
  }, STATUS_REFRESH_INTERVAL_MS)
  syncSideTicker(isConsole.value)
})

onBeforeUnmount(() => {
  if (refreshTimer) window.clearInterval(refreshTimer)
  stopSideTicker()
})

watch(isConsole, syncSideTicker)

function stopSideTicker() {
  if (!sideTicker) return
  window.clearInterval(sideTicker)
  sideTicker = undefined
}

function syncSideTicker(consoleMode) {
  stopSideTicker()
  if (consoleMode) return
  syncLabelSides()
  sideTicker = window.setInterval(syncLabelSides, 250)
}

const onlineCount = computed(() => {
  return serviceItems.value.filter((item) => normalizedStatus(item.url) === 'online').length
})

const checkingCount = computed(() => {
  return serviceItems.value.filter((item) => normalizedStatus(item.url) === 'checking').length
})

const unavailableCount = computed(() => {
  return serviceItems.value.filter((item) => normalizedStatus(item.url) === 'unavailable').length
})

const offlineCount = computed(() => {
  return totalCount.value - onlineCount.value - checkingCount.value - unavailableCount.value
})

const snapshotSummary = computed(() => {
  if (!snapshotMeta.loaded) return ''
  if (!snapshotMeta.generatedAt) return 'Live checks only · no status snapshot available'
  const age = formatSnapshotAge(snapshotMeta.generatedAt)
  return `Status snapshot ${age}${snapshotMeta.stale ? ' · stale' : ''}`
})

function infraIconSrc(item, index = 0) {
  return item.icon ? infraAsset(item.icon) : rings[index % rings.length]
}

function infraKeyClass(item) {
  return item?.key ? `is-key-${item.key}` : ''
}

function refreshStatuses(items, force = false) {
  const urls = items
    .map((item) => item.url)
    .filter(isProbeableUrl)
  if (urls.length) checkUrls(urls, { force })
}

function lineStyle(point) {
  const ringGap = 3
  const ringEdge = 17 + ringGap
  const dist = point.radius - ringEdge
  return {
    left: point.style.left,
    top: point.style.top,
    width: `${Math.max(dist, 1)}%`,
    transform: `rotate(${point.angle + Math.PI}rad)`,
  }
}

function layerAngle(ring) {
  const layer = layerEls[ring]
  const anim = layer?.getAnimations?.().find(
    (a) => a.effect?.target === layer && a.animationName?.startsWith(`infra-layer-spin-${ring}`)
  )
  if (!anim) return 0
  const t = Number(anim.currentTime ?? 0)
  return ((t % ORBIT_ROTATION_DURATION_MS) / ORBIT_ROTATION_DURATION_MS) * FULL_CIRCLE
}

function syncLabelSides() {
  const innerAngle = layerAngle('inner')
  const outerAngle = layerAngle('outer')
  for (const point of servicePoints.value) {
    const angle = point.ring === 'inner' ? innerAngle : outerAngle
    const direction = point.ring === 'inner' ? -1 : 1
    const wantsLeft = Math.cos(point.baseAngle + direction * angle) < 0
    if (point.labelSide === (wantsLeft ? 'left' : 'right')) continue
    point.labelSide = wantsLeft ? 'left' : 'right'
    const nodeEl = layerEls[point.ring]?.querySelector(
      `[data-point-index="${point.index}"]`
    )
    nodeEl?.classList.toggle('is-left-side', wantsLeft)
  }
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function formatSnapshotAge(generatedAt) {
  const ageMs = Math.max(0, nowMs.value - generatedAt)
  const minutes = Math.floor(ageMs / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  return `${Math.floor(hours / 24)} days ago`
}

function normalizedStatus(url) {
  if (!isProbeableUrl(url)) return 'local'
  const status = statusMap[url]?.status
  if (!status || status === 'checking') return 'checking'
  return status === 'unknown' ? 'unavailable' : status
}

function statusLabel(url) {
  const status = normalizedStatus(url)
  if (status === 'local') return 'Local'
  if (status === 'checking') return 'Checking'
  if (status === 'unavailable') {
    const lastStatus = statusMap[url]?.snapshot?.status
    return lastStatus ? `Last ${lastStatus}` : 'Unavailable'
  }
  return status === 'online' ? 'Online' : 'Offline'
}

function statusClass(url) {
  return `is-${normalizedStatus(url)}`
}

function statusTitle(url) {
  const snapshot = statusMap[url]?.snapshot
  if (!snapshot) return ''
  const age = formatSnapshotAge(snapshot.generatedAt)
  return statusMap[url].status === 'unknown'
    ? `Live check unavailable · last ${snapshot.status} ${age}`
    : `Status snapshot ${age}`
}

function isInteractiveTarget(target) {
  return target instanceof HTMLElement && Boolean(target.closest('a, button'))
}

function openInfra(item, event) {
  if (!item?.url || isInteractiveTarget(event?.target || null)) return
  window.open(item.url, '_blank', 'noopener,noreferrer')
}

function serviceOverflowCount(item) {
  return overflowCountForItem(item, visibleServiceItems.value, serviceItemsHiddenCount.value)
}
</script>

<style scoped>
.infra-snapshot-note {
  margin: -8px 0 14px;
  color: var(--site-muted);
  font-size: 0.78rem;
}

.infra-snapshot-note.is-stale {
  color: #d8a83a;
}

.console-infra {
  display: grid;
  gap: 10px;
  color: var(--console-text, var(--site-text));
  font-family: var(--console-font, var(--font-family-base));
}

.console-infra__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 22px;
  min-height: 42px;
  padding: 8px 0;
  border-top: 1px solid var(--console-border, var(--site-border));
  border-bottom: 1px solid var(--console-border, var(--site-border));
  color: var(--console-muted, var(--site-muted));
}

.console-infra__summary strong {
  color: var(--console-text, var(--site-text));
  font-weight: 600;
}

.console-infra__summary strong.has-errors {
  color: #ef6a6a;
}

.console-infra__list {
  display: grid;
  gap: 2px;
}

.console-infra__row {
  display: grid;
  grid-template-columns: 86px minmax(150px, 0.8fr) 110px minmax(220px, 1.4fr);
  align-items: baseline;
  gap: 14px;
  min-height: 35px;
  padding: 6px 8px;
  border: 1px solid transparent;
  color: var(--console-muted, var(--site-muted));
  text-decoration: none;
}

a.console-infra__row:hover,
a.console-infra__row:focus-visible {
  border-color: var(--console-border-strong, var(--site-accent));
  color: var(--console-text, var(--site-text));
  background: var(--console-selection, transparent);
  outline: none;
}

.console-infra__row strong {
  overflow: hidden;
  color: var(--console-text, var(--site-text));
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.console-infra__row time {
  color: var(--console-dim, var(--site-muted));
  font-size: 0.76rem;
}

.console-infra__row code {
  overflow: hidden;
  color: var(--console-muted, var(--site-muted));
  font: inherit;
  font-size: 0.76rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.console-infra__state {
  color: var(--console-muted, var(--site-muted));
  font-size: 0.75rem;
}

.console-infra__state.is-online {
  color: #50b878;
}

.console-infra__state.is-offline {
  color: #ef6a6a;
}

.console-infra__state.is-checking {
  color: #d8a83a;
}

.console-infra__state.is-unavailable {
  color: var(--console-dim, var(--site-muted));
}

.console-infra__state.is-local {
  color: var(--console-dim, var(--site-muted));
}

@media (max-width: 1100px) {
  .console-infra__row {
    grid-template-columns: 76px minmax(120px, 0.8fr) 96px minmax(150px, 1fr);
    gap: 10px;
  }
}

@media (max-width: 900px) {
  .console-infra {
    display: none;
  }
}

.infra-view {
  min-height: auto;
  padding: 0 0 8px;
  margin: -18px auto 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.infra-view.has-outer-ring {
  padding-bottom: 16px;
  margin-top: -18px;
}

.infra-orbit {
  --infra-scale: 0.84;
  --infra-orbit-duration: 1200000ms;
  --infra-core-size: calc(280px * var(--infra-scale));
  --infra-core-shadow: calc(24px * var(--infra-scale));
  --infra-core-text-size: calc(16px * var(--infra-scale));
  --infra-count-gap: calc(8px * var(--infra-scale));
  --infra-count-margin: calc(14px * var(--infra-scale));
  --infra-count-padding-y: calc(5px * var(--infra-scale));
  --infra-count-padding-x: calc(10px * var(--infra-scale));
  --infra-count-size: calc(12px * var(--infra-scale));
  --infra-node-size: calc(50px * var(--infra-scale));
  --infra-node-icon-size: calc(38px * var(--infra-scale));
  --infra-node-gap: calc(9px * var(--infra-scale));
  --infra-outer-node-gap: calc(7px * var(--infra-scale));
  --infra-title-size: calc(14px * var(--infra-scale));
  --infra-date-size: calc(12px * var(--infra-scale));
  --infra-date-icon-size: calc(12px * var(--infra-scale));
  --infra-status-size: calc(11px * var(--infra-scale));
  --infra-status-gap: calc(4px * var(--infra-scale));
  --infra-hover-shadow: calc(18px * var(--infra-scale));
  position: relative;
  width: min(calc(760px * var(--infra-scale)), 100%);
  aspect-ratio: 1;
  margin: 0 auto;
}

.infra-orbit.has-outer-ring {
  width: min(calc(840px * var(--infra-scale)), 100%);
}

.infra-core {
  position: absolute;
  inset: 50% auto auto 50%;
  width: var(--infra-core-size);
  height: var(--infra-core-size);
  display: grid;
  place-items: center;
  transform: translate(-50%, -50%);
  transition: filter 220ms ease, transform 220ms ease;
  will-change: transform;
}

.infra-core:hover {
  filter: drop-shadow(0 0 calc(var(--infra-core-shadow) * 0.7) rgba(0, 170, 255, 0.38));
  transform: translate(-50%, -50%) scale(1.035);
}

.infra-core__orbit,
.infra-core__sphere {
  position: absolute;
  object-fit: contain;
  pointer-events: none;
}

.infra-core__orbit {
  width: 100%;
  height: 100%;
  opacity: 0.7;
  animation: core-orbit-spin 25s linear infinite;
}

.infra-core__sphere {
  width: 82%;
  height: 82%;
  filter: drop-shadow(0 0 var(--infra-core-shadow) rgb(var(--site-accent-rgb) / 0.24));
  animation: core-sphere-spin 35s linear infinite;
}

.infra-core__text {
  position: relative;
  z-index: 1;
  text-align: center;
  text-shadow:
    0 0 calc(8px * var(--infra-scale)) rgba(0, 178, 255, 0.7),
    0 1px calc(2px * var(--infra-scale)) rgba(0, 0, 0, 0.9);
}

.infra-core__text p {
  margin: 0;
  color: #30d8ff;
  font-size: var(--infra-core-text-size);
  font-weight: 950;
}

.infra-core__counts {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--infra-count-gap);
  margin-top: var(--infra-count-margin);
}

.infra-core__counts span {
  padding: var(--infra-count-padding-y) var(--infra-count-padding-x);
  border-radius: 999px;
  color: #22c55e; /* online 固定绿，不随主题配色变化 */
  background: rgba(0, 20, 28, 0.42);
  font-size: var(--infra-count-size);
  font-weight: 950;
}

.infra-core__counts--offline {
  color: #ff7878 !important;
  background: rgba(255, 120, 120, 0.12) !important;
}

.infra-ring {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.infra-ring__layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  transform-origin: 50% 50%;
}

.infra-ring__layer.is-inner-ring {
  z-index: 2;
  animation: infra-layer-spin-inner var(--infra-orbit-duration) linear infinite;
}

.infra-ring__layer.is-outer-ring {
  z-index: 1;
  animation: infra-layer-spin-outer var(--infra-orbit-duration) linear infinite;
}

.infra-line {
  position: absolute;
  height: 1px;
  pointer-events: none;
  transform-origin: 0 50%;
  background: linear-gradient(to right, rgb(var(--site-accent-rgb) / 0.55), rgb(var(--site-accent-rgb) / 0.12));
}

.infra-node {
  position: absolute;
  display: block;
  width: 0;
  height: 0;
  overflow: visible;
  color: var(--site-text);
  text-decoration: none;
  pointer-events: auto;
}

.infra-node.is-clickable {
  cursor: pointer;
}

.infra-node__inner {
  position: absolute;
  top: 0;
  left: calc(var(--infra-node-size) * -0.5);
  display: inline-flex;
  align-items: center;
  gap: var(--infra-node-gap);
  transform: translateY(-50%) scale(var(--infra-node-scale, 1));
  transform-origin: calc(var(--infra-node-size) / 2) 50%;
  animation: infra-node-counter-inner var(--infra-orbit-duration) linear infinite;
}

.infra-node.is-left-side .infra-node__inner {
  left: auto;
  right: calc(var(--infra-node-size) * -0.5);
  flex-direction: row-reverse;
  transform-origin: calc(100% - var(--infra-node-size) / 2) 50%;
}

.infra-node.is-outer-ring .infra-node__inner {
  gap: var(--infra-outer-node-gap);
  animation-name: infra-node-counter-outer;
}

.infra-node:hover .infra-node__inner,
.infra-node.is-clickable:focus-visible .infra-node__inner {
  color: var(--site-accent);
  filter: drop-shadow(0 0 var(--infra-hover-shadow) rgb(var(--site-accent-rgb) / 0.25));
  --infra-node-scale: 1.05;
  outline: none;
}

.infra-node.is-offline:hover .infra-node__inner,
.infra-node.is-clickable.is-offline:focus-visible .infra-node__inner {
  color: #ff7878;
  filter: drop-shadow(0 0 var(--infra-hover-shadow) rgba(255, 120, 120, 0.35));
}

.infra-node__orb {
  position: relative;
  flex: 0 0 var(--infra-node-size);
  width: var(--infra-node-size);
  height: var(--infra-node-size);
  display: grid;
  place-items: center;
}

.infra-node__orb-ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  animation: orb-spin 14s linear infinite;
}

:root[data-theme="light"] .infra-node__orb-ring {
  filter: invert(1);
}

:root[data-theme="light"] .infra-core__orbit {
  opacity: 0.58;
}

:root[data-theme="light"] .infra-core__sphere {
  filter: drop-shadow(0 0 var(--infra-core-shadow) rgba(0, 126, 210, 0.28));
}

:root[data-theme="light"] .infra-core__text {
  text-shadow:
    0 0 calc(8px * var(--infra-scale)) rgba(255, 255, 255, 0.95),
    0 0 calc(12px * var(--infra-scale)) rgba(0, 126, 210, 0.55),
    0 1px calc(2px * var(--infra-scale)) rgba(0, 0, 0, 0.55);
}

:root[data-theme="light"] .infra-core__text p {
  color: #0078d4;
}

:root[data-theme="light"] .infra-core__counts span {
  color: #1a9e1a; /* online 固定绿（亮色主题下略深以保证对比度）*/
  background: rgba(255, 255, 255, 0.72);
  box-shadow: inset 0 0 0 1px rgba(0, 126, 210, 0.18);
}

:root[data-theme="light"] .infra-line {
  background: linear-gradient(to right, rgb(var(--site-accent-rgb) / 0.7), rgb(var(--site-accent-rgb) / 0.15));
}

.infra-node__icon-frame {
  position: relative;
  z-index: 1;
  width: var(--infra-node-icon-size);
  height: var(--infra-node-icon-size);
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(3, 8, 10, 0.42);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

:root[data-theme="light"] .infra-node__icon-frame {
  background: rgba(255, 255, 255, 0.76);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1);
}

.infra-node__icon-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  object-position: center;
  filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.45));
  transform: scale(var(--infra-icon-scale, 1));
  transform-origin: center;
  transition: transform 350ms ease;
}

.infra-node.is-key-gitlab,
.infra-mobile-item.is-key-gitlab {
  --infra-icon-scale: 1.7;
}

:root[data-theme="light"] .infra-node__icon-img {
  filter: drop-shadow(0 0 2px rgba(255, 255, 255, 0.8)) drop-shadow(0 0 2px rgba(0, 0, 0, 0.28));
}

.infra-node:hover .infra-node__orb-ring {
  animation: orb-spin 2.5s linear infinite;
}

.infra-node:hover .infra-node__icon-img {
  transform: scale(var(--infra-icon-scale, 1)) rotateY(180deg);
}

.infra-node__text {
  min-width: 0;
  display: grid;
  gap: calc(3px * var(--infra-scale));
}

.infra-node__text strong {
  font-size: var(--infra-title-size);
  line-height: 1.15;
  white-space: nowrap;
}

.infra-node__date {
  display: inline-flex;
  align-items: center;
  gap: var(--infra-status-gap);
  color: var(--site-muted);
  font-size: var(--infra-date-size);
  font-weight: 800;
  white-space: nowrap;
}

.infra-node__date-icon {
  width: var(--infra-date-icon-size);
  height: var(--infra-date-icon-size);
  font-size: var(--infra-date-icon-size);
}

.infra-node__text em {
  color: var(--site-accent);
  font-size: var(--infra-status-size);
  font-style: normal;
  font-weight: 900;
  white-space: nowrap;
}

/* online / offline 固定绿/红，不随主题配色变化 */
.infra-node__text em.is-online {
  color: #22c55e;
}

.infra-node__text em.is-offline,
.infra-node__text em.is-error {
  color: #ff5555;
}

.infra-node__text em.is-checking {
  color: #e0b44c;
}

.infra-node__text em.is-unavailable,
.infra-node__text em.is-local {
  color: var(--site-muted);
}

@keyframes orb-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes core-orbit-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes core-sphere-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(-360deg); }
}

@keyframes infra-layer-spin-inner {
  from { transform: rotate(0deg); }
  to { transform: rotate(-360deg); }
}

@keyframes infra-layer-spin-outer {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes infra-node-counter-inner {
  from { transform: translateY(-50%) scale(var(--infra-node-scale, 1)) rotate(0deg); }
  to { transform: translateY(-50%) scale(var(--infra-node-scale, 1)) rotate(360deg); }
}

@keyframes infra-node-counter-outer {
  from { transform: translateY(-50%) scale(var(--infra-node-scale, 1)) rotate(0deg); }
  to { transform: translateY(-50%) scale(var(--infra-node-scale, 1)) rotate(-360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .infra-ring__layer.is-inner-ring,
  .infra-ring__layer.is-outer-ring,
  .infra-node__inner {
    animation: none;
  }
}

@media (max-width: 1180px) {
  .infra-orbit {
    width: min(calc(690px * var(--infra-scale)), 100%);
  }

  .infra-orbit.has-outer-ring {
    width: min(calc(760px * var(--infra-scale)), 100%);
  }

  .infra-node__inner {
    gap: calc(5px * var(--infra-scale));
  }
}

@media (min-width: 761px) and (max-width: 980px) {
  .infra-orbit.has-outer-ring {
    --infra-node-size: calc(44px * var(--infra-scale));
    --infra-title-size: calc(13px * var(--infra-scale));
    --infra-date-size: calc(11px * var(--infra-scale));
    width: min(calc(680px * var(--infra-scale)), 100%);
  }
}

.infra-heading {
  display: none;
}

.infra-mobile-list {
  display: none;
}

@media (max-width: 760px) {
  .infra-view {
    min-height: auto;
    margin: 0;
    padding: 0 0 40px;
    display: block;
  }

  .infra-view.has-outer-ring {
    margin: 0;
    padding: 0 0 40px;
  }

  .infra-heading {
    display: block;
  }

  .infra-orbit {
    display: none;
  }

  .infra-mobile-list {
    display: block;
    border-top: 1px solid var(--site-border);
  }
}

.infra-mobile-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 22px;
  margin: 0 -22px;
  border: 1px solid transparent;
  border-radius: 8px;
  transition: border-color 160ms ease, background-color 160ms ease, transform 160ms ease;
}

.infra-mobile-item.is-clickable {
  cursor: pointer;
}

.infra-mobile-item.has-overflow-badge {
  padding-right: 82px;
}

.infra-mobile-item:hover,
.infra-mobile-item.is-clickable:focus-visible {
  border-color: rgb(var(--site-accent-rgb) / 0.45);
  background: rgb(var(--site-accent-rgb) / 0.04);
  transform: translateY(-2px);
  outline: none;
}

.infra-mobile-item__main {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.infra-mobile-item__icon {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  margin-top: 3px;
  display: grid;
  place-items: center;
}

.infra-mobile-item__icon-frame {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(3, 8, 10, 0.42);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

:root[data-theme="light"] .infra-mobile-item__icon-frame {
  background: rgba(255, 255, 255, 0.76);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1);
}

.infra-mobile-item__icon-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  object-position: center;
  filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.45));
  transform: scale(var(--infra-icon-scale, 1));
  transform-origin: center;
}

:root[data-theme="light"] .infra-mobile-item__icon-img {
  filter: drop-shadow(0 0 2px rgba(255, 255, 255, 0.8)) drop-shadow(0 0 2px rgba(0, 0, 0, 0.28));
}

.infra-mobile-item__info {
  min-width: 0;
  flex: 1;
}

.infra-mobile-item__topline {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

.infra-mobile-item h2 {
  margin: 0;
  color: var(--site-text);
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 22px;
  line-height: 1.2;
  transition: color 160ms ease;
}

.infra-mobile-item:hover h2,
.infra-mobile-item.is-clickable:focus-within h2 {
  color: var(--site-accent);
}

.infra-mobile-item__date {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--site-muted);
  font-size: 15px;
  font-weight: 800;
}

.infra-mobile-item__date-icon {
  width: 15px;
  height: 15px;
  font-size: 15px;
}

.infra-mobile-item p {
  margin: 4px 0 0;
  color: var(--site-accent);
  font-size: 13px;
  font-weight: 900;
}

/* online / offline 固定绿/红，不随主题配色变化 */
.infra-mobile-item p.is-online {
  color: #22c55e;
}

.infra-mobile-item p.is-offline,
.infra-mobile-item p.is-error {
  color: #ff5555;
}

.infra-mobile-item p.is-checking {
  color: #e0b44c;
}

.infra-mobile-item p.is-unavailable,
.infra-mobile-item p.is-local {
  color: var(--site-muted);
}

.infra-mobile-item > a {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  padding: 6px 12px;
  border: 1px solid var(--site-border);
  border-radius: 8px;
  color: var(--site-text);
  font-weight: 800;
  text-decoration: none;
  transition: color 160ms ease, border-color 160ms ease, transform 160ms ease;
}

.infra-mobile-item > a:hover,
.infra-mobile-item > a:focus-visible {
  color: var(--site-accent);
  border-color: rgb(var(--site-accent-rgb) / 0.45);
  transform: translateY(-1px);
  text-decoration: none;
  outline: none;
}
</style>

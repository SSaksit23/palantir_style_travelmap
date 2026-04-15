import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ChevronDown, ChevronUp, Cloud, CloudRain, Layers3, Sun } from 'lucide-react'
import { isLiveExternalDataEnabled } from './publishConfig'
import { TIME_SLOTS } from './tripData'
import { getRouteDurationSlotSpan, parseEntityKey } from './tripModel'
import {
  buildDistanceProfile,
  computeDistanceBetween,
  computeHeading,
  computeLength,
  interpolate,
  interpolateAlongProfile,
} from './geo'

// ─── Constants ────────────────────────────────────────────────────────────────

const ORS_API_KEY = import.meta.env.VITE_OPENROUTESERVICE_API_KEY
const LIVE_EXTERNAL_DATA = isLiveExternalDataEnabled()
const SPEED_REDUCTION_FACTOR = 0.75

const TONE_COLORS = {
  info: '#79BFFF',
  warning: '#F5C542',
  success: '#56D364',
  critical: '#FF6B6B',
  violet: '#C49AFF',
  muted: '#B0BAC5',
}

const WEATHER_ICONS = {
  sun: Sun,
  partly: Cloud,
  cloud: Cloud,
  rain: CloudRain,
  storm: CloudRain,
  fog: Cloud,
  wind: Cloud,
  snow: Cloud,
}

// ─── CSS injection (map animations & leaflet overrides) ───────────────────────

function ensureMapStyles() {
  if (typeof document === 'undefined') return
  if (document.getElementById('trip-map-styles')) return
  const style = document.createElement('style')
  style.id = 'trip-map-styles'
  style.textContent = `
    /* Leaflet chrome overrides */
    .leaflet-control-zoom { display: none !important; }
    .leaflet-control-attribution { display: none !important; }
    .leaflet-container {
      background: #080a0f !important;
      width: 100% !important;
      height: 100% !important;
      z-index: 1;
      cursor: grab;
    }
    .leaflet-container:active { cursor: grabbing; }
    .leaflet-tile-container img { opacity: 0.72 !important; }
    .leaflet-grab { cursor: grab !important; }
    .leaflet-dragging .leaflet-grab { cursor: grabbing !important; }
    .leaflet-interactive { cursor: pointer !important; }
    /* Fix Leaflet panes stacking so overlays above z-index 400 don't eat events */
    .leaflet-map-pane { z-index: 2; }
    .leaflet-overlay-pane { z-index: 4; }
    .leaflet-marker-pane { z-index: 6; }
    .leaflet-tooltip-pane { z-index: 7; }
    .leaflet-popup-pane { z-index: 8; }

    /* Route animated dashes */
    @keyframes dash-flow { to { stroke-dashoffset: -36px; } }
    .route-animated-path {
      stroke-dasharray: 8px 14px;
      animation: dash-flow 1.4s linear infinite;
    }

    /* Pulse ring for selected markers */
    @keyframes pulse-ring {
      0%   { transform: scale(0.8); opacity: 0.6; }
      70%  { transform: scale(2.4); opacity: 0; }
      100% { transform: scale(2.4); opacity: 0; }
    }
    .pulse-ring {
      animation: pulse-ring 1.8s ease-out infinite;
      width: 24px; height: 24px;
      border-radius: 50%;
      position: absolute;
      top: 50%; left: 50%;
      transform-origin: center;
      margin-top: -12px; margin-left: -12px;
    }

    /* Map marker label */
    .map-marker-label {
      position: absolute;
      left: 50%; top: 100%;
      transform: translateX(-50%);
      margin-top: 6px;
      white-space: nowrap;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.04em;
      color: #FFFFFF;
      text-shadow:
        0 0 6px rgba(0,0,0,1),
        0 0 12px rgba(0,0,0,0.95),
        0 1px 3px rgba(0,0,0,1),
        1px 0 3px rgba(0,0,0,1),
        -1px 0 3px rgba(0,0,0,1),
        0 -1px 3px rgba(0,0,0,1);
      pointer-events: none;
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .map-marker-label--selected {
      color: #FFFFFF;
      font-size: 12px;
      text-shadow:
        0 0 8px rgba(0,0,0,1),
        0 0 16px rgba(0,0,0,0.95),
        0 1px 4px rgba(0,0,0,1),
        1px 0 4px rgba(0,0,0,1),
        -1px 0 4px rgba(0,0,0,1),
        0 -1px 4px rgba(0,0,0,1);
    }

    /* Route distance badge */
    .route-distance-badge {
      background: rgba(10,14,20,0.92);
      border: 1px solid rgba(121,191,255,0.5);
      border-radius: 3px;
      color: #E6EDF3;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.03em;
      padding: 3px 8px;
      white-space: nowrap;
      pointer-events: none;
      backdrop-filter: blur(6px);
      box-shadow: 0 2px 8px rgba(0,0,0,0.6);
    }

    /* Location briefing popup */
    .trip-briefing-popup .leaflet-popup-content-wrapper {
      padding: 0 !important;
      background: transparent !important;
      box-shadow: 0 18px 44px rgba(0,0,0,0.52) !important;
      border-radius: 0 !important;
    }
    .trip-briefing-popup .leaflet-popup-content { margin: 0 !important; }
    .trip-briefing-popup .leaflet-popup-tip-container { display: none; }
    .trip-briefing {
      width: 280px;
      background: linear-gradient(180deg,rgba(20,27,36,0.98),rgba(10,15,22,0.98));
      color: #c9d1d9;
      font-family: ui-sans-serif,system-ui,sans-serif;
      border: 1px solid rgba(88,166,255,0.18);
    }
    .trip-briefing__photo {
      height: 88px; background-size: cover; background-position: center;
      border-bottom: 1px solid rgba(88,166,255,0.12);
    }
    .trip-briefing__photo--fallback {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
      background: radial-gradient(circle at top left,rgba(88,166,255,0.14),transparent 42%),
                  linear-gradient(180deg,#121922,#0c1117);
    }
    .trip-briefing__body { padding: 12px 14px 14px; }
    .trip-briefing__eyebrow {
      font-size: 9px; font-weight: 900; letter-spacing: 0.22em; text-transform: uppercase; color: #7cc0ff; margin-bottom: 6px;
    }
    .trip-briefing__title { font-size: 15px; font-weight: 900; color: #e6edf3; margin-bottom: 6px; }
    .trip-briefing__summary { font-size: 11px; line-height: 1.5; color: #8b949e; }
  `
  document.head.appendChild(style)
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi) }
function clamp01(v) { return clamp(v, 0, 1) }
function lerp(a, b, t) { return a + (b - a) * t }
function lerpPoint(a, b, t) { return { lat: lerp(a.lat, b.lat, t), lng: lerp(a.lng, b.lng, t) } }
function smoothstep(e0, e1, v) {
  const n = clamp01((v - e0) / (e1 - e0))
  return n * n * (3 - 2 * n)
}

function latRad(lat) {
  const s = Math.sin((lat * Math.PI) / 180)
  return Math.log((1 + s) / (1 - s)) / 4
}

function matchesDay(dayId, focusDayId) {
  return focusDayId === 'all' || dayId === 'all' || dayId === focusDayId
}

function colorForCategory(location) {
  if (location.category === 'meal') return '#FFD166'
  if (location.category === 'park') return '#06D6A0'
  if (location.category === 'logistics') return '#B0BAC5'
  return '#79BFFF'
}

function getVehicleColor(route) { return TONE_COLORS[route?.tone] || TONE_COLORS.info }

function getCursorDayId(cursorSlot, days = []) {
  if (!days.length) return 'all'
  const idx = Math.min(Math.max(Math.floor(cursorSlot / TIME_SLOTS.length), 0), days.length - 1)
  return days[idx]?.id || days[0]?.id || 'all'
}

function getPlaybackDayId(cursorSlot, days = []) {
  if (!days.length) return 'all'
  const slotsPerDay = TIME_SLOTS.length || 1
  const idx = Math.min(Math.max(Math.floor(cursorSlot / slotsPerDay), 0), days.length - 1)
  return days[idx]?.id || days[0]?.id || 'all'
}

function formatDurationText(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return ''
  const mins = Math.round(totalSeconds / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!h) return `${mins} min`
  if (!m) return `${h} hr${h === 1 ? '' : 's'}`
  return `${h} hr ${m} min`
}

function formatDistanceText(distanceMeters) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return ''
  if (distanceMeters < 1000) return `${Math.round(distanceMeters)} m`
  const km = distanceMeters / 1000
  return `${km.toFixed(km >= 10 ? 0 : 1)} km`
}

function getBoundsCenter(points) {
  if (!points.length) return null
  const b = points.reduce((acc, p) => ({
    minLat: Math.min(acc.minLat, p.lat), maxLat: Math.max(acc.maxLat, p.lat),
    minLng: Math.min(acc.minLng, p.lng), maxLng: Math.max(acc.maxLng, p.lng),
  }), { minLat: points[0].lat, maxLat: points[0].lat, minLng: points[0].lng, maxLng: points[0].lng })
  return { lat: (b.minLat + b.maxLat) / 2, lng: (b.minLng + b.maxLng) / 2 }
}

function weightedCenter(points) {
  if (!points.length) return null
  const t = points.reduce((a, p) => ({ lat: a.lat + p.lat * p.weight, lng: a.lng + p.lng * p.weight, w: a.w + p.weight }), { lat: 0, lng: 0, w: 0 })
  if (!t.w) return { lat: points[0].lat, lng: points[0].lng }
  return { lat: t.lat / t.w, lng: t.lng / t.w }
}

function averagePoint(points) {
  if (!points.length) return null
  return { lat: points.reduce((s, p) => s + p.lat, 0) / points.length, lng: points.reduce((s, p) => s + p.lng, 0) / points.length }
}

function buildRouteCoordinatePath(route, locationsById) {
  if (route?.path?.length) return route.path
  const origin = route?.originCoordinates || null
  const dest = route?.destinationLocationId ? locationsById.get(route.destinationLocationId)?.coordinates || null : null
  const stops = (route?.stopLocationIds || []).map(id => locationsById.get(id)?.coordinates).filter(Boolean)
  const pts = [origin, ...stops, dest].filter(Boolean)
  return pts.length >= 2 ? pts : null
}

function buildAnimatedPath(path) {
  if (!path?.length || path.length < 4) return path
  const totalLength = computeLength(path)
  const spacing = Math.min(Math.max(totalLength / 18, 900), 4200)
  const reduced = [path[0]]
  let carry = 0
  for (let i = 1; i < path.length - 1; i++) {
    carry += computeDistanceBetween(path[i - 1], path[i])
    if (carry >= spacing) { reduced.push(path[i]); carry = 0 }
  }
  reduced.push(path[path.length - 1])
  if (reduced.length < 4) return path
  return reduced.map((p, i, arr) => {
    if (i === 0 || i === arr.length - 1) return p
    return {
      lat: (arr[i - 1].lat + p.lat + arr[i + 1].lat) / 3,
      lng: (arr[i - 1].lng + p.lng + arr[i + 1].lng) / 3,
    }
  })
}

function getNearestPathProgress(profile, coordinate) {
  if (!profile || !coordinate) return null
  let nearestIdx = 0
  let nearestDist = Infinity
  profile.path.forEach((p, i) => {
    const d = computeDistanceBetween(p, coordinate)
    if (d < nearestDist) { nearestDist = d; nearestIdx = i }
  })
  return clamp01(profile.cumulative[nearestIdx] / profile.totalDistance)
}

function extractPathSegment(profile, s = 0, e = 1) {
  const path = profile?.path
  if (!path?.length) return []
  const start = clamp01(Math.min(s, e))
  const end = clamp01(Math.max(s, e))
  const startD = start * profile.totalDistance
  const endD = end * profile.totalDistance
  const seg = []
  const pushDistinct = (p) => {
    const last = seg[seg.length - 1]
    if (last && Math.abs(last.lat - p.lat) < 1e-6 && Math.abs(last.lng - p.lng) < 1e-6) return
    seg.push({ lat: p.lat, lng: p.lng })
  }
  pushDistinct(interpolateAlongProfile(profile, start))
  for (let i = 1; i < path.length - 1; i++) {
    const d = profile.cumulative[i]
    if (d > startD && d < endD) pushDistinct(path[i])
  }
  pushDistinct(interpolateAlongProfile(profile, end))
  return seg
}

function buildRouteCameraViewportPoints(profile, progress, mode) {
  if (!profile?.path?.length) return []
  if (mode === 'arrival') return []
  if (mode === 'premove') return profile.path.map(p => ({ lat: p.lat, lng: p.lng }))
  const cp = clamp01(progress)
  const alpha = smoothstep(0.08, 0.74, cp)
  const trailing = profile.totalDistance ? Math.min(0.06, 2200 / profile.totalDistance) : 0.04
  const start = Math.max(0, lerp(0, cp, alpha) - trailing)
  return extractPathSegment(profile, start, 1)
}

function buildRoutePlaybackProfile(route, pathProfile, locationsById, windowSlots) {
  if (!pathProfile) return null
  const { path } = pathProfile
  const origin = route?.originCoordinates || path[0]
  const stops = (route?.stopLocationIds || []).map(id => locationsById.get(id)?.coordinates).filter(Boolean)
  const dest = route?.destinationLocationId ? locationsById.get(route.destinationLocationId)?.coordinates || path[path.length - 1] : path[path.length - 1]
  const rawAnchors = [origin, ...stops, dest].map((p, i, arr) => {
    if (i === 0) return 0
    if (i === arr.length - 1) return 1
    return getNearestPathProgress(pathProfile, p)
  })
  const anchors = rawAnchors.map((p, i, arr) => {
    if (i === 0) return 0
    if (i === arr.length - 1) return 1
    return clamp01(Number.isFinite(p) ? p : i / (arr.length - 1))
  })
  for (let i = 1; i < anchors.length - 1; i++) anchors[i] = Math.max(anchors[i], anchors[i - 1] + 0.0005)
  const shares = anchors.slice(1).map((p, i) => Math.max(p - anchors[i], 0))
  const total = shares.reduce((s, x) => s + x, 0)
  const stopCount = stops.length
  const pause = stopCount > 0 && windowSlots >= 0.5
  const stopFrac = pause ? Math.min(0.12 * stopCount, 0.24) : 0
  return { anchorProgresses: anchors, legDistanceShares: shares, totalLegShare: total || 1, perStopFraction: stopCount ? stopFrac / stopCount : 0, totalTravelFraction: Math.max(1 - stopFrac, 0) }
}

function getRoutePlaybackState(profile, raw) {
  const n = clamp01(raw)
  if (!profile || profile.anchorProgresses.length < 2) return { progress: n, phase: 'travel' }
  let consumed = 0
  const last = profile.anchorProgresses.length - 2
  for (let i = 0; i <= last; i++) {
    const legFrac = profile.totalTravelFraction * (profile.legDistanceShares[i] / profile.totalLegShare)
    const sp = profile.anchorProgresses[i]
    const ep = profile.anchorProgresses[i + 1]
    if (n <= consumed + legFrac || i === last) {
      const r = legFrac > 0 ? (n - consumed) / legFrac : 1
      return { progress: lerp(sp, ep, clamp01(r)), phase: 'travel' }
    }
    consumed += legFrac
    if (i < last && profile.perStopFraction) {
      if (n <= consumed + profile.perStopFraction) return { progress: ep, phase: 'stop' }
      consumed += profile.perStopFraction
    }
  }
  return { progress: 1, phase: 'arrival' }
}

function getRouteSimulationWindow(route, itineraryItems = []) {
  if (!route) return { startSlot: 0, endSlot: 1 }
  if (route.linkedEntityKey) {
    const linked = parseEntityKey(route.linkedEntityKey)
    if (linked.type === 'itineraryItem') {
      const item = itineraryItems.find(x => x.id === linked.id)
      if (item && Number.isFinite(item.startSlot)) {
        const fallback = Number.isFinite(item.span) && item.span > 0 ? item.span : 1
        return { startSlot: item.startSlot, endSlot: item.startSlot + getRouteDurationSlotSpan(route, fallback) }
      }
    }
  }
  const start = Number.isFinite(route.simulationStartSlot) ? route.simulationStartSlot : 0
  const fallback = Number.isFinite(route.simulationEndSlot) && route.simulationEndSlot > start ? route.simulationEndSlot - start : 1
  return { startSlot: start, endSlot: start + getRouteDurationSlotSpan(route, fallback) }
}

function getRouteWindowDistance(route, cursorSlot, itineraryItems = []) {
  const { startSlot, endSlot } = getRouteSimulationWindow(route, itineraryItems)
  if (cursorSlot < startSlot) return startSlot - cursorSlot
  if (cursorSlot > endSlot) return cursorSlot - endSlot
  return 0
}

function pickFamilyRouteEntry(routeEntries, familyId, cursorSlot, focusDayId = 'all', itineraryItems = []) {
  const direct = routeEntries.filter(e => e.route.familyId === familyId)
  if (!direct.length) return null
  const focused = direct.filter(e => matchesDay(e.route.dayId, focusDayId))
  const cands = focused.length ? focused : direct
  const active = cands.filter(e => {
    const { startSlot, endSlot } = getRouteSimulationWindow(e.route, itineraryItems)
    return cursorSlot >= startSlot && cursorSlot <= endSlot
  })
  if (active.length) return active.reduce((best, e) => {
    if (!best) return e
    return getRouteSimulationWindow(e.route, itineraryItems).startSlot < getRouteSimulationWindow(best.route, itineraryItems).startSlot ? e : best
  }, null)
  return cands.reduce((best, e) => {
    if (!best) return e
    const bd = getRouteWindowDistance(best.route, cursorSlot, itineraryItems)
    const nd = getRouteWindowDistance(e.route, cursorSlot, itineraryItems)
    if (nd < bd) return e
    if (nd === bd) return getRouteSimulationWindow(e.route, itineraryItems).startSlot < getRouteSimulationWindow(best.route, itineraryItems).startSlot ? e : best
    return best
  }, null)
}

function getRouteOrigin(family, route, path) {
  return route?.originCoordinates || path?.[0] || family?.originCoordinates || null
}

// ─── ORS routing ─────────────────────────────────────────────────────────────

async function fetchOrsRoute(route, locationsById) {
  const fallbackPath = buildRouteCoordinatePath(route, locationsById)
  if (!fallbackPath || fallbackPath.length < 2) return { path: fallbackPath, source: 'seeded' }
  if (!ORS_API_KEY || !LIVE_EXTERNAL_DATA) return { path: fallbackPath, source: 'seeded' }

  const coordinates = fallbackPath.map(p => [p.lng, p.lat])
  try {
    const res = await fetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
      method: 'POST',
      headers: { Authorization: ORS_API_KEY, 'Content-Type': 'application/json', Accept: 'application/geo+json' },
      body: JSON.stringify({ coordinates }),
    })
    if (!res.ok) throw new Error(`ORS ${res.status}`)
    const data = await res.json()
    const feature = data.features?.[0]
    if (!feature) throw new Error('No route')
    const path = feature.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }))
    const s = feature.properties.summary
    return {
      path, source: 'ors',
      durationSeconds: Math.round(s.duration), durationText: formatDurationText(Math.round(s.duration)),
      distanceMeters: Math.round(s.distance), distanceText: formatDistanceText(Math.round(s.distance)),
    }
  } catch {
    return { path: fallbackPath, source: 'seeded' }
  }
}

// ─── Leaflet icon builders ─────────────────────────────────────────────────

function createLocationIcon(color, selected, label = '') {
  const size = selected ? 26 : 20
  const innerSize = selected ? 12 : 8
  const bg = selected ? color : `${color}CC`
  const outerGlow = selected
    ? `0 0 14px ${color}, 0 0 28px ${color}90, 0 0 4px rgba(255,255,255,0.5)`
    : `0 0 8px ${color}AA, 0 0 16px ${color}55, 0 0 3px rgba(255,255,255,0.3)`
  const labelHtml = label
    ? `<div class="map-marker-label${selected ? ' map-marker-label--selected' : ''}">${label}</div>`
    : ''
  const pulseHtml = selected
    ? `<div class="pulse-ring" style="border:2.5px solid ${color};"></div>`
    : ''
  const anchorY = size / 2
  return L.divIcon({
    html: `<div style="position:relative;display:flex;align-items:center;justify-content:center;">
      ${pulseHtml}
      <div style="width:${size}px;height:${size}px;border-radius:50%;border:3px solid ${color};background:rgba(0,0,0,0.5);box-shadow:${outerGlow};display:flex;align-items:center;justify-content:center;">
        <div style="width:${innerSize}px;height:${innerSize}px;border-radius:50%;background:${bg};"></div>
      </div>
      ${labelHtml}
    </div>`,
    className: '',
    iconSize: [size, size + (label ? 22 : 0)],
    iconAnchor: [size / 2, anchorY],
  })
}

function createVehicleIcon(color, heading, emphasized) {
  const sz = emphasized ? 34 : 28
  const stroke = emphasized ? '#E6EDF3' : '#C9D1D9'
  const sw = emphasized ? 2.6 : 2.2
  const shadow = emphasized
    ? `filter:drop-shadow(0 0 6px ${color}80) drop-shadow(0 2px 4px rgba(0,0,0,0.6));`
    : `filter:drop-shadow(0 0 3px ${color}50) drop-shadow(0 1px 3px rgba(0,0,0,0.5));`
  return L.divIcon({
    html: `<div style="transform:rotate(${heading}deg);transform-origin:center;width:${sz}px;height:${sz}px;${shadow}">
      <svg viewBox="-12 -12 24 24" width="${sz}" height="${sz}" style="overflow:visible">
        <polygon points="0,-10 -6,6 0,2 6,6" fill="${color}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
      </svg></div>`,
    className: '',
    iconSize: [sz, sz],
    iconAnchor: [sz / 2, sz / 2],
  })
}

function buildLocationPopupContent(location, routes = []) {
  const color = colorForCategory(location)
  const category = location.category?.replaceAll('-', ' ') || 'Location'
  const summary = location.summary || location.reservationNote || location.note || 'Intel pending.'
  const photo = [...(location.livePhotos || []), ...(location.photos || [])].find(m => m?.imageUrl)
  const photoMarkup = photo
    ? `<div class="trip-briefing__photo" style="background-image:url('${photo.imageUrl}')"></div>`
    : `<div class="trip-briefing__photo trip-briefing__photo--fallback"><div style="font-size:18px;color:${color}">◆</div><div style="font-size:9px;font-weight:900;letter-spacing:0.16em;text-transform:uppercase;color:#8b949e">${category}</div></div>`

  const linkedRoute = routes.find(r => r.destinationLocationId === location.id && (r.distanceText || r.durationText))
  const routeMarkup = linkedRoute
    ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(88,166,255,0.12);display:flex;gap:12px;font-size:10px;">
        ${linkedRoute.distanceText ? `<span style="color:#58A6FF;font-weight:700">${linkedRoute.distanceText}</span>` : ''}
        ${linkedRoute.durationText ? `<span style="color:#8B949E;font-weight:700">${linkedRoute.durationText}</span>` : ''}
        ${linkedRoute.note ? `<span style="color:#8B949E;font-size:9px">${linkedRoute.note}</span>` : ''}
      </div>`
    : ''

  return `<div class="trip-briefing">${photoMarkup}<div class="trip-briefing__body"><div class="trip-briefing__eyebrow">Location Briefing</div><div class="trip-briefing__title">${location.title || 'Location'}</div><div class="trip-briefing__summary">${summary}</div>${routeMarkup}</div></div>`
}

// ─── Playback cue helpers ─────────────────────────────────────────────────────

function getPlaybackCueSlotBucket(slot) { return Number.isFinite(slot) ? Math.floor(slot * 10) : 'na' }
function buildPlaybackCueKey({ kind, route = null, location = null, entity = null, slot = null }) {
  const dayId = entity?.dayId || route?.dayId || 'all'
  const anchor = entity?.id || location?.id || route?.destinationLocationId || route?.id || 'unknown'
  return `${kind}:${dayId}:${anchor}:${getPlaybackCueSlotBucket(slot)}`
}
function getPlaybackCueSignature(cue) {
  return [cue.kind, cue.title, cue.subtitle, cue.caption, cue.locationId || '', cue.entityId || '', [...(cue.families || [])].map(f => f.id).sort().join('|')].join(':')
}
function buildPlaybackCue({ cueKey, families, route, kind, location, anchor, entity = null, subtitleOverride = null, captionOverride = null }) {
  const tone = location ? colorForCategory(location) : getVehicleColor(route)
  const titles = families.map(f => f.title)
  const caravan = families.length > 1
  const caravanLabel = caravan ? `${families.length}-car caravan` : titles[0]
  const base = { key: cueKey, kind, tone, familyId: families[0]?.id || null, locationId: location?.id || null, entityType: entity?.type || null, entityId: entity?.id || null, families, anchor, clickable: true }
  if (kind === 'departure') return { ...base, title: caravan ? caravanLabel : titles[0], subtitle: subtitleOverride || 'Departure', caption: captionOverride || location?.title || titles.join(' + ') }
  return { ...base, title: location?.title || (kind === 'arrival' ? 'Arrival' : 'Road stop'), subtitle: subtitleOverride || (caravan ? caravanLabel : kind === 'arrival' ? 'Arrival' : kind === 'stop' ? 'Road stop' : 'On site'), caption: captionOverride || (caravan ? titles.join(' + ') : titles[0]) }
}

function getCueEntityPriority(entity) {
  if (!entity) return 0
  if (entity.type === 'meal') return 4
  if (entity.type === 'itineraryItem' && entity.rowId === 'activities') return 3
  if (entity.type === 'activity') return 2
  if (entity.type === 'itineraryItem') return 1
  return 0
}

function collapseOnsiteCueEntities(entities) {
  if (!entities.length) return []
  const sorted = [...entities].sort((a, b) => {
    if (a.dayId !== b.dayId) return String(a.dayId).localeCompare(String(b.dayId))
    if (a.locationId !== b.locationId) return String(a.locationId).localeCompare(String(b.locationId))
    if (a.startSlot !== b.startSlot) return a.startSlot - b.startSlot
    return getCueEntityPriority(b) - getCueEntityPriority(a)
  })
  const groups = []
  sorted.forEach(entity => {
    const prev = groups[groups.length - 1]
    if (prev && prev.dayId === entity.dayId && prev.locationId === entity.locationId && Math.abs(prev.startSlot - entity.startSlot) <= 0.22) {
      prev.entities.push(entity)
      prev.startSlot = Math.min(prev.startSlot, entity.startSlot)
      return
    }
    groups.push({ dayId: entity.dayId, locationId: entity.locationId, startSlot: entity.startSlot, entities: [entity] })
  })
  return groups.map(g => {
    const primary = [...g.entities].sort((a, b) => { const d = getCueEntityPriority(b) - getCueEntityPriority(a); return d !== 0 ? d : a.startSlot - b.startSlot })[0]
    return { primary, entities: g.entities }
  })
}

function resolveOnsiteCueFamilies(group, itineraryItems, routeEntries, families) {
  if (!group?.primary) return []
  const familyIds = new Set()
  const groupLoc = group.primary.locationId
  const groupDay = group.primary.dayId
  const groupSlot = group.primary.startSlot
  group.entities.forEach(entity => {
    ;(entity.familyIds || []).forEach(id => familyIds.add(id))
    ;(entity.linkedEntityKeys || []).forEach(key => {
      const linked = parseEntityKey(key)
      if (linked.type === 'family') { familyIds.add(linked.id); return }
      if (linked.type !== 'itineraryItem') return
      const item = itineraryItems.find(x => x.id === linked.id)
      ;(item?.familyIds || []).forEach(id => familyIds.add(id))
    })
  })
  itineraryItems.forEach(item => {
    if (item.rowId !== 'travel' || !item.familyIds?.length || item.dayId !== groupDay) return
    const route = routeEntries.find(e => e.route.id === item.routeId)?.route
    const win = route ? getRouteSimulationWindow(route, itineraryItems) : { startSlot: item.startSlot, endSlot: item.startSlot + (Number.isFinite(item.span) ? item.span : 0) }
    const sameLoc = item.locationId === groupLoc || route?.destinationLocationId === groupLoc
    const near = Math.abs(win.startSlot - groupSlot) <= 0.35 || Math.abs(win.endSlot - groupSlot) <= 0.35 || (groupSlot >= win.startSlot && groupSlot <= win.endSlot)
    if (sameLoc && near) item.familyIds.forEach(id => familyIds.add(id))
  })
  return families.filter(f => familyIds.has(f.id))
}

// ─── Viewport helpers (adapted from original, Leaflet version) ─────────────

function getViewportAwareZoom(mapContainer, points, padding, { minZoom = 6.9, maxZoom = 10.9 } = {}) {
  if (!mapContainer || !points.length) return minZoom
  const usableW = Math.max((mapContainer.clientWidth || 0) - padding.left - padding.right, 1)
  const usableH = Math.max((mapContainer.clientHeight || 0) - padding.top - padding.bottom, 1)
  if (points.length === 1) return maxZoom
  const b = points.reduce((acc, p) => ({
    minLat: Math.min(acc.minLat, p.lat), maxLat: Math.max(acc.maxLat, p.lat),
    minLng: Math.min(acc.minLng, p.lng), maxLng: Math.max(acc.maxLng, p.lng),
  }), { minLat: points[0].lat, maxLat: points[0].lat, minLng: points[0].lng, maxLng: points[0].lng })
  const lngDiff = b.maxLng - b.minLng
  const lngFrac = Math.max(((lngDiff < 0 ? lngDiff + 360 : lngDiff) || 0) / 360, 1e-9)
  const latFrac = Math.max((latRad(b.maxLat) - latRad(b.minLat)) / Math.PI, 1e-9)
  return clamp(Math.min(Math.log2(usableW / (256 * lngFrac)), Math.log2(usableH / (256 * latFrac))), minZoom, maxZoom)
}

function getCameraPadding(container, pointCount, mode) {
  const w = Math.max(container?.clientWidth || 0, 1)
  const h = Math.max(container?.clientHeight || 0, 1)
  const compact = pointCount <= 1
  const hRatio = compact && mode !== 'active' ? 0.08 : compact ? 0.1 : 0.14
  const vRatio = compact && mode !== 'active' ? 0.1 : compact ? 0.12 : 0.16
  const bRatio = compact && mode === 'active' ? 0.16 : compact ? 0.1 : 0.16
  return { left: Math.max(w * hRatio, compact ? 52 : 88), right: Math.max(w * hRatio, compact ? 52 : 88), top: Math.max(h * vRatio, compact ? 46 : 72), bottom: Math.max(h * bRatio, compact ? 58 : 84) }
}

// ─── UI Components ────────────────────────────────────────────────────────────

function MapChip({ active, onClick, children, tone = 'neutral' }) {
  const activeClasses = {
    neutral: 'border-[#58A6FF]/50 bg-[#58A6FF]/12 text-[#C9D1D9]',
    green: 'border-[#3FB950]/50 bg-[#3FB950]/12 text-[#3FB950]',
    amber: 'border-[#D29922]/50 bg-[#D29922]/12 text-[#D29922]',
  }
  return (
    <button type="button" onClick={onClick} className={`rounded-[2px] border px-2.5 py-1 text-[9px] font-black uppercase tracking-wider transition-colors ${active ? activeClasses[tone] : 'border-[#30363D] bg-[#0d1117] text-[#8B949E] hover:border-[#58A6FF]/40 hover:text-[#C9D1D9]'}`}>
      {children}
    </button>
  )
}

// ─── MapController ────────────────────────────────────────────────────────────
// Imperative Leaflet layer manager. Lives inside <MapContainer> so it can use useMap().

function MapController({
  days: controllerDays = [], locations, routes, families, itineraryItems, meals, activities,
  cursorSlot, mapUi, selectedLocationId, selectedRouteId,
  playbackActive, playbackHighlightLocationId,
  effectiveFocusDayId, onHydrateRouteDetails, onSelectEntity, onPlaybackFeedItems, onReady,
}) {
  const map = useMap()

  const routeEntriesRef = useRef([])
  const markerEntriesRef = useRef([])
  const vehicleEntriesRef = useRef([])
  const animFrameRef = useRef(null)
  const lastTsRef = useRef(null)
  const cameraStateRef = useRef(null)
  const playbackCameraTargetRef = useRef(null)
  const lastViewportTargetRef = useRef('')
  const playbackStopSelectionRef = useRef(null)
  const playbackCueKeysRef = useRef(new Map())
  const prevCursorSlotRef = useRef(null)
  const readyRef = useRef(false)

  const showPlaybackCues = useCallback((cues) => {
    const next = (Array.isArray(cues) ? cues : [cues]).filter(Boolean)
    if (!next.length) return
    const fresh = next.filter(cue => {
      const sig = getPlaybackCueSignature(cue)
      const prev = playbackCueKeysRef.current.get(cue.key)
      if (prev === sig) return false
      playbackCueKeysRef.current.set(cue.key, sig)
      return true
    })
    if (fresh.length) onPlaybackFeedItems?.(fresh)
  }, [onPlaybackFeedItems])

  // ── Initialize all Leaflet objects once ──────────────────────────────────

  useEffect(() => {
    ensureMapStyles()
    const locationsById = new Map(locations.map(loc => [loc.id, loc]))

    // --- Route polylines ---
    routeEntriesRef.current = routes.map(route => {
      const seededPath = buildRouteCoordinatePath(route, locationsById) || []
      const latlngs = seededPath.map(p => [p.lat, p.lng])
      const color = TONE_COLORS[route.tone] || TONE_COLORS.info
      const isMuted = route.tone === 'muted'

      const haloPoly = L.polyline(latlngs, {
        color: '#000000', weight: isMuted ? 7 : 10, opacity: isMuted ? 0.4 : 0.55,
        interactive: false, bubblingMouseEvents: false,
      }).addTo(map)

      const basePoly = L.polyline(latlngs, {
        color, weight: isMuted ? 4 : 5, opacity: isMuted ? 0.7 : 0.85,
        interactive: true, bubblingMouseEvents: false,
      }).addTo(map)

      const animPoly = L.polyline(latlngs, {
        color: '#FFFFFF', weight: isMuted ? 2 : 2.5, opacity: isMuted ? 0.35 : 0.5,
        dashArray: '6 16', interactive: false,
      }).addTo(map)

      animPoly.on('add', () => {
        const el = animPoly.getElement()
        if (el) el.classList.add('route-animated-path')
      })
      if (animPoly.getElement()) animPoly.getElement().classList.add('route-animated-path')

      basePoly.on('click', () => {
        const linked = parseEntityKey(route.linkedEntityKey)
        onSelectEntity(linked.type, linked.id)
      })

      const animatedPath = buildAnimatedPath(seededPath) || seededPath
      const lengthMeters = Math.max(computeLength(seededPath), 1)
      const speedMs = (route.tone === 'warning' ? 60000 : route.tone === 'muted' ? 35000 : 50000) * SPEED_REDUCTION_FACTOR

      let distanceBadge = null
      if (latlngs.length >= 2 && (route.distanceText || route.durationText)) {
        const midIdx = Math.floor(latlngs.length / 2)
        const midPoint = latlngs[midIdx]
        const badgeText = [route.distanceText, route.durationText].filter(Boolean).join(' · ')
        distanceBadge = L.marker(midPoint, {
          icon: L.divIcon({
            html: `<div class="route-distance-badge">${badgeText}</div>`,
            className: '',
            iconSize: [0, 0],
          }),
          interactive: false,
          zIndexOffset: 100,
        }).addTo(map)
      }

      return {
        route, haloPoly, basePoly, animPoly, distanceBadge,
        currentPath: seededPath, animationPath: animatedPath, routeSource: 'seeded',
        lengthMeters, nominalSpeedMetersPerSecond: speedMs,
        loopDurationSeconds: 24, shouldAnimate: true,
        pathProfile: buildDistanceProfile(seededPath),
      }
    })

    // Fetch ORS routes asynchronously
    let cancelled = false
    ;(async () => {
      for (const entry of routeEntriesRef.current) {
        if (cancelled) break
        try {
          const { path, source, durationSeconds, durationText, distanceMeters, distanceText } = await fetchOrsRoute(entry.route, locationsById)
          if (cancelled) break
          entry.currentPath = path
          entry.animationPath = buildAnimatedPath(path) || path
          entry.routeSource = source
          entry.lengthMeters = Math.max(computeLength(path), 1)
          entry.pathProfile = buildDistanceProfile(path)
          const latlngs = path.map(p => [p.lat, p.lng])
          entry.haloPoly?.setLatLngs(latlngs)
          entry.basePoly.setLatLngs(latlngs)
          entry.animPoly.setLatLngs((entry.animationPath).map(p => [p.lat, p.lng]))
          if (distanceText || durationText) {
            const midIdx = Math.floor(latlngs.length / 2)
            if (entry.distanceBadge) {
              entry.distanceBadge.setLatLng(latlngs[midIdx])
              entry.distanceBadge.setIcon(L.divIcon({
                html: `<div class="route-distance-badge">${[distanceText, durationText].filter(Boolean).join(' · ')}</div>`,
                className: '', iconSize: [0, 0],
              }))
            } else if (latlngs[midIdx]) {
              entry.distanceBadge = L.marker(latlngs[midIdx], {
                icon: L.divIcon({
                  html: `<div class="route-distance-badge">${[distanceText, durationText].filter(Boolean).join(' · ')}</div>`,
                  className: '', iconSize: [0, 0],
                }),
                interactive: false, zIndexOffset: 100,
              }).addTo(map)
            }
          }
          if (source === 'ors') {
            onHydrateRouteDetails?.(entry.route.id, { path, durationSeconds, durationText, distanceMeters, distanceText })
          }
        } catch { /* keep seeded path */ }
      }
    })()

    // --- Location markers ---
    markerEntriesRef.current = locations.map(location => {
      const color = colorForCategory(location)
      const shortLabel = (location.title || '').slice(0, 16)
      const marker = L.marker([location.coordinates.lat, location.coordinates.lng], {
        icon: createLocationIcon(color, false, shortLabel),
        title: location.title,
        zIndexOffset: 200,
      }).addTo(map)

      const popup = L.popup({ className: 'trip-briefing-popup', maxWidth: 300, closeButton: false })
        .setContent(buildLocationPopupContent(location, routes))

      marker.bindPopup(popup)
      marker.on('click', () => onSelectEntity('location', location.id))

      return { location, marker, pulseOffset: Math.random(), pulseVisible: false, isPlaybackHighlighted: false }
    })

    // --- Vehicle markers ---
    vehicleEntriesRef.current = families.map(family => {
      const routeEntry = pickFamilyRouteEntry(routeEntriesRef.current, family.id, cursorSlot, effectiveFocusDayId, itineraryItems)
      const origin = getRouteOrigin(family, routeEntry?.route, routeEntry?.route?.path)
      const color = getVehicleColor(routeEntry?.route)
      const marker = L.marker(
        origin ? [origin.lat, origin.lng] : [20, 100],
        { icon: createVehicleIcon(color, 0, false), zIndexOffset: 500, title: `${family.vehicleLabel || 'Vehicle'} · ${family.title}` },
      ).addTo(map)

      return {
        family, routeEntry, marker,
        currentPosition: origin || null, targetPosition: origin || null,
        currentHeading: 0, targetHeading: 0,
        cameraLeadPosition: null, isInTransit: false, isPreMove: false,
        routePathProfile: null, routePlaybackProgress: 0,
        alertVisible: false, alertTone: color, isVisible: true,
      }
    })

    readyRef.current = true
    onReady?.()

    return () => {
      cancelled = true
      readyRef.current = false
      routeEntriesRef.current.forEach(e => { e.haloPoly?.remove(); e.basePoly.remove(); e.animPoly.remove(); e.distanceBadge?.remove() })
      markerEntriesRef.current.forEach(e => { e.marker.remove() })
      vehicleEntriesRef.current.forEach(e => { e.marker.remove() })
      routeEntriesRef.current = []
      markerEntriesRef.current = []
      vehicleEntriesRef.current = []
    }
  }, [map]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sync locations when data changes ──────────────────────────────────────

  useEffect(() => {
    if (!readyRef.current) return
    markerEntriesRef.current.forEach(entry => {
      const latest = locations.find(l => l.id === entry.location.id)
      if (!latest) return
      entry.location = latest
      entry.marker.setLatLng([latest.coordinates.lat, latest.coordinates.lng])
      entry.marker.setPopupContent(buildLocationPopupContent(latest, routes))
    })
  }, [locations])

  useEffect(() => {
    if (!readyRef.current) return
    routeEntriesRef.current.forEach(entry => {
      const latest = routes.find(r => r.id === entry.route.id)
      if (latest) entry.route = latest
    })
  }, [routes])

  // ── Main sync: vehicles, markers, layers ───────────────────────────────────

  useEffect(() => {
    if (!readyRef.current) return

    const locationsById = new Map(locations.map(l => [l.id, l]))
    const alertWindowSlots = 0.22

    // Show/hide route polylines based on mapUi
    routeEntriesRef.current.forEach(entry => {
      const { route } = entry
      const relevantToFocus = matchesDay(route.dayId, effectiveFocusDayId) && (mapUi.focusFamilyId === 'all' || mapUi.focusFamilyId === route.familyId)
      const isSelected = route.id === selectedRouteId
      const isFacility = route.category === 'logistics' || route.category === 'park'
      const show = (mapUi.showRoutes && relevantToFocus) || isSelected || (mapUi.showFacilities && isFacility)
      const haloOpacity = show ? (route.tone === 'muted' ? 0.4 : 0.55) : 0
      const baseOpacity = show ? (route.tone === 'muted' ? 0.7 : 0.85) : 0
      const animOpacity = show ? (route.tone === 'muted' ? 0.35 : 0.5) : 0
      entry.haloPoly?.setStyle({ opacity: haloOpacity })
      entry.basePoly.setStyle({ opacity: baseOpacity })
      entry.animPoly.setStyle({ opacity: animOpacity })
      if (entry.distanceBadge) entry.distanceBadge.setOpacity(show ? 1 : 0)
      entry.shouldAnimate = show
    })

    // Update location markers
    markerEntriesRef.current.forEach(entry => {
      const { location } = entry
      const isFacility = location.category === 'logistics' || location.category === 'park'
      const show = (mapUi.showFacilities && isFacility) || (!isFacility && mapUi.showRoutes)
      const isSelected = location.id === selectedLocationId
      const isHighlighted = location.id === playbackHighlightLocationId
      entry.pulseVisible = isSelected || isHighlighted
      entry.isPlaybackHighlighted = isHighlighted
      if (show) {
        const shortLabel = (location.title || '').slice(0, 16)
        entry.marker.setIcon(createLocationIcon(colorForCategory(location), isSelected || isHighlighted, shortLabel))
        entry.marker.setOpacity(1)
        entry.marker.setZIndexOffset(isSelected ? 400 : isHighlighted ? 350 : 200)
        if (!entry.marker.isPopupOpen() && !map.hasLayer(entry.marker)) entry.marker.addTo(map)
      } else {
        entry.marker.setOpacity(0.2)
      }
    })

    // Update vehicle markers
    vehicleEntriesRef.current.forEach(entry => {
      const latestFamily = families.find(f => f.id === entry.family.id)
      if (!latestFamily) return
      entry.family = latestFamily

      const routeEntry = pickFamilyRouteEntry(routeEntriesRef.current, entry.family.id, cursorSlot, effectiveFocusDayId, itineraryItems)
      if (!routeEntry) { entry.isVisible = false; entry.marker.setOpacity(0); return }

      const { route } = routeEntry
      const { startSlot, endSlot } = getRouteSimulationWindow(route, itineraryItems)
      const pathProfile = entry.routePathProfile || routeEntry.pathProfile || buildDistanceProfile(routeEntry.currentPath || [])

      if (!pathProfile) {
        const fallback = routeEntry.currentPath?.[0] || route.originCoordinates
        if (fallback) {
          entry.isVisible = true
          entry.currentPosition = fallback
          entry.marker.setLatLng([fallback.lat, fallback.lng])
          entry.marker.setOpacity(0.5)
        } else {
          entry.isVisible = false
          entry.marker.setOpacity(0)
        }
        return
      }

      const rawProgress = (endSlot > startSlot)
        ? clamp01((cursorSlot - startSlot) / (endSlot - startSlot))
        : 0

      const { progress: mappedProgress } = getRoutePlaybackState(
        buildRoutePlaybackProfile(route, pathProfile, locationsById, endSlot - startSlot),
        rawProgress,
      )

      const position = interpolateAlongProfile(pathProfile, mappedProgress) || routeEntry.currentPath?.[0] || route.originCoordinates
      if (!position) return

      const nextIdx = Math.min(Math.round(mappedProgress * ((pathProfile?.path?.length || 1) - 1)) + 1, (pathProfile?.path?.length || 1) - 1)
      const nextPosition = pathProfile?.path?.[nextIdx] || position
      const heading = computeHeading(position, nextPosition)

      const preMoveStart = startSlot - alertWindowSlots
      const inTransit = cursorSlot >= startSlot && cursorSlot <= endSlot
      const aboutToMove = cursorSlot < startSlot && cursorSlot >= preMoveStart

      const relevantToFocus = matchesDay(route.dayId, effectiveFocusDayId) && (mapUi.focusFamilyId === 'all' || mapUi.focusFamilyId === entry.family.id)
      const isSelectedRoute = selectedRouteId === route.id
      const visible = mapUi.showRoutes && (relevantToFocus || isSelectedRoute)

      const emphasized = selectedRouteId === route.id || selectedLocationId === route.destinationLocationId
      const fillColor = getVehicleColor(route)

      entry.routeEntry = routeEntry
      entry.currentPosition = position
      entry.targetPosition = position
      entry.cameraLeadPosition = nextPosition
      entry.currentHeading = heading
      entry.isInTransit = inTransit
      entry.isPreMove = aboutToMove
      entry.routePathProfile = pathProfile
      entry.routePlaybackProgress = mappedProgress
      entry.alertVisible = aboutToMove
      entry.alertTone = fillColor
      entry.isVisible = visible

      if (visible) {
        entry.marker.setLatLng([position.lat, position.lng])
        entry.marker.setIcon(createVehicleIcon(fillColor, heading, emphasized))
        entry.marker.setOpacity(emphasized ? 1 : 0.9)
        entry.marker.setZIndexOffset(emphasized ? 600 : 500)
      } else {
        entry.marker.setOpacity(0)
      }
    })
  }, [cursorSlot, effectiveFocusDayId, families, itineraryItems, locations, mapUi, playbackActive, playbackHighlightLocationId, selectedLocationId, selectedRouteId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Playback cues ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!readyRef.current || !playbackActive) {
      prevCursorSlotRef.current = null
      playbackCueKeysRef.current.clear()
      return
    }

    const prev = prevCursorSlotRef.current
    if (prev != null && cursorSlot + 0.12 < prev) playbackCueKeysRef.current.clear()

    const locationsById = new Map(locations.map(l => [l.id, l]))
    const crossedThreshold = threshold => {
      if (prev == null) return cursorSlot >= threshold && cursorSlot <= threshold + 0.08
      return prev < threshold && cursorSlot >= threshold
    }

    const onsiteEntities = [...meals, ...activities, ...itineraryItems.filter(i => i.rowId !== 'travel' && i.locationId)]
      .filter(e => e.locationId && matchesDay(e.dayId, effectiveFocusDayId))

    const crossedOnsiteGroups = collapseOnsiteCueEntities(onsiteEntities.filter(e => crossedThreshold(e.startSlot)))
    const hasNearbyOnsite = (locationId, slot) => onsiteEntities.some(e => e.locationId === locationId && e.startSlot >= slot && e.startSlot <= slot + 0.22)

    const candidates = []

    vehicleEntriesRef.current.forEach(entry => {
      if (!entry.isVisible || !entry.routeEntry) return
      const { family, routeEntry } = entry
      const { route } = routeEntry
      const { startSlot, endSlot } = getRouteSimulationWindow(route, itineraryItems)
      const position = entry.currentPosition || entry.targetPosition

      if (crossedThreshold(startSlot)) {
        candidates.push({
          groupKey: `departure:${route.dayId}:${route.destinationLocationId || route.id}`,
          cueKey: buildPlaybackCueKey({ kind: 'departure', route, location: route.destinationLocationId ? locationsById.get(route.destinationLocationId) || null : null, slot: startSlot }),
          kind: 'departure', family, route,
          location: route.destinationLocationId ? locationsById.get(route.destinationLocationId) || null : null,
          anchor: position || route.originCoordinates || null,
        })
        return
      }

      if (!position) return

      const stopLocs = [...(route.stopLocationIds || []), route.destinationLocationId]
        .filter(Boolean).map(id => locationsById.get(id)).filter(l => l?.coordinates)

      for (const location of stopLocs) {
        const dist = computeDistanceBetween(position, location.coordinates)
        const isArrival = location.id === route.destinationLocationId
        if (dist <= (isArrival ? 2200 : 1800)) {
          if (isArrival && hasNearbyOnsite(location.id, endSlot)) return
          const kind = isArrival || crossedThreshold(endSlot) ? 'arrival' : 'stop'
          candidates.push({
            groupKey: `${kind}:${route.dayId}:${location.id}`,
            cueKey: buildPlaybackCueKey({ kind, route, location, slot: isArrival ? endSlot : startSlot }),
            kind, family, route, location, anchor: location.coordinates,
          })
          return
        }
      }
    })

    crossedOnsiteGroups.forEach(group => {
      const entity = group.primary
      const location = locationsById.get(entity.locationId)
      if (!location) return
      const visibleFams = vehicleEntriesRef.current.filter(e => e.isVisible).map(e => e.family)
      const cueFams = resolveOnsiteCueFamilies(group, itineraryItems, routeEntriesRef.current, families)
      candidates.push({
        groupKey: `onsite:${entity.dayId}:${entity.locationId}:${Math.round(entity.startSlot * 100)}`,
        cueKey: buildPlaybackCueKey({ kind: 'onsite', entity, location, slot: entity.startSlot }),
        kind: 'onsite', entity, location,
        route: visibleFams[0]?.id ? vehicleEntriesRef.current.find(e => e.family.id === visibleFams[0].id)?.routeEntry?.route || null : null,
        families: cueFams.length ? cueFams : visibleFams.length ? visibleFams : families,
        anchor: location.coordinates,
      })
    })

    if (candidates.length) {
      const grouped = new Map()
      candidates.forEach(c => {
        const ex = grouped.get(c.groupKey) || { cueKey: c.cueKey, kind: c.kind, route: c.route, location: c.location, entity: c.entity || null, families: c.families ? [...c.families] : [], anchors: [] }
        if (c.family) ex.families.push(c.family)
        if (c.families?.length) ex.families = c.families
        if (c.anchor) ex.anchors.push(c.anchor)
        grouped.set(c.groupKey, ex)
      })
      const cuesToShow = [...grouped.values()].sort((a, b) => b.families.length - a.families.length)
        .map(g => buildPlaybackCue({
          cueKey: g.cueKey, families: g.families, route: g.route, kind: g.kind, location: g.location,
          anchor: averagePoint(g.anchors) || g.location?.coordinates || null, entity: g.entity,
          subtitleOverride: g.kind === 'onsite' ? (g.entity?.type === 'meal' ? 'Meal on site' : 'On site') : null,
          captionOverride: g.kind === 'onsite' ? g.entity?.title || null : null,
        })).filter(Boolean)
      if (cuesToShow.length) showPlaybackCues(cuesToShow)
    }

    prevCursorSlotRef.current = cursorSlot
  }, [activities, cursorSlot, effectiveFocusDayId, families, itineraryItems, locations, meals, playbackActive, showPlaybackCues]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Camera control ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!readyRef.current) return

    const container = map.getContainer()
    const highlightedLocation =
      locations.find(l => l.id === playbackHighlightLocationId) ||
      locations.find(l => l.id === playbackStopSelectionRef.current) ||
      (!playbackActive ? locations.find(l => l.id === selectedLocationId) : null)

    // Build participant camera target for playback mode
    const currentDayId = getCursorDayId(cursorSlot, controllerDays)
    const visibleEntries = vehicleEntriesRef.current.filter(e => e.isVisible)
      .filter(e => { const d = e.routeEntry?.route?.dayId; return !d || d === 'all' || d === currentDayId })
      .map(e => ({ ...e, position: e.currentPosition || e.targetPosition }))
      .filter(e => e.position)

    if (visibleEntries.length && (playbackActive || (!selectedRouteId && !selectedLocationId))) {
      const activeEntries = visibleEntries.filter(e => e.isInTransit)
      const preMoveEntries = visibleEntries.filter(e => !e.isInTransit && e.isPreMove)
      const arrivalEntries = visibleEntries.filter(e => !e.isInTransit && !e.isPreMove)
      const tracked = activeEntries.length ? activeEntries : preMoveEntries.length ? preMoveEntries : arrivalEntries.length ? arrivalEntries : visibleEntries
      const mode = activeEntries.length ? 'active' : preMoveEntries.length ? 'premove' : 'arrival'

      let trackedPoints = tracked.length === 1
        ? [{ ...tracked[0].position, weight: 1.15 }, { ...(tracked[0].cameraLeadPosition || tracked[0].position), weight: 1.85 }]
        : tracked.map(e => ({ ...e.position, weight: e.isInTransit ? 1.2 : 1 }))

      const routeViewportPoints = mode !== 'arrival'
        ? tracked.flatMap(e => buildRouteCameraViewportPoints(e.routePathProfile || buildDistanceProfile(e.routeEntry?.currentPath || []), e.routePlaybackProgress ?? 0, e.isInTransit ? 'active' : e.isPreMove ? 'premove' : 'arrival'))
        : []

      if (highlightedLocation?.coordinates) trackedPoints.push({ ...highlightedLocation.coordinates, weight: 0.95 })
      if (mode === 'arrival' && tracked.length === 1 && highlightedLocation?.coordinates) {
        trackedPoints = [{ ...highlightedLocation.coordinates, weight: 2.4 }, { ...tracked[0].position, weight: 1 }]
      }

      const pts = routeViewportPoints.length > 1 ? [...routeViewportPoints, ...(highlightedLocation?.coordinates ? [highlightedLocation.coordinates] : [])] : trackedPoints
      const centroid = routeViewportPoints.length > 1 ? getBoundsCenter(pts) : weightedCenter(trackedPoints)
      const padding = getCameraPadding(container, tracked.length, mode)
      const zoomMax = tracked.length <= 1 ? (mode === 'arrival' ? 13.2 : 12.2) : 10.8
      const zoom = getViewportAwareZoom(container, pts, padding, { minZoom: routeViewportPoints.length > 1 ? 5.5 : 6.9, maxZoom: zoomMax })

      playbackCameraTargetRef.current = { center: centroid, zoom, mode, participantCount: tracked.length }
      lastViewportTargetRef.current = `participants:${mode}:${tracked.length}`
      return
    }

    playbackCameraTargetRef.current = null

    const selectedRouteEntry = routeEntriesRef.current.find(e => e.route.id === selectedRouteId)
    if (selectedRouteEntry) {
      const vk = `route:${selectedRouteEntry.route.id}`
      if (lastViewportTargetRef.current === vk) return
      const path = selectedRouteEntry.currentPath || []
      const len = selectedRouteEntry.lengthMeters || 0
      if (len < 25000) {
        const mid = path[Math.floor(path.length / 2)]
        if (mid) map.panTo([mid.lat, mid.lng])
        if ((map.getZoom() || 0) < 10) map.setZoom(10)
      } else {
        const bounds = path.map(p => [p.lat, p.lng])
        if (bounds.length) map.fitBounds(bounds, { padding: [80, 80] })
      }
      lastViewportTargetRef.current = vk
      return
    }

    if (selectedLocationId) {
      const vk = `location:${selectedLocationId}`
      if (lastViewportTargetRef.current === vk) return
      const loc = locations.find(l => l.id === selectedLocationId)
      if (loc) {
        const center = map.getCenter()
        const dist = computeDistanceBetween(center, loc.coordinates)
        map.panTo([loc.coordinates.lat, loc.coordinates.lng])
        if (dist > 6000 && (map.getZoom() || 0) < 12) map.setZoom(12)
      }
      lastViewportTargetRef.current = vk
      return
    }

    lastViewportTargetRef.current = ''
  }, [cursorSlot, locations, mapUi, playbackActive, playbackHighlightLocationId, selectedLocationId, selectedRouteId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── RAF animation loop (smooth camera follow + route dash offset) ──────────

  useEffect(() => {
    if (!readyRef.current) return
    let mounted = true

    const animate = (ts) => {
      const prev = lastTsRef.current ?? ts
      const delta = Math.min((ts - prev) / 1000, 0.1)
      lastTsRef.current = ts
      const alpha = 1 - Math.exp(-delta * 2.7)

      // Smooth camera follow
      const cameraTarget = playbackCameraTargetRef.current
      if (cameraTarget?.center) {
        const mc = map.getCenter()
        const base = cameraStateRef.current || { center: { lat: mc.lat, lng: mc.lng }, zoom: map.getZoom() || cameraTarget.zoom }
        const nc = lerpPoint(base.center, cameraTarget.center, alpha)
        const nz = lerp(base.zoom, cameraTarget.zoom, alpha)
        cameraStateRef.current = { center: nc, zoom: nz }
        if (Math.abs(nz - (map.getZoom() || nz)) > 0.01) map.setZoom(nz, { animate: false })
        map.panTo([nc.lat, nc.lng], { animate: false, noMoveStart: true })
      }

      if (mounted) animFrameRef.current = requestAnimationFrame(animate)
    }

    animFrameRef.current = requestAnimationFrame(animate)
    return () => { mounted = false; if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current) }
  }, [map]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}

// ─── Main CommandMap component ────────────────────────────────────────────────

export default function CommandMap({
  days: propDays = [],
  locations,
  routes,
  families,
  itineraryItems = [],
  meals = [],
  activities = [],
  cursorSlot = 0,
  mapUi,
  mapWeather,
  mapWeatherTargets = [],
  selectedLocationId,
  selectedRouteId,
  playbackActive = false,
  playbackHighlightLocationId = null,
  onUpdateMapUi,
  onHydrateRouteDetails,
  onSelectEntity,
  onPlaybackFeedItems,
}) {
  const [status, setStatus] = useState('loading')
  const [mapLayerCollapsed, setMapLayerCollapsed] = useState(false)
  const [weatherCollapsed, setWeatherCollapsed] = useState(false)

  const effectiveFocusDayId = playbackActive && mapUi.focusDayId === 'all'
    ? getPlaybackDayId(cursorSlot, propDays)
    : mapUi.focusDayId

  const initialCenter = useMemo(() => {
    const firstWithCoords = locations.find(l => l.coordinates?.lat && l.coordinates?.lng)
    return firstWithCoords?.coordinates || { lat: 20, lng: 100 }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const summaryText = useMemo(() => {
    const bits = []
    if (mapUi.showRoutes) bits.push(mapUi.focusFamilyId === 'all' ? 'all family routes' : `${families.find(f => f.id === mapUi.focusFamilyId)?.title || 'family'} route focus`)
    if (mapUi.showFacilities) bits.push('logistics facilities')
    if (mapUi.showTraffic) bits.push('live traffic')
    if (mapUi.focusDayId !== 'all') bits.push(`${propDays.find(d => d.id === mapUi.focusDayId)?.title?.toLowerCase() || mapUi.focusDayId} focus`)
    return bits.length ? `Showing ${bits.join(', ')}` : 'No operational layers visible'
  }, [families, mapUi])

  const badgeTone = status === 'ready'
    ? 'border-[#3FB950]/30 bg-[#3FB950]/10 text-[#3FB950]'
    : 'border-[#58A6FF]/30 bg-[#58A6FF]/10 text-[#58A6FF]'

  const WeatherIcon = WEATHER_ICONS[mapWeather?.iconKey] || Cloud

  return (
    <div className="relative h-full w-full min-h-0 bg-[#080a0f]" style={{ position: 'relative' }}>
      {/* Leaflet map — needs explicit height/width to initialize properly */}
      <MapContainer
        center={[initialCenter.lat, initialCenter.lng]}
        zoom={7}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', zIndex: 1 }}
        zoomControl={false}
        attributionControl={false}
        scrollWheelZoom={true}
        dragging={true}
        doubleClickZoom={true}
        touchZoom={true}
      >
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          attribution="© OpenStreetMap contributors © CARTO"
          subdomains="abcd"
          maxZoom={20}
        />
        <MapController
          days={propDays}
          locations={locations}
          routes={routes}
          families={families}
          itineraryItems={itineraryItems}
          meals={meals}
          activities={activities}
          cursorSlot={cursorSlot}
          mapUi={mapUi}
          selectedLocationId={selectedLocationId}
          selectedRouteId={selectedRouteId}
          playbackActive={playbackActive}
          playbackHighlightLocationId={playbackHighlightLocationId}
          effectiveFocusDayId={effectiveFocusDayId}
          onHydrateRouteDetails={onHydrateRouteDetails}
          onSelectEntity={onSelectEntity}
          onPlaybackFeedItems={onPlaybackFeedItems}
          onReady={() => setStatus('ready')}
        />
      </MapContainer>

      {/* Map Layer panel — z-index above Leaflet's 400 default */}
      {mapLayerCollapsed ? (
        <button type="button" onClick={() => setMapLayerCollapsed(false)}
          className="absolute left-6 top-6 z-[1000] flex items-center gap-2 border border-[#30363D] bg-[#161b22]/92 px-3 py-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#C9D1D9] shadow-lg backdrop-blur">
          <Layers3 size={14} className="text-[#58A6FF]" />
          Map Layer
          <ChevronDown size={14} className="text-[#8B949E]" />
        </button>
      ) : (
        <div className="absolute left-6 top-6 z-[1000] w-[360px] border border-[#30363D] bg-[#161b22]/92 px-4 py-3 shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div className="text-[9px] font-black uppercase tracking-[0.2em] text-[#58A6FF]">Map Layer</div>
            <div className="flex items-center gap-2">
              <div className={`rounded-[2px] border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${badgeTone}`}>
                {status === 'ready' ? 'OSM online' : 'Loading'}
              </div>
              <button type="button" onClick={() => setMapLayerCollapsed(true)} className="text-[#8B949E] hover:text-[#C9D1D9]">
                <ChevronUp size={14} />
              </button>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            <MapChip active={mapUi.showRoutes} onClick={() => onUpdateMapUi({ showRoutes: !mapUi.showRoutes })} tone="green">Routes</MapChip>
            <MapChip active={mapUi.showFacilities} onClick={() => onUpdateMapUi({ showFacilities: !mapUi.showFacilities })} tone="neutral">Facilities</MapChip>
          </div>

          <div className="mb-2 text-[8px] font-black uppercase tracking-[0.18em] text-[#8B949E]">Family Focus</div>
          <div className="mb-3 flex flex-wrap gap-2">
            {[{ id: 'all', label: 'All Families' }, ...families.map(f => ({ id: f.id, label: f.title }))].map(item => (
              <MapChip key={item.id} active={mapUi.focusFamilyId === item.id} onClick={() => onUpdateMapUi({ focusFamilyId: item.id })}>{item.label}</MapChip>
            ))}
          </div>

          <div className="mb-2 text-[8px] font-black uppercase tracking-[0.18em] text-[#8B949E]">Day Focus</div>
          <div className="mb-3 flex flex-wrap gap-2">
            {[{ id: 'all', label: 'All Days' }, ...propDays.map(d => ({ id: d.id, label: (d.title || '').replace(' Day', '') }))].map(item => (
              <MapChip key={item.id} active={mapUi.focusDayId === item.id} onClick={() => onUpdateMapUi({ focusDayId: item.id })}>{item.label}</MapChip>
            ))}
          </div>

          <div className="border-t border-[#30363D]/60 pt-2 text-[10px] leading-relaxed text-[#8B949E]">
            {status === 'ready' ? summaryText : 'Loading OpenStreetMap tiles…'}
          </div>
        </div>
      )}

      {/* Weather panel */}
      {weatherCollapsed ? (
        <button type="button" onClick={() => setWeatherCollapsed(false)}
          className="absolute right-6 top-6 z-[1000] flex items-center gap-2 border border-[#58A6FF]/25 bg-[#111722]/94 px-3 py-2 shadow-[0_18px_40px_rgba(0,0,0,0.42)] backdrop-blur">
          {mapWeatherTargets.slice(0, 2).map(target => {
            const TIcon = WEATHER_ICONS[target.iconKey] || Cloud
            return (
              <div key={target.id} className="flex items-center gap-1 text-[#E6EDF3]">
                <TIcon size={14} className={target.active ? 'text-[#7CC0FF]' : 'text-[#8B949E]'} />
                <span className="text-[10px] font-black uppercase tracking-[0.08em]">{target.temperature}</span>
              </div>
            )
          })}
          <ChevronDown size={14} className="text-[#8B949E]" />
        </button>
      ) : (
        <div className="absolute right-6 top-6 z-[1000] w-[292px] overflow-hidden border border-[#58A6FF]/25 bg-[linear-gradient(180deg,rgba(15,23,34,0.97),rgba(11,17,24,0.95))] shadow-[0_18px_40px_rgba(0,0,0,0.42)] backdrop-blur">
          <div className="flex items-center justify-between border-b border-[#58A6FF]/15 bg-[linear-gradient(90deg,rgba(88,166,255,0.12),rgba(88,166,255,0.02))] px-4 py-2.5">
            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-[#7CC0FF]">Weather Intel</div>
            <div className="flex items-center gap-2">
              <div className="rounded-[2px] border border-[#58A6FF]/35 bg-[#58A6FF]/10 px-2 py-0.5 text-[8px] font-black uppercase tracking-wider text-[#7CC0FF]">NOAA</div>
              <button type="button" onClick={() => setWeatherCollapsed(true)} className="text-[#8B949E] hover:text-[#C9D1D9]"><ChevronUp size={14} /></button>
            </div>
          </div>
          <div className="grid gap-px bg-[#58A6FF]/10 p-px">
            {mapWeatherTargets.length ? mapWeatherTargets.map(target => {
              const TIcon = WEATHER_ICONS[target.iconKey] || Cloud
              return (
                <div key={target.id} className={`grid grid-cols-[auto_1fr_auto] items-start gap-3 px-4 py-3 ${target.active ? 'bg-[#131d28]' : 'bg-[#0d1117]/92'}`}>
                  <div className={`rounded-[2px] border px-2 py-2 ${target.active ? 'border-[#58A6FF]/35 bg-[#58A6FF]/10' : 'border-[#30363D] bg-[#161b22]'}`}>
                    <TIcon size={16} className={target.active ? 'text-[#7CC0FF]' : 'text-[#8B949E]'} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[9px] font-black uppercase tracking-[0.18em] text-[#8B949E]">{target.label}</div>
                    <div className="mt-1 text-[11px] font-bold text-[#E6EDF3]">{target.summary}</div>
                    <div className="mt-1 text-[10px] text-[#8B949E]">{target.placeLabel}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[15px] font-black uppercase tracking-[0.08em] text-[#E6EDF3]">{target.temperature}</div>
                    {target.active ? <div className="mt-1 text-[8px] font-black uppercase tracking-[0.18em] text-[#7CC0FF]">Focus</div> : null}
                  </div>
                </div>
              )
            }) : (
              <div className="bg-[#0d1117]/92 px-4 py-4 text-[11px] text-[#8B949E]">No weather data available. Add locations to enable weather feeds.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

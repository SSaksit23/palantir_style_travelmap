/**
 * Pure-JS geo utilities — drop-in replacements for google.maps.geometry.spherical.
 * Uses the Haversine formula for great-circle distances.
 */

const EARTH_RADIUS_METERS = 6_371_000

function toRad(degrees) {
  return (degrees * Math.PI) / 180
}

/** Great-circle distance between two {lat, lng} points in metres. */
export function computeDistanceBetween(p1, p2) {
  const dLat = toRad(p2.lat - p1.lat)
  const dLng = toRad(p2.lng - p1.lng)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(p1.lat)) * Math.cos(toRad(p2.lat)) * Math.sin(dLng / 2) ** 2
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Total path length in metres. */
export function computeLength(path) {
  if (!Array.isArray(path) || path.length < 2) return 0
  let total = 0
  for (let i = 1; i < path.length; i++) {
    total += computeDistanceBetween(path[i - 1], path[i])
  }
  return total
}

/**
 * Linear interpolation between two {lat, lng} points.
 * Accurate enough for distances < ~500 km; avoids the complexity of
 * spherical interpolation while keeping vehicle animation smooth.
 */
export function interpolate(p1, p2, fraction) {
  const t = Math.min(Math.max(fraction, 0), 1)
  return {
    lat: p1.lat + (p2.lat - p1.lat) * t,
    lng: p1.lng + (p2.lng - p1.lng) * t,
  }
}

/**
 * Compass bearing (degrees, 0 = north, clockwise) from p1 to p2.
 * Used to rotate vehicle arrow markers.
 */
export function computeHeading(p1, p2) {
  const dLng = toRad(p2.lng - p1.lng)
  const lat1 = toRad(p1.lat)
  const lat2 = toRad(p2.lat)
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

/**
 * Given a cumulative distance profile, find the exact {lat, lng} that
 * sits at `progress` (0–1) along the path.
 * This is the equivalent of google.maps.geometry.spherical.interpolate
 * for a multi-segment path.
 */
export function interpolateAlongProfile(profile, progress) {
  if (!profile) return null
  const { path, cumulative, totalDistance } = profile
  if (!path?.length) return null
  if (path.length === 1 || !totalDistance) return path[0]

  const target = Math.min(Math.max(progress, 0), 1) * totalDistance

  for (let i = 1; i < path.length; i++) {
    if (cumulative[i] < target && i < path.length - 1) continue
    const segStart = cumulative[i - 1]
    const segEnd = cumulative[i]
    const segLen = segEnd - segStart
    const t = segLen > 0 ? (target - segStart) / segLen : 0
    return interpolate(path[i - 1], path[i], t)
  }

  return path[path.length - 1]
}

/** Build a cumulative distance profile for fast interpolation. */
export function buildDistanceProfile(path) {
  if (!path?.length || path.length < 2) return null

  const cumulative = [0]
  let total = 0
  for (let i = 1; i < path.length; i++) {
    total += computeDistanceBetween(path[i - 1], path[i])
    cumulative.push(total)
  }

  if (!total) return null
  return { path, cumulative, totalDistance: total }
}

/** Format a distance in meters to a human-readable string. */
export function formatDistance(meters) {
  if (!meters || !Number.isFinite(meters) || meters <= 0) return ''
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

/** Format a duration in seconds to a human-readable string. */
export function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return ''
  const minutes = seconds / 60
  if (minutes < 60) return `${Math.round(minutes)} min`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

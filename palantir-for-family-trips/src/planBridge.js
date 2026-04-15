/**
 * planBridge.js — Converts a TravelPlanObject (from the AI pipeline backend)
 * into the trip document collections used by the Palantir-style dashboard.
 *
 * This is the single integration point between the AI-generated itinerary
 * and the existing pages (Itinerary/Map, Meals, Activities, Expenses, Stay, Timeline).
 */

import { makeEntityKey } from './tripModel'

function slugify(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40)
}

function dayId(index) {
  return `day-${index + 1}`
}

function dayShortLabel(dateStr, index) {
  if (!dateStr) return `D${index + 1}`
  try {
    const d = new Date(dateStr + 'T12:00:00')
    return `${d.getMonth() + 1}/${d.getDate()}`
  } catch {
    return `D${index + 1}`
  }
}

function dayTitle(dateStr, index) {
  if (!dateStr) return `Day ${index + 1}`
  try {
    const d = new Date(dateStr + 'T12:00:00')
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  } catch {
    return `Day ${index + 1}`
  }
}

function parseHourFromTime(timeStr) {
  if (!timeStr) return 9
  const match = timeStr.match(/(\d{1,2}):?(\d{2})?/)
  if (!match) return 9
  return parseInt(match[1], 10) + (parseInt(match[2] || '0', 10) / 60)
}

function hourToSlotIndex(hour, slotsPerDay = 4) {
  return Math.min(Math.max(Math.floor(hour / (24 / slotsPerDay)), 0), slotsPerDay - 1)
}

/**
 * Build DAYS array from the travel plan's day summaries.
 */
export function buildDaysFromPlan(travelPlan) {
  if (!travelPlan?.day_summaries?.length) return []

  return travelPlan.day_summaries.map((ds, i) => ({
    id: dayId(i),
    shortLabel: dayShortLabel(ds.date_str, i),
    title: dayTitle(ds.date_str, i),
    weather: '',
    temperature: '',
    caution: 'Low',
  }))
}

/**
 * Main bridge: convert TravelPlanObject → trip document patch.
 * Returns an object with all the collections ready to merge into the doc.
 */
export function planToTripDocument(travelPlan, userRequest = {}) {
  if (!travelPlan) return null

  const days = buildDaysFromPlan(travelPlan)
  const locations = []
  const routes = []
  const itineraryItems = []
  const meals = []
  const activities = []
  const expenses = []
  const stayItems = []
  const tasks = []
  const families = []

  const seenLocations = new Map()

  function ensureLocation(name, lat, lng, category = 'attraction', extraFields = {}) {
    const key = `${name}|${lat}|${lng}`
    if (seenLocations.has(key)) return seenLocations.get(key)

    const id = `loc-${slugify(name)}-${locations.length}`
    const loc = {
      id,
      type: 'location',
      title: name,
      category,
      coordinates: { lat: lat || 0, lng: lng || 0 },
      address: '',
      summary: extraFields.description || '',
      externalUrl: extraFields.source_url || '',
      placesQuery: name,
      linkedEntityKeys: [],
      photos: [],
      note: '',
      ...extraFields,
    }
    locations.push(loc)
    seenLocations.set(key, loc)
    return loc
  }

  // Build a "travel group" family entry
  const groupFamily = {
    id: 'travel-group',
    type: 'family',
    title: `${userRequest.num_travelers || travelPlan.num_travelers || 2} Travelers`,
    vehicleLabel: userRequest.transport_preference || 'transit',
    originAddress: '',
    originCoordinates: null,
    plannedStopIds: [],
    routeSummary: '',
    note: '',
  }
  families.push(groupFamily)

  // Process each day
  ;(travelPlan.day_summaries || []).forEach((daySummary, dayIndex) => {
    const dId = dayId(dayIndex)

    // Create an activity for the whole day
    const dayActivity = {
      id: `activity-${dId}`,
      type: 'activity',
      title: daySummary.day_label?.replace(/_/g, ' ') || `Day ${dayIndex + 1}`,
      dayId: dId,
      window: dayTitle(daySummary.date_str, dayIndex),
      status: 'Planned',
      riskLevel: 'Low',
      weatherSensitivity: 'Medium',
      locationId: null,
      linkedEntityKeys: [],
      taskIds: [],
      description: daySummary.narrative || '',
      backup: '',
      note: '',
    }
    activities.push(dayActivity)

    // Process schedule time blocks → itinerary items + meals
    ;(daySummary.schedule || []).forEach((block, blockIdx) => {
      const startHour = parseHourFromTime(block.time_start)
      const endHour = parseHourFromTime(block.time_end)
      const slotsPerDay = 4
      const startSlot = dayIndex * slotsPerDay + hourToSlotIndex(startHour, slotsPerDay)
      const spanSlots = Math.max(hourToSlotIndex(endHour, slotsPerDay) - hourToSlotIndex(startHour, slotsPerDay), 1)

      if (block.activity_type === 'meal') {
        const mealLoc = block.location_name
          ? ensureLocation(block.location_name, 0, 0, 'meal')
          : null

        meals.push({
          id: `meal-${dId}-${blockIdx}`,
          type: 'meal',
          title: block.location_name || `Meal on ${daySummary.day_label}`,
          meal: block.notes || block.location_name || 'Meal',
          dayId: dId,
          timeLabel: `${block.time_start} – ${block.time_end}`,
          startSlot,
          slotSpan: spanSlots,
          status: 'Pending',
          reservationType: 'Walk-in',
          locationId: mealLoc?.id || null,
          familyIds: ['travel-group'],
          linkedEntityKeys: mealLoc ? [makeEntityKey('location', mealLoc.id)] : [],
          note: block.notes || '',
        })
      } else {
        const rowId = block.activity_type === 'travel' ? 'travel'
          : block.activity_type === 'visit' ? 'activities'
          : 'support'

        itineraryItems.push({
          id: `itin-${dId}-${blockIdx}`,
          type: 'itineraryItem',
          title: block.location_name || block.activity_type,
          dayId: dId,
          rowId,
          startSlot,
          slotSpan: spanSlots,
          status: block.activity_type === 'travel' ? 'Transit' : 'Planned',
          familyIds: ['travel-group'],
          locationId: null,
          linkedEntityKeys: [],
          note: block.notes || '',
        })
      }
    })

    // Process attractions → locations + map pins
    ;(daySummary.attractions || []).forEach((attr) => {
      if (attr.latitude && attr.longitude) {
        const loc = ensureLocation(attr.name, attr.latitude, attr.longitude, attr.category || 'attraction', {
          description: attr.description,
          source_url: attr.source_url,
        })
        loc.linkedEntityKeys.push(makeEntityKey('activity', dayActivity.id))
        dayActivity.linkedEntityKeys.push(makeEntityKey('location', loc.id))

        if (!dayActivity.locationId) {
          dayActivity.locationId = loc.id
        }
      }
    })

    // Process transport legs → route entities (only if real coordinates exist)
    ;(daySummary.transport_legs || []).forEach((leg, legIdx) => {
      const fromLoc = leg.from_name ? ensureLocation(leg.from_name, 0, 0, 'logistics') : null
      const toLoc = leg.to_name ? ensureLocation(leg.to_name, 0, 0, 'logistics') : null

      if (fromLoc && toLoc) {
        const path = []
        if (fromLoc.coordinates.lat && fromLoc.coordinates.lng) path.push(fromLoc.coordinates)
        if (leg.route_geometry?.length) {
          leg.route_geometry.forEach(([lng, lat]) => {
            if (lat && lng) path.push({ lat, lng })
          })
        }
        if (toLoc.coordinates.lat && toLoc.coordinates.lng) path.push(toLoc.coordinates)

        if (path.length < 2) return

        const routeId = `route-${dId}-${legIdx}`
        routes.push({
          id: routeId,
          type: 'route',
          title: `${leg.from_name} → ${leg.to_name}`,
          dayId: dId,
          familyId: 'travel-group',
          tone: 'info',
          category: 'transit',
          originCoordinates: path[0],
          destinationLocationId: toLoc.id,
          path,
          stopLocationIds: [],
          durationSeconds: (leg.duration_minutes || 0) * 60,
          durationText: leg.duration_minutes ? `${Math.round(leg.duration_minutes)} min` : '',
          distanceMeters: (leg.distance_km || 0) * 1000,
          distanceText: leg.distance_km ? `${leg.distance_km.toFixed(1)} km` : '',
          linkedEntityKey: makeEntityKey('itineraryItem', `itin-${dId}-0`),
          simulationStartSlot: null,
          simulationEndSlot: null,
          simulationMilestones: [],
          note: `${leg.transport_mode || ''} · $${leg.cost_usd?.toFixed(0) || 0}`,
        })
      }
    })

    // Day-level cost → expense
    if (daySummary.daily_cost_usd > 0) {
      expenses.push({
        id: `expense-${dId}`,
        type: 'expense',
        title: `${daySummary.day_label?.replace(/_/g, ' ')} expenses`,
        dayId: dId,
        amount: daySummary.daily_cost_usd,
        payer: 'Group',
        split: 'Equal',
        settled: false,
        category: 'Day total',
        familyIds: ['travel-group'],
        note: '',
      })
    }
  })

  // Also process top-level map_pins
  ;(travelPlan.map_pins || []).forEach((pin) => {
    if (pin.lat && pin.lng && pin.name) {
      ensureLocation(pin.name, pin.lat, pin.lng, pin.category || 'attraction', {
        description: pin.description || '',
      })
    }
  })

  // Accommodation stub
  if (userRequest.accommodation_location) {
    stayItems.push({
      id: 'stay-main',
      type: 'stayItem',
      title: userRequest.accommodation_location,
      category: 'stay',
      note: '',
    })
  }

  // Page notes from the plan
  const pageNotes = {
    itinerary: travelPlan.destination_tips?.join('\n') || '',
    activities: travelPlan.cultural_notes?.join('\n') || '',
    expenses: travelPlan.total_cost_usd ? `Estimated total: $${travelPlan.total_cost_usd.toFixed(0)}` : '',
  }

  return {
    days,
    families,
    locations,
    routes,
    itineraryItems,
    meals,
    activities,
    stayItems,
    expenses,
    tasks,
    pageNotes,
    tripMeta: {
      title: travelPlan.trip_title || `${travelPlan.destination || 'Trip'} Command Center`,
      subtitle: travelPlan.travel_dates || '',
      commandName: travelPlan.trip_title || 'Trip Command Center',
    },
  }
}


const BACKEND = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_URL) || ''

function formatDistance(meters) {
  if (!meters || !Number.isFinite(meters)) return ''
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

function formatDuration(minutes) {
  if (!minutes || !Number.isFinite(minutes)) return ''
  if (minutes < 60) return `${Math.round(minutes)} min`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

/**
 * Fetch a driving route between two coordinate pairs via the backend.
 * Returns { path, distanceMeters, distanceText, durationSeconds, durationText, source }.
 */
async function fetchSingleRoute(origin, destination, mode = 'drive') {
  if (!origin?.lat || !origin?.lng || !destination?.lat || !destination?.lng) return null

  try {
    const res = await fetch(`${BACKEND}/api/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, mode }),
    })
    if (!res.ok) return null
    const data = await res.json()
    if (!data.success) return null

    const distanceMeters = (data.distance_km || 0) * 1000
    const durationSeconds = (data.duration_minutes || 0) * 60
    const path = (data.path_coordinates || []).map(([lng, lat]) => ({ lat, lng }))

    return {
      path: path.length >= 2 ? path : null,
      distanceMeters,
      distanceText: formatDistance(distanceMeters),
      durationSeconds,
      durationText: formatDuration(data.duration_minutes),
      source: data.source || 'unknown',
    }
  } catch {
    return null
  }
}

/**
 * Given a trip document patch (from planToTripDocument), calculate real driving
 * routes between consecutive locations within each day and enrich the routes
 * array with real path geometry and distance/duration data.
 *
 * This mutates the patch.routes and patch.locations in place.
 * Returns the enriched patch for convenience.
 */
export async function fetchRoutesForPlan(patch) {
  if (!patch?.locations?.length) return patch

  const locById = new Map(patch.locations.map(l => [l.id, l]))
  const geoLocations = patch.locations.filter(l => l.coordinates?.lat && l.coordinates?.lng)

  if (geoLocations.length < 2) return patch

  const dayGroups = new Map()
  for (const loc of geoLocations) {
    const linkedDay = [...(loc.linkedEntityKeys || [])]
      .map(k => {
        const act = patch.activities?.find(a => makeEntityKey('activity', a.id) === k)
        return act?.dayId
      })
      .find(Boolean)
    const day = linkedDay || 'all'
    if (!dayGroups.has(day)) dayGroups.set(day, [])
    dayGroups.get(day).push(loc)
  }

  const newRoutes = []

  for (const [dayId, locs] of dayGroups) {
    if (locs.length < 2) continue

    for (let i = 0; i < locs.length - 1; i++) {
      const from = locs[i]
      const to = locs[i + 1]
      const result = await fetchSingleRoute(from.coordinates, to.coordinates)

      const routeId = `route-calc-${dayId}-${i}`
      const route = {
        id: routeId,
        type: 'route',
        title: `${from.title} → ${to.title}`,
        dayId: dayId !== 'all' ? dayId : patch.days?.[0]?.id || 'day-1',
        familyId: 'travel-group',
        tone: 'info',
        category: 'transit',
        originCoordinates: from.coordinates,
        destinationLocationId: to.id,
        path: result?.path || [from.coordinates, to.coordinates],
        stopLocationIds: [],
        durationSeconds: result?.durationSeconds || 0,
        durationText: result?.durationText || '',
        distanceMeters: result?.distanceMeters || 0,
        distanceText: result?.distanceText || '',
        linkedEntityKey: '',
        simulationStartSlot: null,
        simulationEndSlot: null,
        simulationMilestones: [],
        note: result?.source ? `via ${result.source}` : '',
      }
      newRoutes.push(route)
    }
  }

  if (newRoutes.length) {
    const existingIds = new Set(patch.routes.map(r => r.id))
    for (const nr of newRoutes) {
      if (!existingIds.has(nr.id)) {
        patch.routes.push(nr)
      }
    }
  }

  return patch
}

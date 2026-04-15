import { DAYS as STATIC_DAYS, TIME_SLOTS, TRIP_META } from './tripData'

let _dynamicDaysRef = null
export function setTripModelDays(days) { _dynamicDaysRef = days }
function getActiveDays() { return (_dynamicDaysRef?.length ? _dynamicDaysRef : STATIC_DAYS) }

export const COLLECTION_BY_TYPE = {
  family: 'families',
  location: 'locations',
  route: 'routes',
  itineraryItem: 'itineraryItems',
  meal: 'meals',
  activity: 'activities',
  stayItem: 'stayItems',
  expense: 'expenses',
  task: 'tasks',
}

export const ENTITY_PAGE = {
  family: 'families',
  location: 'stay',
  route: 'itinerary',
  itineraryItem: 'itinerary',
  meal: 'meals',
  activity: 'activities',
  stayItem: 'stay',
  expense: 'expenses',
  task: 'itinerary',
}

const DEFAULT_SELECTION = null
export const TRIP_DOCUMENT_STORAGE_KEY = 'trip-command-center/v7-dynamic'
export const VIEWER_PROFILE_STORAGE_KEY = 'trip-command-center/viewer/v7-dynamic'
const LEGACY_TRIP_DOCUMENT_STORAGE_KEYS = [
  'trip-command-center/v6-clean',
  'trip-command-center/v5-clean',
  'trip-command-center/v4-public',
  'trip-command-center/v3-public',
  'trip-command-center/v2',
  'trip-command-center/v1',
]
const LEGACY_VIEWER_PROFILE_STORAGE_KEYS = [
  'trip-command-center/viewer/v6-clean',
  'trip-command-center/viewer/v5-clean',
  'trip-command-center/viewer/v4-public',
  'trip-command-center/viewer/v3-public',
  'trip-command-center/viewer',
]
const TIMELINE_HOURS_PER_SLOT = 24 / Math.max(TIME_SLOTS.length || 1, 1)

// ─── Entity key helpers ──────────────────────────────────────────────────────

export function makeEntityKey(type, id) {
  return `${type}:${id}`
}

export function parseEntityKey(key) {
  const [type, ...rest] = key.split(':')
  return { type, id: rest.join(':') }
}

export function getCollection(doc, type) {
  const collectionName = COLLECTION_BY_TYPE[type]
  return collectionName ? doc[collectionName] || [] : []
}

export function getEntityById(doc, type, id) {
  return getCollection(doc, type).find((item) => item.id === id) || null
}

export function getEntityBySelection(doc, selection) {
  if (!selection?.type || !selection?.id) return null
  return getEntityById(doc, selection.type, selection.id)
}

export function getEntityTitle(entity) {
  if (!entity) return 'No selection'
  return entity.title || entity.name || entity.label || entity.meal || entity.id
}

export function getDayMeta(dayId) {
  return getActiveDays().find((day) => day.id === dayId) || null
}

export function getSlotLabel(slotIndex) {
  const safeSlotIndex = Number.isFinite(slotIndex) ? Math.max(slotIndex, 0) : 0
  const dayIndex = Math.floor(safeSlotIndex / TIME_SLOTS.length)
  const slotIndexWithinDay = Math.floor(safeSlotIndex % TIME_SLOTS.length)
  const slot = TIME_SLOTS[slotIndexWithinDay]
  const day = getActiveDays()[dayIndex]
  if (!day) return `${slot}:00`

  const fractionalSlot = safeSlotIndex - Math.floor(safeSlotIndex)
  const baseHour = Number(slot) || 0
  const totalMinutes = Math.round((baseHour + fractionalSlot * 6) * 60)
  const hour24 = Math.floor(totalMinutes / 60) % 24
  const minute = totalMinutes % 60
  const meridiem = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 || 12

  return `${day.shortLabel} ${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${meridiem}`
}

export function getRouteSimulationWindow(doc, route) {
  if (!route) return { start: 0, end: 1 }

  if (route.linkedEntityKey) {
    const linked = parseEntityKey(route.linkedEntityKey)
    if (linked.type === 'itineraryItem') {
      const linkedItem = doc?.itineraryItems?.find((item) => item.id === linked.id)
      if (linkedItem && Number.isFinite(linkedItem.startSlot)) {
        const fallbackSpan = Number.isFinite(linkedItem.span) && linkedItem.span > 0 ? linkedItem.span : 1
        const span = getRouteDurationSlotSpan(route, fallbackSpan)
        return { start: linkedItem.startSlot, end: linkedItem.startSlot + span }
      }
    }
  }

  const start = Number.isFinite(route.simulationStartSlot) ? route.simulationStartSlot : 0
  const fallbackSpan =
    Number.isFinite(route.simulationEndSlot) && route.simulationEndSlot > start
      ? route.simulationEndSlot - start
      : 1
  const end = start + getRouteDurationSlotSpan(route, fallbackSpan)
  return { start, end }
}

export function getRouteDurationSlotSpan(route, fallbackSpan = 1) {
  const simulationStartSlot = Number(route?.simulationStartSlot)
  const simulationEndSlot = Number(route?.simulationEndSlot)
  if (
    Number.isFinite(simulationStartSlot) &&
    Number.isFinite(simulationEndSlot) &&
    simulationEndSlot > simulationStartSlot
  ) {
    return simulationEndSlot - simulationStartSlot
  }

  const durationSeconds = Number(route?.durationSeconds)
  if (Number.isFinite(durationSeconds) && durationSeconds > 0) {
    return durationSeconds / 3600 / TIMELINE_HOURS_PER_SLOT
  }
  return fallbackSpan
}

export function getItineraryItemEffectiveSpan(doc, item) {
  if (!item) return 1
  const fallbackSpan = Number.isFinite(item.span) && item.span > 0 ? item.span : 1
  if (!item.routeId) return fallbackSpan
  const route = doc?.routes?.find((candidate) => candidate.id === item.routeId)
  return getRouteDurationSlotSpan(route, fallbackSpan)
}

export function isEntityOnPage(entity, pageId) {
  if (!entity) return false
  if (entity.type === 'location') {
    return ['stay', 'meals', 'activities', 'itinerary'].includes(pageId)
  }
  return ENTITY_PAGE[entity.type] === pageId
}

// ─── Empty build functions (no dummy data) ───────────────────────────────────

function buildLocations() { return [] }
function buildFamilies() { return [] }
function buildItineraryItems() { return [] }
function buildMeals() { return [] }
function buildActivities() { return [] }
function buildStayItems() { return [] }
function buildExpenses() { return [] }
function buildTasks() { return [] }
function buildRoutes() { return [] }

// ─── Trip document creation ──────────────────────────────────────────────────

export function createInitialTripDocument() {
  return {
    selectedPage: 'pipeline',
    selection: DEFAULT_SELECTION,
    pageNotes: {
      itinerary: '',
      stay: '',
      meals: '',
      activities: '',
      expenses: '',
      families: '',
      pipeline: '',
    },
    pageNoteMeta: {},
    ui: {
      searchQuery: '',
      timeline: {
        mode: 'scenario',
        cursorSlot: 0,
      },
      map: {
        showRoutes: true,
        showFacilities: true,
        showTraffic: false,
        focusFamilyId: 'all',
        focusDayId: 'all',
      },
    },
    days: [],
    families: buildFamilies(),
    locations: buildLocations(),
    routes: synchronizeRoutePaths(buildRoutes(), buildLocations()),
    itineraryItems: buildItineraryItems(),
    meals: buildMeals(),
    activities: buildActivities(),
    stayItems: buildStayItems(),
    expenses: buildExpenses(),
    tasks: buildTasks(),
  }
}

export function synchronizeRoutePaths(routes = [], locations = []) {
  const locationById = new Map(locations.map((location) => [location.id, location]))

  return routes.map((route) => {
    if (!route.originCoordinates || !route.destinationLocationId) return route
    const destination = locationById.get(route.destinationLocationId)?.coordinates
    const stopPoints = (route.stopLocationIds || [])
      .map((locationId) => locationById.get(locationId)?.coordinates)
      .filter(Boolean)
    if (!destination) return route
    return {
      ...route,
      path: [route.originCoordinates, ...stopPoints, destination],
    }
  })
}

export function migrateLegacyState(raw) {
  return createInitialTripDocument()
}

export function getInitialTripDocument() {
  if (typeof window === 'undefined') return createInitialTripDocument()

  try {
    const rawCurrent = window.localStorage.getItem(TRIP_DOCUMENT_STORAGE_KEY)
    if (rawCurrent) {
      const parsed = JSON.parse(rawCurrent)
      if (parsed?.selection !== undefined) return parsed
    }
  } catch {
    return createInitialTripDocument()
  }

  return createInitialTripDocument()
}

export function clearLegacyTripStorage() {
  if (typeof window === 'undefined') return
  LEGACY_TRIP_DOCUMENT_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key))
  LEGACY_VIEWER_PROFILE_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key))
}

export function getLocationForEntity(doc, entity) {
  if (!entity) return null
  if (entity.type === 'location') return entity
  if (!entity.locationId) return null
  return getEntityById(doc, 'location', entity.locationId)
}

export function getTasksForEntity(doc, entity) {
  if (!entity) return []
  const entityKey = makeEntityKey(entity.type, entity.id)
  return (doc.tasks || []).filter((task) => {
    if (entity.taskIds?.includes(task.id)) return true
    return (task.linkedEntityKeys || []).includes(entityKey)
  })
}

export function getLinkedEntities(doc, entity) {
  if (!entity) return []

  const seen = new Set()
  const linked = []

  const pushEntity = (item) => {
    if (!item) return
    const key = makeEntityKey(item.type, item.id)
    if (key === makeEntityKey(entity.type, entity.id) || seen.has(key)) return
    seen.add(key)
    linked.push(item)
  }

  ;(entity.linkedEntityKeys || []).forEach((key) => {
    const ref = parseEntityKey(key)
    pushEntity(getEntityById(doc, ref.type, ref.id))
  })

  if (entity.locationId) {
    pushEntity(getEntityById(doc, 'location', entity.locationId))
  }

  getTasksForEntity(doc, entity).forEach(pushEntity)
  return linked
}

export function getEntitySummary(entity) {
  if (!entity) return ''
  if (entity.type === 'family') return `${entity.origin || ''} inbound, ${entity.headcount || ''}`
  if (entity.type === 'meal') return `${getDayMeta(entity.dayId)?.shortLabel || entity.dayId || ''} at ${entity.timeLabel || ''}`
  if (entity.type === 'activity') return entity.window || ''
  if (entity.type === 'location') return entity.address || ''
  if (entity.type === 'stayItem') return entity.category || ''
  if (entity.type === 'expense') return `${entity.payer || ''} · $${entity.amount || 0}`
  if (entity.type === 'itineraryItem') return getSlotLabel(entity.startSlot)
  if (entity.type === 'task') return entity.status || ''
  return ''
}

export function getSearchResults(doc, query) {
  if (!query?.trim()) return []
  const normalized = query.trim().toLowerCase()
  const types = ['family', 'meal', 'activity', 'location', 'stayItem', 'expense', 'itineraryItem', 'task']
  const items = types.flatMap((type) =>
    getCollection(doc, type).map((item) => ({
      ...item,
      type,
      searchText: [item.title, item.name, item.summary, item.note, item.address, item.description, item.backup]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
    })),
  )
  return items.filter((item) => item.searchText.includes(normalized)).slice(0, 8)
}

export function getTimelineContext(doc, overrideCursorSlot) {
  const cursorSlot = overrideCursorSlot ?? doc?.ui?.timeline?.cursorSlot ?? 0
  const itineraryItems = doc?.itineraryItems || []
  const meals = doc?.meals || []
  const activities = doc?.activities || []
  const tasks = doc?.tasks || []

  const liveEntities = [...itineraryItems, ...meals].filter((item) => {
    const span = getItineraryItemEffectiveSpan(doc, item)
    return cursorSlot >= item.startSlot && cursorSlot < item.startSlot + span
  })

  const nextEntities = [...itineraryItems, ...meals]
    .filter((item) => item.startSlot > cursorSlot)
    .sort((a, b) => a.startSlot - b.startSlot)
    .slice(0, 4)

  const prepSoon = nextEntities
    .flatMap((item) => getTasksForEntity(doc, item))
    .filter((task) => task.status !== 'done')
    .filter((task, index, array) => array.findIndex((candidate) => candidate.id === task.id) === index)
    .slice(0, 5)

  const riskWatch = [...activities, ...itineraryItems]
    .filter((item) => item.riskLevel === 'High' || item.status === 'Watch')
    .slice(0, 4)

  return {
    cursorSlot,
    cursorLabel: getSlotLabel(cursorSlot),
    liveEntities,
    nextEntities,
    prepSoon,
    riskWatch,
  }
}

export function getDependencyPrompts(doc, entity) {
  const tasks = getTasksForEntity(doc, entity).filter((task) => task.status !== 'done')
  return tasks.slice(0, 3).map((task) => ({
    id: `prompt-${entity.type}-${entity.id}-${task.id}`,
    label: task.title,
    reason: entity.type === 'activity'
      ? `${getEntityTitle(entity)} depends on this before go-time.`
      : 'This is still unresolved and is linked to the selected item.',
  }))
}

export function getRouteForEntity(doc, entity) {
  if (!entity) return null
  if (entity.routeId) return getEntityById(doc, 'route', entity.routeId)
  const entityKey = makeEntityKey(entity.type, entity.id)
  const directRoute = (doc.routes || []).find((route) => route.linkedEntityKey === entityKey)
  if (directRoute) return directRoute

  for (const linkedKey of entity.linkedEntityKeys || []) {
    const linkedRoute = (doc.routes || []).find((route) => route.linkedEntityKey === linkedKey)
    if (linkedRoute) return linkedRoute
  }

  return null
}

export function updateEntityInCollection(collection, id, updater) {
  return collection.map((item) => (item.id === id ? updater(item) : item))
}

export function projectTripDocument(doc, visibilityMode = 'public') {
  return doc
}

export function getSelectablePageEntities(doc, pageId) {
  switch (pageId) {
    case 'itinerary':
      return [...(doc.activities || []), ...(doc.itineraryItems || [])]
    case 'stay':
      return [...(doc.stayItems || []), ...(doc.locations || []).filter((l) => l.category === 'stay')]
    case 'meals':
      return doc.meals || []
    case 'activities':
      return doc.activities || []
    case 'expenses':
      return doc.expenses || []
    case 'families':
      return doc.families || []
    default:
      return []
  }
}

export function ensureSelectionForPage(doc, pageId) {
  const selected = getEntityBySelection(doc, doc.selection)
  if (selected && isEntityOnPage(selected, pageId)) return doc.selection
  const fallback = getSelectablePageEntities(doc, pageId)[0]
  return fallback ? { type: fallback.type, id: fallback.id } : DEFAULT_SELECTION
}

export function getTasksByFamily(doc, familyId) {
  return (doc.tasks || []).filter((task) => task.ownerFamilyId === familyId)
}

export function getFamilyReadiness(doc, familyId) {
  const tasks = getTasksByFamily(doc, familyId)
  if (!tasks.length) return 100
  const doneCount = tasks.filter((task) => task.status === 'done').length
  return Math.round((doneCount / tasks.length) * 100)
}

export function getTasksForDay(doc, dayId) {
  return (doc.tasks || []).filter((task) => task.dayId === dayId)
}

export function getPageNote(doc, pageId) {
  return (doc.pageNotes || {})[pageId] || ''
}

export function getFamilyFilterOptions(doc) {
  return [
    { id: 'all', label: 'All Families' },
    ...(doc.families || []).map((family) => ({ id: family.id, label: family.title })),
  ]
}

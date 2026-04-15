/**
 * LLM Brain — OpenAI integration with trip-context awareness.
 *
 * The OpenAI client is called directly from the browser using the VITE_OPENAI_API_KEY.
 * For production, proxy calls through the Flask backend at /api/chat to keep the key
 * server-side (see backend/app.py).
 */

const OPENAI_API_KEY = import.meta.env.VITE_OPENAI_API_KEY
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || ''
const MODEL = 'gpt-4o'

// ─── Trip context builder ─────────────────────────────────────────────────────

export function buildTripContext(doc) {
  if (!doc) return ''

  const families = (doc.families || []).map(f => `  • ${f.title} (from ${f.origin || '?'})`).join('\n')

  const locations = (doc.locations || [])
    .filter(l => l.category !== 'logistics')
    .map(l => `  • ${l.title} [${l.category}]${l.address ? ` — ${l.address}` : ''}`)
    .join('\n')

  const meals = (doc.meals || []).map(m =>
    `  • ${m.title} on ${m.dayId || '?'} at ${m.slotLabel || '?'} (${m.restaurant || 'TBD'})`
  ).join('\n')

  const activities = (doc.activities || []).map(a =>
    `  • ${a.title} on ${a.dayId || '?'} — ${a.note || ''}`
  ).join('\n')

  const expenses = (doc.expenses || [])
  const totalExpense = expenses.reduce((s, e) => s + (e.amount || 0), 0)

  const tasks = (doc.tasks || []).filter(t => t.status !== 'done').map(t => `  • [${t.status}] ${t.title}`).join('\n')

  if (!families && !locations && !meals && !activities) return ''

  return `
TRIP OVERVIEW
======================================================

FAMILIES (${(doc.families || []).length}):
${families || '  (none)'}

KEY LOCATIONS:
${locations || '  (none)'}

MEALS:
${meals || '  (none)'}

ACTIVITIES:
${activities || '  (none)'}

EXPENSES: ${expenses.length} entries, total ~$${totalExpense.toFixed(0)}

OPEN TASKS:
${tasks || '  (all clear)'}
`.trim()
}

// ─── System prompt ────────────────────────────────────────────────────────────

function buildSystemPrompt(tripContext) {
  return `You are the AI Brain for a travel command center — a Palantir-style situation dashboard for trip planning and logistics.

Your role: tactical advisor, trip analyst, and logistics expert. Answer questions about trips, suggest improvements, analyse expenses, generate packing lists, recommend restaurants, estimate drive times, or help with any travel-related decision.

Keep responses concise and focused. Use bullet points when listing items. Avoid fluff. The users are looking at a dark ops-style dashboard and expect sharp, actionable intel.

Current trip document:
${tripContext}`
}

// ─── API call ─────────────────────────────────────────────────────────────────

/**
 * Send a chat message and get a streamed or non-streamed response.
 * @param {Array<{role:string,content:string}>} messages - Full conversation history
 * @param {string} tripContext - Serialised trip summary from buildTripContext()
 * @param {function} onChunk - Called with each text chunk during streaming
 * @returns {Promise<string>} - Full assistant response
 */
export async function sendChatMessage(messages, tripContext, onChunk) {
  const systemPrompt = buildSystemPrompt(tripContext)

  // Prefer backend proxy; fall back to direct OpenAI call
  const useBackend = Boolean(BACKEND_URL)

  if (useBackend) {
    return sendViaBackend(messages, systemPrompt, onChunk)
  }

  return sendViaOpenAI(messages, systemPrompt, onChunk)
}

async function sendViaBackend(messages, systemPrompt, onChunk) {
  const res = await fetch(`${BACKEND_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, system: systemPrompt, stream: Boolean(onChunk) }),
  })
  if (!res.ok) throw new Error(`Backend chat error: ${res.status}`)

  if (onChunk) {
    return readStreamedResponse(res, onChunk)
  }

  const data = await res.json()
  return data.content || ''
}

async function sendViaOpenAI(messages, systemPrompt, onChunk) {
  if (!OPENAI_API_KEY) throw new Error('Missing VITE_OPENAI_API_KEY')

  const body = {
    model: MODEL,
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    stream: Boolean(onChunk),
    max_tokens: 1024,
    temperature: 0.7,
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`OpenAI ${res.status}: ${errText}`)
  }

  if (onChunk) {
    return readStreamedResponse(res, onChunk)
  }

  const data = await res.json()
  return data.choices?.[0]?.message?.content || ''
}

async function readStreamedResponse(res, onChunk) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const text = decoder.decode(value)
    const lines = text.split('\n').filter(l => l.startsWith('data: '))
    for (const line of lines) {
      const payload = line.slice(6).trim()
      if (payload === '[DONE]') continue
      try {
        const parsed = JSON.parse(payload)
        const chunk = parsed.choices?.[0]?.delta?.content || ''
        if (chunk) { full += chunk; onChunk(chunk) }
      } catch { /* ignore parse errors on partial chunks */ }
    }
  }

  return full
}

// ─── Quick-action prompts ─────────────────────────────────────────────────────

export const QUICK_PROMPTS = [
  { id: 'summary',    label: 'Trip summary',    text: 'Give me a quick situation report on the current trip: key logistics, potential risks, and any open items I should resolve before departure.' },
  { id: 'packing',    label: 'Packing list',    text: 'Generate a comprehensive packing list based on the trip details and destination.' },
  { id: 'expenses',   label: 'Expense split',   text: 'Analyse the expenses and suggest how to split costs fairly between all travelers.' },
  { id: 'risks',      label: 'Risk assessment', text: 'What are the top 3-5 risks for this trip (weather, traffic, logistics) and how should we mitigate them?' },
  { id: 'tips',       label: 'Destination tips', text: 'What are the must-see spots and local tips for our destination?' },
  { id: 'itinerary',  label: 'Plan my day',     text: 'Help me plan an optimal day-by-day schedule for this trip.' },
]

/**
 * PipelinePage — AI Travel Planning Pipeline UI
 * Upload documents, submit travel requests, monitor agent progress,
 * preview itineraries, and download HTML/PDF exports.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Brain,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  FileText,
  Globe,
  Loader2,
  MapPin,
  Plane,
  Plus,
  RefreshCw,
  Star,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react'

const BACKEND = import.meta.env.VITE_BACKEND_URL || ''

const INTEREST_OPTIONS = [
  'culture', 'food', 'nature', 'adventure', 'history',
  'shopping', 'nightlife', 'temples', 'museums', 'beaches',
  'markets', 'photography', 'family', 'relaxation',
]

const BUDGET_TIERS = [
  { id: 'budget', label: 'Budget', icon: '$' },
  { id: 'mid_range', label: 'Mid-range', icon: '$$' },
  { id: 'luxury', label: 'Luxury', icon: '$$$' },
]

const TRANSPORT_MODES = [
  { id: 'walking', label: 'Walking' },
  { id: 'public_transit', label: 'Public Transit' },
  { id: 'taxi', label: 'Taxi / Ride-hail' },
  { id: 'rental_car', label: 'Rental Car' },
]

const AGENT_LABELS = {
  embedding: 'Embedding Agent',
  central_command: 'Central Command',
  data_control: 'Data Control',
  retriever: 'Retriever Agent',
  assignment: 'Assignment Agent',
  optimizer: 'Optimization Agent',
  aggregator: 'Aggregator Agent',
  export: 'Export Module',
}

const AGENT_ORDER = ['embedding', 'central_command', 'retriever', 'assignment', 'optimizer', 'aggregator', 'export']


function cn(...classes) {
  return classes.filter(Boolean).join(' ')
}


function StatusPill({ status }) {
  const styles = {
    pending: 'bg-[#8B949E]/15 text-[#8B949E]',
    running: 'bg-[#58A6FF]/15 text-[#58A6FF] animate-pulse',
    completed: 'bg-[#3FB950]/15 text-[#3FB950]',
    failed: 'bg-[#F85149]/15 text-[#F85149]',
  }
  return (
    <span className={cn('rounded px-2 py-0.5 text-[9px] font-black uppercase tracking-wider', styles[status] || styles.pending)}>
      {status}
    </span>
  )
}


function FileDropZone({ files, onFilesChange, uploading }) {
  const inputRef = useRef(null)
  const [dragOver, setDragOver] = useState(false)

  const handleDrop = useCallback((e) => {
    e.preventDefault()
    setDragOver(false)
    const dropped = Array.from(e.dataTransfer.files).filter(
      f => f.name.match(/\.(pdf|docx|doc)$/i)
    )
    if (dropped.length) onFilesChange(prev => [...prev, ...dropped])
  }, [onFilesChange])

  const handleSelect = useCallback((e) => {
    const selected = Array.from(e.target.files)
    if (selected.length) onFilesChange(prev => [...prev, ...selected])
  }, [onFilesChange])

  return (
    <div
      className={cn(
        'relative rounded border-2 border-dashed p-6 text-center transition-colors',
        dragOver ? 'border-[#58A6FF] bg-[#58A6FF]/08' : 'border-[#30363D] bg-[#0d1117]',
        uploading && 'pointer-events-none opacity-50',
      )}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <input ref={inputRef} type="file" accept=".pdf,.docx,.doc" multiple className="hidden" onChange={handleSelect} />
      <Upload size={28} className="mx-auto mb-2 text-[#8B949E]" />
      <p className="text-[11px] text-[#8B949E]">
        Drag & drop PDF or DOCX files here, or{' '}
        <button type="button" onClick={() => inputRef.current?.click()} className="text-[#58A6FF] underline">browse</button>
      </p>
      <p className="mt-1 text-[9px] text-[#8B949E]/60">Supports English, Thai, Chinese documents</p>

      {files.length > 0 && (
        <div className="mt-3 space-y-1">
          {files.map((f, i) => (
            <div key={i} className="flex items-center justify-between rounded bg-[#161B22] px-3 py-1.5">
              <div className="flex items-center gap-2">
                <FileText size={12} className="text-[#58A6FF]" />
                <span className="text-[10px] text-[#C9D1D9]">{f.name}</span>
                <span className="text-[9px] text-[#8B949E]">({(f.size / 1024).toFixed(0)} KB)</span>
              </div>
              <button type="button" onClick={() => onFilesChange(prev => prev.filter((_, j) => j !== i))} className="text-[#8B949E] hover:text-[#F85149]">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}


function AgentProgressTracker({ currentAgent, status, progressLog }) {
  const [expanded, setExpanded] = useState(false)

  const currentIdx = AGENT_ORDER.indexOf(currentAgent)

  return (
    <div className="rounded border border-[#30363D] bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-[#30363D] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Brain size={14} className="text-[#3FB950]" />
          <span className="text-[10px] font-black uppercase tracking-wider text-[#C9D1D9]">Agent Pipeline</span>
          <StatusPill status={status} />
        </div>
        <button type="button" onClick={() => setExpanded(v => !v)} className="text-[#8B949E] hover:text-[#C9D1D9]">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      </div>

      <div className="flex gap-1 px-4 py-3">
        {AGENT_ORDER.map((agent, i) => {
          let bg = 'bg-[#30363D]'
          if (status === 'completed') bg = 'bg-[#3FB950]'
          else if (status === 'failed' && i <= currentIdx) bg = i === currentIdx ? 'bg-[#F85149]' : 'bg-[#3FB950]'
          else if (i < currentIdx) bg = 'bg-[#3FB950]'
          else if (i === currentIdx) bg = 'bg-[#58A6FF] animate-pulse'

          return (
            <div key={agent} className="flex flex-1 flex-col items-center gap-1">
              <div className={cn('h-2 w-full rounded-full transition-colors', bg)} />
              <span className="text-[7px] font-bold uppercase tracking-wider text-[#8B949E]">
                {AGENT_LABELS[agent]?.split(' ')[0] || agent}
              </span>
            </div>
          )
        })}
      </div>

      {expanded && progressLog.length > 0 && (
        <div className="max-h-40 overflow-y-auto border-t border-[#30363D] px-4 py-2 font-mono text-[9px] text-[#8B949E]">
          {progressLog.map((log, i) => (
            <div key={i} className="py-0.5">
              <span className="text-[#58A6FF]">[{i + 1}]</span> {log}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}


function ItineraryPreview({ travelPlan }) {
  const [expandedDay, setExpandedDay] = useState(null)

  if (!travelPlan) return null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[12px] font-black uppercase tracking-wider text-[#C9D1D9]">{travelPlan.trip_title}</h3>
        <span className="text-[10px] text-[#8B949E]">
          Total: <span className="font-bold text-[#3FB950]">${travelPlan.total_cost_usd?.toFixed(0)}</span>
        </span>
      </div>

      {(travelPlan.day_summaries || []).map((day, i) => (
        <div key={i} className="rounded border border-[#30363D] bg-[#0d1117]">
          <button
            type="button"
            onClick={() => setExpandedDay(expandedDay === i ? null : i)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-[#161B22]"
          >
            <div className="flex items-center gap-2">
              <Calendar size={12} className="text-[#58A6FF]" />
              <span className="text-[10px] font-bold uppercase text-[#C9D1D9]">
                {day.day_label?.replace('_', ' ')}
              </span>
              <span className="text-[9px] text-[#8B949E]">
                {day.attractions?.length || 0} attractions
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-[#3FB950]">${day.daily_cost_usd?.toFixed(0) || 0}</span>
              {expandedDay === i ? <ChevronDown size={12} className="text-[#8B949E]" /> : <ChevronRight size={12} className="text-[#8B949E]" />}
            </div>
          </button>

          {expandedDay === i && (
            <div className="border-t border-[#30363D] px-4 py-3 space-y-2">
              {day.narrative && (
                <p className="text-[10px] italic text-[#8B949E] border-l-2 border-[#58A6FF] pl-3">{day.narrative}</p>
              )}

              {(day.schedule || []).map((block, j) => (
                <div key={j} className="flex items-center gap-3">
                  <span className="w-24 text-[9px] font-mono text-[#8B949E]">{block.time_start} – {block.time_end}</span>
                  <span className={cn(
                    'rounded px-1.5 py-0.5 text-[8px] font-bold uppercase',
                    block.activity_type === 'visit' ? 'bg-[#3FB950]/15 text-[#3FB950]' :
                    block.activity_type === 'travel' ? 'bg-[#58A6FF]/15 text-[#58A6FF]' :
                    block.activity_type === 'meal' ? 'bg-[#D29922]/15 text-[#D29922]' :
                    'bg-[#8B949E]/15 text-[#8B949E]'
                  )}>
                    {block.activity_type}
                  </span>
                  <span className="flex-1 text-[10px] text-[#C9D1D9]">{block.location_name}</span>
                  {block.notes && <span className="text-[9px] text-[#8B949E]">{block.notes}</span>}
                </div>
              ))}

              {(day.attractions || []).map((attr, k) => (
                <div key={k} className="flex items-start gap-2 rounded bg-[#161B22] p-2">
                  <Star size={10} className="mt-0.5 text-[#D29922]" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-[#C9D1D9]">{attr.name}</span>
                      <span className="text-[8px] text-[#8B949E] uppercase">{attr.category}</span>
                    </div>
                    {attr.description && (
                      <p className="mt-0.5 text-[9px] text-[#8B949E]">{attr.description.slice(0, 120)}{attr.description.length > 120 ? '...' : ''}</p>
                    )}
                    <div className="mt-1 flex gap-3 text-[8px] text-[#8B949E]">
                      <span><Clock size={8} className="inline" /> {attr.visit_duration_hours}h</span>
                      <span><DollarSign size={8} className="inline" /> ${attr.estimated_cost_usd?.toFixed(0) || 0}</span>
                      {attr.latitude !== 0 && <span><MapPin size={8} className="inline" /> {attr.latitude?.toFixed(4)}, {attr.longitude?.toFixed(4)}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}

      {travelPlan.warnings?.length > 0 && (
        <div className="rounded border border-[#F85149]/30 bg-[#F85149]/08 px-3 py-2">
          <p className="text-[9px] font-bold uppercase text-[#F85149]">Warnings</p>
          {travelPlan.warnings.map((w, i) => (
            <p key={i} className="text-[9px] text-[#F85149]/80">{w}</p>
          ))}
        </div>
      )}
    </div>
  )
}


export default function PipelinePage({ onPlanReady }) {
  const [files, setFiles] = useState([])
  const [sessionId, setSessionId] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null)

  const [destination, setDestination] = useState('')
  const [numDays, setNumDays] = useState(3)
  const [numTravelers, setNumTravelers] = useState(2)
  const [budget, setBudget] = useState('mid_range')
  const [transport, setTransport] = useState('public_transit')
  const [interests, setInterests] = useState(['culture', 'food', 'nature'])
  const [language, setLanguage] = useState('en')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const [pipelineStatus, setPipelineStatus] = useState('')
  const [currentAgent, setCurrentAgent] = useState('')
  const [progressLog, setProgressLog] = useState([])
  const [travelPlan, setTravelPlan] = useState(null)
  const [exportUrls, setExportUrls] = useState({})
  const [appliedToDashboard, setAppliedToDashboard] = useState(false)

  const pollRef = useRef(null)
  const requestRef = useRef({})

  const toggleInterest = (i) => {
    setInterests(prev =>
      prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]
    )
  }

  const handleUpload = useCallback(async () => {
    if (!files.length) return
    setUploading(true)
    setUploadResult(null)

    const formData = new FormData()
    files.forEach(f => formData.append('file', f))

    try {
      const res = await fetch(`${BACKEND}/api/upload`, { method: 'POST', body: formData })
      const data = await res.json()
      if (res.ok) {
        setSessionId(data.session_id)
        setUploadResult(data)

        if (data.extracted) {
          const ex = data.extracted
          if (ex.destination) setDestination(ex.destination + (ex.country ? `, ${ex.country}` : ''))
          if (ex.num_days) setNumDays(ex.num_days)
          if (ex.num_travelers) setNumTravelers(ex.num_travelers)
          if (ex.budget_tier) setBudget(ex.budget_tier)
          if (ex.transport_preference) setTransport(ex.transport_preference)
          if (ex.language) setLanguage(ex.language)
          if (ex.travel_dates_start) setStartDate(ex.travel_dates_start)
          if (ex.travel_dates_end) setEndDate(ex.travel_dates_end)
          if (ex.interests?.length) setInterests(ex.interests)
        }
      } else {
        setUploadResult({ error: data.error || 'Upload failed' })
      }
    } catch (err) {
      setUploadResult({ error: err.message })
    } finally {
      setUploading(false)
    }
  }, [files])

  const handleStartPipeline = useCallback(async () => {
    if (!destination.trim()) return

    const sid = sessionId || crypto.randomUUID()
    if (!sessionId) setSessionId(sid)

    requestRef.current = {
      destination,
      num_days: numDays,
      num_travelers: numTravelers,
      budget_tier: budget,
      interests: [...interests],
      transport_preference: transport,
      language,
      travel_dates_start: startDate || undefined,
      travel_dates_end: endDate || undefined,
    }

    setPipelineStatus('running')
    setProgressLog([])
    setTravelPlan(null)
    setExportUrls({})

    try {
      const res = await fetch(`${BACKEND}/api/session/${sid}/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination,
          num_days: numDays,
          num_travelers: numTravelers,
          budget_tier: budget,
          interests,
          transport_preference: transport,
          language,
          travel_dates_start: startDate || undefined,
          travel_dates_end: endDate || undefined,
        }),
      })

      if (!res.ok) {
        const err = await res.json()
        setPipelineStatus('failed')
        setProgressLog([err.error || 'Failed to start pipeline'])
        return
      }

      startPolling(sid)
    } catch (err) {
      setPipelineStatus('failed')
      setProgressLog([err.message])
    }
  }, [destination, numDays, numTravelers, budget, interests, transport, language, startDate, endDate, sessionId])

  const startPolling = useCallback((sid) => {
    if (pollRef.current) clearInterval(pollRef.current)

    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${BACKEND}/api/session/${sid}/status`)
        const data = await res.json()

        setPipelineStatus(data.pipeline_status || 'unknown')
        setCurrentAgent(data.current_agent || '')
        setProgressLog(data.progress_log || [])

        if (data.pipeline_status === 'completed' || data.pipeline_status === 'failed') {
          clearInterval(pollRef.current)
          pollRef.current = null

          if (data.pipeline_status === 'completed') {
            const itRes = await fetch(`${BACKEND}/api/session/${sid}/itinerary`)
            const itData = await itRes.json()
            const plan = itData.travel_plan || null
            setTravelPlan(plan)
            setExportUrls(itData.export_urls || {})

            if (plan && onPlanReady) {
              onPlanReady(plan, requestRef.current)
              setAppliedToDashboard(true)
            }
          }
        }
      } catch {
        /* polling error — keep trying */
      }
    }, 2000)
  }, [])

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  const isRunning = pipelineStatus === 'running'

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#0d1117] px-6 py-5">
      <div className="mx-auto w-full max-w-3xl space-y-5">

        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-[#3FB950]/30 bg-[#3FB950]/10">
            <Zap size={16} className="text-[#3FB950]" />
          </div>
          <div>
            <h1 className="text-[13px] font-black uppercase tracking-[0.18em] text-[#C9D1D9]">AI Travel Planner</h1>
            <p className="text-[9px] text-[#8B949E]">Multi-agent pipeline — upload docs, get optimized itineraries</p>
          </div>
        </div>

        {/* Step 1: Upload */}
        <section className="rounded border border-[#30363D] bg-[#161B22] p-4">
          <h2 className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#8B949E]">
            <Upload size={12} /> Step 1 — Upload Documents <span className="font-normal text-[#8B949E]/60">(optional)</span>
          </h2>
          <FileDropZone files={files} onFilesChange={setFiles} uploading={uploading} />
          {files.length > 0 && !uploadResult && (
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading}
              className="mt-3 rounded border border-[#58A6FF]/40 bg-[#58A6FF]/10 px-4 py-2 text-[10px] font-bold text-[#58A6FF] hover:bg-[#58A6FF]/20 disabled:opacity-40"
            >
              {uploading ? <><Loader2 size={12} className="mr-1 inline animate-spin" /> Processing...</> : 'Upload & Process'}
            </button>
          )}
          {uploadResult && (
            <div className="mt-2 space-y-1.5">
              <div className={cn('rounded px-3 py-2 text-[10px]', uploadResult.error ? 'border border-[#F85149]/30 bg-[#F85149]/08 text-[#F85149]' : 'border border-[#3FB950]/30 bg-[#3FB950]/08 text-[#3FB950]')}>
                {uploadResult.error || `${uploadResult.total_chunks} chunks from ${uploadResult.files?.length} file(s) processed`}
              </div>
              {uploadResult.warning && (
                <div className="rounded border border-[#D29922]/30 bg-[#D29922]/08 px-3 py-2 text-[9px] text-[#D29922]">
                  {uploadResult.warning}
                </div>
              )}
              {uploadResult.extracted?.destination && (
                <div className="rounded border border-[#58A6FF]/30 bg-[#58A6FF]/08 px-3 py-2 text-[10px] text-[#58A6FF]">
                  <span className="font-bold">Auto-filled from document:</span>{' '}
                  {uploadResult.extracted.destination}
                  {uploadResult.extracted.country ? `, ${uploadResult.extracted.country}` : ''}
                  {uploadResult.extracted.num_days ? ` / ${uploadResult.extracted.num_days} days` : ''}
                  {uploadResult.extracted.num_travelers ? ` / ${uploadResult.extracted.num_travelers} travelers` : ''}
                  {uploadResult.extracted.travel_dates_start ? ` / ${uploadResult.extracted.travel_dates_start}` : ''}
                  {uploadResult.extracted.interests?.length ? ` / ${uploadResult.extracted.interests.join(', ')}` : ''}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Step 2: Travel Request Form */}
        <section className="rounded border border-[#30363D] bg-[#161B22] p-4">
          <h2 className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#8B949E]">
            <Globe size={12} /> Step 2 — Travel Request
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Destination *</label>
              <input
                type="text"
                value={destination}
                onChange={e => setDestination(e.target.value)}
                placeholder="e.g. Bangkok, Kyoto, Barcelona..."
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] placeholder-[#8B949E]/40 outline-none focus:border-[#58A6FF]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Days</label>
              <input
                type="number"
                min={1}
                max={30}
                value={numDays}
                onChange={e => setNumDays(parseInt(e.target.value) || 3)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Travelers</label>
              <input
                type="number"
                min={1}
                max={50}
                value={numTravelers}
                onChange={e => setNumTravelers(parseInt(e.target.value) || 2)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Budget</label>
              <div className="flex gap-1.5">
                {BUDGET_TIERS.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBudget(b.id)}
                    className={cn(
                      'flex-1 rounded border px-2 py-1.5 text-[9px] font-bold transition-colors',
                      budget === b.id
                        ? 'border-[#58A6FF] bg-[#58A6FF]/15 text-[#58A6FF]'
                        : 'border-[#30363D] text-[#8B949E] hover:border-[#58A6FF]/40',
                    )}
                  >
                    {b.icon} {b.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Transport</label>
              <select
                value={transport}
                onChange={e => setTransport(e.target.value)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              >
                {TRANSPORT_MODES.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Language</label>
              <select
                value={language}
                onChange={e => setLanguage(e.target.value)}
                className="w-full rounded border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] outline-none focus:border-[#58A6FF]"
              >
                <option value="en">English</option>
                <option value="th">Thai</option>
                <option value="zh">Chinese</option>
              </select>
            </div>

            <div className="col-span-2">
              <label className="mb-1 block text-[9px] font-bold uppercase text-[#8B949E]">Interests</label>
              <div className="flex flex-wrap gap-1.5">
                {INTEREST_OPTIONS.map(i => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => toggleInterest(i)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[9px] font-bold capitalize transition-colors',
                      interests.includes(i)
                        ? 'border-[#3FB950]/60 bg-[#3FB950]/12 text-[#3FB950]'
                        : 'border-[#30363D] text-[#8B949E] hover:border-[#3FB950]/30',
                    )}
                  >
                    {i}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartPipeline}
            disabled={!destination.trim() || isRunning}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded border border-[#3FB950]/50 bg-[#3FB950]/12 px-4 py-2.5 text-[11px] font-black uppercase tracking-wider text-[#3FB950] transition-colors hover:bg-[#3FB950]/20 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isRunning ? (
              <><Loader2 size={14} className="animate-spin" /> Pipeline Running...</>
            ) : (
              <><Zap size={14} /> Generate Itinerary</>
            )}
          </button>
        </section>

        {/* Step 3: Pipeline Progress */}
        {pipelineStatus && (
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#8B949E]">
              <Brain size={12} /> Step 3 — Agent Pipeline
            </h2>
            <AgentProgressTracker
              currentAgent={currentAgent}
              status={pipelineStatus}
              progressLog={progressLog}
            />
          </section>
        )}

        {/* Step 4: Itinerary Preview */}
        {travelPlan && (
          <section className="rounded border border-[#30363D] bg-[#161B22] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-[#8B949E]">
                <MapPin size={12} /> Step 4 — Your Itinerary
              </h2>
              <div className="flex gap-2">
                {exportUrls.html_url && (
                  <a
                    href={`${BACKEND}${exportUrls.html_url}`}
                    download
                    className="flex items-center gap-1.5 rounded border border-[#58A6FF]/40 bg-[#58A6FF]/10 px-3 py-1.5 text-[9px] font-bold text-[#58A6FF] hover:bg-[#58A6FF]/20"
                  >
                    <Download size={10} /> HTML
                  </a>
                )}
                {exportUrls.pdf_url && (
                  <a
                    href={`${BACKEND}${exportUrls.pdf_url}`}
                    download
                    className="flex items-center gap-1.5 rounded border border-[#3FB950]/40 bg-[#3FB950]/10 px-3 py-1.5 text-[9px] font-bold text-[#3FB950] hover:bg-[#3FB950]/20"
                  >
                    <Download size={10} /> PDF
                  </a>
                )}
              </div>
            </div>
            <ItineraryPreview travelPlan={travelPlan} />
          </section>
        )}

        {/* Dashboard Integration */}
        {travelPlan && (
          <section className="rounded border border-[#3FB950]/30 bg-[#3FB950]/08 p-4">
            {appliedToDashboard ? (
              <div className="flex items-center gap-3">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#3FB950]/20">
                  <Zap size={14} className="text-[#3FB950]" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-[#3FB950]">Itinerary loaded to dashboard</p>
                  <p className="text-[9px] text-[#8B949E]">
                    Your itinerary data is now available on the Map, Itinerary Board, Meals, Activities, and Expenses pages.
                    Use the sidebar to navigate.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold text-[#C9D1D9]">Load to Dashboard</p>
                  <p className="text-[9px] text-[#8B949E]">Push this itinerary to the map, timeline, meals, and expenses pages</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (onPlanReady) {
                      onPlanReady(travelPlan, requestRef.current)
                      setAppliedToDashboard(true)
                    }
                  }}
                  className="flex items-center gap-1.5 rounded border border-[#3FB950]/50 bg-[#3FB950]/12 px-4 py-2 text-[10px] font-black uppercase tracking-wider text-[#3FB950] hover:bg-[#3FB950]/20"
                >
                  <Zap size={12} /> Apply to Dashboard
                </button>
              </div>
            )}
          </section>
        )}

        {/* Tips */}
        {travelPlan && (travelPlan.cultural_notes?.length > 0 || travelPlan.destination_tips?.length > 0) && (
          <section className="rounded border border-[#30363D] bg-[#161B22] p-4 space-y-2">
            {travelPlan.destination_tips?.length > 0 && (
              <div>
                <h3 className="text-[10px] font-bold uppercase text-[#58A6FF]">Transport & Tips</h3>
                {travelPlan.destination_tips.map((t, i) => (
                  <p key={i} className="text-[10px] text-[#8B949E]">→ {t}</p>
                ))}
              </div>
            )}
            {travelPlan.cultural_notes?.length > 0 && (
              <div>
                <h3 className="text-[10px] font-bold uppercase text-[#D29922]">Cultural Notes</h3>
                {travelPlan.cultural_notes.map((n, i) => (
                  <p key={i} className="text-[10px] text-[#8B949E]">→ {n}</p>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="h-6" />
      </div>
    </div>
  )
}

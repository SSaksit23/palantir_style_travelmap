/**
 * AI Brain Panel — Palantir-style chat interface powered by OpenAI GPT-4o.
 * Floats as a slide-in panel anchored to the bottom-right of the dashboard.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Brain, ChevronDown, RotateCcw, Send, X, Zap } from 'lucide-react'
import { buildTripContext, QUICK_PROMPTS, sendChatMessage } from './llm'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function cn(...classes) {
  return classes.filter(Boolean).join(' ')
}

function formatTime(date) {
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function MessageBubble({ message }) {
  const isUser = message.role === 'user'
  const isSystem = message.role === 'system'

  if (isSystem) {
    return (
      <div className="my-1 flex items-center gap-2 px-1">
        <div className="h-px flex-1 bg-[#30363D]" />
        <span className="text-[9px] font-black uppercase tracking-[0.18em] text-[#8B949E]">{message.content}</span>
        <div className="h-px flex-1 bg-[#30363D]" />
      </div>
    )
  }

  return (
    <div className={cn('group flex gap-2', isUser ? 'flex-row-reverse' : 'flex-row')}>
      {/* Avatar */}
      <div className={cn(
        'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-[9px] font-black',
        isUser
          ? 'bg-[#58A6FF]/20 text-[#58A6FF]'
          : 'bg-[#3FB950]/15 text-[#3FB950]',
      )}>
        {isUser ? 'YOU' : <Brain size={12} />}
      </div>

      {/* Content */}
      <div className={cn('flex max-w-[85%] flex-col gap-1', isUser ? 'items-end' : 'items-start')}>
        <div className={cn(
          'rounded-[2px] px-3 py-2 text-[11px] leading-relaxed',
          isUser
            ? 'border border-[#58A6FF]/25 bg-[#58A6FF]/10 text-[#C9D1D9]'
            : 'border border-[#30363D] bg-[#161B22] text-[#C9D1D9]',
          message.isStreaming && 'animate-pulse',
        )}>
          {message.content || <span className="text-[#8B949E]">Thinking…</span>}
          {message.isStreaming && <span className="ml-1 inline-block h-3 w-0.5 animate-[blink_1s_ease-in-out_infinite] bg-[#3FB950]" />}
        </div>
        <span className="text-[9px] text-[#8B949E] opacity-0 transition-opacity group-hover:opacity-100">
          {formatTime(message.timestamp)}
        </span>
      </div>
    </div>
  )
}

function QuickPromptChip({ prompt, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={() => onClick(prompt.text)}
      disabled={disabled}
      className="rounded-[2px] border border-[#30363D] bg-[#0d1117] px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wider text-[#8B949E] transition-colors hover:border-[#58A6FF]/50 hover:text-[#C9D1D9] disabled:opacity-40 disabled:cursor-not-allowed"
    >
      {prompt.label}
    </button>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function AIBrain({ doc, isOpen, onToggle }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [isMinimized, setIsMinimized] = useState(false)
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const abortRef = useRef(null)

  const tripContext = buildTripContext(doc)

  // Auto-scroll to bottom
  useEffect(() => {
    if (messagesEndRef.current && !isMinimized) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, isMinimized])

  // Focus input when panel opens
  useEffect(() => {
    if (isOpen && !isMinimized && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [isOpen, isMinimized])

  const sendMessage = useCallback(async (text) => {
    const trimmed = (text || input).trim()
    if (!trimmed || isLoading) return

    setInput('')
    setError(null)

    const userMsg = { role: 'user', content: trimmed, timestamp: new Date() }
    const assistantMsg = { role: 'assistant', content: '', timestamp: new Date(), isStreaming: true }

    setMessages(prev => [...prev, userMsg, assistantMsg])
    setIsLoading(true)

    const history = [...messages, userMsg].map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }))

    try {
      let fullText = ''
      await sendChatMessage(history, tripContext, (chunk) => {
        fullText += chunk
        setMessages(prev => prev.map((m, i) => i === prev.length - 1 ? { ...m, content: fullText, isStreaming: true } : m))
      })
      setMessages(prev => prev.map((m, i) => i === prev.length - 1 ? { ...m, content: fullText, isStreaming: false } : m))
    } catch (err) {
      setError(err.message || 'AI Brain offline — check API key')
      setMessages(prev => prev.slice(0, -1)) // remove empty assistant msg
    } finally {
      setIsLoading(false)
    }
  }, [input, isLoading, messages, tripContext])

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const clearConversation = () => {
    setMessages([])
    setError(null)
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="group flex items-center gap-2.5 border border-[#3FB950]/35 bg-[#0d1117] px-4 py-2.5 text-[10px] font-black uppercase tracking-[0.16em] text-[#3FB950] shadow-[0_0_20px_rgba(63,185,80,0.08)] transition-all hover:border-[#3FB950]/60 hover:shadow-[0_0_28px_rgba(63,185,80,0.14)]"
        title="Open AI Brain"
      >
        <Brain size={14} className="transition-transform group-hover:scale-110" />
        AI Brain
        <Zap size={10} className="text-[#3FB950]/60" />
      </button>
    )
  }

  return (
    <div className="flex w-[420px] flex-col border border-[#30363D] bg-[#0D1117] shadow-[0_24px_64px_rgba(0,0,0,0.64)]" style={{ maxHeight: isMinimized ? 'auto' : '520px' }}>
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-[#30363D] bg-[#161B22] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-6 w-6 items-center justify-center rounded-[2px] border border-[#3FB950]/35 bg-[#3FB950]/10">
            <Brain size={13} className="text-[#3FB950]" />
          </div>
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.18em] text-[#C9D1D9]">AI Brain</div>
            <div className="text-[8px] text-[#8B949E]">GPT-4o · Trip context loaded</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button type="button" onClick={clearConversation} title="Clear conversation" className="rounded-[2px] p-1 text-[#8B949E] hover:text-[#C9D1D9]">
              <RotateCcw size={12} />
            </button>
          )}
          <button type="button" onClick={() => setIsMinimized(v => !v)} className="rounded-[2px] p-1 text-[#8B949E] hover:text-[#C9D1D9]">
            <ChevronDown size={14} className={`transition-transform ${isMinimized ? 'rotate-180' : ''}`} />
          </button>
          <button type="button" onClick={onToggle} className="rounded-[2px] p-1 text-[#8B949E] hover:text-[#C9D1D9]">
            <X size={14} />
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          {/* Messages area */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3" style={{ minHeight: 0, maxHeight: '320px' }}>
            {messages.length === 0 ? (
              <div className="flex flex-col items-center gap-4 py-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-[2px] border border-[#3FB950]/25 bg-[#3FB950]/08">
                  <Brain size={22} className="text-[#3FB950]/70" />
                </div>
                <div className="text-center">
                  <div className="text-[11px] font-bold text-[#C9D1D9]">Mission Intel Ready</div>
                  <div className="mt-1 text-[10px] text-[#8B949E]">Ask me anything about the trip — logistics, expenses, activities, or tactical recommendations.</div>
                </div>

                {/* Quick prompts */}
                <div className="flex flex-wrap justify-center gap-1.5">
                  {QUICK_PROMPTS.map(prompt => (
                    <QuickPromptChip key={prompt.id} prompt={prompt} onClick={sendMessage} disabled={isLoading} />
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, i) => <MessageBubble key={i} message={msg} />)
            )}

            {/* Quick prompts shown below messages when there are messages */}
            {messages.length > 0 && !isLoading && (
              <div className="flex flex-wrap gap-1.5 pt-2">
                {QUICK_PROMPTS.slice(0, 3).map(prompt => (
                  <QuickPromptChip key={prompt.id} prompt={prompt} onClick={sendMessage} disabled={isLoading} />
                ))}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error banner */}
          {error && (
            <div className="mx-4 mb-2 rounded-[2px] border border-[#F85149]/30 bg-[#F85149]/08 px-3 py-2 text-[10px] text-[#F85149]">
              {error}
            </div>
          )}

          {/* Input area */}
          <div className="shrink-0 border-t border-[#30363D] bg-[#161B22] p-3">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask the AI Brain…"
                disabled={isLoading}
                rows={1}
                className="flex-1 resize-none rounded-[2px] border border-[#30363D] bg-[#0d1117] px-3 py-2 text-[11px] text-[#C9D1D9] placeholder-[#8B949E]/60 outline-none transition-colors focus:border-[#58A6FF]/50 disabled:opacity-50"
                style={{ maxHeight: '80px', overflowY: 'auto' }}
                onInput={e => {
                  e.target.style.height = 'auto'
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 80)}px`
                }}
              />
              <button
                type="button"
                onClick={() => sendMessage()}
                disabled={!input.trim() || isLoading}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[#58A6FF]/35 bg-[#58A6FF]/12 text-[#58A6FF] transition-colors hover:border-[#58A6FF]/60 hover:bg-[#58A6FF]/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Send size={14} />
              </button>
            </div>
            <div className="mt-1.5 text-[8px] text-[#8B949E]/60">
              Enter to send · Shift+Enter for new line · Context: {doc?.families?.length || 0} families, {doc?.locations?.length || 0} locations
            </div>
          </div>
        </>
      )}
    </div>
  )
}

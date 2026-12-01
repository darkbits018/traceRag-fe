import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import {
  Bot,
  Check,
  Clock3,
  Database,
  FileText,
  Gauge,
  GitBranch,
  Layers3,
  MessageSquare,
  Network,
  Search,
  Send,
  Terminal,
  UploadCloud,
  User,
  X,
  Zap,
} from 'lucide-react'

type Step = 'idle' | 'searching' | 'retrieved' | 'generating' | 'complete'
type Message = {
  role: 'user' | 'assistant'
  text: string
  time?: string
  source?: TraceResponse['source']
}
type Log = { time: string; kind: string; text: string }
type TraceResponse = {
  answer: string
  source: { name: string; section: string; score: number; text: string } | null
  metrics: {
    latency_ms: number
    embedding_ms?: number
    embedding_model?: string
    embedding_dimensions?: number
    chunks_used: number
    grounding_confidence: number
  }
  trace: { kind: string; message: string }[]
}

const initialQuestion = 'What is our refund policy for annual plans?'
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8010/api'

const suggestions = [
  'How long does a refund take to appear?',
  'What is included in the Pro plan?',
]

function App() {
  const [documents, setDocuments] = useState<string[]>([])
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [step, setStep] = useState<Step>('idle')
  const [logs, setLogs] = useState<Log[]>([])
  const [tab, setTab] = useState<'flow' | 'logs'>('flow')
  const [showUpload, setShowUpload] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)
  const [sourceInfo, setSourceInfo] = useState<TraceResponse['source']>(null)
  const [metricsData, setMetricsData] = useState<TraceResponse['metrics'] | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const timeoutsRef = useRef<number[]>([])

  const isRunning = step !== 'idle' && step !== 'complete'

  const metrics = useMemo(
    () => ({
      latency: metricsData ? `${metricsData.latency_ms} ms` : '—',
      chunks: metricsData ? String(metricsData.chunks_used) : '—',
      confidence: metricsData ? `${Math.round(metricsData.grounding_confidence * 100)}%` : '—',
      model:
        metricsData && 'embedding_model' in metricsData && metricsData.embedding_model
          ? String(metricsData.embedding_model).replace('all-MiniLM-L6-v2', 'MiniLM-L6')
          : '—',
    }),
    [metricsData]
  )

  const refreshWorkspace = async () => {
    try {
      const response = await fetch(`${API_URL}/workspace`)
      if (!response.ok) throw new Error('Workspace unavailable')
      const data = await response.json()
      setDocuments(data.documents ?? [])
      setBackendOnline(true)
    } catch {
      setBackendOnline(false)
      setLogs([
        {
          time: 'now',
          kind: 'error',
          text: `Backend unavailable. Start the TraceRAG backend at ${API_URL}.`,
        },
      ])
    }
  }

  useEffect(() => {
    void refreshWorkspace()
    return () => {
      timeoutsRef.current.forEach((id) => window.clearTimeout(id))
    }
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, step])

  useEffect(() => {
    if (!showUpload) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUpload(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showUpload])

  const addLog = (kind: string, text: string) => {
    const time =
      new Date().toLocaleTimeString([], {
        hour12: false,
        minute: '2-digit',
        second: '2-digit',
      }) + '.120'
    setLogs((current) => [...current, { time, kind, text }])
  }

  const runQuestion = async (text: string) => {
    if (isRunning) return
    const next = text.trim() || initialQuestion
    timeoutsRef.current.forEach((id) => window.clearTimeout(id))
    timeoutsRef.current = []

    setQuestion('')
    setStep('searching')
    setSourceInfo(null)
    setMetricsData(null)
    setMessages((current) => [
      ...current,
      {
        role: 'user',
        text: next,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ])
    setLogs([
      {
        time: new Date().toLocaleTimeString([], { hour12: false }),
        kind: 'query',
        text: `Question received: “${next}”`,
      },
    ])

    try {
      const response = await fetch(`${API_URL}/trace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: next }),
      })
      if (!response.ok) throw new Error(`Trace request failed (${response.status})`)
      const result: TraceResponse = await response.json()
      setBackendOnline(true)
      setSourceInfo(result.source)
      setMetricsData(result.metrics)
      setLogs([])

      result.trace.forEach((item, index) => {
        const timeoutId = window.setTimeout(() => {
          setLogs((current) => [
            ...current,
            {
              time: new Date().toLocaleTimeString([], { hour12: false }),
              kind: item.kind,
              text: item.message,
            },
          ])
          if (item.kind === 'embedding') setStep('searching')
          if (item.kind === 'search') setStep('retrieved')
          if (item.kind === 'context') setStep('generating')
          if (item.kind === 'done') {
            setStep('complete')
            setMessages((current) => [
              ...current,
              {
                role: 'assistant',
                text: result.answer,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                source: result.source,
              },
            ])
          }
        }, index * 420)
        timeoutsRef.current.push(timeoutId)
      })
    } catch (error) {
      setStep('idle')
      addLog('error', error instanceof Error ? error.message : 'Trace request failed.')
    }
  }

  const uploadFile = async (file: File) => {
    setUploadStatus('Indexing document...')
    const form = new FormData()
    form.append('file', file)
    try {
      const response = await fetch(`${API_URL}/documents`, { method: 'POST', body: form })
      if (!response.ok) throw new Error('Upload failed')
      const result = await response.json()
      if (result.ok === false) {
        setUploadStatus(result.message ?? 'Unsupported file format.')
        return
      }
      await refreshWorkspace()
      setUploadStatus(null)
      setShowUpload(false)
    } catch {
      setUploadStatus('Could not reach the backend to index this file.')
      addLog('error', 'Backend rejected the document upload.')
    }
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) void uploadFile(file)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!isRunning && question.trim()) void runQuestion(question)
  }

  const diagramState = (key: string) => {
    const rank: Record<string, number> = {
      question: 0,
      embedding: 1,
      retrieve: 2,
      rerank: 3,
      context: 4,
      answer: 5,
    }
    const current =
      step === 'idle'
        ? -1
        : step === 'searching'
          ? 1
          : step === 'retrieved'
            ? 3
            : step === 'generating'
              ? 4
              : 5
    const wanted = rank[key]
    return current > wanted ? 'done' : current === wanted ? 'active' : 'pending'
  }

  const diagramNode = (key: string, label: string, detail: string, Icon: typeof Search) => {
    const state = diagramState(key)
    return (
      <div className={`diagram-node ${state}`}>
        <div className="diagram-node-icon">
          <Icon size={14} />
        </div>
        <div className="diagram-node-copy">
          <strong>{label}</strong>
          <span>{detail}</span>
        </div>
        {state === 'done' && <Check size={13} className="diagram-node-check" aria-hidden="true" />}
      </div>
    )
  }

  const statusLabel =
    step === 'complete'
      ? 'Trace complete'
      : isRunning
        ? 'Tracing live'
        : 'Ready'

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Network size={16} />
          </div>
          <div className="brand-copy">
            <strong>TraceRAG</strong>
            <span>Retrieval trace workbench</span>
          </div>
        </div>

        <div className="topbar-actions">
          <span
            className={`connection-pill ${
              backendOnline === false ? 'offline' : backendOnline === true ? 'online' : 'checking'
            }`}
          >
            <i aria-hidden="true" />
            {backendOnline === false
              ? 'Backend offline'
              : backendOnline === true
                ? 'Local engine online'
                : 'Connecting'}
          </span>

          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setUploadStatus(null)
              setShowUpload(true)
            }}
          >
            <Database size={14} />
            <span>{documents.length} indexed</span>
          </button>

          <button
            type="button"
            className="button primary"
            onClick={() => {
              setUploadStatus(null)
              setShowUpload(true)
            }}
          >
            <UploadCloud size={14} />
            <span>Add document</span>
          </button>
        </div>
      </header>

      <main className="workbench">
        <section className="panel chat-panel" aria-label="Document conversation">
          <div className="panel-header">
            <div className="panel-heading">
              <div className="panel-icon" aria-hidden="true">
                <MessageSquare size={15} />
              </div>
              <div>
                <h1>Ask your documents</h1>
                <p>Every response links directly to the passage that grounded it.</p>
              </div>
            </div>
            <span className="model-chip">
              <Bot size={13} />
              <span>MiniLM-L6</span>
            </span>
          </div>

          <div className="message-list">
            {messages.length === 0 && !isRunning ? (
              <div className="chat-empty">
                <div className="chat-empty-mark" aria-hidden="true">
                  <Search size={18} />
                </div>
                <h2>Trace a question from query to source</h2>
                <p>
                  Ask anything about your indexed files. Watch the embedding, vector search,
                  and passage selection unfold live in the trace bay.
                </p>
                <div className="suggestion-list">
                  {suggestions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="suggestion-chip"
                      onClick={() => void runQuestion(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((message, index) => (
                  <div className={`message-row ${message.role}`} key={`${message.role}-${index}`}>
                    <div className="message-avatar" aria-hidden="true">
                      {message.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                    </div>
                    <div className="message-body">
                      <div className="message-meta">
                        <strong>{message.role === 'user' ? 'You' : 'TraceRAG'}</strong>
                        {message.time && <span>{message.time}</span>}
                      </div>
                      <div className="bubble">
                        <p>{message.text}</p>
                        {message.role === 'assistant' && message.source && (
                          <div className="citation">
                            <FileText size={12} />
                            <span className="citation-file">{message.source.name}</span>
                            <span className="citation-section">{message.source.section}</span>
                            <b>{message.source.score.toFixed(2)}</b>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                {isRunning && (
                  <div className="message-row assistant">
                    <div className="message-avatar" aria-hidden="true">
                      <Bot size={14} />
                    </div>
                    <div className="message-body">
                      <div className="message-meta">
                        <strong>TraceRAG</strong>
                        <span>now</span>
                      </div>
                      <div className="bubble thinking">
                        <span className="thinking-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        {step === 'searching'
                          ? 'Encoding question and searching vectors'
                          : step === 'retrieved'
                            ? 'Scoring top matching passages'
                            : 'Assembling grounded answer'}
                      </div>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          <form className="composer" onSubmit={submit}>
            <div className="composer-inner">
              <Search size={15} className="composer-icon" aria-hidden="true" />
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ask a question about your documents…"
                disabled={isRunning}
                aria-label="Question"
              />
              <button
                type="submit"
                disabled={isRunning || !question.trim()}
                aria-label="Send question"
              >
                <Send size={15} />
              </button>
            </div>
            <div className="composer-footer">
              <span>
                <Zap size={12} /> Press Enter to run a new trace
              </span>
              {messages.length > 0 && (
                <div className="inline-suggestions">
                  {suggestions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      disabled={isRunning}
                      onClick={() => void runQuestion(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </form>
        </section>

        <section className="trace-bay" aria-label="Live retrieval trace">
          <div className="trace-header">
            <div className="trace-tabs" role="tablist" aria-label="Trace views">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'flow'}
                className={tab === 'flow' ? 'selected' : ''}
                onClick={() => setTab('flow')}
              >
                <GitBranch size={14} />
                <span>System flow</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'logs'}
                className={tab === 'logs' ? 'selected' : ''}
                onClick={() => setTab('logs')}
              >
                <Terminal size={14} />
                <span>Execution logs</span>
                {logs.length > 0 && <span className="log-count">{logs.length}</span>}
              </button>
            </div>

            <span className={`trace-state ${step === 'complete' ? 'complete' : isRunning ? 'running' : ''}`}>
              <i aria-hidden="true" />
              {statusLabel}
            </span>
          </div>

          {tab === 'flow' ? (
            <div className="trace-content">
              <div className="trace-intro">
                <h2>Pipeline execution</h2>
                <p>Live map of the stages between your question and the grounded answer.</p>
              </div>

              <div className="rag-diagram" role="img" aria-label="Live retrieval augmented generation flow">
                <div className="diagram-lane">
                  <div className="lane-label">Input</div>
                  {diagramNode('question', 'Question', 'raw text', MessageSquare)}
                  {diagramNode('embedding', 'Embedding', 'meaning vector', Network)}
                </div>

                <div className={`diagram-spine ${step !== 'idle' ? 'lit' : ''}`} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>

                <div className="diagram-lane">
                  <div className="lane-label">Retrieval</div>
                  {diagramNode('retrieve', 'Retrieve', 'search chunks', Search)}
                  {diagramNode('rerank', 'Rerank', 'score evidence', Gauge)}
                </div>

                <div
                  className={`diagram-spine ${
                    step === 'retrieved' || step === 'generating' || step === 'complete' ? 'lit' : ''
                  }`}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>

                <div className="diagram-lane">
                  <div className="lane-label">Generation</div>
                  {diagramNode('context', 'Context', 'assemble prompt', Layers3)}
                  {diagramNode('answer', 'Answer', 'grounded output', Bot)}
                </div>
              </div>

              <div className="diagram-caption">
                <span>
                  <i className="caption-dot active" /> Active
                </span>
                <span>
                  <i className="caption-dot done" /> Completed
                </span>
                <span>
                  <i className="caption-dot pending" /> Waiting
                </span>
              </div>

              {sourceInfo ? (
                <div className="retrieval-card">
                  <div className="retrieval-card-head">
                    <div className="retrieval-file">
                      <FileText size={14} />
                      <strong>{sourceInfo.name}</strong>
                      <span className="retrieval-section">{sourceInfo.section}</span>
                    </div>
                    <span className="score">{sourceInfo.score.toFixed(2)} match</span>
                  </div>
                  <p>{sourceInfo.text}</p>
                </div>
              ) : (
                <div className="retrieval-empty">
                  Run a question to inspect the highest-scoring passage and its similarity score.
                </div>
              )}
            </div>
          ) : (
            <div className="log-content">
              <div className="log-head">
                <div>
                  <h2>Execution logs</h2>
                  <p>Plain-English record of each retrieval decision.</p>
                </div>
                <button type="button" onClick={() => setLogs([])} disabled={logs.length === 0}>
                  Clear logs
                </button>
              </div>
              <div className="log-list">
                {logs.length === 0 ? (
                  <div className="log-empty">No trace events recorded yet.</div>
                ) : (
                  logs.map((log, index) => (
                    <div className={`log-row ${log.kind}`} key={`${log.time}-${index}`}>
                      <span className="log-time">{log.time}</span>
                      <span className="log-tag">{log.kind}</span>
                      <p>{log.text}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <div className="metrics-strip">
            <div className="metric">
              <Clock3 size={14} />
              <div>
                <span>Response time</span>
                <strong>{metrics.latency}</strong>
              </div>
            </div>
            <div className="metric">
              <Layers3 size={14} />
              <div>
                <span>Chunks used</span>
                <strong>{metrics.chunks}</strong>
              </div>
            </div>
            <div className="metric">
              <Gauge size={14} />
              <div>
                <span>Confidence</span>
                <strong>{metrics.confidence}</strong>
              </div>
            </div>
            <div className="metric">
              <Network size={14} />
              <div>
                <span>Model</span>
                <strong>{metrics.model}</strong>
              </div>
            </div>
          </div>
        </section>
      </main>

      {showUpload && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => event.target === event.currentTarget && setShowUpload(false)}
        >
          <div className="upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title">
            <button
              type="button"
              className="modal-x"
              aria-label="Close modal"
              onClick={() => setShowUpload(false)}
            >
              <X size={18} />
            </button>

            <h2 id="upload-title">Knowledge base</h2>
            <p>Upload plain text or Markdown files to index them for vector retrieval.</p>

            <label
              className={`dropzone ${isDragging ? 'dragging' : ''}`}
              onDragOver={(event) => {
                event.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <UploadCloud size={24} />
              <strong>Choose a file or drop it here</strong>
              <span>Supports .txt, .md, and .markdown</span>
              <input
                type="file"
                accept=".txt,.md,.markdown"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void uploadFile(file)
                }}
              />
            </label>

            {uploadStatus && <div className="upload-status">{uploadStatus}</div>}

            <div className="indexed-list">
              <div className="indexed-list-head">
                <span>Indexed files</span>
                <b>{documents.length}</b>
              </div>
              {documents.length === 0 ? (
                <p className="indexed-empty">No documents indexed yet.</p>
              ) : (
                <ul>
                  {documents.map((doc) => (
                    <li key={doc}>
                      <FileText size={13} />
                      <span>{doc}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App

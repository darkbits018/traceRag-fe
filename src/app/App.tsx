import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import {
  Bot,
  Check,
  Clock3,
  Database,
  FileText,
  FolderPlus,
  Gauge,
  GitBranch,
  Layers3,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Terminal,
  Trash2,
  UploadCloud,
  User,
  X,
  Zap,
} from 'lucide-react'
import { SystemFlowGraph, type IngestionStep, type QueryStep } from '../components/SystemFlowGraph'

type Step = QueryStep
type KnowledgeBase = {
  id: string
  name: string
  documents: string[]
  chunk_count: number
}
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

const STAGE_DETAILS: Record<
  string,
  { badge: string; title: string; desc: string; input: string; output: string }
> = {
  load: {
    badge: '1.1 Load',
    title: 'Load Source Documents',
    desc: 'Reads .txt, .md, and .markdown files from the active knowledge base folder.',
    input: 'Uploaded file',
    output: '[{ name, text }]',
  },
  chunk: {
    badge: '1.2 Chunk',
    title: 'Paragraph Chunking',
    desc: 'Splits document text on blank lines into labeled paragraph passages.',
    input: 'Raw text',
    output: '[{ document, section, text }]',
  },
  'embed-i': {
    badge: '1.3 Embed',
    title: 'Batch Passage Embedding',
    desc: 'Encodes all chunks into normalized 384-dim vectors using all-MiniLM-L6-v2.',
    input: 'Chunk texts',
    output: '384-dim vectors',
  },
  store: {
    badge: '1.4 Store',
    title: 'Persist to Vector Store',
    desc: 'Saves passage text and embedding vectors to vector_store.json.',
    input: 'Chunks + vectors',
    output: 'vector_store.json',
  },
  storage: {
    badge: 'Storage',
    title: 'Per-KB Vector Store',
    desc: 'Each knowledge base stores its own isolated vector_store.json index on disk.',
    input: 'KB id',
    output: 'Isolated index',
  },
  question: {
    badge: '2.1 Question',
    title: 'User Query Input',
    desc: 'Receives the question scoped to the currently active knowledge base.',
    input: '{ question, kb }',
    output: 'Query string',
  },
  embedding: {
    badge: '2.2 Embed',
    title: 'Query Embedding',
    desc: 'Encodes only the incoming question into a normalized 384-dim vector.',
    input: 'Question text',
    output: '1 × 384-dim vec',
  },
  retrieve: {
    badge: '2.3 Search',
    title: 'Cosine Similarity Search',
    desc: 'Computes dot product between the query vector and every stored chunk vector.',
    input: 'Query + stored vecs',
    output: 'Scored records',
  },
  rerank: {
    badge: '2.4 Rank',
    title: 'Sort & Top-K Selection',
    desc: 'Sorts passages descending by similarity score and keeps the top 4.',
    input: 'All scored chunks',
    output: 'Top 4 passages',
  },
  context: {
    badge: '2.5 Context',
    title: 'Context & Source Assembly',
    desc: 'Picks the #1 highest-scoring passage and attaches filename, section, and confidence.',
    input: 'Top 4 passages',
    output: 'Best #1 + citation',
  },
  answer: {
    badge: '2.6 Answer',
    title: 'Grounded Response & Trace',
    desc: 'Returns the grounded answer, citation, metrics, and plain-English trace events.',
    input: 'Assembled context',
    output: 'Answer + trace',
  },
}

const EMBEDDING_OPTIONS = [
  { id: 'all-MiniLM-L6-v2', short: 'MiniLM-L6', label: 'MiniLM-L6 (384d · Fast)' },
  { id: 'BAAI/bge-small-en-v1.5', short: 'BGE-Small', label: 'BGE-Small (384d · Retrieval)' },
  { id: 'all-mpnet-base-v2', short: 'MPNet-Base', label: 'MPNet-Base (768d · Accurate)' },
]

const LLM_OPTIONS = [
  { id: 'extractive', label: 'None (Extractive)', defaultModel: 'extractive' },
  { id: 'gemini', label: 'Google Gemini', defaultModel: 'gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  { id: 'ollama', label: 'Ollama (Local)', defaultModel: 'llama3.2' },
]

function App() {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([
    { id: 'default', name: 'Default', documents: [], chunk_count: 0 },
  ])
  const [activeKb, setActiveKb] = useState('default')
  const [newKbName, setNewKbName] = useState('')
  const [kbStatus, setKbStatus] = useState<string | null>(null)
  const [confirmDeleteKb, setConfirmDeleteKb] = useState<string | null>(null)
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<string | null>(null)
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [step, setStep] = useState<Step>('idle')
  const [logs, setLogs] = useState<Log[]>([])
  const [tab, setTab] = useState<'flow' | 'logs'>('flow')
  const [traceOpen, setTraceOpen] = useState(true)
  const [docsOpen, setDocsOpen] = useState(false)
  const [docsTab, setDocsTab] = useState<'indexed' | 'upload'>('indexed')
  const [isDragging, setIsDragging] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)
  const [ingestionStep, setIngestionStep] = useState<IngestionStep>('idle')
  const [ingestionChunks, setIngestionChunks] = useState<number | null>(null)
  const [inspectedStage, setInspectedStage] = useState<string | null>(null)
  const [showModelSettings, setShowModelSettings] = useState(false)
  const [embeddingModel, setEmbeddingModel] = useState('all-MiniLM-L6-v2')
  const [llmProvider, setLlmProvider] = useState('extractive')
  const [llmModel, setLlmModel] = useState('extractive')
  const [apiKey, setApiKey] = useState('')
  const [sourceInfo, setSourceInfo] = useState<TraceResponse['source']>(null)
  const [metricsData, setMetricsData] = useState<TraceResponse['metrics'] | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const timeoutsRef = useRef<number[]>([])

  const isRunning = step !== 'idle' && step !== 'complete'

  const shortEmbeddingName = useMemo(
    () =>
      EMBEDDING_OPTIONS.find((item) => item.id === embeddingModel)?.short ??
      embeddingModel.split('/').pop() ??
      embeddingModel,
    [embeddingModel]
  )

  const metrics = useMemo(
    () => ({
      latency: metricsData ? `${metricsData.latency_ms} ms` : '—',
      chunks: metricsData ? String(metricsData.chunks_used) : '—',
      confidence: metricsData ? `${Math.round(metricsData.grounding_confidence * 100)}%` : '—',
      model:
        metricsData && 'embedding_model' in metricsData && metricsData.embedding_model
          ? String(metricsData.embedding_model)
              .replace('all-MiniLM-L6-v2', 'MiniLM-L6')
              .replace('BAAI/bge-small-en-v1.5', 'BGE-Small')
              .replace('all-mpnet-base-v2', 'MPNet-Base')
          : shortEmbeddingName,
    }),
    [metricsData, shortEmbeddingName]
  )

  const activeKbObj = useMemo(
    () => knowledgeBases.find((item) => item.id === activeKb) ?? knowledgeBases[0],
    [knowledgeBases, activeKb]
  )

  const refreshWorkspace = async (targetKb = activeKb) => {
    try {
      const response = await fetch(`${API_URL}/workspace?kb=${encodeURIComponent(targetKb)}`)
      if (!response.ok) throw new Error('Workspace unavailable')
      const data = await response.json()
      if (Array.isArray(data.knowledge_bases) && data.knowledge_bases.length > 0) {
        setKnowledgeBases(data.knowledge_bases)
      } else {
        setKnowledgeBases([
          {
            id: targetKb,
            name: targetKb === 'default' ? 'Default' : targetKb,
            documents: data.documents ?? [],
            chunk_count: data.chunk_count ?? 0,
          },
        ])
      }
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
        body: JSON.stringify({
          question: next,
          kb: activeKb,
          embedding_model: embeddingModel,
          llm_provider: llmProvider,
          llm_model: llmModel,
          api_key: apiKey,
        }),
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

  const createKnowledgeBase = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = newKbName.trim()
    if (!trimmed) return
    setKbStatus('Creating...')
    try {
      const response = await fetch(`${API_URL}/knowledge-bases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      })
      if (!response.ok) throw new Error('Failed to create knowledge base')
      const result = await response.json()
      if (result.ok === false) {
        setKbStatus(result.message ?? 'Could not create knowledge base.')
        return
      }
      if (Array.isArray(result.knowledge_bases)) {
        setKnowledgeBases(result.knowledge_bases)
      }
      if (result.knowledge_base?.id) {
        setActiveKb(result.knowledge_base.id)
      }
      setNewKbName('')
      setKbStatus(null)
    } catch {
      setKbStatus('Backend unavailable. Could not create knowledge base.')
    }
  }

  const deleteKnowledgeBase = async (kbId: string) => {
    if (kbId === 'default') return
    setKbStatus('Deleting...')
    try {
      const response = await fetch(
        `${API_URL}/knowledge-bases/${encodeURIComponent(kbId)}`,
        { method: 'DELETE' }
      )
      if (!response.ok) throw new Error('Failed to delete knowledge base')
      const result = await response.json()
      if (result.ok === false) {
        setKbStatus(result.message ?? 'Could not delete knowledge base.')
        return
      }
      if (Array.isArray(result.knowledge_bases)) {
        setKnowledgeBases(result.knowledge_bases)
      }
      if (activeKb === kbId) {
        setActiveKb('default')
      }
      setConfirmDeleteKb(null)
      setKbStatus(null)
    } catch {
      setKbStatus('Backend unavailable. Could not delete knowledge base.')
    }
  }

  const uploadFile = async (file: File) => {
    setUploadStatus(`Ingesting ${file.name} into ${activeKbObj?.name ?? 'Default'}...`)
    setIngestionChunks(null)
    setIngestionStep('load')
    addLog('query', `Ingesting “${file.name}” into ${activeKbObj?.name ?? 'Default'}.`)

    const t1 = window.setTimeout(() => setIngestionStep('chunk'), 220)
    const t2 = window.setTimeout(() => setIngestionStep('embed'), 460)

    const form = new FormData()
    form.append('file', file)
    try {
      const response = await fetch(
        `${API_URL}/documents?kb=${encodeURIComponent(activeKb)}&embedding_model=${encodeURIComponent(embeddingModel)}`,
        { method: 'POST', body: form }
      )
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      if (!response.ok) throw new Error('Upload failed')
      const result = await response.json()
      if (result.ok === false) {
        setIngestionStep('idle')
        setUploadStatus(result.message ?? 'Unsupported file format.')
        addLog('error', result.message ?? 'Unsupported file format.')
        return
      }
      setIngestionStep('store')
      setIngestionChunks(result.chunk_count ?? null)
      await refreshWorkspace(activeKb)
      const dims = result.ingestion?.dimensions ?? 384
      const embMs = result.ingestion?.embedding_ms ?? 0
      addLog('embedding', `Chunked and embedded “${file.name}” (${dims} dimensions) in ${embMs} ms.`)
      window.setTimeout(() => {
        setIngestionStep('done')
        setUploadStatus(`Stored ${result.chunk_count ?? 0} passages in ${activeKbObj?.name ?? 'Default'}.`)
        addLog('done', `Stored ${result.chunk_count ?? 0} total vectors in ${activeKbObj?.name ?? 'Default'}.`)
      }, 320)
    } catch {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      setIngestionStep('idle')
      setUploadStatus('Could not reach the backend to index this file.')
      addLog('error', 'Backend rejected the document upload.')
    }
  }

  const deleteDocument = async (kbId: string, filename: string) => {
    setKbStatus(`Removing ${filename}...`)
    try {
      const response = await fetch(
        `${API_URL}/documents/${encodeURIComponent(filename)}?kb=${encodeURIComponent(kbId)}`,
        { method: 'DELETE' }
      )
      if (!response.ok) throw new Error('Failed to delete document')
      const result = await response.json()
      if (result.ok === false) {
        setKbStatus(result.message ?? 'Could not delete document.')
        return
      }
      if (Array.isArray(result.knowledge_bases)) {
        setKnowledgeBases(result.knowledge_bases)
      }
      setConfirmDeleteDoc(null)
      setKbStatus(null)
    } catch {
      setKbStatus('Backend unavailable. Could not delete document.')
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
      {docsOpen ? (
          <aside className="docs-bay" aria-label="Knowledge base">
            <div className="docs-header">
              <div className="docs-tabs" role="tablist" aria-label="Knowledge base views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={docsTab === 'indexed'}
                  className={docsTab === 'indexed' ? 'selected' : ''}
                  onClick={() => setDocsTab('indexed')}
                >
                  <Database size={14} />
                  <span>Knowledge base</span>
                  <span className="docs-count">{knowledgeBases.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={docsTab === 'upload'}
                  className={docsTab === 'upload' ? 'selected' : ''}
                  onClick={() => {
                    setUploadStatus(null)
                    setDocsTab('upload')
                  }}
                >
                  <UploadCloud size={14} />
                  <span>Add document</span>
                </button>
              </div>

              <button
                type="button"
                className="docs-collapse-btn"
                aria-label="Collapse knowledge base"
                title="Collapse knowledge base"
                onClick={() => setDocsOpen(false)}
              >
                <PanelLeftClose size={16} />
              </button>
            </div>

            <div className="docs-content">
              {docsTab === 'indexed' ? (
                <div className="indexed-list">
                  <div className="docs-intro">
                    <h2>Knowledge bases</h2>
                    <p>Create collections and manage the documents inside each one.</p>
                  </div>

                  <form className="kb-create-form" onSubmit={createKnowledgeBase}>
                    <input
                      value={newKbName}
                      onChange={(event) => setNewKbName(event.target.value)}
                      placeholder="New knowledge base name…"
                      aria-label="New knowledge base name"
                    />
                    <button type="submit" disabled={!newKbName.trim()} title="Create knowledge base">
                      <Plus size={14} />
                      <span>Create</span>
                    </button>
                  </form>

                  {kbStatus && <div className="upload-status">{kbStatus}</div>}

                  <div className="kb-list">
                    {knowledgeBases.map((kb) => {
                      const isSelected = kb.id === activeKb
                      return (
                        <div className={`kb-card ${isSelected ? 'active' : ''}`} key={kb.id}>
                          <div className="kb-card-head">
                            <button
                              type="button"
                              className="kb-card-select"
                              onClick={() => {
                                setActiveKb(kb.id)
                                setConfirmDeleteKb(null)
                              }}
                            >
                              <div className="kb-card-title">
                                <FolderPlus size={14} />
                                <strong>{kb.name}</strong>
                              </div>
                              <div className="kb-card-meta">
                                {isSelected && <span className="kb-active-badge">Active</span>}
                                <span className="kb-file-count">{kb.documents.length}</span>
                              </div>
                            </button>

                            {kb.id !== 'default' && (
                              confirmDeleteKb === kb.id ? (
                                <div className="kb-delete-confirm">
                                  <button
                                    type="button"
                                    className="kb-confirm-yes"
                                    onClick={() => void deleteKnowledgeBase(kb.id)}
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    className="kb-confirm-no"
                                    onClick={() => setConfirmDeleteKb(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="kb-delete-btn"
                                  aria-label={`Delete ${kb.name}`}
                                  title={`Delete ${kb.name}`}
                                  onClick={() => setConfirmDeleteKb(kb.id)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )
                            )}
                          </div>

                          {isSelected && (
                            <div className="kb-card-body">
                              {kb.documents.length === 0 ? (
                                <p className="kb-empty-docs">No documents in this knowledge base yet.</p>
                              ) : (
                                <ul>
                                  {kb.documents.map((doc) => {
                                    const docKey = `${kb.id}:${doc}`
                                    return (
                                      <li key={doc}>
                                        <FileText size={13} />
                                        <span className="doc-name">{doc}</span>
                                        {confirmDeleteDoc === docKey ? (
                                          <div className="doc-delete-confirm">
                                            <button
                                              type="button"
                                              className="doc-confirm-yes"
                                              aria-label={`Confirm delete ${doc}`}
                                              title="Confirm delete"
                                              onClick={() => void deleteDocument(kb.id, doc)}
                                            >
                                              <Check size={12} />
                                            </button>
                                            <button
                                              type="button"
                                              className="doc-confirm-no"
                                              aria-label="Cancel delete"
                                              title="Cancel"
                                              onClick={() => setConfirmDeleteDoc(null)}
                                            >
                                              <X size={12} />
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            className="doc-delete-btn"
                                            aria-label={`Delete ${doc}`}
                                            title={`Delete ${doc}`}
                                            onClick={() => setConfirmDeleteDoc(docKey)}
                                          >
                                            <Trash2 size={12} />
                                          </button>
                                        )}
                                      </li>
                                    )
                                  })}
                                </ul>
                              )}
                              <button
                                type="button"
                                className="button primary docs-upload-cta"
                                onClick={() => {
                                  setUploadStatus(null)
                                  setDocsTab('upload')
                                }}
                              >
                                <UploadCloud size={14} />
                                <span>Add document to {kb.name}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="docs-upload-pane">
                  <div className="docs-intro">
                    <h2>Add a document</h2>
                    <p>Upload plain text or Markdown files into the selected knowledge base.</p>
                  </div>

                  <label className="kb-target-select">
                    <span>Target knowledge base</span>
                    <select
                      value={activeKb}
                      onChange={(event) => setActiveKb(event.target.value)}
                    >
                      {knowledgeBases.map((kb) => (
                        <option key={kb.id} value={kb.id}>
                          {kb.name} ({kb.documents.length} files)
                        </option>
                      ))}
                    </select>
                  </label>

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

                  <div className="ingestion-box" aria-label="Ingestion pipeline">
                    <div className="ingestion-box-head">
                      <span>Ingestion pipeline</span>
                      <b>{activeKbObj?.name ?? 'Default'}</b>
                    </div>
                    <div className="ingestion-flow">
                      {(
                        [
                          { key: 'load', label: '1. Load', sub: '.txt / .md', Icon: FileText },
                          { key: 'chunk', label: '2. Chunk', sub: 'Passages', Icon: Layers3 },
                          { key: 'embed', label: '3. Embed', sub: 'MiniLM-L6', Icon: Network },
                          {
                            key: 'store',
                            label: '4. Store',
                            sub: ingestionChunks !== null ? `${ingestionChunks} vectors` : 'Vector store',
                            Icon: Database,
                          },
                        ] as const
                      ).map((stage, idx, arr) => {
                        const order: IngestionStep[] = ['load', 'chunk', 'embed', 'store', 'done']
                        const cur = ingestionStep === 'idle' ? -1 : order.indexOf(ingestionStep)
                        const state =
                          cur > idx || ingestionStep === 'done'
                            ? 'done'
                            : cur === idx
                              ? 'active'
                              : 'pending'
                        const StageIcon = stage.Icon
                        return (
                          <div className="ingestion-step-wrap" key={stage.key}>
                            <div className={`ingestion-node ${state}`}>
                              <div className="ingestion-node-icon">
                                <StageIcon size={13} />
                              </div>
                              <div className="ingestion-node-copy">
                                <strong>{stage.label}</strong>
                                <span>{stage.sub}</span>
                              </div>
                              {state === 'done' && (
                                <Check size={12} className="ingestion-check" aria-hidden="true" />
                              )}
                            </div>
                            {idx < arr.length - 1 && (
                              <div
                                className={`ingestion-connector ${cur > idx ? 'lit' : ''}`}
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        ) : (
          <aside className="docs-expand-rail" aria-label="Collapsed knowledge base tabs">
            <div className="rail-tabs">
              <button
                type="button"
                className={`rail-tab left ${docsTab === 'indexed' ? 'selected' : ''}`}
                title="Open Knowledge base"
                onClick={() => {
                  setDocsTab('indexed')
                  setDocsOpen(true)
                }}
              >
                <Database size={14} />
                <span>Knowledge base</span>
                <b className="rail-kb-count">{knowledgeBases.length}</b>
              </button>

              <button
                type="button"
                className={`rail-tab left ${docsTab === 'upload' ? 'selected' : ''}`}
                title="Add document"
                onClick={() => {
                  setUploadStatus(null)
                  setDocsTab('upload')
                  setDocsOpen(true)
                }}
              >
                <UploadCloud size={14} />
                <span>Add document</span>
              </button>
            </div>
          </aside>
        )}

        <div className="center-stage">
          <header className="topbar">
            <div className="topbar-spacer" aria-hidden="true" />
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
              {messages.length > 0 && (
                <button
                  type="button"
                  className="topbar-clear-btn"
                  onClick={() => {
                    setMessages([])
                    setSourceInfo(null)
                    setMetricsData(null)
                    setStep('idle')
                  }}
                >
                  Clear chat
                </button>
              )}
            </div>
          </header>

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
            <div className="panel-header-chips">
              <span className="kb-header-chip" title="Active knowledge base">
                <Database size={12} />
                <span>{activeKbObj?.name ?? 'Default'}</span>
              </span>
              <button
                type="button"
                className={`model-chip-btn ${showModelSettings ? 'active' : ''}`}
                title="Change embedding model and LLM"
                onClick={() => setShowModelSettings((prev) => !prev)}
              >
                <SlidersHorizontal size={12} />
                <span>
                  {shortEmbeddingName} · {llmProvider === 'extractive' ? 'Extractive' : llmModel}
                </span>
              </button>
            </div>
          </div>

          {showModelSettings && (
            <div className="model-settings-bar" aria-label="Model configuration">
              <label>
                <span>Embedding model</span>
                <select
                  value={embeddingModel}
                  onChange={(event) => setEmbeddingModel(event.target.value)}
                >
                  {EMBEDDING_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>LLM</span>
                <select
                  value={llmProvider}
                  onChange={(event) => {
                    const next = event.target.value
                    setLlmProvider(next)
                    const found = LLM_OPTIONS.find((item) => item.id === next)
                    if (found) setLlmModel(found.defaultModel)
                  }}
                >
                  {LLM_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {llmProvider !== 'extractive' && (
                <>
                  <label>
                    <span>Model name</span>
                    <input
                      value={llmModel}
                      onChange={(event) => setLlmModel(event.target.value)}
                      placeholder="Model id"
                    />
                  </label>
                  {(llmProvider === 'gemini' || llmProvider === 'openai') && (
                    <label>
                      <span>API key (or .env)</span>
                      <input
                        type="password"
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        placeholder="Optional if set in .env"
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          )}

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
        </div>

        {traceOpen ? (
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

              <div className="trace-header-right">
                <span
                  className={`trace-state ${step === 'complete' ? 'complete' : isRunning ? 'running' : ''}`}
                >
                  <i aria-hidden="true" />
                  {statusLabel}
                </span>
                <button
                  type="button"
                  className="trace-collapse-btn"
                  aria-label="Collapse trace panel"
                  title="Collapse trace panel"
                  onClick={() => setTraceOpen(false)}
                >
                  <PanelRightClose size={16} />
                </button>
              </div>
            </div>

          {tab === 'flow' ? (
            <div className="trace-content">
              <div className="trace-intro">
                <h2>Pipeline execution</h2>
                <p>Live SVG telemetry graph of ingestion and retrieval.</p>
              </div>

              <SystemFlowGraph
                kbName={activeKbObj?.name ?? 'Default'}
                docCount={activeKbObj?.documents.length ?? 0}
                embeddingLabel={shortEmbeddingName}
                ingestionStep={ingestionStep}
                ingestionChunks={ingestionChunks}
                queryStep={step}
                inspectedStage={inspectedStage}
                onInspect={(stageKey) =>
                  setInspectedStage((prev) => (prev === stageKey ? null : stageKey))
                }
                telemetry={{
                  latencyMs: metricsData?.latency_ms,
                  embeddingMs: metricsData?.embedding_ms,
                  dimensions: metricsData?.embedding_dimensions,
                  chunksUsed: metricsData?.chunks_used,
                  score: sourceInfo?.score,
                }}
              />

              {inspectedStage && STAGE_DETAILS[inspectedStage] && (
                <div className="stage-inspector" aria-label="Stage inspector">
                  <div className="stage-inspector-head">
                    <div>
                      <span className="stage-inspector-badge">
                        {STAGE_DETAILS[inspectedStage].badge}
                      </span>
                      <strong>{STAGE_DETAILS[inspectedStage].title}</strong>
                    </div>
                    <button
                      type="button"
                      className="stage-inspector-close"
                      aria-label="Close stage inspector"
                      onClick={() => setInspectedStage(null)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <p>{STAGE_DETAILS[inspectedStage].desc}</p>
                  <div className="stage-inspector-io">
                    <span>
                      <b>In:</b> {STAGE_DETAILS[inspectedStage].input}
                    </span>
                    <span>
                      <b>Out:</b> {STAGE_DETAILS[inspectedStage].output}
                    </span>
                  </div>
                </div>
              )}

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
                <span className="caption-hint">Click any stage to inspect</span>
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
        ) : (
          <aside
            className={`trace-expand-rail ${step === 'complete' ? 'complete' : isRunning ? 'running' : ''}`}
            aria-label="Collapsed trace tabs"
          >
            <div className="rail-tabs">
              <button
                type="button"
                className={`rail-tab ${tab === 'flow' ? 'selected' : ''}`}
                title="Open System flow"
                onClick={() => {
                  setTab('flow')
                  setTraceOpen(true)
                }}
              >
                <GitBranch size={14} />
                <span>System flow</span>
              </button>

              <button
                type="button"
                className={`rail-tab ${tab === 'logs' ? 'selected' : ''}`}
                title="Open Execution logs"
                onClick={() => {
                  setTab('logs')
                  setTraceOpen(true)
                }}
              >
                <Terminal size={14} />
                <span>Execution logs</span>
                {logs.length > 0 && <b className="rail-log-count">{logs.length}</b>}
              </button>
            </div>

            <i className="trace-expand-dot" title={statusLabel} aria-hidden="true" />
          </aside>
        )}
    </div>
  )
}

export default App

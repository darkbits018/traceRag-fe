import type { KeyboardEvent } from 'react'

export type IngestionStep = 'idle' | 'load' | 'chunk' | 'embed' | 'store' | 'done'
export type QueryStep = 'idle' | 'searching' | 'retrieved' | 'generating' | 'complete'
type NodeState = 'pending' | 'active' | 'done'

type SystemFlowGraphProps = {
  kbName: string
  docCount: number
  embeddingLabel: string
  ingestionStep: IngestionStep
  ingestionChunks: number | null
  queryStep: QueryStep
  inspectedStage: string | null
  onInspect: (stageKey: string) => void
  telemetry: {
    latencyMs?: number
    embeddingMs?: number
    dimensions?: number
    chunksUsed?: number
    score?: number
  }
}

type NodeDef = {
  key: string
  x: number
  y: number
  w: number
  h: number
  title: string
  sub: string
  badge?: string
  state: NodeState
  ports: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean }
}

export function SystemFlowGraph({
  kbName,
  docCount,
  embeddingLabel,
  ingestionStep,
  ingestionChunks,
  queryStep,
  inspectedStage,
  onInspect,
  telemetry,
}: SystemFlowGraphProps) {
  const ingOrder: IngestionStep[] = ['load', 'chunk', 'embed', 'store', 'done']
  const ingIdx = ingestionStep === 'idle' ? -1 : ingOrder.indexOf(ingestionStep)

  const ingState = (idx: number): NodeState => {
    if (ingestionStep === 'done' || ingIdx > idx) return 'done'
    if (ingIdx === idx) return 'active'
    return 'pending'
  }

  const queryRank: Record<string, number> = {
    question: 0,
    embedding: 1,
    retrieve: 2,
    rerank: 3,
    context: 4,
    answer: 5,
  }
  const qCur =
    queryStep === 'idle'
      ? -1
      : queryStep === 'searching'
        ? 1
        : queryStep === 'retrieved'
          ? 3
          : queryStep === 'generating'
            ? 4
            : 5

  const qState = (key: string): NodeState => {
    const wanted = queryRank[key]
    if (qCur > wanted) return 'done'
    if (qCur === wanted) return 'active'
    return 'pending'
  }

  const ingestionNodes: NodeDef[] = [
    {
      key: 'load',
      x: 16,
      y: 30,
      w: 108,
      h: 50,
      title: 'Load',
      sub: '.txt / .md',
      badge: `${docCount}f`,
      state: ingState(0),
      ports: { right: true },
    },
    {
      key: 'chunk',
      x: 142,
      y: 30,
      w: 108,
      h: 50,
      title: 'Chunk',
      sub: 'Passages',
      state: ingState(1),
      ports: { left: true, right: true },
    },
    {
      key: 'embed-i',
      x: 268,
      y: 30,
      w: 108,
      h: 50,
      title: 'Embed',
      sub: embeddingLabel,
      badge: telemetry.dimensions ? `${telemetry.dimensions}d` : '384d',
      state: ingState(2),
      ports: { left: true, right: true },
    },
    {
      key: 'store',
      x: 394,
      y: 30,
      w: 110,
      h: 50,
      title: 'Store',
      sub: 'Write JSON',
      badge: ingestionChunks !== null ? `${ingestionChunks}v` : undefined,
      state: ingState(3),
      ports: { left: true, bottom: true },
    },
  ]

  const queryNodes: NodeDef[] = [
    {
      key: 'question',
      x: 16,
      y: 196,
      w: 140,
      h: 52,
      title: 'Question',
      sub: 'Query input',
      state: qState('question'),
      ports: { right: true },
    },
    {
      key: 'embedding',
      x: 190,
      y: 196,
      w: 140,
      h: 52,
      title: 'Embed',
      sub: telemetry.dimensions ? `${telemetry.dimensions}-dim vec` : '384-dim vec',
      badge: telemetry.embeddingMs ? `${telemetry.embeddingMs}ms` : undefined,
      state: qState('embedding'),
      ports: { left: true, right: true },
    },
    {
      key: 'retrieve',
      x: 364,
      y: 196,
      w: 140,
      h: 52,
      title: 'Search',
      sub: 'Cosine sim',
      state: qState('retrieve'),
      ports: { left: true, top: true, bottom: true },
    },
    {
      key: 'rerank',
      x: 364,
      y: 274,
      w: 140,
      h: 52,
      title: 'Rank',
      sub: 'Sort top-K',
      badge: telemetry.chunksUsed !== undefined ? `${telemetry.chunksUsed} hits` : 'top 4',
      state: qState('rerank'),
      ports: { top: true, left: true },
    },
    {
      key: 'context',
      x: 190,
      y: 274,
      w: 140,
      h: 52,
      title: 'Context',
      sub: 'Best passage',
      badge: telemetry.score !== undefined ? telemetry.score.toFixed(2) : undefined,
      state: qState('context'),
      ports: { right: true, left: true },
    },
    {
      key: 'answer',
      x: 16,
      y: 274,
      w: 140,
      h: 52,
      title: 'Answer',
      sub: 'Grounded',
      badge: telemetry.latencyMs ? `${telemetry.latencyMs}ms` : undefined,
      state: qState('answer'),
      ports: { right: true },
    },
  ]

  const edgeClass = (fromState: NodeState, toState?: NodeState) => {
    if (toState === 'active') return 'svg-edge active'
    if (fromState === 'done') return 'svg-edge done'
    if (fromState === 'active') return 'svg-edge active'
    return 'svg-edge pending'
  }

  const handleKey = (key: string) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onInspect(key)
    }
  }

  const renderNode = (node: NodeDef) => {
    const isInspected = inspectedStage === node.key
    return (
      <g
        key={node.key}
        className={`svg-node ${node.state} ${isInspected ? 'inspected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`Inspect ${node.title} stage`}
        onClick={() => onInspect(node.key)}
        onKeyDown={handleKey(node.key)}
      >
        <rect
          x={node.x}
          y={node.y}
          width={node.w}
          height={node.h}
          rx={7}
          className="svg-node-box"
        />
        <text x={node.x + 11} y={node.y + 21} className="svg-node-title">
          {node.title}
        </text>
        <text x={node.x + 11} y={node.y + 38} className="svg-node-sub">
          {node.sub}
        </text>
        {node.badge && (
          <g>
            <rect
              x={node.x + node.w - 44}
              y={node.y + 8}
              width={36}
              height={16}
              rx={4}
              className="svg-node-badge-bg"
            />
            <text
              x={node.x + node.w - 26}
              y={node.y + 19}
              textAnchor="middle"
              className="svg-node-badge-text"
            >
              {node.badge}
            </text>
          </g>
        )}
        {node.ports.left && (
          <circle cx={node.x} cy={node.y + node.h / 2} r={3} className="svg-port" />
        )}
        {node.ports.right && (
          <circle cx={node.x + node.w} cy={node.y + node.h / 2} r={3} className="svg-port" />
        )}
        {node.ports.top && (
          <circle cx={node.x + node.w / 2} cy={node.y} r={3} className="svg-port" />
        )}
        {node.ports.bottom && (
          <circle cx={node.x + node.w / 2} cy={node.y + node.h} r={3} className="svg-port" />
        )}
      </g>
    )
  }

  const storeState: NodeState =
    ingestionStep === 'done'
      ? 'done'
      : queryStep === 'searching'
        ? 'active'
        : docCount > 0
          ? 'done'
          : 'pending'

  return (
    <div className="svg-graph-wrap">
      <svg
        viewBox="0 0 520 342"
        className="svg-graph"
        role="img"
        aria-label="Real-time RAG architecture telemetry graph"
      >
        <defs>
          <pattern id="dot-grid" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.9" fill="#232b3b" />
          </pattern>
        </defs>

        {/* Blueprint dot-grid background */}
        <rect x="0" y="0" width="520" height="342" rx="8" fill="#0e1219" />
        <rect x="0" y="0" width="520" height="342" rx="8" fill="url(#dot-grid)" />

        {/* Zone outlines */}
        <rect
          x="8"
          y="8"
          width="504"
          height="84"
          rx="6"
          fill="rgba(24, 29, 41, 0.55)"
          stroke="#262e3d"
          strokeDasharray="4 3"
        />
        <text x="16" y="21" className="svg-zone-label">
          INGESTION · {kbName.toUpperCase()}
        </text>

        <rect
          x="8"
          y="174"
          width="504"
          height="160"
          rx="6"
          fill="rgba(24, 29, 41, 0.55)"
          stroke="#262e3d"
          strokeDasharray="4 3"
        />
        <text x="16" y="188" className="svg-zone-label">
          QUERY &amp; RETRIEVAL
        </text>

        {/* Ingestion Edges */}
        <path d="M 124 55 L 142 55" className={edgeClass(ingState(0), ingState(1))} />
        <path d="M 250 55 L 268 55" className={edgeClass(ingState(1), ingState(2))} />
        <path d="M 376 55 L 394 55" className={edgeClass(ingState(2), ingState(3))} />

        {/* Store -> vector_store.json -> Search Bezier Bridge */}
        <path
          d="M 449 80 C 449 110, 355 130, 344 130"
          className={
            ingestionStep === 'done'
              ? 'svg-edge done'
              : ingState(3) === 'active'
                ? 'svg-edge active'
                : 'svg-edge pending'
          }
        />
        <path
          d="M 344 136 C 365 136, 434 152, 434 196"
          className={
            qCur >= 2
              ? qState('retrieve') === 'active'
                ? 'svg-edge active'
                : 'svg-edge done'
              : 'svg-edge pending'
          }
        />

        {/* Query Edges */}
        <path d="M 156 222 L 190 222" className={edgeClass(qState('question'), qState('embedding'))} />
        <path d="M 330 222 L 364 222" className={edgeClass(qState('embedding'), qState('retrieve'))} />
        <path d="M 434 248 L 434 274" className={edgeClass(qState('retrieve'), qState('rerank'))} />
        <path d="M 364 300 L 330 300" className={edgeClass(qState('rerank'), qState('context'))} />
        <path d="M 190 300 L 156 300" className={edgeClass(qState('context'), qState('answer'))} />

        {/* Shared vector_store.json Datastore Pill */}
        <g
          className={`svg-datastore ${storeState} ${inspectedStage === 'storage' ? 'inspected' : ''}`}
          role="button"
          tabIndex={0}
          aria-label="Inspect vector_store.json"
          onClick={() => onInspect('storage')}
          onKeyDown={handleKey('storage')}
        >
          <rect x="176" y="112" width="168" height="38" rx="19" className="svg-datastore-box" />
          <circle cx="195" cy="131" r="4" className="svg-datastore-led" />
          <text x="206" y="129" className="svg-datastore-title">
            vector_store.json
          </text>
          <text x="206" y="142" className="svg-datastore-sub">
            {kbName} · {docCount} {docCount === 1 ? 'file' : 'files'}
          </text>
          <circle cx="344" cy="131" r={3} className="svg-port" />
        </g>

        {/* Nodes */}
        {ingestionNodes.map(renderNode)}
        {queryNodes.map(renderNode)}
      </svg>
    </div>
  )
}

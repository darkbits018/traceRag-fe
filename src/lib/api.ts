const defaultApiHost = typeof window === 'undefined' ? 'localhost' : window.location.hostname
const configuredApiBase = import.meta.env.VITE_API_BASE_URL
const API_BASE = (() => {
  const base = configuredApiBase ?? `http://${defaultApiHost}:8000/api/v1`
  if (typeof window === 'undefined') return base.replace(/\/$/, '')
  try {
    const url = new URL(base)
    const localHosts = ['localhost', '127.0.0.1']
    if (localHosts.includes(url.hostname) && localHosts.includes(defaultApiHost)) url.hostname = defaultApiHost
    return url.toString().replace(/\/$/, '')
  } catch {
    return base.replace(/\/$/, '')
  }
})()

export type SessionInfo = { authenticated: boolean; csrf_token: string; workspace_expires_in_hours: number | null; sign_in_available: boolean }
let sessionRequest: Promise<SessionInfo> | null = null

export function getSessionInfo(): Promise<SessionInfo> {
  if (!sessionRequest) {
    sessionRequest = fetch(`${API_BASE}/session`, { credentials: 'include' })
      .then(async response => {
        if (!response.ok) throw new Error('Could not start a private temporary workspace.')
        return response.json() as Promise<SessionInfo>
      })
      .catch(error => { sessionRequest = null; throw error })
  }
  return sessionRequest
}

export type ApiDocument = {
  id: string
  filename: string
  media_type: string
  size_bytes: number
  character_count: number
  uploaded_at: string
  page_spans: { page_number: number; start_char: number; end_char: number }[]
}

export type ApiPageSpan = { page_number: number; start_char: number; end_char: number }

export type DocumentDetails = ApiDocument & { text: string }

export type Evidence = {
  document_id: string
  filename: string
  chunk_index: number
  text: string
  score: number
  start_char: number
  end_char: number
  section_path: string[]
  source_pages: number[]
}

export type SearchResult = {
  query: string
  strategy: string
  results: Evidence[]
  total_chunks: number
}

export type GeneratedAnswer = {
  query: string
  answer: string
  strategy: string
  model: string
  citations: { document_id: string; filename: string; chunk_index: number; quote: string; verified: boolean; source_pages: number[] }[]
  citation_precision: number
  evidence_coverage: number
  retrieval_latency_ms: number
  generation_latency_ms: number
  input_tokens?: number | null
  output_tokens?: number | null
  faithfulness_score?: number | null
  faithfulness_judge_model?: string | null
  faithfulness_judge_latency_ms?: number | null
  faithfulness_claims?: { claim: string; supported: boolean; explanation: string }[]
}

export type EvaluationRequest = {
  cases: { id: string; query: string; document_ids?: string[] | null; reference_answer?: string | null; is_answerable?: boolean; relevant_passages: { document_id: string; start_char: number; end_char: number; relevance?: number }[] }[]
  strategies: string[]
  cutoffs: number[]
  evaluate_answers?: boolean
}

export type EvaluationResult = {
  run_id?: string | null
  benchmark_id?: string | null
  created_at?: string | null
  case_count: number
  cutoffs: number[]
  results: { strategy: string; query_count: number; latency_ms_mean: number; latency_ms_p50?: number | null; latency_ms_p95?: number | null; throughput_qps?: number | null; error_rate?: number | null; recall_at_k: Record<string, number>; precision_at_k: Record<string, number>; success_at_k?: Record<string, number>; map_at_k?: Record<string, number>; mrr: number; ndcg_at_k: Record<string, number>; queries: { case_id: string; query: string; relevant_chunk_count: number; retrieved_chunk_ids: string[]; latency_ms: number; error?: string | null; recall_at_k: Record<string, number>; precision_at_k: Record<string, number>; success_at_k?: Record<string, number>; average_precision_at_k?: Record<string, number>; reciprocal_rank: number; ndcg_at_k: Record<string, number> }[] }[]
  answer_results?: { strategy: string; query_count: number; error_rate: number; answer_correctness: number | null; answer_relevance: number | null; answer_completeness: number | null; faithfulness: number | null; citation_precision: number | null; evidence_coverage: number | null; abstention_accuracy: number | null; latency_ms_mean: number; latency_ms_p50: number; latency_ms_p95: number; input_tokens_mean: number | null; output_tokens_mean: number | null; generation_cost_usd_mean: number | null }[]
}

export type Benchmark = {
  id: string
  name: string
  created_at: string
  cases: EvaluationRequest['cases']
  strategies: string[]
  cutoffs: number[]
  evaluate_answers?: boolean
}

export type SavedRun = {
  id: string
  benchmark_id: string | null
  created_at: string
  request: EvaluationRequest
  result: EvaluationResult
}
export type EvaluationChatMessage = { role: 'user' | 'assistant'; content: string }

export type EvaluationRunList = { items: SavedRun[]; total: number }
export type ComparisonRun = {
  id: string; created_at: string; mode: 'evidence' | 'answers'; query: string
  document_ids: string[] | null; top_k: number; results: Record<string, unknown>
}
export type AccountProfile = { email: string; created_at: string }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase()
  const send = async (session: SessionInfo) => {
    const headers = new Headers(init?.headers)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('X-CSRF-Token', session.csrf_token)
    return fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' })
  }
  let response = await send(await getSessionInfo())
  // A stale CSRF token can occur after a session cookie changes in another tab
  // or while the browser is restoring a workspace. Refresh once and retry.
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => null)
    if (body?.detail === 'Session verification failed. Refresh and retry.') {
      sessionRequest = null
      response = await send(await getSessionInfo())
    }
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === 'string' ? body.detail : Array.isArray(body?.detail) ? body.detail.map((item: { msg?: string }) => item.msg ?? 'Invalid request').join('; ') : `Request failed (${response.status})`
    throw new Error(detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function getDocuments(): Promise<ApiDocument[]> {
  const result = await request<{ items: ApiDocument[] }>('/documents')
  return result.items
}

export async function getDocumentDetails(id: string): Promise<DocumentDetails> {
  return request<DocumentDetails>(`/documents/${encodeURIComponent(id)}`)
}

export async function uploadDocument(file: File): Promise<ApiDocument> {
  const form = new FormData()
  form.append('file', file)
  return request<ApiDocument>('/documents', { method: 'POST', body: form })
}

export async function deleteDocument(documentId: string): Promise<void> {
  await request<void>(`/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' })
}

export async function search(query: string, strategy: string, documentIds?: string[], topK = 5): Promise<SearchResult> {
  return request<SearchResult>('/retrieval/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, strategy, top_k: topK, document_ids: documentIds?.length ? documentIds : null }),
  })
}

export async function generateAnswer(query: string, strategy: string, documentIds?: string[], topK = 5): Promise<GeneratedAnswer> {
  return request<GeneratedAnswer>('/answers', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, strategy, top_k: topK, document_ids: documentIds?.length ? documentIds : null }),
  })
}

export async function runEvaluation(payload: EvaluationRequest): Promise<EvaluationResult> {
  return request<EvaluationResult>('/evaluation/run', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
}

export async function getBenchmarks(): Promise<Benchmark[]> { return request<Benchmark[]>('/evaluation/benchmarks') }
export async function createBenchmark(payload: Omit<Benchmark, 'id' | 'created_at'>): Promise<Benchmark> {
  return request<Benchmark>('/evaluation/benchmarks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
}
export async function runSavedBenchmark(id: string): Promise<EvaluationResult> {
  return request<EvaluationResult>(`/evaluation/benchmarks/${encodeURIComponent(id)}/run`, { method: 'POST' })
}
export async function chatAboutEvaluationRun(id: string, messages: EvaluationChatMessage[]): Promise<{ reply: string }> {
  return request<{ reply: string }>(`/evaluation/runs/${encodeURIComponent(id)}/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }),
  })
}
export async function getEvaluationRuns(): Promise<EvaluationRunList> { return request<EvaluationRunList>('/evaluation/runs?limit=100') }

export const API_URL = API_BASE
export function signInToSave(): void {
  sessionStorage.setItem('retrieval-lab-signin-pending', '1')
  window.location.assign(`${API_BASE}/auth/login`)
}
export async function signOut(): Promise<void> {
  await request<{ authenticated: boolean }>('/auth/logout', { method: 'POST' })
  sessionRequest = null
}
export async function authenticate(email: string, password: string, createAccount: boolean): Promise<void> {
  await request<{ authenticated: boolean }>(createAccount ? '/auth/register' : '/auth/signin', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  })
  sessionRequest = null
}
export async function requestPasswordReset(email: string): Promise<{ message: string; reset_url?: string }> {
  return request<{ message: string; reset_url?: string }>('/auth/password-reset/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
  })
}
export async function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  return request<{ message: string }>('/auth/password-reset/confirm', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, new_password: newPassword }),
  })
}
export async function getAccountProfile(): Promise<AccountProfile> { return request<AccountProfile>('/auth/profile') }
export async function getComparisonRuns(): Promise<ComparisonRun[]> {
  return (await request<{ items: ComparisonRun[]; total: number }>('/comparisons/runs?limit=50')).items
}
export async function getComparisonCount(): Promise<number> {
  return (await request<{ items: ComparisonRun[]; total: number }>('/comparisons/runs?limit=1')).total
}
export async function saveComparisonRun(payload: Omit<ComparisonRun, 'id' | 'created_at'>): Promise<ComparisonRun> {
  return request<ComparisonRun>('/comparisons/runs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
}

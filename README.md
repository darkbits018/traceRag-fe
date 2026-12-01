# Retrieval Lab Frontend

React and TypeScript workspace for exploring uploaded documents, comparing retrieval strategies, inspecting generated answers, and running repeatable retrieval benchmarks. The frontend talks to the [Retrieval Lab backend](https://github.com/darkbits018/RetrievalLab-be).

## Features

- Upload PDF, DOCX, and Markdown documents and browse extracted document metadata.
- Delete documents from the current workspace with a confirmation step.
- Compare keyword, vector, and hybrid retrieval using a shared query, document selection, and top-k setting.
- Compare retrieved evidence or generated answers, citations, timing, and faithfulness assessments.
- Build labeled benchmark cases from selected source-text passages, save benchmark datasets, rerun them, and inspect run history.
- View Recall@k, Precision@k, MRR, nDCG@k, and retrieval latency for each strategy.

## Requirements

- Node.js 18 or newer and npm.
- A running Retrieval Lab backend. Answer comparison also requires the backend's optional LLM provider configuration.

## Quick start

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`). By default, the API uses the same host as the page (for example, `http://127.0.0.1:5176` calls `http://127.0.0.1:8000/api/v1`). This keeps the session cookie on the same site during local development.

To use a different backend, set `VITE_API_BASE_URL` in `.env` before starting Vite. Keep the frontend and API on the same site when using cookie-based sessions:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

The backend must allow the frontend origin in its `CORS_ORIGINS`, usually `http://localhost:5173`. Start the backend separately; see its [setup guide](https://github.com/darkbits018/RetrievalLab-be/blob/feature/backend-foundation/README.md).

The app starts an isolated temporary workspace through `GET /session`. Documents and evaluation data are scoped to that browser workspace and expire after the configured inactivity period (24 hours by default). If backend OIDC is configured, **Sign in to save** promotes the current workspace to persistent account storage. Read the backend [security model](https://github.com/darkbits018/RetrievalLab-be/blob/feature/backend-foundation/docs/SECURITY.md) before deployment.

For a public deployment with a private backend, set `VITE_API_BASE_URL=/api/v1` and route that same-origin path through your host's private proxy/BFF. A public static frontend cannot reach a network-private backend by itself. Keep API, provider, and OIDC secrets on the backend or proxy, never in `VITE_*` variables.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite development server |
| `npm run build` | Type-check with TypeScript and produce a production build in `dist/` |
| `npm run preview` | Serve the built app locally for preview |

## Workspace guide

- **Overview:** document and evaluation activity summaries.
- **Documents:** upload supported files and inspect the API-backed document list.
- **Compare:** run the same query through all three strategies with consistent inputs. Switch between retrieved-evidence and generated-answer comparison.
- **Evaluations:** select relevant source text for each question, save a benchmark, rerun it, and inspect persisted results.

See [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) for detailed usage and [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for architecture and frontend API configuration. Metric meanings and limits are described in the backend [metrics guide](https://github.com/darkbits018/RetrievalLab-be/blob/feature/backend-foundation/docs/METRICS.md).

## Project structure

```text
src/
  app/App.tsx       workspace pages and UI state
  lib/api.ts        typed backend API client
  *.css             application and page styling
  main.tsx          React entry point
docs/               usage and frontend development guides
```

## License

No license has been declared yet. Ask the repository owner before reusing this project outside its intended context.

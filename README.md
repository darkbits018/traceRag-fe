# TraceRAG

**Ask questions about your documents and see how every answer is found—step by step, in plain English.**

TraceRAG turns document Q&A into a transparent, visual workspace. Instead of guessing where an AI answer came from, you can organize your files into separate knowledge bases, ask a question, and watch the system find, score, and verify the exact passage behind the response.

---

## Workspace at a Glance

The workspace is split into three focused areas, with collapsible sidebars on both edges so you can keep only what you need in view:

```text
+-------------------+-----------------------------------+-------------------+
|  Knowledge Base   |             TraceRAG              |    Live Trace     |
|  (Left Drawer)    |         (Center Workspace)        |  (Right Drawer)   |
|                   |                                   |                   |
| • Create & switch | • Ask questions in plain language | • System flow map |
|   knowledge bases | • View grounded answers           | • Plain-English   |
| • Upload .txt or  | • See exact source & match score  |   execution logs  |
|   .md documents   | • Clear chat anytime              | • Top passage &   |
| • Delete files or |                                   |   response metrics|
|   collections     |                                   |                   |
+-------------------+-----------------------------------+-------------------+
```

---

## Key Features

### 1. Multiple Knowledge Bases
- Keep topics separate by creating dedicated knowledge bases (for example: *Product Docs*, *HR Policies*, or *Research Notes*).
- Switch between collections with a single click—your questions only search the active knowledge base.
- Remove custom collections whenever you no longer need them.

### 2. Simple Document Management
- Drag and drop or browse to upload **plain text (`.txt`)** and **Markdown (`.md`, `.markdown`)** files directly into any knowledge base.
- View every file inside a collection and delete individual documents with a quick confirmation step.

### 3. Grounded Answers with Source Proof
- Every answer includes a citation badge showing the **document name**, **passage number**, and **match score**.
- If no relevant information exists in the selected knowledge base, TraceRAG tells you honestly instead of making something up.

### 4. Live System Flow & Plain-English Logs
- **System flow:** Watch your question move through **Input** (Question → Embedding), **Retrieval** (Retrieve → Rerank), and **Generation** (Context → Answer) in real time.
- **Execution logs:** Read a clear, timestamped timeline explaining every decision the system made.
- **Metrics strip:** Check response time, passages used, confidence score, and active model at a glance.

---

## How to Use TraceRAG

1. **Open the left sidebar** and click **Knowledge base** to pick an existing collection or create a new one.
2. **Add your documents** using the **Add document** tab (drag and drop `.txt` or `.md` files).
3. **Type a question** in the center chat box (or click one of the starter prompts).
4. **Inspect the right sidebar** to watch the live pipeline, read the top-matching passage, or review the plain-English logs.

---

## Running Locally

You will need **Node.js (18 or newer)** installed on your computer, along with the TraceRAG backend running locally.

1. Install dependencies:
   ```powershell
   npm install
   ```
2. Start the app:
   ```powershell
   npm run dev
   ```
3. Open the local link shown in your terminal in any web browser.

---

## Supported File Types

- Plain Text (`.txt`)
- Markdown (`.md`, `.markdown`)

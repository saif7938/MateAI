# Assignment 3 – AI-augmented Workspace Search (MateAI)

CSE325 Software Construction and Development · Syed Razi (FA23-BSE-134) · Saif Ur Rehman (FA23-BSE-139)

This branch adds the hybrid search designed in Assignments 1 and 2 to the real MateAI code base:
BM25 keyword ranking (deterministic core) plus an `all-MiniLM-L6-v2` meaning retriever behind the
`EmbeddingProvider` interface, with input/output validation, fallback, human review, logging,
tests and a full evaluation. Default behaviour after the A3 decision: **BM25 keeps the ranking;
the AI only adds a separate "Possible matches – please check" section** (`SEARCH_FUSION=suggest`).

## Requirements

* Node.js 20 or newer (tested on 22.23.5), npm 10
* About 400 MB free RAM for the local model
* Python 3.11+ only for the optional UI tests (`pip install playwright==1.*`) and error analysis
* MongoDB is needed for the full MateAI app, **not** for the tests, demo or evaluation

## Set up and run (about 5 minutes)

```bash
git clone <repository-url> mateai && cd mateai/Backend
npm ci                     # exact versions from package-lock.json
npm run fetch-model        # downloads all-MiniLM-L6-v2 ONNX (87 MB) and checks its SHA-256
cp .env.example ../.env    # then fill in MONGO_URI / JWT secrets for the full app; never commit .env

npm test                   # 64 unit + integration tests (Jest, mock AI provider)
npm run test:coverage      # same, with coverage of business-rule and integration modules
npm run test:ai            # 5 AI-specific tests with the REAL model (node:test)
npm run lint               # ESLint (flat config) ; npm run format:check for Prettier
npm run demo               # one complete HTTP search with the real model; prints response + log line
```

Full evaluation (Q4), reproducible with seed 42:

```bash
node scripts/eval/prepare-data.js                         # downloads SQuAD v1.1 from GitHub, builds splits
node scripts/eval/evaluate-search.js --set validation     # used only for choosing k and thresholds
node scripts/eval/evaluate-search.js --set test           # ~5 min first time (embeddings), ~2 min cached
node scripts/eval/perf-search.js 1000 20                  # latency, memory, concurrency with real model
python3 scripts/eval/error-analysis.py                    # error categories and examples
```

UI system tests (needs the built frontend and Chrome):

```bash
cd ../Frontend && npm install && VITE_API_BASE_URL=/api/v1 npx vite build && cd ../Backend
node scripts/ui-demo-server.js 5055 &  node scripts/ui-demo-server.js 5056 --ai-down &
python3 tests/ui/ui_system_tests.py      # writes screenshots to ../reports/ui/
```

Note: `npm ci` fails in `Frontend/` because the original lock file is out of sync with
`package.json` (pre-existing); use `npm install` there.

## Where things are

| Layer | Folder / file |
|---|---|
| AI component (replaceable) | `Backend/services/embeddings/` – `embeddingProvider.js` (interface + output validation), `localMiniLMAdapter.js`, `geminiEmbeddingAdapter.js`, `mockEmbeddingAdapter.js`, `providerGuard.js`, `providerFactory.js` |
| Business rules (deterministic) | `Backend/services/search/` – `inputValidator.js`, `bm25.js`, `lexicalRetriever.js`, `rankFusion.js`, `confidencePolicy.js`, `resultValidator.js`, `searchService.js`, `chunker.js`, `chunkIndexer.js`, `searchLogger.js`, `legacySearch.js` |
| Data access | `Backend/data/searchRepository.memory.js`, `Backend/data/searchRepository.mongo.js`, models `NoteChunk`, `SearchLog`, `SearchFeedback` |
| Configuration | `Backend/config/search.config.js` (reads environment only), `Backend/.env.example` |
| HTTP | `Backend/controllers/search.controller.js`, `Backend/routes/search.routes.js`, `Backend/app.js` |
| UI | `Frontend/src/pages/Search.jsx`, `Frontend/src/styles/search-ai.css` |
| Tests | `Backend/tests/unit`, `tests/integration`, `tests/ai`, `tests/ui` |
| Evaluation | `Backend/scripts/eval/` (outputs in `reports/eval/`) |

## Configuration switches

| Variable | Default | Effect |
|---|---|---|
| `SEARCH_ENGINE` | `hybrid` | `legacy` = original regex search (rollback) |
| `SEARCH_SEMANTIC_ENABLED` | `true` | feature flag for the AI part |
| `SEARCH_FUSION` | `suggest` | `rrf` = Assignment 1 fusion (failed the gate) |
| `EMBEDDING_PROVIDER` | `local` | `gemini` or `mock`; no code change needed |
| `SEARCH_AI_TIMEOUT_MS` | `800` | AI time budget before keyword fallback |
| `SEARCH_SCORE_FLOOR` / `REVIEW` / `HIGH` | 0.35 / 0.45 / 0.65 | confidence policy (set on validation split) |

## Known limitations

* `MongoSearchRepository` is written but was not run against a live MongoDB (no server in our test environment).
* The 150-query labelled MateAI set planned in Assignment 1 does not exist yet; SQuAD is a stand-in.
* The Gemini adapter is tested only with a mocked `fetch` (no API key used).

## Third-party sources

Express, Mongoose, Jest, Supertest, ESLint, Prettier, Transformers.js (`@huggingface/transformers`),
ONNX Runtime; model `sentence-transformers/all-MiniLM-L6-v2` (Apache-2.0, ONNX export by Xenova,
re-packaged on npm as `@maycombhq/embed-model@2.0.0-beta.1`, verified by SHA-256); dataset SQuAD v1.1
(CC BY-SA 4.0, Rajpurkar et al. 2016).

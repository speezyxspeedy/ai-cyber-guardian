# API and local operations

FastAPI serves OpenAPI at `/openapi.json` and interactive documentation at `/docs`. Send JSON unless the endpoint says multipart. Dates filter UTC analysis timestamps.

| Method and path | Purpose |
|---|---|
| GET `/api/health`, `/api/model/info` | Database, model and runtime status |
| GET `/api/model/metrics`, `/api/dataset/summary` | Stored model and dataset artifacts, null before training |
| GET `/api/dashboard` | Aggregate prediction and incident counts, filter by `session_id`, `start`, `end` |
| POST `/api/predict` | One row using `{"features":{"flow_duration":100}}`. Supply all required model features. |
| POST `/api/predict/batch` | Up to 512 rows using `{"rows":[{"features":{...}}]}` |
| POST `/api/datasets/upload` | Multipart field `file`. Returns a validation summary and up to 5 preview rows. |
| GET `/api/datasets`, DELETE `/api/datasets/{id}` | Manage validated uploaded inputs |
| POST `/api/analyses` | Start an upload job with `{"upload_id":"..."}` |
| GET `/api/analyses`, `/api/analyses/{id}` | History, progress and supervised summary when eligible labels exist |
| GET `/api/flows`, `/api/flows/{id}`, `/api/flows/export` | Search, inspect and export saved predictions |
| GET `/api/alerts`, `/api/timeline` | Prioritized detections and timestamped heuristic groups |
| GET/POST `/api/incidents`, GET/PATCH `/api/incidents/{id}` | Open, assign and manage analyst cases |
| POST `/api/incidents/{id}/notes` | Add a persisted note with `{"text":"..."}` |
| POST `/api/flows/{id}/feedback` | Record analyst feedback separately |
| GET `/api/explain/{flow_id}` | Signed Integrated Gradients from the matching model |
| GET `/api/replay`; POST `/api/replay/start` | Replay state and start with an upload ID and optional speed |
| POST `/api/replay/{action}` | Pause, resume, stop, reset or change speed with an analysis ID |
| GET `/api/events` | Server-Sent Events carrying state revisions |
| POST `/api/assistant/query` | Local answer from `question` and optional `flow_id` |
| GET/POST `/api/reports`, GET `/api/reports/{id}` | Create and export report snapshots with optional `format=pdf/csv` |
| GET/PATCH `/api/settings`, POST `/api/settings/purge` | Saved preferences and expired-upload cleanup |

Validation returns HTTP 422, missing IDs 404, invalid workflow transitions 409, oversized input 413, and unavailable model inference 503. Mutation requests are restricted to the configured local origins and the API limits request, CSV, row and batch sizes. Use `.env` to set origins, database location, artifact source and limits. CORS does not serve as authentication. Access is single-user, limited to the local machine. Keep Uvicorn bound to loopback and the Docker port published to loopback.

SQLite enables foreign keys and write-ahead logging. Restart marks in-progress jobs interrupted. Committed flow batches and cases persist. Replay uses one in-process worker coordinator, so run one Uvicorn server worker. Retention deletes old uploaded datasets at startup and when requested, skipping active jobs. Existing analyses store a separate copy of prediction evidence. Remove a disposable workspace database using a deliberate local maintenance workflow after stopping the backend and backing up data you need.

Startup applies SQLAlchemy schema revision 1, records it in `schema_migrations`, and rejects databases with a newer revision. Take a backup before applying future schema revisions. PostgreSQL requires a compatible SQLAlchemy driver and separate verification.

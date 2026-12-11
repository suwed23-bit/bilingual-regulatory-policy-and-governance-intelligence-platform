# PolicyBridge

PolicyBridge connects Maldivian regulatory, policy, and governance documents at provision level in English and Dhivehi. Start with [AGENTS.md](AGENTS.md), [HANDOFF.md](HANDOFF.md), and the [master specification](docs/MASTER_SPEC.md).

## Phase 0 local setup

Use Linux or Codespaces with Node.js from `.nvmrc` and npm 11.19.1. The local scaffold serves a synthetic bilingual specimen and a versioned health endpoint. No credentials or AI provider are required.

```sh
npm ci
npm run dev:api
```

In a second terminal, run `npm run dev` and open http://127.0.0.1:5173. Vite proxies `/api` to the API on port 3001. The processes listen on loopback. In Codespaces, keep forwarded ports private.

Run `npm run build` to produce `dist/web` and `dist/api`. Use `node dist/api/apps/api/src/server.js` to smoke-test the compiled API. Install the test browser with `npx playwright install --with-deps chromium` on a machine where OS dependency installation is authorized. See [Phase 0 validation](docs/PHASE_0_VALIDATION.md) for checks.

Only synthetic data belongs in this public repository. Follow the approval gate before new implementation or deployment.

## Local workspace sign-in

The workspace slice uses PostgreSQL and a local Keycloak realm. Use Docker Compose and synthetic users only. Bindings are on loopback. Keep the identity provider and database ports private. Web sign-in uses the exact origin `http://localhost:5173` and the realm issuer `http://localhost:8080/realms/policybridge`. The forwarded Codespaces preview already works for the Phase 0 specimen. A hosted sign-in callback requires separate approved configuration.

On the first run, create local passwords and start the two services. Keep the generated values for subsequent restarts of the same local database.

```sh
export PB_DB_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export PB_DB_APP_PASSWORD="$(openssl rand -hex 24)"
export PB_OIDC_CLIENT_SECRET="$(openssl rand -hex 24)"
export PB_FIXTURE_PASSWORD="$(openssl rand -hex 24)"
docker compose up -d --wait
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge < infra/db/migrations/001_identity.up.sql
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge < infra/db/seed.sql
export PB_DATABASE_URL="postgresql://policybridge_app:${PB_DB_APP_PASSWORD}@127.0.0.1:5432/policybridge"
export PB_OIDC_ISSUER=http://localhost:8080/realms/policybridge
export PB_OIDC_CLIENT_ID=policybridge
export PB_APP_ORIGIN=http://localhost:5173
export PB_AUTH_ENABLED=true
curl --fail --silent --retry 30 --retry-all-errors --retry-delay 2 "$PB_OIDC_ISSUER/.well-known/openid-configuration" > /dev/null
npm run dev:api
```

In a second terminal run `npm run dev`, open `http://localhost:5173`, and sign in as `north` or `south` using the generated fixture password. The migration runs once per fresh database. Restarts reuse the existing PostgreSQL data and consistently configured credentials. App logout ends the PolicyBridge session. The IdP can still hold its own single sign-on session.

To run the identity browser tests, stop the development web and API processes so Playwright can start them. In the environment containing the above settings, also set:

```sh
export PB_DATABASE_ADMIN_URL="postgresql://policybridge_migrator:${PB_DB_ADMIN_PASSWORD}@127.0.0.1:5432/policybridge"
npm run test:e2e -- identity --output=test-results/identity
```

The identity browser tests intentionally revoke a synthetic membership and expire a synthetic session. Use a disposable local database only. `001_identity.down.sql` drops the four identity and membership tables and the login-attempt table. Verify it on disposable data. Back up any retained environment before a rollback.

## Local private documents

Use a disposable, seeded identity database and synthetic files only. From the
repository root, apply the document migration and seed after the identity setup:

```sh
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge < infra/db/migrations/002_documents.up.sql
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge < infra/db/seed-documents.sql
export PB_PRIVATE_DOCUMENT_ROOT="$(mktemp -d)"
cp fixtures/synthetic/documents/* "$PB_PRIVATE_DOCUMENT_ROOT/"
```

Start the API from the repository root with the identity settings above. The
storage directory must be absolute, outside the project, and writable only by a
trusted local operator. If the variable is unset, document routes are disabled.
The workspace documents endpoint supports `limit` (1–100, default 25) and an
`after` cursor set to the last returned document UUID. Append a document UUID for
detail and `/download` for its latest original. Inaccessible detail and download
requests return 404. Workspace members need an explicit grant for restricted
documents, even if they own the workspace. Existing transfers may complete after
revocation.

The focused integration test uses disposable fixture state and restores grants
and membership in cleanup. With that database running, use:

```sh
PB_DOCUMENT_TEST_ADMIN_URL="$PB_DATABASE_ADMIN_URL" \
PB_DOCUMENT_TEST_APP_URL="$PB_DATABASE_URL" npm run test:integration
```

The identity end-to-end command also exercises document download and revocation
when the document root is set. Unset the root and restart the API to disable
document routes without touching data. The down migration drops document
metadata, versions, and grants, while stored files remain in place.

## Local PDF and text ingestion

After setting up the disposable identity and private-document database above,
apply the ingestion migration and restart the API with ingestion enabled:

```sh
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge < infra/db/migrations/003_ingestion.up.sql
export PB_INGESTION_ENABLED=true
npm run dev:api
```

Use the local identity origin `http://localhost:5173`. Sign in with a synthetic
editor, admin, or owner and select a workspace to open the private library.
Upload the English PDF and the Dhivehi UTF-8 text file under
`fixtures/synthetic/ingestion/`. Uploads begin restricted to the uploader.
The API allows PDF and TXT files up to 5 MiB, with at most 40 PDF pages or 5,000
text lines. An empty PDF extraction is marked as requiring OCR. The local
worker runs one parser process at a time with a 12-second timeout. Failed jobs
are retried once. The library stops automatic status checks and offers manual
refresh when a job remains queued or processing.

The API uses a same-origin multipart `POST` to the workspace documents endpoint
with one `file` part and a UUID `Idempotency-Key`. An identical retry returns
the first document ID. The app limits concurrent uploads and the number of
ingestion records per workspace. Downloads become available after the parser
publishes the immutable original. Only approved local synthetic files belong
in this slice. OCR, malware screening, DOCX, translation, and production
storage are separate work.

With the tests pointed at the disposable database, set
`PB_INGESTION_TEST_ADMIN_URL` and `PB_INGESTION_TEST_APP_URL` to the migrator
and runtime URLs and run
`node --import tsx --test --test-concurrency=1 apps/api/src/*.test.ts`.
The sequential setting prevents the synthetic membership revocation tests
from racing each other. With the identity and ingestion variables above set,
run `npm run test:e2e -- identity ingestion` with the dev servers stopped so
Playwright can start them.

To disable new uploads and the worker, unset `PB_INGESTION_ENABLED` and restart
the API. Existing authorized original downloads continue through the private
document routes. Migration `003_ingestion.down.sql` drops job state and
extracted text, revokes runtime insert grants, and retains document metadata
and originals. Back up the database and private root before rollback. If a
process dies during an ambiguous database commit, an unreferenced
`.quarantine-` file may remain. Reconcile its UUID with `ingestion_jobs` while
the API is stopped before removing any file.

## Local translation evaluation

PolicyBridge can review genuine offline Dhivehi ↔ English drafts for a selected
PDF page or TXT line. The feature is disabled by default. The evaluated mT5
checkpoint made critical fidelity errors and is available only for controlled
synthetic evaluation. A reviewed label records a human workflow action.

Use the disposable local ingestion setup and apply `004_translation.up.sql`
after migration 003. In a separate environment, install the CPU build of
PyTorch 2.9.1 and Transformers 4.57.3 with SentencePiece 0.2.1. Download the
configuration, tokenizer and SafeTensors weights for
`alakxender/mt5-base-dv-en-md` at revision
`bc9a6a3a183f26618883db9016ab7aa5c9c7ef4a` to a trusted local directory.
Keep the model, virtual environment, files and review outputs outside the
repository. The browser never calls a model provider.

```sh
export PB_TRANSLATION_EVALUATION=true
export PB_TRANSLATION_PYTHON=/absolute/path/to/venv/bin/python
export PB_TRANSLATION_MODEL_DIR=/absolute/path/to/model
npm run dev:api
```

From Library, open extracted text and follow **Translate document**. Select a
source language and anchor, generate a draft and refresh it if needed. Editors
can save revisions. Reviewers, admins and owners can mark a revision reviewed.
The worker accepts one active job per workspace, uses one child at a time per
API process and tries a failed job up to twice. It rejects oversized input and
output. The subprocess uses offline model loading, a 30-second wall clock
limit, two CPU threads and a 5 GiB address-space limit. Use trusted Python and
model directories. Run the API and worker from the repository root. Use
synthetic documents only.

Run the mechanical smoke check with the same model and interpreter:

```sh
"$PB_TRANSLATION_PYTHON" scripts/benchmark-translation.py \
  "$PB_TRANSLATION_MODEL_DIR" fixtures/synthetic/translation-smoke.json
```

The smoke check reports target script and selected numeric markers. Qualified
bilingual scoring against rights-cleared human references is a separate
acceptance step. Disable generation and review routes by unsetting
`PB_TRANSLATION_EVALUATION` and restarting. The down migration deletes draft
history and job metadata. Back up retained drafts before rollback.

## Local Corpus Studio

Corpus Studio is opt-in and requires the identity database. With disposable
local identity already configured, apply `infra/db/migrations/005_corpus.up.sql`
and then `infra/db/seed-corpus.sql` to assign synthetic test roles. The seed
adds the South fixture account to the North test workspace as a reviewer,
rights approver and evaluator. Use a separate disposable database from
identity-only tests that assume those accounts have disjoint memberships.

```sh
export PB_CORPUS_ENABLED=true
npm run dev:api
```

Open `/corpus` after signing in and selecting a workspace. A workspace role
alone grants no corpus access. A trusted database operator assigns explicit
`corpus_members` roles to existing workspace members. Evaluator privileges
exclude contributors, corpus admins and previous authors of non-reference
entries in that corpus.
Contributors and corpus admins can register sources and enter drafts.
Evaluator-only users can enter restricted references. Reviewers approve or
reject submitted revisions from other contributors. A separate rights role
records source decisions. Evaluators can freeze or download snapshots, and
only an evaluator with reviewer rights can approve a held-out reference
from another evaluator.

Imports accept up to 50 pasted CSV or JSONL records with `en,dv,anchor,domain`.
Preview validation checks shape, exact duplicates, scripts, numeric markers
and obvious personal-data patterns. Near-duplicate detection and family
isolation run in the final corpus pipeline. Source and pair consent fields
are evidence references. Keep private workspace documents out of corpus
sources. Machine drafts remain identifiable and synthetic entries are
excluded from snapshots.

Use a normal repository-root API start with `python3` available for
snapshot creation. The bounded child runs the existing `corpus.py` outside
the repository and removes its temporary directory after the run. A
snapshot requires approved commercial training/evaluation rights,
reviewed human-origin content, separate training and validation groups,
20 legal benchmark pairs, and a separate general reference set. The
download is a JSON bundle with exact text contents under `artifacts`.
Write those strings as UTF-8 files, preserving newlines, into an approved
private evaluation directory. `registry.json` and its SHA-256 match the
manifest. The full bundle contains held-out text. Keep it restricted to
evaluators and a separately approved pilot operator. Revoking any source
invalidates retained snapshots for that workspace and stops future
downloads. A copy already downloaded must be withdrawn under the
owner's retention and audience controls.

Disable Corpus Studio by unsetting `PB_CORPUS_ENABLED` and restarting the
API. Back up the relevant corpus rows and snapshot manifests before schema
rollback. Verify restore in a disposable test database before relying on
a backup. `005_corpus.down.sql` deletes the corpus records, role grants,
revisions and snapshots. Identity, tenant documents and translation tables
are outside that migration.

See [the original contribution template](docs/DLCP_CONTRIBUTION_TEMPLATE.md)
for the first human collection. Apply the existing rights approval gate
before acquiring third-party texts or starting real training.

### Personal Development Mode

Apply `infra/db/migrations/006_corpus_personal.up.sql` after 005. With
`PB_CORPUS_ENABLED=true`, a database operator can provision a **new** workspace
for an existing authenticated user. Run `infra/db/create-personal-corpus.sql`
with `psql -v ON_ERROR_STOP=1` and supply `-v owner_id=<existing-user-uuid>`
and `-v workspace_name=<name>`. The script prints the new workspace ID.
Existing workspaces keep the organization workflow. Only the designated active
workspace owner can use the new personal corpus.

In `/corpus`, add a source and record the actual permissions. Add or import
pairs, edit them, and save an owner check. Changes to a checked entry return it
to draft. Under **Experiment datasets**, prepare a dataset and download it.
The dataset requires documented training rights, evaluation permission for
validation examples, and separate document families in the two splits. Only
owner-checked, human-origin pairs are eligible. Machine drafts and dictionary
terms can be edited and checked with their original provenance intact.
Revocation blocks future downloads of retained datasets.

Keep downloaded bundles and approvals in a private directory outside Git.
Extract only `manifest.json`, `registry.json`, `train.jsonl`,
`validation.jsonl`, and `quarantine.jsonl` from the bundle's `artifacts`
object, writing each string as UTF-8 with its original newlines. The explicit
command for an approved run is `python3 -B language-engine/train.py experiment
--config <config> --corpus <private-directory> --registry <registry.json>
--base <approved-base> --approval <private-approval.json>
--output <private-output>`. The approval uses scope `ple-personal-experiment`
and binds the dataset, config, verified model and zero cloud budget. The
command uses the existing bounded GPU trainer and supports `--resume` and
`--stop-after`. Validation metrics and checkpoints are labeled as personal
experiments. The formal pilot and comparative evaluator reject these artifacts.

To roll back, disable Corpus Studio, restart the API, and stop personal
workspace provisioning. Back up personal data before schema rollback. Migration
006 down refuses to run while personal workspaces or owner-checked entries
remain. The organization workflow can run on schema 005.

## Restricted Legal Library and Clause Explorer

Use a disposable identity and private-document database with migrations 001
through 003. Apply `infra/db/migrations/007_legal_provisions.up.sql`, then
provision an existing active workspace member in
`legal_curators(workspace_id,user_id)` as the migration operator. The existing
owner/admin/editor upload requirement also applies to import. Set
`PB_AUTH_ENABLED=true`, `PB_INGESTION_ENABLED=true`, and
`PB_LEGAL_ENABLED=true` with the existing private storage and local sign-in
settings. The runtime role cannot grant curator access.

Open `/legal-library` and register the exact source edition. For synthetic
verification, label the source synthetic, leave verification clear, and use
an existing synthetic PDF or TXT from `fixtures/synthetic/ingestion/`. Record
acquisition, storage, indexing and restricted display permission before
upload. Record export permission separately to enable original downloads.
Real sources require documented evidence and authorization for the exact
edition and uses. URLs are metadata and are never fetched by the application.

After extraction is ready, refresh the instrument and open **Review
provisions**. Select and trim source anchor spans (zero-based UTF-16 offsets,
end exclusive). Confirm suggestions against the original, select a parent
where appropriate, and save a reviewed revision. Corrections are separate
from extracted source text. Split and merge preserve source span coverage
and require any direct children of replaced provisions to be reassigned first.
The Clause Explorer links to exact revisions. Search results include only
current reviewed provisions the curator may read. Public catalog publication
and access for general workspace members are separate work.

Legal uploads are excluded from the ordinary Document Library, its download
and extraction endpoints, and Translator. Removing a curator grant, document
ACL, active membership, or source permission hides the legal document and its
provisions from subsequent requests. Downloads already received remain copies
held by their recipients. There is no automatic publication or training.

For rollback, unset `PB_LEGAL_ENABLED` and restart. Previously staged documents
remain fenced off from ordinary routes. Back up the database and private
document root before reverting. The 007 down migration refuses to proceed
while staged sources or legal documents remain. Preserve records and
objects in the backup before any separately approved deletion.

## Manual policy connections

On the same disposable Legal Library stack, apply
`infra/db/migrations/008_connections.up.sql` after 007. Set
`PB_CONNECTIONS_ENABLED=true` and restart the API with Legal Library and
ingestion enabled. Use a synthetic private policy with completed extraction and
a reviewed synthetic legal provision. The active workspace owner, admin, or
editor also needs a legal curator grant and access to both documents.

Open the exact provision in Clause Explorer or the extracted policy in the
private library. Choose **Add connection**, find the other source, select the
exact passage in the read-only extracted text, and record whether the policy
implements or refers to the provision, plus your rationale. The connection
stores the policy document version and the selected page or line offsets as
well as the exact provision revision. Open the opposite source from the
connection, revise the rationale, or retract the connection. To use a newer
source version, select it when creating a new connection.

Unset `PB_CONNECTIONS_ENABLED` and restart to disable the feature while
retaining its data. The down migration refuses to remove retained connections.

## v3 private text library

This slice adds owner-authored Laws, Regulations, Guidelines and Standards.
In a disposable preview, apply `010_knowledge.up.sql` after the existing
migrations, set `PB_KNOWLEDGE_ENABLED=true`, and restart the API. The feature
also requires configured sign-in and an active owner membership. No curator
account is needed for private manual entries. They carry unverified authority
and remain visible only to their creating owner with active membership.
Existing staged legal records still follow the curator and rights rules.

Sign in, select the workspace, and use **Add knowledge** on Home or an Add
action in Library. Paste the original text, edit the separate working copy,
select a passage in the editor to add a provision, and save. Parent ranges
must enclose their children. If an edit changes offsets, adjust the provision
boundaries before saving. The reader shows the current version and the exact
pasted input. The database retains earlier revisions. Library search checks
title, instrument and provision numbers, and normalized English or Dhivehi
text. It returns up to 50 private entries.

PDF/TXT upload remains available in the existing private document library
when storage and ingestion are configured. Upload-to-structured-text import,
DOCX, OCR, company records, and attachment discard are outside this milestone.
Unset `PB_KNOWLEDGE_ENABLED` and restart to hide the API while retaining data.
The down migration refuses to run when entries exist.

### Forwarded synthetic preview

Keep the existing 5173 forward private. Set `PB_APP_ORIGIN` to the exact
HTTPS forward, and set `PB_OIDC_ISSUER` to that origin followed by
`/preview-idp/realms/policybridge`. Set `PB_OIDC_PREVIEW_BACKCHANNEL=true`
for both application processes. On a disposable Keycloak instance, use
`--http-relative-path=/preview-idp` and
`--hostname="$PB_APP_ORIGIN/preview-idp"`, publishing its container port 8080
on `127.0.0.1:8084`. Register only the exact forwarded callback
`$PB_APP_ORIGIN/api/v1/auth/callback` and use the exact forwarded issuer for
the synthetic owner fixture. Keep credentials in the private environment.
Codespaces access and PolicyBridge sign-in are separate. The compatibility
path uses a constrained loopback OIDC backchannel and preserves the HTTPS
issuer and signed token checks. Existing localhost settings remain available.

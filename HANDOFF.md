# PolicyBridge handoff

Date: 2026-12-07
Approval: Owner replied “proceed” to the Phase 0 proposal.
Branch and base: `main`, `018e2955b973064fddcfa13361ad38615fa98075`. The working tree was clean on entry.

## Scope and changes

- Runtime and checks: `.nvmrc`, `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `playwright.config.ts`, `.github/workflows/ci.yml`.
- Application: `apps/web/`, `apps/api/`, `packages/contracts/`. The loopback-only API exposes a versioned health endpoint. The web app demonstrates local language and theme preferences, mixed direction content, responsive layout, and locally bundled Thaana assets with their license.
- Fixtures and tests: `fixtures/synthetic/`, `tests/`, and colocated API and contract tests.
- Documentation: `README.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `docs/PHASE_0_VALIDATION.md`, and this handoff.

PostgreSQL and relational adjacency are planned for later phases. Auth, storage, dataset rights, OCR, and translation provider production selections remain open. The environment template already had the intended disabled flags. No commits, deployment, database migrations, or cloud provider configuration. A source-level revert of the Phase 0 changes is sufficient for rollback. Review current git state before any further action.

## Verification

Environment: Ubuntu 24.04, AMD EPYC 7763, two visible CPUs, Node 24.22.2 and npm 11.19.1.

- `npm ci` passed with the new lockfile. npm reported zero vulnerabilities and an esbuild postinstall policy notice. The build and tests ran successfully using the installed dependencies.
- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run build`, and `git diff --check` passed. An initial typecheck found the API error input typed as unknown and was corrected. Initial tsx CLI runs were denied an IPC socket. Re-running via Node's tsx import resolved that dependency.
- `npm run security:check` passed with npm registry access. Its first restricted attempt had a DNS error. The audit reported zero known vulnerabilities and the template test passed. CI also defines a private-key marker scan for tracked example configuration and fixtures.
- `gzip -cn dist/web/assets/*.js | wc -c` reported 87,264 bytes, 85.2 KiB. An idle compiled Fastify instance measured 77.7 MiB RSS and 24.9 ms process CPU over a one-second sample after startup. This single local sample is not a load or field benchmark.
- `LD_LIBRARY_PATH=/tmp/policybridge-apt/root/usr/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-browsers npm run test:e2e -- --max-failures=2` passed all 21 Chromium cases in 22.1 seconds. There were zero axe violations in the eight 390 px and 1440 px screenshot cases. The keyboard skip link, stored preferences, health proxy and outbound-request assertions passed. Eight real screenshots are under `test-results/foundation-*/foundation.png`. Visually inspected a desktop and mobile example in each theme across both directions. The first browser install had a DNS restriction, the first sandboxed test run could not bind loopback, and the first unrestricted run uncovered missing Chromium libraries. The final run used a temporarily downloaded browser and libraries without system package installation.

## Remaining gates

A remote CI run requires a later push. A qualified Dhivehi review and a manual screen-reader pass are still outstanding. Tenant isolation, ingestion capacity, OCR and translation fidelity, real-data rights and authorization, and production restore are later-phase evidence gates.

Next proposed task after Phase 0 evidence is closed: a separately approved Phase 1 plan for identity, tenancy, database migrations, private storage and the first ingestion slice.

## Phase 1 session — local identity and workspace isolation

Date: 2026-12-07
Approval: Owner replied “okay” to the separate Phase 1 identity and workspace proposal.
Branch/base: `main` at `018e2955b973064fddcfa13361ad38615fa98075`, with the existing Phase 0 working tree preserved.

Changed or added in this session:

- Runtime and local services: `.env.example`, `package.json`, `package-lock.json`, `compose.yaml`, `infra/db/init.sh`, `infra/db/migrations/001_identity.up.sql`, `infra/db/migrations/001_identity.down.sql`, `infra/db/seed.sql`, `infra/keycloak/realm.json`.
- Application: `apps/api/src/auth-config.ts`, `apps/api/src/auth-config.test.ts`, `apps/api/src/identity.ts`, `apps/api/src/server.ts`, `apps/api/tsconfig.build.json`, `apps/web/src/workspaces.tsx`, `apps/web/src/main.tsx`, `apps/web/src/styles.css`, `packages/contracts/src/index.ts`.
- Verification: `playwright.config.ts`, `tests/e2e/identity.spec.ts`, `tests/security.test.ts`, `.github/workflows/ci.yml`.
- Documentation: `README.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `HANDOFF.md`.

Completed: opt-in local Keycloak sign-in with PKCE, state and nonce verification, signed ID token verification, opaque session cookies, logout, expiry, live workspace membership authorization, bilingual workspace selection, and positive and negative checks with two synthetic users. The identity provider session is independent of application logout. The default preview remains usable with identity disabled. No hosted provider, deployment, commits, document schema or uploads are part of this slice.

### Verification

- `docker compose --progress quiet up -d --wait --wait-timeout 60` passed after an interrupted initial image pull and a separate successful `docker pull --quiet postgres:17`. PostgreSQL and Keycloak ports were bound to loopback. The local Docker stats sample showed 56.45 MiB PostgreSQL container memory and 603.4 MiB Keycloak container memory, at 0.52% and 0.20% CPU respectively. Container figures are an idle snapshot from this Codespace.
- Using `docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge`, applied `001_identity.up.sql`, applied `001_identity.down.sql`, reapplied `001_identity.up.sql`, then loaded `infra/db/seed.sql`. Each passed on the disposable local database. The down migration drops identity data and was exercised before seeding. Back up retained data before rollback. Disable identity to revert runtime behavior without touching the database.
- `LD_LIBRARY_PATH=/tmp/policybridge-apt/root/usr/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-browsers npm run test:e2e -- identity --output=test-results/identity` passed 2 tests in 15.8 seconds with the local auth settings. Verified sign-in for both tenants, scoped listing and detail, cross-tenant denial in both directions, same-origin logout, failed cross-origin logout, actual callback replay rejection, revocation and session expiration, and an empty workspace list after revocation. Four screenshots are under `test-results/identity/identity-workspace-UI-at-desktop-and-mobile-sizes/`. The screenshot cases exercised mobile and desktop, both themes, and both directions with zero axe violations.
- `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run build`, `npm run security:check`, and `git diff --check` passed. The audit reported zero known vulnerabilities. npm emitted the existing esbuild postinstall policy notice. `gzip -cn dist/web/assets/*.js | wc -c` reported 92,965 bytes (90.8 KiB). The combined command was interrupted after 18 passing browser cases and left its local ports occupied. After stopping those two test processes, `LD_LIBRARY_PATH=/tmp/policybridge-apt/root/usr/lib/x86_64-linux-gnu PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-browsers npm run test:e2e -- foundation --output=test-results/foundation-regression` passed all 21 cases in 24.2 seconds.

Stopped the two local test containers with `docker compose stop`, retaining the disposable database volume. Restarted the existing preview on 5173 with identity disabled. `curl -fsS` verified the page returned 200 and `/api/v1/auth/session` reported disabled.

Still open: remote CI, manual screen-reader pass, qualified Dhivehi review, hosted callback setup, a production identity provider, privileged MFA policy, and persistent auth audit. No real user data is authorized under this slice. Next proposed task: a separately approved private document metadata, ACL, and storage plan.

## Release record

On 2026-12-07, the owner approved committing and pushing the existing Phase 0 and Phase 1 work directly to `origin/main` from base `018e295`. This release includes the files and local-only migration documented above. The release adds no production deployment or migration execution. To roll back the source release after publication, revert its commit through the repository's approved workflow.

Release checks passed: `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `node --import tsx --test tests/security.test.ts`, and `git diff --check`. The browser, audit, and build results above are from the implementation sessions. Verify the remote commit and CI after the push.

## Phase 1 private document metadata and storage — 2026-12-07

The owner replied “approved” to the local API-only proposal. Work began on
`main` at `a028026` with a clean working tree.

- API and contracts: `apps/api/src/documents.ts`, `apps/api/src/identity.ts`,
  `apps/api/src/server.ts`, and `packages/contracts/src/index.ts` implement
  private workspace lists, metadata detail, and latest-original download.
- Database and fixtures: `infra/db/migrations/002_documents.up.sql`,
  `infra/db/migrations/002_documents.down.sql`, `infra/db/seed-documents.sql`,
  and `fixtures/synthetic/documents/` add tenant-aware metadata, immutable
  originals for the read-only runtime role, and synthetic grants and data.
- Verification and operations: `apps/api/src/documents.test.ts`,
  `tests/e2e/identity.spec.ts`, `README.md`, `docs/DECISIONS.md`, and this handoff.

Document routes require identity plus an external local storage directory.
Restricted access requires an explicit grant. The API rechecks membership and
grants for each request, streams authorized originals, and returns no storage
keys in metadata. A transfer already authorized can complete after revocation.
The recorded SHA-256 is provenance. Downloads check regular-file status and
size. Write-time integrity checks, uploads, ACL management, audit persistence,
hosted storage, production configuration, and a document UI are still open.

Applied `migrations/001_identity.up.sql`, `seed.sql`,
`migrations/002_documents.up.sql`, `migrations/002_documents.down.sql`,
`migrations/002_documents.up.sql`, and `seed-documents.sql` in that order with
`docker exec -i policybridge-document-test psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge`
against disposable PostgreSQL 17. All passed. A production migration was not run.
For a runtime rollback, unset `PB_PRIVATE_DOCUMENT_ROOT` and restart. The
document down migration drops all three new tables and leaves files in place.
Back up retained metadata before any destructive rollback.

`npm run format:check`, `npm run lint`, `npm run typecheck`,
`npm run test:unit`, `npm run build`, and `git diff --check` passed.
The initial type check exposed a possibly absent version row, corrected before
the final pass. `npm run security:check` passed with zero reported vulnerabilities
after retrying with network access following a registry DNS failure.
`PB_DOCUMENT_TEST_ADMIN_URL=<disposable migrator URL> PB_DOCUMENT_TEST_APP_URL=<disposable runtime URL> npm run test:integration`
passed all three reported tests with both URLs set. The document test covers
grant and membership revocation, two-tenant isolation, pagination, key
redaction, downloads, missing originals, and symlink rejection.

With Chromium and runtime libraries extracted under `/tmp`,
`PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-document-browsers LD_LIBRARY_PATH=/tmp/policybridge-document-libs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- foundation --output=test-results/document-foundation-regression`
passed all 21 cases in 24.9 seconds. It produced eight screenshots covering
desktop and mobile, both themes, and both directions with zero automated axe
violations. The dependency download did not install system packages. The
first identity regression attempt stopped at Keycloak readiness before running
its tests. A single `docker stats --no-stream` sample during the successful
retry startup measured PostgreSQL at 0.02% CPU and 31.19 MiB, and Keycloak at
2.09% CPU and 544.9 MiB. These figures are local container samples.

With the same library and browser paths, synthetic identity, and
`PB_PRIVATE_DOCUMENT_ROOT` set, `npm run test:e2e -- identity --output=test-results/document-identity-regression`
passed both cases in 14.9 seconds. The signed-in owner downloaded the fixture,
the other tenant received 404, and the owner received 404 after revocation.
Four workspace screenshots cover desktop and mobile, both themes, and both
directions with zero automated axe violations. Both disposable containers
were stopped after the run. Keycloak emitted a local client deprecation warning
for Full Scope Allowed. Manual screen-reader and qualified Dhivehi review
remain open. The changes are in the local working tree.

Next proposed task for separate approval is a local synthetic upload and
quarantine slice with validation, limits, and storage/database failure handling.

## Private document release record — 2026-12-07

The owner approved committing and pushing the private document slice to `main`
and approved `f0d1a54` as the release base after GitHub advanced. The
fast-forward preserved the separately added `NEXT_TASK.md`. This commit includes
the files, migration, rollback, and test evidence listed above. The release
applies no remote migrations and starts no deployment. The broader sequencing
proposal remains in `NEXT_TASK.md`.

## Phase 1 local PDF and text ingestion — 2026-12-07

The owner replied “proceed” to local private PDF and text upload, bounded
extraction, and the minimal library UI. Work began on clean `main` at
`92d49d8`. The GitHub Actions run for that base passed.

- API: `apps/api/src/ingestion.ts`, `ingestion-worker.ts`,
  `ingestion-parser.ts`, `documents.ts`, `identity.ts`, and `server.ts`.
  Streams into private quarantine, applies limits and origin and membership
  checks, stores idempotency and leased job state, and publishes version-bound
  anchors and immutable originals. Runtime mutation is opt-in.
- Data and contracts: `infra/db/migrations/003_ingestion.up.sql` and
  `003_ingestion.down.sql`, `packages/contracts/src/index.ts`, and
  `fixtures/synthetic/ingestion/{english.pdf,dhivehi.txt}`.
- UI: `apps/web/src/library.tsx`, `workspaces.tsx`, and `styles.css`.
  Authorized users can upload, see progress and processing state, and review text.
- Dependencies, tests, and records: `package.json`, `package-lock.json`,
  `apps/api/src/ingestion.test.ts`, `tests/e2e/ingestion.spec.ts`,
  `README.md`, `docs/DECISIONS.md`, and this handoff.

Local-only limits are 5 MiB per file, 40 PDF pages, 5,000 text lines, 50 jobs
per workspace, four concurrent uploads per API process, and one parser at a
time per API process with a 12-second timeout and one retry. The worker checks
the stored hash before extraction. The subprocess uses a wall-time limit, a
128 MiB V8 old-space limit, a buffered-output cap, and restricted file access.
This slice is limited to synthetic input. It performs no malware screening
and no OCR.
PDF source order and coverage rely on the PDF text layer. An ambiguous
database commit or abrupt process death can leave a quarantine file. See the
README for offline reconciliation before removal. The preview and existing
document reads can run with ingestion disabled.

Migration verification used
`docker exec -i policybridge-ingestion-test psql -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge`
on disposable PostgreSQL 17 with identity and document migrations and seeds,
then `003_ingestion.up.sql`, `003_ingestion.down.sql`, and
`003_ingestion.up.sql`. Each passed. No remote migration ran. Unset
`PB_INGESTION_ENABLED` and restart for runtime rollback. The down migration
drops job state and extracted text and revokes runtime insert privileges.
It retains document rows, versions, grants, and files. Back up both the
database and private files before destructive rollback.

`npm install @fastify/multipart pdfjs-dist` completed. `npm run format:check`,
`npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run build`,
`npm run security:check`, and `git diff --check` passed. The npm audit reported
zero vulnerabilities. An early type check found an outdated PDF.js option,
which was removed. Parser subprocess I/O needed unrestricted execution in this
workspace sandbox, while the child retained its own Node file permissions.

With disposable admin and runtime database URLs under the `PB_DOCUMENT_TEST_*`
and `PB_INGESTION_TEST_*` variables,
`node --import tsx --test --test-concurrency=1 apps/api/src/*.test.ts` passed
all four tests. The ingestion suite exercised the exact PDF page and Dhivehi
line anchors, original bytes, cross-tenant access, revoked grants, replay and
key conflicts, upload size and format rejection, invalid PDF retries, an
OCR-required PDF, an expired final lease, storage failure, and transaction
rollback with staged-file cleanup after an injected database write denial.

With the temp Chromium and Ubuntu libraries,
`PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-document-browsers LD_LIBRARY_PATH=/tmp/policybridge-document-libs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- foundation --output=test-results/ingestion-foundation`
passed all 21 foundation tests. A local sample using `os.wait4` on the
standalone parser measured 1.464 s wall time, 0.457 s CPU, and 104,016 KiB peak
RSS for the English PDF, and 0.582 s wall time, 0.148 s CPU, and 69,008 KiB
peak RSS for the Dhivehi text. These single-fixture samples are not a load
benchmark. `gzip -cn dist/web/assets/*.js | wc -c` reported 96,227 bytes, below
the proposed 250 KiB initial JavaScript budget. A standalone
`node --import tsx --input-type=module` verification called `extractOriginal`
on the synthetic PDF, paused its own child with `SIGSTOP`, and verified that
the watchdog killed and reaped it after 12,014 ms.

`PLAYWRIGHT_BROWSERS_PATH=/tmp/policybridge-document-browsers LD_LIBRARY_PATH=/tmp/policybridge-document-libs/root/usr/lib/x86_64-linux-gnu npm run test:e2e -- identity ingestion --output=test-results/ingestion-browser`
passed all three authenticated browser tests with disposable PostgreSQL,
Keycloak, and a temporary private root. The final layout rerun finished in
30.9 seconds. The tests signed in both tenants, uploaded both fixtures with
keyboard submission, checked exact extracted text and anchors, and verified
cross-tenant denial. The output contains eight library screenshots, covering
390 px and 1440 px, light and dark, and both directions. Automated axe checks
reported zero violations and no page overflow in those cases. Manual
screen-reader and qualified Dhivehi review remain open. The disposable
containers were stopped at the end of verification.

Next proposed task for separate approval is a Dhivehi ↔ English translation
benchmark and a minimal side-by-side draft review for extracted clauses.
`NEXT_TASK.md` records the broader sequence.

## Ingestion release record — 2026-12-07

The owner approved committing and pushing this ingestion slice directly to
`origin/main` from `92d49d8`. The commit includes the files, local migration,
rollback instructions, and verification above. Ingestion is opt-in. The push
does not apply migrations or deploy a service.

The staged text whitespace check excludes the synthetic PDF. Its fixed-width
cross-reference records use prescribed trailing spaces, and the staged PDF
was compared byte-for-byte with the tested fixture.

## Responsive shell and local translation evaluation — 2026-12-07

The owner replied “approved” to the combined shell and first translation
delivery. Fast-forwarded the clean local `main` from `ea41a45` to GitHub
planning revision `10535427a4148884785d49a272a65c1b9aefc08c`. Implementation
is in the local working tree.

- Web: `apps/web/src/{main,shell,routes,home,settings,workspaces,library,translator}.tsx`,
  `preferences.ts` and `styles.css` provide responsive navigation and real
  routes, workspace and document pages, appearance and mobile shortcut
  preferences, and side-by-side or stacked draft review. The existing signed-out
  layout specimen is available in the auth-disabled preview. Future modules
  have planned states. The browser stores UI settings and a tab-local
  workspace identifier. It reauthorizes the selected workspace.
- API and data: `apps/api/src/{identity,documents,translation,translation-provider,translation-worker}.ts`,
  `packages/contracts/src/index.ts`, and
  `infra/db/migrations/004_translation.{up,down}.sql` add scoped recent documents
  and opt-in translation jobs and append-only draft history. Existing list
  pagination uses document ID as before. Translation keys include the workspace,
  document version, extraction anchor and source language. The worker checks
  current membership and ACL at claim and publish. Requests recheck access
  and writes require the configured origin. Review is restricted to owners,
  admins and reviewers. One active job per workspace and one process per API
  instance bound evaluation concurrency.
- Reproducibility: `package.json` and lockfile add React Router and Lucide.
  `scripts/{translate-local,benchmark-translation}.py`,
  `fixtures/synthetic/translation-smoke.json`, `.env.example`, `README.md`, and
  `docs/DECISIONS.md` record offline model evaluation. Test changes include
  `apps/api/src/translation.test.ts`, `tests/e2e/{foundation,identity,ingestion,shell,translation}.spec.ts`,
  `tests/security.test.ts`, and `playwright.config.ts`.

### Fidelity and performance

Evaluated the MIT-declared mT5 checkpoint at revision
`bc9a6a3a183f26618883db9016ab7aa5c9c7ef4a` with CPU PyTorch 2.9.1,
Transformers 4.57.3 and SentencePiece 0.2.1. The checkpoint and both named
training datasets declare MIT. The dataset declarations do not independently
establish rights to every underlying source. Used authored synthetic text for
the local smoke check. Made no hosted inference calls.

`/tmp/policybridge-mt5-venv/bin/python scripts/benchmark-translation.py /tmp/policybridge-mt5 fixtures/synthetic/translation-smoke.json`
returned eight outputs in the intended scripts with the selected numeric
markers present. The model changed the Maldives to Sri Lanka and introduced
a reference to days into a monetary threshold. The critical-error gate
failed. Four English-to-Dhivehi cases took 51.17 s wall and 58.94 s CPU, with
1,140,640 KiB peak RSS. Four Dhivehi-to-English cases took 8.81 s wall and
14.81 s CPU, with 1,141,152 KiB peak RSS. These are local samples including
checkpoint load, with CPU contention possible. The weights occupy about
1.2 GB. The qualified 20-per-direction legal benchmark remains open.
Keep `PB_TRANSLATION_EVALUATION` disabled outside synthetic evaluation.

### Migration, rollback and open gates

Verified migrations against the isolated `policybridge-shell-test`
PostgreSQL 17 database with
`docker exec -i policybridge-shell-test-postgres-1 psql -q -v ON_ERROR_STOP=1 -U policybridge_migrator -d policybridge`.
Applied 001, identity seed, 002, document seed, 003, then 004 up, down and up.
Reapplied the final 004 down and up to verify the active-job index. For
runtime rollback, unset `PB_TRANSLATION_EVALUATION` and restart. Back up
retained revisions before applying 004 down. It removes only translation jobs
and revisions. No production migration, deployment, commit or push.

Manual screen-reader and qualified Dhivehi interface review remain open.
Translation fidelity, team preference sync, deeper search, OCR/DOCX and
stable clause identification remain open. Next proposed task for separate
approval is a rights-cleared bilingual legal corpus and a second provider
benchmark against qualified human references. Evaluate the candidate's
license, resource footprint and privacy before expanding rollout.

### Verification and screenshots

- `npm install react-router-dom lucide-react` passed after registry access
  was permitted. The existing esbuild install-script policy notice remained.
- `npm run format:check && npm run lint && npm run typecheck && npm run test:unit && npm run build && git diff --check`
  passed. `gzip -cn dist/web/assets/index-*.js | wc -c` reported 114,681
  bytes, below the 250 KiB budget. Library and Translator are separate chunks.
- `npm run security:check` passed with zero reported npm vulnerabilities.
  Its first run exposed a settings-template test fixture missing the
  new disabled flag. Updated the fixture and reran the check.
- With all disposable document, ingestion and translation test URLs set,
  `node --import tsx --test --test-concurrency=1 apps/api/src/*.test.ts`
  passed five tests. Translation exercised queue idempotency, retries, edit
  and review, optimistic concurrency, denied cross-origin requests and
  tenant and grant isolation.
- With the disposable services, local model and extracted Chromium
  libraries, `npm run test:e2e -- --max-failures=4 --output=test-results/shell-translation`
  passed 35 Chromium tests. It used `PB_E2E_REUSE_WEB=true` to reuse the
  existing Vite preview after the first run found port 5173 occupied.
  The browser uploaded and extracted synthetic text, obtained a real local
  draft, saved a revision, recorded human review, reloaded and signed out.
  The run captured 68 real screenshots under `test-results/shell-translation/`,
  including foundation, authenticated account and library, shell Home,
  expanded and collapsed navigation, drawer and bottom bar, Settings, and
  Translator with editable draft text. Captures cover 390 and 1440 px,
  light and dark, and both directions. Inspected desktop English light
  Home and mobile Dhivehi dark drawer. Automated axe checks passed across
  the shell, preferences, identity, and library evidence.
- GitHub Actions run 47801488512 passed for base revision `10535427`.
  The local implementation has no remote CI run yet.
- A repeat on the used test database exposed the document test's clean-seed
  pagination assumption. It found a synthetic upload from the earlier run.
  Created a fresh database in the same disposable PostgreSQL container,
  applied seeds and migrations, and reran the five API integration tests
  successfully. The existing local preview was preserved.
- A controlled `node --import tsx --input-type=module` watchdog check called
  the pinned local adapter with a temporary runtime that held the child open.
  The adapter rejected after 30,026 ms. The API test separately verified
  retry and terminal failure.
- The final all-browser rerun in `test-results/shell-translation-final/`
  received SIGTERM after 23 passing foundation and identity tests. It
  left the disposable API on port 3001. Stopped that process before
  the focused translation rerun.
- `npm run test:e2e -- translation --output=test-results/translation-final-focused`
  passed the final genuine translation test (42.7 s test, 50.0 s run).
  It also verified that clearing workspace selection removed the draft,
  restoring the authorized workspace restored it, and signing out removed
  it. Eight live Translator screenshots cover both viewport widths,
  themes and directions. The eight axe and overflow checks passed.
- `npm run test:e2e -- shell ingestion --workers=2 --output=test-results/shell-ingestion-final`
  passed all 11 tests in 1.1 minutes and captured 48 screenshots. Together
  with the 23 foundation/identity passes and the focused real-model pass,
  every browser case passed against the final implementation in split runs.
  Stopped both disposable containers with
  `docker compose -p policybridge-shell-test stop` and retained the disposable
  database volume. The existing Vite preview was left running.

## Shell and translation release record — 2026-12-07

The owner replied “yes” to one commit and a direct push to `origin/main`
from base `10535427`. The release consists of the implementation, migration
files, synthetic fixtures, tests and handoff recorded above. Translation
generation remains disabled outside local evaluation. The release does not
execute a migration or deploy the application. Revert the release commit
through the repository workflow if a source rollback is needed.

Release checks passed. Ran
`npm run format:check && npm run lint && npm run typecheck && npm run test:unit && npm run build && git diff --check`,
`npm run security:check`, and
`node --import tsx --test --test-concurrency=1 apps/api/src/*.test.ts`.
The audit reported zero vulnerabilities. The release test invocation
reported five passing files. The full disposable database and browser
evidence is recorded in the implementation session above.

## PLE 0.1 corpus and evaluation tooling — 2026-12-07

The owner replied “proceed” to fast-forwarding to
`bf8c5b817c682512c98f7b147d9c4e2f330a986b` and implementing PLE 0.1.
Started from clean `main` at `68a4c4c` and verified the fast-forward.
GitHub Actions run 47860805131 passed for the base revision.
The working-tree changes are local.

### Completed and open

- `language-engine/corpus.py` implements offline UTF-8 JSONL import, exact
  source/document/version/family/anchor alignment, rights and privacy checks,
  conservative rejection of uncertain pairs, normalization of copies,
  exact/near duplicate detection, document-family split isolation, and hashed
  corpus and benchmark exports. Input is capped at 10,000 records and 64 MiB.
  Unknown rights, ambiguous anchors, conflicting alignments and damaged text
  are rejected. Near-duplicate and entity checks are review aids.
- `language-engine/manifests/sources.json` records four candidates with
  zero approvals. The Alakxender legal-text card declares CC BY 4.0 and
  reports 56,556 pairs. Rights to the underlying texts and human-reference
  provenance remain unverified. The second Alakxender listing was
  discoverable, but direct card access via the research tool failed.
  Neobe is excluded at this stage because the card requires research-only
  access, prohibits redistribution, and identifies generated English
  targets. WIPO Lex lists both language texts of the Maldives Constitution.
  The Maldives Attorney General's Office publishes an English functional
  translation. The versions, underlying rights, and reference approval
  must be verified before any import. No dataset text was acquired.
- `language-engine/evaluate.py`, `manifests/models.json`, and
  `requirements.lock` pin the CPU baseline and support hash-checked offline
  inference, tokenizer checks, per-direction mechanical metrics,
  chrF/BLEU for approved reference inputs, and an external review packet.
  The evaluator fails when the runner omits a case. The review packet omits
  the model identity. Human scoring, inter-reviewer agreement and the
  held-out legal benchmark remain open. Weights, raw corpus, drafts, and
  evaluation outputs remain outside Git.
- `language-engine/tests/{test_corpus,test_evaluate}.py` exercise rights,
  normalization, UTF-8 quarantine, pair identity, duplicate and split
  controls, checkpoint integrity and incomplete inference results.
  `docs/DECISIONS.md` records the corpus and model screening decisions.

No app or database migration is part of this change. Rollback is to remove
the PLE 0.1 tooling changes or revert their future commit. Preserve any
locally governed corpus and review evidence independently. No training,
paid compute, external inference, commits or deployment. PLE 0.2 remains
pending rights-cleared training pairs and qualified human references.
Start with at least 20 legal references per direction from held-out
families and a distinct general-language set. Obtain independent bilingual
review of modality, omissions, names, numbers, citations and exceptions.
Agree pilot thresholds and confirm a SafeTensors base artifact before
separately approving a bounded PEFT run. Codespaces CPU is sufficient for
the present pipeline and baseline. A controlled local GPU or a hosted
notebook with verified locally applicable terms and public-only data is a
separate decision. Free GPU availability is variable.

### Local commands and evidence

The corpus CLI uses Python's standard library. For inference use a separate
Python 3.14.2 environment. Install the exact pinned CPU PyTorch wheel first
with `python -m pip install --no-deps --index-url https://download.pytorch.org/whl/cpu torch==2.9.1+cpu`
and install the full environment with
`python -m pip install -r language-engine/requirements.lock`.

- `python3 -B -m unittest discover -s language-engine/tests` passed all 12
  tests. `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
  reported three pending and one denied source. An empty-input `build --freeze`
  with the release registry exited with the expected legal/general reference
  gate error and created no output directory. Synthetic tests exercised
  successful paired export separately. `git diff --check` passed.
- Source registry entries require evidence, a source and underlying license,
  explicit permissions, attribution, and covered document IDs and versions.
  The `align` subcommand accepts `--registry`, `--english`, `--dhivehi` and
  `--output`. Segment rows carry `source_id`, `document_id`, `version`,
  `family`, `anchor`, `text`, and per-language `entities`, plus shared
  `domain`, `quality`, `alignment`, `truncated` and `privacy_review`.
  A reviewed reference also carries `reviewer` and `reference_approved`.
  Use globally stable document/family IDs across sources and versions.
  Build a combined corpus and held-out manifest in a fresh private location
  with `python3 -B language-engine/corpus.py build --registry "$PLE_REGISTRY" --input "$PLE_PAIRS" --output "$PLE_CORPUS_DIR" --freeze`.
  Keep the frozen snapshot together, including the manifest. Do not assemble
  training and test exports in independent runs.
- The legacy runner
  `/tmp/policybridge-mt5-venv/bin/python scripts/benchmark-translation.py /tmp/policybridge-mt5 fixtures/synthetic/translation-smoke.json`
  passed mechanically on eight synthetic cases. The new
  `/tmp/policybridge-mt5-venv/bin/python -B language-engine/evaluate.py baseline --checkpoint /tmp/policybridge-mt5 --input fixtures/synthetic/translation-smoke.json --output /tmp/ple-eval.3SRHKQ/result`
  verified the pinned assets and reproduced eight outputs with intended
  scripts and numeric markers. It again substituted Sri Lanka for the
  Maldives and inserted a duration into a currency threshold. These are
  critical failures despite the mechanical checks. Local inference used
  two CPU threads, 1,140,480 KiB peak RSS, and 66.87 s process CPU total.
  The four-case batch wall samples had median 19.46 s and interpolated p95
  30.98 s across only two batches, including checkpoint load. They are not
  per-segment service latency or representative legal performance.
- `/tmp/policybridge-mt5-venv/bin/python -B language-engine/evaluate.py tokenizer --sentencepiece /tmp/ple-mt5-small-tokenizer/spiece.model --input fixtures/synthetic/translation-smoke.json`
  had zero unknown tokens and zero normalized round-trip failures on four
  Thaana inputs for both SentencePiece and ByT5. The pinned mT5-small
  tokenizer download was about 4.1 MiB and matched the existing checkpoint
  tokenizer hash. No new model weights were downloaded. Initial tokenizer
  and SacreBLEU downloads failed with restricted DNS and passed with
  approved network access. `/tmp/policybridge-mt5-venv/bin/python -m pip check`
  passed. A synthetic exact-reference metric check returned chrF and BLEU
  above 99. This validates the evaluator path without claiming model fidelity.
- A temporary synthetic CLI check joined one exact English/Dhivehi anchor
  with `corpus.py align` and exported one pair through `corpus.py build`.
  `npm run lint && npm run typecheck && npm run test:unit && git diff --check`
  passed. Browser and database tests were outside this tooling-only change.

## PLE 0.1 release record — 2026-12-07

The owner replied “yes” to one commit and a direct push to `origin/main`
from `bf8c5b8`. This release publishes the offline tooling, manifests,
dependency lock, tests, and decision and handoff records. The source
registry has zero cleared sources and translation remains evaluation-only.
No corpus, weights, evaluation outputs, migrations or deployment are
part of the release. Revert the release commit through the repository's
normal workflow if source rollback is needed.

Release checks passed. Ran `python3 -B -m unittest discover -s language-engine/tests`
(12 tests), `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
(three pending, one denied), `git diff --check`, `npm run lint`,
`npm run typecheck`, and `npm run test:unit`. The preceding section
records the offline benchmark and tokenizer evidence. Browser and database
tests were outside this tooling-only release.

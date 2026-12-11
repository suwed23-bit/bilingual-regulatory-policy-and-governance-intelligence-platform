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

## PLE 0.2 rights and training preparation — 2026-12-07

The owner replied “yes” to fast-forwarding to
`f31fb770ac65f06fd85275a528142f65e254dacf` and preparing PLE 0.2,
including synthetic CPU verification. Started from clean `main` at
`68b02cc`. Base CI run 47864801872 passed. This session's changes are local.

### Changes and scope

- `language-engine/manifests/sources.json` contains rights evidence and
  acquisition steps, including the bilingual Constitution candidate,
  People's Majlis publications, Radheef discovery, and an original corpus
  commissioning option. Six records remain pending and two are denied.
  The WIPO Lex courtesy translation of the 2024 version of the Maldives
  Copyrights and Related Rights Act, section 6(b), supplies a statutory
  lead for official texts and translations. A qualified reviewer must
  verify the operative text, the status and edition of each translation,
  and permitted uses. The Alakxender card's CC BY 4.0 declaration does
  not resolve underlying rights. Neobe describes research-only gated
  access and generated English targets, and Nau SFT describes
  noncommercial use and mixed underlying rights. Neither is eligible
  for this commercial pilot. No source was cleared and no corpus was
  acquired. For original content, obtain written rights from both source
  authors and translators and appoint an independent qualified reviewer.
- `language-engine/train.py` loads only a bounded, manifest-verified
  commercial-use corpus for real training. It rechecks rights decisions
  and document versions, split overlap, benchmark coverage, asset hashes,
  the approved run record and hardware. It uses balanced directions,
  explicit token bounds, masked target padding, q/v LoRA, gradient
  accumulation, validation loss, early stopping, and local checkpoint and
  optimizer resume via SafeTensors. `manifests/ple-0.2.json` sets the pilot
  cap at 1,000 train/validation pairs, 200 steps, 7,200 active seconds,
  and 256 input/target tokens. At most 12 GiB is allowed for the Torch
  GPU allocator. The preflight requires a GPU with at least 14 GiB device
  memory. These are limits, not measured training requirements.
- `language-engine/evaluate.py` adds offline candidate evaluation against
  the same frozen benchmark, with hashes, explicit incomplete outputs,
  directional/domain metrics and a blind review packet. It rejects
  synthetic checkpoints. Comparative real-data scores and qualified human
  judgments are still pending.
- `language-engine/notebooks/ple-0.2.ipynb` covers setup, CPU smoke,
  locally supplied approved GPU data, resume, evaluation and local
  archive export. Default cells use synthetic CPU smoke. GPU execution,
  dependency installation and export are explicitly selectable. No
  hosted run occurred. `requirements.lock` now pins PEFT 0.18.0,
  Accelerate 1.12.0 and psutil 7.2.2 alongside the existing evaluation
  environment. `tests/test_train.py` covers configuration, batching,
  verified split/rights input, hash failure, seed order and run approval
  binding. `docs/DECISIONS.md` records the decisions.

No app, database migrations, production models, corpus transfers or
deployment changes. Roll back by reverting the source changes after
publication and retaining local evidence independently. Translation stays
evaluation-only. Preserve the current shell, ingestion, ACLs and reviews.

### Real-pilot preparation and approvals

The pinned mT5-small upstream lists an approximately 1.2 GB PyTorch
pickle checkpoint. Verified SafeTensors weights linked to that same
revision are unconfirmed. Keep the declared Apache-2.0 model and ByT5
alternative conditional on lineage and a safe asset. Reserve a proposed
16 GiB GPU and about 5 GiB of local disk for base assets, optimizer and
artifacts. System RAM, warm/cold latency and GPU occupancy need measurement.
Keep the proposed cloud cost ceiling at USD 0. Free Colab capacity varies.
The Codespace is suitable for the offline pipeline and CPU smoke.

After rights decisions, verify that the frozen snapshot has separate
document families and at least 20 reviewed legal references per direction
plus a general set. Create a private approval JSON with
`scope: ple-0.2-real-training`, `owner_approval`, `rights_review`,
`base_model`, `base_revision`, `base_license`, `base_license_evidence`,
`base_files` (filename to SHA-256), `corpus_manifest_sha256`,
`config_sha256`, and `compute_ceiling_usd: 0`. Refer to the actual
review and approval records. This is a binding record for local
preflight, not an automated rights decision.

Use the following commands only after the distinct approvals and inputs
exist. Keep the output, checkpoints and artifacts in a controlled location.

```sh
python -B language-engine/corpus.py build --registry "$PLE_REGISTRY" --input "$PLE_PAIRS" --output "$PLE_CORPUS" --freeze
python -B language-engine/train.py pilot --config language-engine/manifests/ple-0.2.json --corpus "$PLE_CORPUS" --registry "$PLE_REGISTRY" --base "$PLE_BASE" --approval "$PLE_APPROVAL" --output "$PLE_RUN"
python -B language-engine/evaluate.py baseline --checkpoint "$PLE_BASELINE" --input "$PLE_CORPUS/benchmark.json" --output "$PLE_BASELINE_REPORT"
python -B language-engine/evaluate.py candidate --checkpoint "$PLE_SELECTED_CHECKPOINT" --base "$PLE_BASE" --corpus "$PLE_CORPUS" --registry "$PLE_REGISTRY" --output "$PLE_CANDIDATE_REPORT"
```

Append `--resume "$PLE_RUN/step-NNNN"` to the pilot command to resume a
verified checkpoint. Select a checkpoint on validation data before
evaluating the test set. The next task for approval is to clear and
acquire the first bounded source set or commission original bilingual
pairs, arrange qualified review, and approve an exact safe model and
compute plan. PLE 0.2 remains incomplete until an actual rights-cleared
training run and comparative evaluation exist.

### Verification and evidence

- `python3 -B -m unittest discover -s language-engine/tests` passed 19
  tests. `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
  reported six pending and two denied. `npm run lint && npm run typecheck && npm run test:unit && git diff --check`
  passed. Since this changes only offline tooling, browser and database
  tests were outside this slice.
- `/tmp/policybridge-mt5-venv/bin/python -m pip install peft==0.18.0 accelerate==1.12.0`
  installed the pinned training libraries into the existing temporary
  environment. `/tmp/policybridge-mt5-venv/bin/python -m pip check` passed.
- Let `proof=/tmp/ple02-final.GpkaaV` and
  `py=/tmp/policybridge-mt5-venv/bin/python`. Ran
  `"$py" -B language-engine/train.py smoke --output "$proof/resumed" --stop-after 1`,
  then `"$py" -B language-engine/train.py smoke --output "$proof/resumed" --resume "$proof/resumed/step-0001"`,
  then `"$py" -B language-engine/train.py smoke --output "$proof/uninterrupted"`.
  All passed. The two-step CPU run used two synthetic training pairs in
  both directions, one synthetic validation pair and 384 trainable LoRA
  parameters. `cmp` passed for both resumed versus uninterrupted step-0002
  adapters and both optimizer SafeTensors files. Adapter SHA-256 is
  `337681af1a3c4c81ac2ab0249ccb9c9f69c9a72e6d46e01a2d9cf127a417b8a3`.
  Optimizer SHA-256 is
  `cb0107f28caafaf067d6e8830aa6e203b3756a2d8b2e7a07a8c020384b042bc6`.
  CPU peak RSS was at most 351,696 KiB across these runs. The losses
  exercise the smoke path and are not language quality evidence. PEFT
  warned about missing on-disk base config for the intentionally
  in-memory random model.
- `"$py" -B language-engine/evaluate.py candidate --checkpoint "$proof/resumed/step-0002" --base "$proof/unused" --corpus "$proof/unused" --registry "$proof/unused" --output "$proof/rejected"`
  rejected the synthetic adapter as expected and created no output.
  Compiled and executed the notebook's default code cells with
  `"$py" -B -` using a JSON cell runner in the repository root. The local
  default CPU smoke and resume passed. Hosted GPU, real-data training,
  real candidate inference and qualified review were not exercised.
- `/tmp/policybridge-mt5-venv/bin/python -B language-engine/evaluate.py baseline --checkpoint /tmp/policybridge-mt5 --input fixtures/synthetic/translation-smoke.json --output /tmp/ple02-baseline.iTgF8K/result`
  produced all eight synthetic outputs and reproduced the country
  substitution and currency threshold error. Peak RSS was 1,143,072 KiB
  and total process CPU was 89.01 s. The two batch wall-time values
  include checkpoint load and ran alongside other local checks. They
  are not a representative inference latency measurement.

## PLE 0.2 preparation release record — 2026-12-07

The owner replied “yes” to one commit and a direct push to `origin/main`
from `f31fb77`. The release publishes the rights register, pilot
configuration, trainer, candidate evaluator, notebook, locked
dependencies, tests and documentation. Translation stays evaluation-only.
No corpus, model weights, generated checkpoints, database migration or
deployment is part of the release. Roll back with a source revert.

Release checks passed. Ran `python3 -B -m unittest discover -s language-engine/tests`
(19 tests), `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
(six pending and two denied), `npm run lint`, `npm run typecheck`,
`npm run test:unit`, and `git diff --check`. The prior section records
synthetic CPU checkpoint/resume evidence and the still-open rights and
base model gates.

## DLCP acquisition preparation — 2026-12-07

The owner replied “proceed” to fast-forwarding to
`cb6e3185ba203268865bcb3520292e218c75669c` and preparing source rights
evidence and acquisition, permission drafts, and model provenance.
Started from clean `main` at `d7fe195`. Base CI run 47870166110 passed.
This session's changes are local.

### Deliverables and open decisions

- `docs/DLCP_ACQUISITION.md` prioritizes the Education Act first for
  rights review, Tatoeba for general-language screening, and the
  Constitution as a second legal family. It records each source's
  language, rights evidence, count type, decision owner, method, review
  workload and approval checks. The Education Ministry lists both
  versions of Act 24/2020. Official translation status, exact edition
  coverage and permitted uses still require qualified confirmation.
  Tatoeba's public count was 58 Dhivehi sentences. Direct English pair
  coverage and per-sentence permissions remain unverified. No source
  texts were acquired into the corpus.
- `docs/DLCP_PERMISSION_DRAFTS.md` contains four unsent drafts for the
  Ministry of Education, Attorney General’s Office, Alakxender, and
  original commissioning. Nominate a qualified rights approver and
  independent bilingual reviewers and obtain written decisions before
  requesting separate approval for acquisition. If both public paths
  remain unresolved, request a quote for original material with
  explicit training and evaluation rights. Costs are unquoted.
- `language-engine/manifests/sources.json` adds the Education Act,
  Tatoeba, and two examples of explicitly unofficial English legal
  publications requiring separate permission. It now has 12 entries,
  ten pending and two denied. Cleared source, acquired source, and
  accepted pair counts are all zero.
- `language-engine/manifests/models.json` adds an immutable mT5-small
  conversion candidate, with parent linkage, published byte count and
  checksum. Artifact bytes were not downloaded or verified locally.
  The acquisition record documents the exact checks required before any
  load, observed Codespace CPU, RAM and disk, and the separate GPU and
  zero-cloud-cost decision. `docs/DECISIONS.md` records these findings.

No permission requests were sent. No application code, database
migration, training, deployment or release changes were made. Rollback
is a source revert of these evidence and planning edits. The current
private CLI and Translator behavior are unaffected. The next task for
separate approval is to acquire the first rights-cleared source set,
begin independent bilingual review, and approve or reject the exact
base artifact and compute. Corpus Studio, real training and model
promotion remain pending.

### Verification

- `git pull --ff-only origin main` fast-forwarded to `cb6e318`.
  The GitHub run for that revision passed.
- `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
  reported `{"denied":2,"pending":10}`.
- `python3 -B -m unittest discover -s language-engine/tests` passed all
  19 tests. `git diff --check` passed.
- A `python3 -B -` consistency check verified unique source IDs,
  zero approvals, separation of the 58-sentence count from direct
  English pairs, correspondence between the model metadata and the
  acquisition plan, exact Education Act document links, and four
  permission drafts. Publisher and upstream pages supplied the evidence.
  No new code, UI or schema needed browser or database verification.

## DLCP acquisition preparation release record — 2026-12-07

The owner replied “yes” to one commit and a direct push to `origin/main`
from `cb6e318`. The release publishes the acquisition plan, unsent
permission drafts, source and model metadata, and decision and handoff
records. No corpus or model weights were acquired. No permission
requests were sent. The release changes no application behavior or
database schema. Roll back with a source revert.

Release checks passed. Ran `python3 -B language-engine/corpus.py validate --registry language-engine/manifests/sources.json`
(ten pending, two denied), `python3 -B -m unittest discover -s language-engine/tests`
(19 tests), and `git diff --check`. Rights and acquisition approval
remain outstanding as documented above.
The first staged whitespace check flagged Mail draft hard-break spaces.
Changed the sign-offs to paragraph breaks before the final staged check.

## Corpus Studio implementation paused — 2026-12-07

The owner replied “yes” to the Corpus Studio and original-contribution
template proposal, then asked to pause. Started from clean `main` at
`da05a53` and fast-forwarded to `830fffaee62a2fda26c3c287ed8ac525c83b0acc`.
Base CI run 47872915709 passed. Changes remain local and uncommitted.

Implemented opt-in `PB_CORPUS_ENABLED` routes, workspace-scoped corpus
roles, the source register and rights decisions, bilingual pair and term
drafts with revisions, review queue, bounded import preview, and
evaluator-only snapshots with revocation and audit. The frozen snapshot
uses the existing offline corpus CLI and preserves exact export artifact
bytes including registry. Added a dedicated `/corpus` route with
responsive English/Dhivehi layout, the original contribution template
and synthetic CSV sample. No real sources were acquired or reviewed.
No external contact, model acquisition, training or deployment.

Changed `.env.example`, `README.md`, API identity and new
`apps/api/src/corpus*.ts`, web shell/preferences/routes/styles and
`apps/web/src/corpus.tsx`, shared contracts, migration
`infra/db/migrations/005_corpus.{up,down}.sql`, disposable
`infra/db/seed-corpus.sql`, contribution template and CSV, and the
Corpus Studio, navigation and security tests.

Decisions to retain in review are explicit corpus roles independent of
workspace roles, evaluator-only held-out content, distinct rights and
bilingual review actions, and evaluator-only frozen export. Disable the
feature and restart to roll back runtime behavior. Back up any retained
corpus records and snapshots before the 005 down migration. Applying 005
up, down and up passed on disposable PostgreSQL, followed by the
synthetic corpus seed. No retained environment was migrated.

Verification before pause:

- `npm run format:check && npm run lint && npm run typecheck && npm run test:unit && npm run build && git diff --check`
  passed before the final historical-author evaluator restriction.
  `npm run security:check` passed with zero reported npm vulnerabilities.
  `python3 -B -m unittest discover -s language-engine/tests` passed 19 tests.
- With disposable database URLs, `node --import tsx --test --experimental-test-isolation=none apps/api/src/corpus.test.ts`
  passed three tests, including real CLI snapshot reproducibility, role
  gates and snapshot revocation. Rerun after the last SQL restriction.
- `npm run test:e2e -- corpus shell foundation --workers=2 --max-failures=3 --output=test-results/corpus-studio`
  passed 31 shell and foundation cases and exposed a Corpus Studio stale
  list race after saving. Cleared stale entries and refetched when writes
  succeed. The focused command
  `npm run test:e2e -- corpus --output=test-results/corpus-studio-final`
  had started in the fresh disposable setup. Its exit status and
  screenshots were unverified when the owner asked to pause.
- Disposable Docker project `policybridge-corpus-test` was left for the
  pending browser run. Check its state and stop the test services after
  verification. A local sample measured 42.77 MiB / 0.01% CPU for
  PostgreSQL and 677.2 MiB / 1.67% CPU for Keycloak.

On resumption, verify the focused browser result, capture and inspect
actual Corpus Studio screenshots in both themes and directions, rerun
the checks against the final implementation, update
`docs/DECISIONS.md`, and stop the disposable services. Do not commit or
push without the normal separate approval.

Pause check: the already-running focused browser test completed with one
pass (45.1 s test, 49.0 s run), including eight screenshot assertions.
Artifacts are in `test-results/corpus-studio-final/`. Visual inspection,
the final checks after the last SQL restriction, and test service cleanup
remain pending.

## Corpus Studio verification resumed — 2026-12-08

The owner replied “resume” to verification, screenshot review, decision
records, and disposable service cleanup. Branch `main` and local
`origin/main` both pointed to
`830fffaee62a2fda26c3c287ed8ac525c83b0acc`. The implementation files
listed in the pause entry remain local. This session changed only
`HANDOFF.md` and `docs/DECISIONS.md` among source files.

- `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run test:unit`, `npm run build`, `npm run security:check`, and
  `git diff --check` passed. npm audit reported zero vulnerabilities.
  `python3 -B -m unittest discover -s language-engine/tests` passed 19 tests.
  `npm run test:integration` exited successfully in the default environment.
  Database-backed verification used the focused command below.
- `node --import tsx --test --experimental-test-isolation=none apps/api/src/corpus.test.ts`
  initially passed two tests and failed the term count because the prior
  disposable database already held a term. Created a fresh synthetic database
  in the disposable project, applied 001 and 005, and loaded the identity and
  corpus seeds. All three tests then passed, covering tenant and role gates,
  bounded import preview, real CLI export reproducibility, and revocation.
- `npm run test:e2e -- corpus shell foundation --workers=2 --output=test-results/corpus-studio-resumed`
  initially stopped because port 5173 was in use. Retried with
  `PB_E2E_REUSE_WEB=true` after detecting Vite. All 32 cases failed at
  Chromium startup because host shared libraries are missing, starting with
  `libatk-1.0.so.0`. No new screenshots or accessibility results were
  generated. A new browser run requires a host with Playwright's Chromium
  dependencies.
- Visually reviewed the eight screenshots from the pre-pause focused pass
  in `test-results/corpus-studio-final/`. The bilingual editor uses two
  columns on desktop and one on mobile, with RTL layout in Dhivehi. Long
  anchors squeeze status text on mobile. In the full-page Dhivehi captures,
  the fixed mobile navigation overlays the selected-entry heading. Record
  these for follow-up visual verification.
- A disposable resource sample measured PostgreSQL at 8.65% CPU and
  36.22 MiB, and Keycloak at 0.28% CPU and 533.6 MiB. Both services were
  stopped and Docker confirmed both had exited. The synthetic database and
  volumes remain available for verification.

No retained environment was migrated. Runtime rollback remains disabling
`PB_CORPUS_ENABLED` and restarting. Back up retained corpus data before the
005 down migration. The next proposed task is to enable Chromium on an
approved test host and rerun browser verification before requesting a
release. No commit or push occurred.

## Corpus Studio browser verification complete — 2026-12-08

The owner replied “yes” to installing Chromium's system dependencies in
this Codespace and rerunning browser verification. Branch `main` remained
at `830fffaee62a2fda26c3c287ed8ac525c83b0acc`. Only this handoff changed
in the working tree during this verification.

- `npx playwright install-deps chromium` completed successfully. Used the
  already installed Playwright Chromium build. The dependency installation
  changed the Codespace OS, with no application or lockfile changes.
- Started the disposable PostgreSQL and Keycloak containers, applied 001
  and 005 in a fresh synthetic test database, and loaded the identity and
  corpus seeds. Reused the local Vite server for the test run.
- `PB_E2E_REUSE_WEB=true npm run test:e2e -- corpus shell foundation --workers=2 --output=test-results/corpus-studio-verified`
  passed all 32 tests in 2.2 minutes. The Corpus Studio test covered draft
  creation, editing, independent review, workspace isolation, horizontal
  overflow checks and axe scans at 390 and 1440 pixels in English and
  Dhivehi and both themes. Eight new Corpus Studio screenshots are in
  `test-results/corpus-studio-verified/`. The mobile wrapping and the
  fixed navigation overlay in the full-page Dhivehi capture remain
  documented as visual findings.
- The closing resource sample measured PostgreSQL at 8.72% CPU and
  42.88 MiB, and Keycloak at 0.30% CPU and 580.2 MiB. Both disposable
  containers were stopped and confirmed exited. Their synthetic volumes
  remain in place. No retained environment was migrated.

Runtime rollback remains disabling `PB_CORPUS_ENABLED` and restarting.
Back up retained corpus data before using the 005 down migration. The
implementation is local and uncommitted. The next proposed task is a
separately approved mobile layout follow-up before release review.

## Corpus Studio release record — 2026-12-08

The owner replied “yes” to one commit and a direct push to `origin/main`
from `830fffaee62a2fda26c3c287ed8ac525c83b0acc`. The release includes
the opt-in Corpus Studio application, contracts, migration 005, tests,
synthetic seed and contribution template, and documentation. The
verification and mobile layout findings above apply to this release.
No database migration, deployment, real corpus data, model artifact or
browser screenshot is included in the push. Roll back the source with a
revert. If enabled in an environment, disable the feature before schema
rollback and back up retained corpus data.

## G1/G2 restricted Legal Library and Clause Explorer — 2026-12-08

The owner approved the restricted G1/G2 slice with synthetic fixtures on
branch `policybridge-v2-g1-g2`, isolated at `/tmp/policybridge-v2-g1-g2`
from base `e5052d68a20a5a88525a882044b476a3335d74b5`. Ran
`git fetch origin main` and `git worktree add -b policybridge-v2-g1-g2 /tmp/policybridge-v2-g1-g2 e5052d68a20a5a88525a882044b476a3335d74b5`.
The original working tree retains the local Personal Development Mode changes.

- Added migration 007 up/down, a separate curator grant and rights audit,
  staging-only instruments tied to immutable private originals, and reviewed
  provision revisions with source spans, parent pointers and split/merge
  lineage. The source text and optional correction are kept separately.
- `apps/api/src/legal-library.ts`, `provisions.ts`, `ingestion.ts`,
  `document-access.ts`, `documents.ts`, `translation.ts` and
  `translation-worker.ts` route uploads through the existing worker and
  fence the staged originals off from ordinary library and translation
  paths. Legal reads require curator, membership, document ACL and current
  rights. Original download requires separately recorded export permission.
- Added `packages/contracts/src/legal.ts`, Legal Library and Clause Explorer
  screens, route compatibility redirect, responsive styling, and the
  disabled-by-default `PB_LEGAL_ENABLED` setting. Tests are in
  `apps/api/src/legal-library.test.ts` and `tests/e2e/legal-library.spec.ts`
  with navigation and configuration assertions updated. Setup and scope
  are in README and decisions.

No production migration, deployment, public publication or acquisition took
place. The only real-source candidate remains Education Act 24/2020, pending
exact-edition verification and explicit reuse and import authority. Roll
back by disabling legal functionality while retaining the staging fence.
Back up the database and private root before schema rollback. Migration 007
down refuses to remove the fence while staged data exists. Next proposal is
G3 manual exact-version links to internal policy, then an individual research
project and cited report/export slice. No commit or push occurred.

Verification and evidence:

- Base GitHub Actions run 48081574449 completed successfully. Local
  `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run test:unit`, `npm run test:integration`, `npm run build`,
  `npm run security:check`, and `git diff --check` passed. npm audit
  reported zero vulnerabilities. The default integration command passed
  seven file suites, with disposable-database cases run separately.
  Build output measured the initial JS at 118.89 KiB gzip, with the lazy
  legal chunks at 4.11 and 4.04 KiB gzip as reported by Vite.
- Used disposable PostgreSQL and Keycloak. Applied migrations 001–005,
  applied 007 up/down/up, and seeded synthetic identity. Ran
  `node --import tsx --test --experimental-test-isolation=none apps/api/src/legal-library.test.ts apps/api/src/ingestion.test.ts`.
  All three tests passed, covering native PDF/TXT ingestion, UTF-16
  source spans, tenant/ACL/rights checks, immutable revisions, split/merge,
  and revocation. Initial attempts exposed an import cycle and the
  worker's filesystem restriction on symlinked dependencies. Extracted
  shared document access into its own module and used a private copy of
  the locked dependencies in the worktree. The final focused search
  sample was 29.3 ms p95 for 20 in-process API requests against one
  synthetic instrument. Catalog-scale load and populated restore were
  not tested.
- `./node_modules/.bin/playwright test -c /tmp/pb-v2-playwright.mjs shell foundation --workers=2 --output=test-results/legal-v2-shell`
  passed all 31 tests. The local temporary config serves this worktree on
  port 5174 and redirects Chromium's localhost:5173 connection there,
  preserving the sign-in origin while leaving the existing workspace's
  Vite process on 5173 alone.
- The first legal browser run exposed an overly strict warning-text
  selector. The rerun passed and produced 16 screenshots under
  `test-results/legal-v2/`. Visual inspection identified the fixed
  shortcut bar crossing the mobile source viewer. Reserved a separate
  row for mobile legal navigation and added a heading-visibility
  assertion. Physical-device keyboard behavior was not tested.
- Final `./node_modules/.bin/playwright test -c /tmp/pb-v2-playwright.mjs legal-library --output=test-results/legal-v2-final`
  passed in 49.1 seconds. The test imported a synthetic law, reviewed and
  revised a provision, searched in Thaana, followed the older pinned
  revision, verified the mobile heading remains above the shortcut bar,
  and passed axe checks. The 16 final screenshots cover both legal
  screens at 390 and 1440 pixels in English/Dhivehi and light/dark.
  Confirmed the corrected layout in the mobile Dhivehi screenshot.
- A final resource sample measured PostgreSQL at 7.82% CPU and
  42.27 MiB and Keycloak at 0.23% CPU and 598.1 MiB. Both disposable
  services were stopped and confirmed exited.

### Release verification and local development — 2026-12-08

The owner approved committing this G1/G2 slice, pushing it to `origin/main`,
and starting local development. Before release, `origin/main` was fetched and
confirmed at the exact base revision `e5052d68a20a5a88525a882044b476a3335d74b5`.
No Personal Development Mode files from the original checkout are included.

Release checks on the staged changes passed: `git diff --cached --check`,
`npm run format:check`, `npm run lint`, `npm run typecheck`,
`npm run test:unit`, `npm run test:integration`, `npm run build`, and
`npm run security:check`. Integration reported 7 passing file suites and no
skips; npm audit reported zero vulnerabilities. The first security-check
attempt could not resolve the npm registry in the sandbox; the approved
network retry passed. A new focused legal Playwright rerun could not start
its configured API web server (exit code 1). The earlier successful legal
browser run and screenshots above remain the latest passing end-to-end
evidence.

Local web development is running from this worktree at
`http://127.0.0.1:5174`; the default port 5173 was already occupied. The API
did not start because the current local configuration, database and/or OIDC
services are unavailable. No environment values were recorded. Stop the web
process with its active command session when finished. No migration or
deployment was performed.

## Personal Development Mode and Corpus Studio mobile layout — 2026-12-08

The owner approved fast-forwarding to `2e6b0adfa26151063327db5443a2de9431492153`
and implementing the first Personal Development Mode slice with Corpus Studio
mobile fixes. `git pull --ff-only origin main` advanced local `main` from
`261f5a5`. Base GitHub Actions run 48078142970 passed. Implementation remains
local.

- Migration 006 and `infra/db/create-personal-corpus.sql` bind a new
  personal workspace to one designated active owner. The operator uses an
  existing account. Organization mode remains the default for existing
  workspaces and their role rules remain in force.
- `apps/api/src/corpus.ts`, `apps/api/src/corpus-export.ts` and
  `packages/contracts/src/corpus.ts` support personal source decisions,
  owner-checked revisions, and revocable experimental exports. Exports
  require human-origin pairs, documented training rights and separate
  families for training and validation. Validation additionally requires
  evaluation permission. Personal entries never set an independent reviewer.
- `language-engine/corpus.py`, `train.py`, and `evaluate.py` identify the
  experiment lane explicitly, reuse existing bounds, and preserve the
  formal preflight and comparative evaluation gates. The `experiment`
  command requires approval tied to the verified model, corpus, config and
  zero cloud budget. Prior formal snapshot pipeline hashes remain accepted.
- `apps/web/src/corpus.tsx`, `shell.tsx`, and `styles.css` expose personal
  actions and the experiment dataset view. Mobile Corpus Studio scrolls in a
  pane above the shortcut bar. Long anchors wrap without breaking the
  status label. Tests changed in `apps/api/src/corpus.test.ts`,
  `language-engine/tests/test_train.py` and `tests/e2e/corpus.spec.ts`.
  `README.md` documents setup and `docs/DECISIONS.md` records the scope.

Verification:

- Passed `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run test:unit`, `npm run build`, `npm run security:check` (zero
  reported vulnerabilities), and `git diff --check`. The build's Corpus
  Studio chunk was 25.83 kB (7.68 kB gzip).
- `npm run test:integration` passed six file suites in the default
  environment. `node --import tsx --test --experimental-test-isolation=none apps/api/src/corpus.test.ts`
  passed four cases against disposable PostgreSQL, covering organization
  separation of duties, personal export and revocation, and access denial
  for a second owner account. Applied migration 006 up, down and up on fresh
  disposable PostgreSQL and provisioned synthetic personal workspaces.
- `python3 -B -m unittest discover -s language-engine/tests` passed 20
  tests. `python3 -B language-engine/train.py experiment --help` passed.
  No GPU training, model acquisition, hosted processing or promotion ran.
- The initial `npm run test:e2e -- corpus shell foundation --workers=2 --output=test-results/corpus-personal`
  completed both corpus cases and 27 other cases before interruption
  (exit 143). Existing before screenshots are in
  `test-results/corpus-studio-verified/`. The initial after screenshots
  include the long-anchor and unobscured-heading evidence in both languages.

No personal workspace was provisioned in a retained environment. No real pairs
were collected, cleared, reviewed or trained. Rollback is to disable
`PB_CORPUS_ENABLED`, stop provisioning, and preserve personal data before
removing migration 006. The down migration refuses rollback while personal
workspaces or owner-checked entries remain. Next proposal remains the first
real bilingual contribution batch and assisted draft import, then minimal
linguistic resources and standalone text translation alongside rights/model/
compute clearance. No commit, push or deployment is in scope.

Focused follow-up verification:

- An intermediate focused browser run using
  `npm run test:e2e -- corpus --workers=2 --output=test-results/corpus-personal-focused`
  was interrupted (exit 143). Reduced redundant navigation in the
  screenshot fixture, leaving the foundation suite to exercise the
  Settings controls.
- `PB_E2E_REUSE_WEB=true npm run test:e2e -- corpus --workers=2 --output=test-results/corpus-personal-final`
  then passed both cases in 53.1 seconds. Captured 16 Corpus Studio layout
  screenshots at 360, 390, 768 and 1440 pixels in English and Dhivehi,
  light and dark, and one 390px personal-mode screenshot. The test
  verified document width, axe rules, and the scrolled heading's position
  relative to the mobile shortcut bar. Visually inspected representative
  English and Dhivehi mobile captures. Physical-device keyboard and
  safe-area behavior were not exercised.
- The final focused service sample measured PostgreSQL at 7.38% CPU and
  44.14 MiB, and Keycloak at 0.20% CPU and 582.5 MiB. Docker confirmed both
  containers stopped. The disposable synthetic data remains in its test volumes.
- Reran `npm run format:check`, `npm run lint`, `npm run typecheck`
  and `git diff --check` after the final browser test fixture edit. All passed.
- `PB_E2E_REUSE_WEB=true npm run test:e2e -- shell foundation --workers=2 --output=test-results/corpus-personal-shell`
  passed all 31 cases in 1.6 minutes with authentication disabled. Together
  the final browser runs passed 33 cases.

## Personal Development Mode release integration — 2026-12-10

The owner approved integrating, verifying, committing and pushing the local
Personal Development Mode and Corpus Studio mobile changes directly to
`origin/main`. Integration used the detached checkout
`/tmp/pb-corpus-release` at base `63041be02a14e5a1cd7fa1e36a3928781604311a`.
The original checkout at `2e6b0ad` retains the original changes.

Integrated the Corpus Studio API, contracts, UI, offline language engine,
migration 006 and provisioning SQL, related tests, README, this handoff
and the existing decision record. Retained both documentation histories.
Reused the Legal Library's mobile scroll layout for Corpus Studio in
`apps/web/src/styles.css` so the shortcut bar stays below both views.
Organization-mode corpus behavior and Legal Library staging remain in place.

- `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run test:unit`, `npm run test:integration`, `npm run build`,
  `npm run security:check`, and `git diff --cached --check` passed.
  Default integration reported seven passing files. npm audit reported zero
  vulnerabilities. The initial JS was 118.92 kB gzip, Corpus Studio 7.69 kB
  gzip, and the legal chunks 4.11 and 4.04 kB gzip.
- `python3 -B -m unittest discover -s language-engine/tests` passed all 20.
- `bash /tmp/pb-release-verify.sh` applied migrations 001 through 005,
  migration 006 up/down/up, then 007 up on disposable PostgreSQL. Loaded
  synthetic seed data and provisioned a synthetic personal workspace.
  `node --import tsx --test --experimental-test-isolation=none apps/api/src/corpus.test.ts apps/api/src/legal-library.test.ts`
  passed all six cases on both attempts, including organization separation
  of duties, personal export and cross-workspace denial, and legal ACL
  and rights revocation. The first browser attempt stopped before Playwright
  when Keycloak discovery exhausted its startup retries.
- `npm run test:e2e -- corpus legal-library --output=test-results/combined-release`
  matched 38 cases because the checkout path contained "corpus". Results
  were 36 passed, one identity fixture failure and one offline translation
  skip. Both corpus cases and the legal case passed, with 33 screenshots
  for those surfaces across mobile and desktop, light and dark, and English
  and Dhivehi. Reviewed representative Dhivehi mobile captures. The identity
  assertion expected the default workspace set and received the two personal
  workspaces created for corpus tests.
- `bash /tmp/pb-release-identity.sh` ran
  `npm run test:e2e -- identity.spec.ts --output=test-results/identity-release`
  with the dedicated identity and document seeds. Both cases passed.
  Disposable services stopped. One startup resource sample showed Keycloak
  at 144.12% CPU and 523.7 MiB and PostgreSQL at 1.85% CPU and 37.03 MiB.
  Catalog-scale performance and physical-device keyboards remain unverified.

The release is a source-only change. To roll back, disable Corpus Studio
before reverting the source or applying the 006 down migration. Preserve
personal records first. The down migration refuses to proceed while personal
workspaces or owner-checked entries exist. Next proposed task remains G3
manual, version-pinned connections and report-ready references.

## G3 manual legal-to-policy connections — 2026-12-10

The owner approved local implementation and verification of manual links
between reviewed provisions and exact passages of private policies. Work
began from `84227e068fb49f9440b0bd0c7790b99cd4b26385` in the detached
checkout `/tmp/pb-corpus-release`. The original working checkout was left
intact. The G3 work remains uncommitted in the detached checkout.

- Added `apps/api/src/connections.ts`, `source-references.ts`, migration
  008 up/down, and `packages/contracts/src/connections.ts`. Updated the
  contract barrel, identity registration, and legal source queries.
- Added `apps/web/src/connections.tsx` and wired the feature into Clause
  Explorer and the private library. Updated CSS, environment template,
  README, the decision record, and the legal API, legal browser and
  environment-template tests.
- The opt-in feature supports manual policy implements/refers-to links,
  source navigation, edit and retract. It checks both resource ACLs
  and legal rights on every operation. Legal references use the original
  reviewed revision. Policy references retain an extracted passage and
  UTF-16 range tied to its document version. The database enforces
  same-workspace endpoints, active uniqueness, and revision history.

Verification so far:

- `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm run test:unit`, `npm run test:integration`, `npm run build`,
  and `git diff --check` passed. The default API run reported seven
  passing files. Built JS entry was 119.71 kB gzip and the lazy
  connections chunk 3.02 kB gzip.
- `npm run security:check` initially failed because the exact template test
  needed the new disabled flag. Rerun passed with zero npm audit findings.
- `bash /tmp/pb-g3-verify.sh` applied migration 008 up/down/up after 001–007
  on a disposable database. With synthetic fixtures and G3 enabled,
  `node --import tsx --test --experimental-test-isolation=none apps/api/src/corpus.test.ts apps/api/src/legal-library.test.ts`
  passed six cases. G3 checks included duplicate rejection, concurrent
  revision conflict, cross-workspace denial, access and rights revocation,
  exact policy excerpt and a pinned prior legal revision after a source edit.
- `npm run test:e2e -- corpus.spec.ts legal-library.spec.ts ingestion.spec.ts --output=test-results/g3`
  passed all four cases in 2.4 minutes. The browser saved a manual link using
  a keyboard-selected passage and reopened both pinned sources. The test
  captured 24 legal and policy screenshots and passed its axe checks.
  Visual review found the mobile shortcut bar crossed the private policy
  page in the full-page capture. Reused the existing scroll-pane layout for
  policy details with a Connections panel and extended the focused browser
  check to assert heading visibility above the shortcut bar as well as
  rationale editing and retraction. Format, lint, typecheck, build and
  `git diff --check` passed after this adjustment. The revised entry bundle
  was 119.70 kB gzip.
- `bash /tmp/pb-g3-final.sh` repeated the six disposable database-backed
  checks and migration up/down/up. Its focused browser command
  `npm run test:e2e -- legal-library.spec.ts --output=test-results/g3-final`
  passed in 1.1 minutes. It captured 24 final images across the three
  screens in both languages and themes, with zero axe violations and
  the heading above the mobile shortcuts on both connection surfaces.
  Reviewed the final mobile Dhivehi and desktop English policy captures.
  The browser edited and retracted the synthetic connection successfully.
  At the end, PostgreSQL used 7.32% CPU and 37.25 MiB, and Keycloak
  used 0.26% CPU and 561.8 MiB. Both sets of disposable services stopped.
  Catalog-scale load and physical devices remain unverified.

Only the disposable databases were migrated. Disable the feature by
unsetting `PB_CONNECTIONS_ENABLED` and restarting. Preserve retained links
before a schema rollback. Migration 008 down refuses to remove connections
with retained history. The next proposed task is the first cited report
draft using the exact-source reference contracts and permission checks.

### G3 source release — 2026-12-10

The owner approved a direct fast-forward release to `origin/main` from
`84227e068fb49f9440b0bd0c7790b99cd4b26385`. The release includes the 19 G3
source, migration, test, configuration and documentation files listed above.
The original checkout was preserved. Publishing the source does not run a
migration or deploy the application.

Release reruns passed: `npm run format:check`, `npm run lint`,
`npm run typecheck`, `npm run test:unit`, `npm run test:integration`,
`npm run build`, `npm run security:check` and `git diff --check`.
The security audit found zero vulnerabilities. The focused database and
browser results above apply to the release source. The local preview
remains active at `http://localhost:5173` using the existing synthetic
database. Sign-in, Legal Library, and Add connection were verified when
the preview started, and `curl -fsS http://127.0.0.1:5173/api/v1/health`
returned an OK response during release checks. The feature remains opt-in.

## v3 private preview and paste-first P1 — 2026-12-11

The owner replied “proceed” to P0, paste-first P1, and the bounded
navigation and documentation cleanup. Worktree `/tmp/policybridge-v3-paste`,
branch `policybridge-v3-paste`, base `ee24ee16d9998855b2399b196d256447380e94de`.
The original checkout's 33 changed/untracked paths were preserved. Its
remote tracking ref was fetched. Local-only 009/chunked upload work and the
existing corpus changes were not merged. No commit, push, production
deployment, permission change or retained environment migration.

- API, contracts and storage: `.env.example`, `apps/api/src/identity.ts`,
  `apps/api/src/auth-config.ts` and its test, `apps/api/src/knowledge.ts`,
  `packages/contracts/src/knowledge.ts` and its test, and
  `infra/db/migrations/010_knowledge.{up,down}.sql`.
- UI: `apps/web/src/{knowledge,home,shell,routes,settings}.tsx`,
  `apps/web/src/{preferences.ts,styles.css}`, `apps/web/vite.config.ts`.
- Verification: `tests/e2e/{knowledge,shell}.spec.ts`,
  `tests/security.test.ts`. Docs: `README.md`, `NEXT_TASK.md`,
  `docs/{ARCHITECTURE,UI_DESIGN,DECISIONS}.md`, and this handoff.

Private manual entries support four legal knowledge categories, exact pasted
text with a SHA-256 hash, editable full text, ordered nested provision spans,
append-only revisions with optimistic concurrency, and scoped lexical search.
Entries carry unverified authority. Active owner membership and entry
ownership scope each operation. Existing legal staging and G3 references
use their existing models and IDs. The initial reader shows the latest
revision; earlier revisions persist in the database. Provision ranges are
UTF-16 offsets and must be adjusted after edits that move boundaries. The
search response is bounded to 50 entries. Existing workspace sign-in and
selection remain the entry point. Corpus Studio is in Advanced tools.
The Phase 0 home specimen, disabled global search and seven retired
placeholder screens were removed from the product surface. No package,
standalone source file or data was deleted.

Rollback: unset `PB_KNOWLEDGE_ENABLED` and restart. Preserve entries and their
revisions. The down migration refuses populated rollback. To roll back the
forwarded synthetic preview, stop only its disposable processes and
containers. Apply no migration or fixture issuer change to retained data.
The scoped loopback identity backchannel is opt-in for the exact HTTPS
preview issuer. See README for startup assumptions. Import-to-structured-text,
company creation, attachment policy, and owner acceptance remain separate.

### Verification record

- `npm ci` failed in the sandbox when esbuild's binary check received
  EPERM, then passed with command approval in the isolated worktree.
- `npm run test:unit` passed both contract files. `npm run test:integration`
  passed the seven API files with default optional environments. The separate
  PostgreSQL-backed `PB_LEGAL_TEST_ADMIN_URL=… PB_LEGAL_TEST_APP_URL=… node
  --import tsx --test apps/api/src/legal-library.test.ts` passed both tests
  including staged import and revocation. Migration 010 passed up/down/up
  after 001–008 on the disposable database.
- `npm run security:check` passed the npm audit with zero vulnerabilities
  and passed the configuration test. One subsequent invocation had a
  restricted registry DNS error and passed on the approved retry.
- `npm run test:e2e -- --output=test-results/v3-owner` initially failed
  startup due to a Zod schema construction error. After correcting it,
  the complete run had 32 passed, 5 skipped and 2 failed. Skips covered
  corpus (two), ingestion, legal browser and model translation, whose optional
  stacks or fixtures were absent. Failures were a localhost/127.0.0.1 cookie
  mismatch in the new test and an obsolete drawer link count. Both test
  errors were corrected. An intermediate focused rerun reached saved revision
  2, original-text verification, validation, and search, then its shared
  preview shut down during screenshots.
- Disposable forwarded PostgreSQL and Keycloak measured 33.36 MiB at 0.11%
  CPU and 568.6 MiB at 0.22% CPU in one `docker stats --no-stream` sample.
  The entry JS was 118.49 kB gzip and the lazy knowledge chunk 4.25 kB gzip.
  No catalog-scale performance or physical-device test was run.

- The final `npm run format:check && npm run lint && npm run typecheck &&
  npm run build && git diff --check` passed. Final JS sizes were 118.48 kB
  gzip for entry and 4.26 kB gzip for lazy knowledge.
- The corrected `npm run test:e2e -- --output=test-results/v3-final --grep
  'owner saves|mobile keyboard drawer'` passed both tests in 37.8 seconds.
  It verified the exact input, nested boundary validation at the contract
  level, optimistic write races, invalid span rejection, anonymous and
  cross-workspace denial, access revocation, bilingual lexical search,
  responsive navigation and eight real reader captures with zero axe
  violations. Screenshots are in
  `test-results/v3-final/knowledge-owner-saves-and-searches-a-private-structured-law/`.
  Foundation, shell and identity screenshots from the broader run are
  under `test-results/v3-owner/`.

The private 5173 forward is running with the disposable PostgreSQL and
forwarded Keycloak. GitHub CLI confirmed private visibility. The preview
launcher and browser diagnostics are local `/tmp/policybridge-v3-*.sh`
scripts referenced above. The synthetic login is `north`; the password is
kept in the Codespace terminal at
`/tmp/policybridge-v3-forward/north-password` (mode 600). Select Synthetic
North. The automated browser required the Codespaces token transport for
the interstitial and same-origin redirects. That run reached actual Keycloak
sign-in, workspace selection and the Add form on the forwarded origin.
Forwarded Save received HTTP 403 via that transport. The complete workflow
passed on localhost. Owner acceptance through the regular GitHub-signed-in
browser remains pending. The next proposal after P0/P1 acceptance is
PDF/TXT import into the same structured text workflow.

### Source release approval

On 2026-12-11 the owner approved a direct fast-forward of the isolated v3
worktree to `origin/main` from `ee24ee1` with the forwarded Save limitation
documented above. This is a source release. The knowledge feature remains
off by default, and publication does not apply migration 010. Owner browser
acceptance remains pending.

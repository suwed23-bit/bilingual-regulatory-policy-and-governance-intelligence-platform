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

# Decision log
2026-12-07: approved product direction: bilingual Maldives-first regulatory and governance intelligence, clause-level connections, minimalist responsive UI with light/dark, security and CPU efficiency, Codex approval gate and session handoff. Public repo contains specifications and synthetic data only.
Proposed, not yet implementation-approved: React/TypeScript, relational adjacency graph, Cloudflare free-tier-first, optional AI providers, performance budgets, WCAG 2.2 AA. Validate alternatives and current limits in Phase 0.
ADR template: ID/date/status/proposer, context, options, tradeoffs, decision, consequences, approval reference, rollback/revisit trigger.
## Phase 0 decisions — 2026-12-07

Owner approved the Phase 0 proposal with “proceed”. Phase 0 chooses React/Vite, Node/Fastify, strict TypeScript and npm workspaces for a portable local-first scaffold. Edge execution remains a preview candidate, subject to CPU and compatibility measurements.

- Database and graph: plan PostgreSQL and relational adjacency for Phase 1 and later, with tenant-aware keys. Revisit with concurrency, search or graph benchmark evidence. Phase 0 has no database schema.
- Auth: defer provider selection to Phase 1. Compare vetted OIDC and self-hosted candidates for MFA, revocation, region, recovery and cost.
- Storage and processing: plan local private files and separately hosted S3-compatible storage behind a narrow adapter. Native document work belongs in a bounded process. Revisit after resource and retention measurements.
- OCR: shortlist Tesseract Dhivehi and Thaana models, with a separately authorized cloud comparator. Gate on layout accuracy, resource use and review.
- Translation: plan human review and a deterministic test path, with no production provider selected. Compare a documented Dhivehi endpoint only after data-handling, cost and benchmarking approval.
- Embeddings: defer until scoped bilingual lexical retrieval is measured and an authorized model demonstrates sufficient improvement.
- Deployment and cost: run locally and in CI with no provider credentials. Evaluate Pages for a synthetic preview under a separate approval. Review hosted data limits, subscriptions, usage caps and residency before enabling services.

Rollback is a source-level revert of the scaffold. No migrations are part of Phase 0.

## Phase 1 identity and tenancy — 2026-12-07

Owner approved the local identity and workspace slice with “okay”. Use a local Keycloak realm with synthetic users, the Node OIDC client, and opaque server-side sessions. Use PostgreSQL for identity and membership, a migration role separate from the runtime role, and an active membership predicate in every workspace query. Keycloak identities are keyed by issuer and subject. Keep the Phase 0 preview available with identity disabled. Defer hosted callbacks, managed provider selection, privileged MFA enforcement for real users, audit persistence, workspace administration, and documents to later approval. The first migration has a destructive down path for disposable verification only.

## Phase 1 private documents — 2026-12-07

Owner approved a local, read-only API slice for private document metadata,
access grants, and original downloads. Use workspace-aware relational keys,
active membership for every read, and explicit grants for restricted documents
regardless of workspace role. Use a local private directory and stream through
the API so new requests recheck authorization. Use operator-seeded synthetic
originals and retain SHA-256 as stored provenance. Revisit hosted object storage
and upload, integrity verification, retention, and audit workflows when those
slices are approved.

## Phase 1 local ingestion — 2026-12-07

Owner approved a synthetic local upload and extraction slice. Keep the existing
OIDC sessions and document ACL model. Use streamed multipart uploads and a
PostgreSQL-leased queue with no separate broker. Keep staged originals in
private quarantine. Hash before acceptance and verify size and hash again in a
separate Node parser process with bounded time, heap, and output. Use PDF.js
for text-based PDFs and strict UTF-8 for plain text. Store extraction results
against the document version and publish the original only when the job
publishes. PDF text order and coverage depend on the file's internal text
layer. The first local workflow measures extraction and permissions with
synthetic fixtures. OCR, malware screening, and external translation remain
separate approval decisions.

## Responsive shell and local translation evaluation — 2026-12-07

The owner approved the responsive routed shell and offline translation
evaluation from GitHub planning revision `10535427`. Use React Router for
deep links and browser history, and Lucide for navigation icons. Migrate
language and theme into a versioned local UI preference record. Store the
current workspace identifier in tab-local session storage and reauthorize
it with the API. Keep existing OIDC, document ACLs and ingestion.

Use a bounded CPU-only mT5 subprocess and PostgreSQL leases for evaluation.
Reuse immutable extraction page and line anchors and save edits and human
review as append-only revisions. Only one translation job per workspace can
be queued or processing. Evaluation is disabled by default. The tested
checkpoint substituted Sri Lanka for the Maldives. It failed the proposed
critical-error gate and remains evaluation-only. Azure remains a documented
external comparator pending separate usage authorization. Qualified
bilingual assessment and production model eligibility remain open.

## PLE 0.1 corpus and offline evaluation — 2026-12-07

The owner approved fast-forwarding to `bf8c5b8` and implementing PLE 0.1
with “proceed”. Keep corpus preparation and evaluation independent of the
app. Require a documented source decision for each document version,
explicit use permissions, and an approved human reference before held-out
export. Treat the original text as immutable. Derive the normalized text
and split contents deterministically. Hold out reference document families
before deduplication and report quarantined records without raw text.

Keep the existing mT5 checkpoint as the pinned evaluation-only baseline.
It reproduced the Maldives-to-Sri Lanka substitution and distorted a
currency threshold. Shortlist the Apache-2.0 `google/mt5-small` pretrained
model for a separately approved training experiment, subject to provenance
and SafeTensors checks. Four synthetic Thaana samples round-tripped through
the exact tokenizer with zero unknown tokens, averaging 5.06 tokens per
whitespace-delimited word. The ByT5 byte tokenizer also round-tripped all
four, averaging 13.5 tokens per word. Keep Apache-2.0 ByT5-small as the
alternative if mT5 fails on wider script coverage or training quality. This
is a tokenizer comparison. Release and training decisions require separate
evidence and approval.

## PLE 0.2 acquisition and training preparation — 2026-12-07

The owner replied “yes” to syncing to `f31fb77`, verifying candidate
rights, preparing acquisition and implementing training tooling with a
synthetic CPU check. Real acquisition, GPU runs and application integration
require separate approval. The source registry records decisions per
document version. Both sides of a bilingual pair require supporting rights
evidence and reviewer clearance. A public index or dataset card is evidence
about availability and stated terms. Clearance is a human decision.

Use a bounded, offline, bidirectional seq2seq LoRA experiment once the corpus,
model artifacts and hardware are approved. Train on paired directions together,
reject oversize samples, use validation loss for checkpoint selection, and seal
the reviewed test benchmark by manifest. Store adapter and optimizer tensors in
SafeTensors with local hashes and keep artifacts outside the repository. The
run approval record binds corpus, configuration, model assets and cost ceiling.
A separately generated tiny random-model adapter serves only as execution and
resume evidence.

mT5-small remains the provisional first architecture after the tokenizer
comparison. Its pinned upstream listing shows a 1.2 GB PyTorch pickle
checkpoint and no verified SafeTensors weight file. Require a vetted,
provenance-linked alternative export or a separately approved conversion
before real training. No base model was downloaded in this slice.

## DLCP source and model evidence — 2026-12-07

The owner approved fast-forwarding to `cb6e318`, verifying rights evidence,
preparing acquisition and drafting permission requests. Start rights
review with the Education Act 24/2020 and Tatoeba's Dhivehi general
sentences. Both remain pending. The Ministry publication index provides
matched Act numbers, with translation status and exact amendment
coverage to verify. Tatoeba's public count of 58 Dhivehi sentences does
not establish direct bilingual pair coverage. The existing Constitution
candidate needs a same-edition match. Keep Neobe and Nau SFT excluded
from the commercial pilot. Collect permission evidence and authorize
the first source set before importing.

Use mT5-small conversion commit `ac245b7b0958fe4b841d4a8d606664045eaee9a8`
as the first SafeTensors candidate for a separately approved download.
The published pointer identifies 1,200,729,608 bytes and SHA-256
`221c1cf081d4b8d4da8c9e6b8070c6b2f4d601213e64f90723155ec923d8124d`.
Verify local bytes and auxiliary assets at the immutable revision before
loading. Treat the conversion as a candidate linked to the upstream
parent, with no model approval or training authorization implied.
Defer the Corpus Studio until a source clears and governed review is
ready. Preserve the CLI as the first acquisition workflow.

## Corpus Studio and original contributions — 2026-12-08

The owner approved implementing the opt-in Corpus Studio and the original
contribution template before source acquisition. This supersedes the earlier
Corpus Studio deferral. The offline corpus CLI remains the export pipeline.

Require explicit corpus roles within a workspace. Keep source rights decisions
separate from bilingual review. Restrict held-out content and frozen exports to
eligible evaluators. Exclude contributors, corpus admins, and prior authors of
non-reference entries in that corpus from evaluator access. Preserve the exact
CLI export artifacts and registry in each frozen snapshot. Source revocation
invalidates retained snapshots and stops future downloads. Previously downloaded
copies remain subject to the owner's retention and audience controls.

Use the original-contribution template for human collection and the synthetic
CSV for local testing. Rights clearance and independent bilingual review still
apply before material can enter a real pilot.

## Product reprioritization — 2026-12-08
Owner approved PolicyBridge as a bilingual legal, regulatory, research and governance workspace: legal library, clause-level relationships, cited writing, projects and committees, evidence and decisions are now the core path. Translation remains important but independent model training, corpus generator/personal-mode expansion and advanced linguistic tooling are deferred from the critical path. Retain current implementations and all rights/security/quality gates. Manual bilingual work and approved optional translation can support reports while PLE matures. First vertical slice: permitted law → reviewed clauses → internal policy links → personal project → cited report → export. No requirement to finish PLE or complex OCR/AI before this workflow. Scope is planning only, not implementation approval. Existing decisions remain historical where superseded by v2 roadmap. No migrations, acquisitions, external calls or deployment authorized.

## G1/G2 restricted legal foundation

The owner approved the restricted law-import and Clause Explorer slice in an
isolated worktree based on e5052d6. Reuse the native ingestion queue and
immutable private object store. Require a separately assigned curator, active
workspace membership and the existing document grant. Staging is explicitly
private. Keep legal originals out of the ordinary document/translation
surface even when legal routes are disabled. Rights decisions are recorded
separately from source verification and clause review. Origin URLs are
metadata and are never fetched. The first candidate is Education Act
24/2020, subject to exact-edition and reuse approval.

Stable provision IDs have append-only revisions and typed split/merge
lineage. Store validated spans in the extracted source and preserve a
separate transcription correction and normalized search copy. Use the exact
document and provision revision as the citation target. Retain historical
citations without silently rebinding. Public publication, cross-document
links, report export, and real acquisitions follow separate approvals.

## Personal Development Mode — 2026-12-08

The owner approved personal workspace and experimental dataset support plus
the Corpus Studio mobile fixes. A database operator provisions new personal
workspaces with one designated authenticated owner. Existing workspaces
retain organization roles and independent review. Personal checks do not
set reviewer identity or grant formal export eligibility.

The experiment lane uses owner-checked human-origin pairs with source rights
and family-disjoint training and validation. Validation additionally requires
evaluation permission. Personal dataset and run manifests identify the lane.
The formal builder, pilot trainer and candidate evaluator retain independent
reference and promotion requirements. Use the current offline trainer with a
distinct explicitly authorized run record. Keep machine-assisted material out
of training pending a separate eligibility decision.

## G3 manual connections and exact source references — 2026-12-10

The owner approved a local implementation and synthetic verification of
manual policy-to-legal links. Migration 008 stores the two exact endpoints,
an immutable excerpt of the extracted policy passage, and an append-only
history of revisions and retractions. The two relationship types express a
user's rationale. The server rechecks the policy ACL and the legal staging,
rights, membership and curator conditions on each request. Writes also need
an active owner, admin or editor role. Concurrent revisions use an expected
revision and new active duplicates are constrained in PostgreSQL.

The policy passage is identified by the document version, anchor and UTF-16
offsets. It remains an extracted passage. The legal endpoint uses the reviewed
provision revision. These version-bound contracts and shared source access
predicates can be reused in the report citation resolver. G3 retains its local
feature flag and requires separate approval for real-source acquisition,
publication, deployment, and report export.

## v3 owner direction — 2026-12-11
Owner reported missing Add functionality in preview and clarified product: import laws/guidelines and company-specific policies/SOPs into editable structured text, optional translation and original attachment, universal connections, cases with details/evidence and AI investigation/report generation, full manual editing and translation/export. Approved specification/roadmap/UI/architecture revision. P0–P2 usable owner preview, library and companies supersede previous G4-first priority; case AI central. Preserve existing G1–G3, Corpus Studio, security/data and experimental language work. Simplify personal onboarding and expose disabled reasons without permission bypass. No implementation/deployment approved by this planning update. Actual owner acceptance gate each milestone.

## First v3 personal library slice — 2026-12-11

The owner approved an isolated synthetic preview and a paste-first text
library. Keep the existing OIDC, workspace memberships, legal staging and
G3 scope checks. Private manual entries require an active workspace owner
and remain scoped to their creator. They carry no claim of verified legal
authority. Store the exact pasted input and SHA-256 once, and append edited
text and ordered provision ranges with optimistic revision checks. Search
uses a normalized copy and checks workspace and owner before returning
results. Migration 010 adds new tables and refuses populated rollback.
Corpus Studio remains available under Settings → Advanced tools. The v3
roadmap governs subsequent work after preview acceptance.

# Next task — Phase 1 completion and translation priority

## Mandatory approval gate
Read AGENTS.md, HANDOFF.md, README.md and all relevant specification files under docs/ in full. Inspect current git state, implementation and CI results. This document authorizes read-only investigation and preparation of a proposal, not implementation. Do not modify files, install dependencies, commit, migrate, deploy or enable paid services until the owner explicitly approves your proposed scope.

## Context
At review of commit a0280269bafd15d5e1f428f1ba17ebd96867aa12, Phase 0 was substantially implemented and Phase 1 covered only local identity and workspace isolation. Verify whether later changes alter that assessment. Document management, ingestion and translation were not implemented at that review. Translation is the original primary purpose of PolicyBridge; validate its feasibility early, before advanced governance intelligence.

## Proposal requirements
1. Complete the minimalist ChatGPT-inspired application shell following UI_DESIGN.md: desktop collapsible sidebar, responsive mobile navigation with configurable shortcuts, standard consistent icons/buttons, light/dark/system themes, accessible layouts, Dhivehi RTL and English LTR. Keep existing workspace access and preferences functional. Show clear empty, error and unavailable states; no fake features.
2. Complete Phase 1 document library, metadata, document-level ACLs and private storage. Enforce tenant isolation on all document operations, downloads, jobs and retrieval.
3. Implement PDF, DOCX and relevant scan uploads, text extraction, Dhivehi OCR, clause identification and document version control. Preserve original text, layout references, numbering and page anchors. Flag OCR uncertainty, support manual corrections and bounded processing.
4. Prioritize a real Dhivehi-to-English and English-to-Dhivehi translation pipeline immediately after the minimum viable document ingestion slice. Compare documented providers and local options for genuine Dhivehi support, legal fidelity, privacy, cost and resource use. Benchmark with non-confidential bilingual samples, agree acceptance thresholds with owner; no synthetic translation presented as real. Do not send private policies externally without authorization.
5. Implement aligned bilingual editor, clause-level translation review, correction and approval, glossary, translation memory and bilingual/single-language DOCX/PDF exports. Preserve legal modality, exceptions, references, numbers, names, structure and provenance.
6. Evaluate Keycloak's reported idle memory consumption (603.4 MiB) and compare lighter vetted authentication alternatives. Preserve security; no replacement without separate approval. Assess local and hosted options, costs, MFA, session revocation and recovery.
7. Optimize CPU, memory, storage, latency and infrastructure costs according to PERFORMANCE.md. Keep OCR off UI thread, bound worker concurrency, retries and provider budgets; avoid paid services by default.
8. Preserve existing functionality, security controls and database integrity. Define migrations, rollback, audit and regression tests. Maintain stable clause identities and version-bound references so the later knowledge graph can connect legislation, regulations, guidelines, company policies, SOPs, roles and evidence.
9. Verify remote CI, list remaining Phase 0 gates, and define measurable acceptance criteria for each proposed slice. Include real mobile/desktop screenshots in both themes and directions after approved UI implementation, accessibility tests, cross-tenant tests, parsing and translation benchmarks, and performance evidence. Distinguish reported from independently verified results.

## Required response before implementation
Present current findings, proposed sequence (small independently approvable slices), recommended architecture and alternatives, exact affected files/modules, dependencies and cost implications, security/privacy risks, limitations, migration/rollback and test plans. Identify what will actually work at each slice and what is deferred. Prioritize a thin end-to-end upload → extract → translate → review workflow rather than delaying translation behind unrelated functionality.

Explicitly ask for owner confirmation and STOP. After every approved implementation session update HANDOFF.md and relevant decision records in accordance with AGENTS.md. Do not mark a phase complete until its acceptance gates are met. Do not commit, push or deploy without applicable approval.

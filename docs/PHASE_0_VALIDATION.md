# Phase 0 validation

Run `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run test:integration`, `npm run build`, `npm run test:e2e`, and `npm run security:check`. Playwright tests five viewport widths in both themes and directions. It captures 390 px and 1440 px screenshots in both languages and themes under `test-results/`, and tests keyboard focus, preference persistence, the proxied API and outbound requests. Inspect results and perform a manual keyboard and screen-reader pass when tools are available.

Measure initial JS using gzip on built entry assets and compare with 250 KiB. Record environment, idle CPU and process RSS. Establish the 1,000-document and 50,000-clause workload, query plan and read latency once ingestion and search exist.

| Requirement | Owning phase and planned acceptance |
|---|---|
| FR01 | 1. Ingest supported synthetic files, verify quarantine, deduplication, version immutability, uncertainty, anchors and corrections. |
| FR02 | 2. Review both translation directions, validate legal meaning and render bilingual and single-language exports. |
| FR03 | 1 and 3. Filter, archive and search a scoped synthetic library, verify public and tenant boundaries. |
| FR04 | 1 and 3. Verify stable IDs, exact anchors, approved edges, backlinks and version history. |
| FR05 | 3 and 4. Resolve explicit references, review candidate relations and score false-conflict and gap cases. |
| FR06 | 4. Verify citation scope and exactness, as-of filters, abstention and saved conversation isolation. |
| FR07 | 5. Verify allowlisted monitoring, hash changes, reviewer confirmation and denied destinations. |
| FR08 | 4. Verify diff, reviewed renumbering, stale edges and bounded impact review. |
| FR09 | 4 and 5. Map obligations to scoped controls and evidence, distinguish verified and unknown cases. |
| FR10 | 5. Draft with verified citations, redline and approve a new version with originals preserved. |
| FR11 | 1 and 5. Exercise roles and restricted ACLs with two tenants, revocation, export, audit and retention. |
| FR12 | 0 and 5. Verify local theme and language now. Verify workspace, account and processing settings once implemented. |

OCR benchmark: compare native extraction and Tesseract fast and best with annotated born-digital, clean, degraded and mixed-script pages. Measure character errors, reading order, numbering, anchor fidelity, table and footnote retention, wall time, CPU and peak RSS. Translation benchmark: score each direction with qualified bilingual reviewers for omissions, negation, modality, exceptions, names, numerals and citations. Agree release thresholds before use. Use authored synthetic fixtures in the repository, and seek corpus rights and handling approval separately for public legal benchmark samples.

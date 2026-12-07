# PolicyBridge threat model

Phase 0 serves a synthetic specimen and a loopback health endpoint. Browser preferences contain language and appearance only. The API validates its output, returns request IDs with sanitized errors, and provides no object or provider operations. CI receives synthetic fixtures and a read-only repository token.

| Boundary | Threat | Required control and evidence |
|---|---|---|
| Browser to API | Session theft, CSRF, XSS, abuse | Vetted identity, secure revocable sessions, CSRF protection as applicable, escaped text, CSP, validation and quotas. Verify keyboard and privacy behavior, token/cookie handling and rate limits before pilot. |
| API to relational and object stores | Tenant leakage, IDOR, privilege escalation | Default-deny object ACLs, explicit public scope, tenant-aware FKs, private object storage and short-lived authorized access. Verify with two tenants, restricted documents, revocation and a separate curator. |
| Quarantine to processor | Unsafe archives, parser compromise, resource exhaustion | Verify signatures, bound expansion, pages, pixels, time and memory, sandbox parsers, restrict filesystem and network, use atomic leases and checkpoints. Exercise failures in integration using synthetic cases. |
| Processor to external provider | Confidentiality, cost, unintended disclosure | Disable private transmission by default, verify classification and organizational authorization, constrain region, retention and budgets, use redacted logs. Test denial and provider failure. |
| Search, graph, citation and cache | Leakage after ranking or revocation, injected instructions | Scope before ranking and traversal, reauthorize evidence, isolate cache, treat content as data, reject ungrounded citations. Verify authorized and denied cases end to end. |
| Monitoring to public sources | SSRF and unauthorized collection | Allowlist sources, validate destination and redirects, respect source permissions, track evidence and require reviewer approval. |
| Audit, backup and deletion | Data exposure or unrecoverable deletion | Least privilege, encryption, approved retention, tamper-resistant metadata, backup expiry and restore drills with synthetic data. |
| CI and dependencies | Credential theft, dependency compromise | Locked dependencies, dependency audit, secret detection, least-privilege workflow and no release secrets. |

Future controls require verification in their owning phase. Real data requires organizational authorization and a documented recovery and retention plan.

## Phase 1 identity boundary

Local Keycloak authenticates synthetic users. The API uses a fixed OIDC issuer and callback origin, verifies code, state and nonce, requires PKCE, consumes login state atomically and stores only opaque session token hashes. The API authorizes workspace access with a current membership query using a restricted PostgreSQL role. Same-origin logout requires an Origin match. The application and identity provider have separate sessions. The public health endpoint reports API liveness. Production readiness, privileged MFA, application audit retention and provider recovery remain distinct gates.

## Context

The API previously ran every audit request as the seeded pilot identity. CORS was the only external gate, but requests without an `Origin` header bypass its check entirely. The product now needs external trial users, so the API must authenticate every business request and retain ownership of each audit record.

## Goals / Non-Goals

**Goals:**

- Provide email/password sign-in and one-time invite registration.
- Make unauthenticated routes opt in rather than the default.
- Restrict member data access to the member's own audit records while allowing administrators to operate within the shared organization.
- Keep the shared rules library and account administration administrator-only.
- Keep browser credentials same-origin, opaque, revocable, and unavailable to JavaScript.

**Non-Goals:**

- No SSO, OAuth, enterprise WeChat login, password-reset endpoint, MFA, per-user AI quotas, billing, or per-customer rule libraries.
- No authentication support for the Electron server-mode build; it remains a local-mode application.
- No migration that attempts to attribute historic pilot-account audit records to newly registered users.

## Decisions

- **One existing organization:** Every registered account receives a membership in the seeded organization. This satisfies the existing composite foreign keys on audit batches, items, and sessions without creating a multi-tenant provisioning flow.
- **Scrypt passwords without a native dependency:** Store self-describing Node `crypto.scrypt` records as `scrypt$N$r$p$salt$hash`. Verification bounds untrusted cost parameters and uses a timing-safe comparison; malformed or sentinel values cannot log in. This avoids native build dependencies in the Alpine image.
- **Bootstrap is one-time only:** Startup may turn the seeded sentinel account into the first administrator only while no real scrypt password exists. It has no public HTTP route and cannot reset an established account. Operators reset a forgotten password by generating an equivalent scrypt hash inside the API image and updating it directly in PostgreSQL.
- **Opaque server-side sessions:** A 32-byte random bearer token is set only in an `HttpOnly; SameSite=Lax; Path=/api` cookie. PostgreSQL stores its SHA-256 digest, expiry and revocation state. Lookups join active users and memberships; changes to a user's status or role revoke their sessions.
- **Default-deny route protection:** Fastify's `onRequest` hook checks a route's `config.access`; omitted access is treated as `user`. Only health and necessary authentication endpoints are public. This rejects untrusted requests before body parsing and makes CORS an optional browser restriction rather than an authorization control.
- **Per-request audit scope:** Stores receive an explicit `AuditScope` rather than a startup identity. Member scopes add both `organization_id` and `created_by_user_id` SQL predicates; administrator scopes retain organization filtering but omit the owner predicate. Cross-user detail and image lookups return not-found to avoid resource probing.
- **Single-use invitations:** Registration locks and consumes one unrevoked, unexpired code in the same transaction that creates the user and membership. The plain code is returned only at creation time and is never included in later list responses.
- **Shared rules remain global:** The rules table deliberately has no organization column. Its existing global rule set is protected at the API and UI boundary for administrators, while server-side audits continue to apply enabled rules for every member.
- **Layered credential throttling:** The API limits login and registration by client IP plus email. Nginx applies a separate `/api/auth/` request limit before proxying, reducing credential-guessing traffic before it reaches the API process.

## Risks / Trade-offs

- [Risk] Existing historic records all belong to the seeded administrator → [Mitigation] that administrator can retain access; new accounts start with no historic records rather than gaining access to old data.
- [Risk] A leaked image URL can expose a storage key → [Mitigation] image metadata and bytes both require the same session and owner scope as task detail.
- [Risk] Old SPA assets against the new API would receive 401 responses without a login view → [Mitigation] deploy the API and browser bundle together.
- [Risk] `Secure` cookies are silently discarded on HTTP → [Mitigation] deployments set `COOKIE_SECURE=true`; local HTTP development explicitly uses `false`.
- [Risk] In-process rate limits reset on restart and do not coordinate multiple API instances → [Mitigation] preserve the Nginx edge limit and treat the API limit as a narrow, single-instance backstop.

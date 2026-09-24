## Purpose

让公司以外的人无法使用消耗公司 AI 额度的审核服务，同时让内部同事与客户试用账号彼此看不到对方的审核内容。能力范围是邮箱 + 密码登录、一次性邀请码注册、管理员/普通用户两种角色，以及"未声明即受保护"的路由边界。

## ADDED Requirements

### Requirement: Every business route is authenticated by default

The API SHALL reject requests to any non-public route that carries no valid session, and a route SHALL be treated as protected unless it explicitly declares itself public. Authentication SHALL be enforced in the API process rather than by the CORS check, because a request without an `Origin` header bypasses CORS handling entirely.

#### Scenario: Anonymous request without an Origin header
- **WHEN** a caller requests a protected endpoint with no session cookie and no `Origin` header
- **THEN** the API returns `401` with `请先登录` and performs no audit, history, image or rule work

#### Scenario: Route added without declaring access
- **WHEN** a new route is registered without an `access` declaration
- **THEN** it is protected as an ordinary user route rather than publicly reachable

#### Scenario: Health check stays public
- **WHEN** an operator requests `GET /api/health`
- **THEN** the API returns the existing status shape without requiring a session, so deployment monitoring keeps working

### Requirement: Registration requires a single-use invite code

A new account SHALL only be creatable by presenting an invite code that is unused, unrevoked and unexpired, and that code SHALL be consumed atomically in the same transaction that creates the account and its membership. One code SHALL create exactly one account.

#### Scenario: Concurrent registration with one code
- **WHEN** two registrations submit the same code at the same time
- **THEN** exactly one account is created and the other receives the unusable-code response

#### Scenario: Used, revoked or expired code
- **WHEN** registration presents a code that is already used, revoked, or past its expiry
- **THEN** the API returns `410` with one indistinct message that does not reveal which state applied

#### Scenario: Email already registered
- **WHEN** registration presents an email that already exists
- **THEN** the API returns `409` and the invite code remains usable

#### Scenario: Successful registration opens a session
- **WHEN** registration completes
- **THEN** the response sets the session cookie so the caller does not need to sign in again

### Requirement: Sign-in failure must not reveal which accounts exist

Login SHALL answer an unknown email address and a wrong password identically, including comparable work per attempt, and SHALL throttle repeated credential attempts.

#### Scenario: Unknown address versus wrong password
- **WHEN** a login uses an unregistered email, and another uses a registered email with a wrong password
- **THEN** both responses carry the same status and byte-identical body, and the unknown-address path still performs one password verification

#### Scenario: Scripted guessing
- **WHEN** credential attempts from one client for one email exceed the configured rate
- **THEN** the API returns `429` without verifying the password

#### Scenario: Disabled account
- **WHEN** a disabled account presents correct credentials
- **THEN** the API returns `403` and issues no session

### Requirement: Sessions are opaque, hashed at rest, and revocable

A session token SHALL be a high-entropy random value transmitted only as an `HttpOnly`, `SameSite=Lax`, `Path=/api` cookie, with `Secure` when the deployment is served over HTTPS, and the database SHALL store only a digest of it. Disabling an account or changing its role SHALL immediately invalidate its live sessions.

#### Scenario: Database exposure is not replayable
- **WHEN** session rows are read from the database
- **THEN** no column contains a value that can be presented as a session cookie

#### Scenario: Account disabled mid-session
- **WHEN** an administrator disables an account whose user still has an open browser tab
- **THEN** that tab's next API call is refused and the client returns to the sign-in screen

#### Scenario: Self-service password change
- **WHEN** a user changes their password
- **THEN** every other session for that account is revoked while the current request's session remains usable

### Requirement: Audit history is scoped to its owner, with an administrator exception

Every audit read, detail, image and rename operation SHALL be restricted to rows the caller created, except for an administrator, who MAY view the whole organization and SHALL be able to narrow back to their own rows. Organization scoping SHALL be enforced in addition to, never instead of, the per-user scope.

#### Scenario: Member browses history
- **WHEN** a member lists or opens audit history
- **THEN** only rows they created are returned, and a request naming another user's batch returns not-found rather than forbidden

#### Scenario: Administrator browses history
- **WHEN** an administrator lists history
- **THEN** rows from all users are returned with the submitting user identified, and selecting "只看自己" narrows the result to their own rows

#### Scenario: Client requests a wider scope
- **WHEN** a member submits the administrator-only widen-the-scope parameter
- **THEN** the request is still served with member scoping, because privilege is derived only from the stored membership role

### Requirement: The shared rule library is administrator-only

Rule listing, creation and update SHALL require an administrator session, because the rule text is the company's own compliance knowledge. Audit execution SHALL continue to apply the enabled rules, since they are read server-side when the prompt is built.

#### Scenario: Member attempts to read rules
- **WHEN** a member requests `GET /api/rules`
- **THEN** the API returns `403` and the client does not offer the rule library in its navigation

#### Scenario: Member starts an audit
- **WHEN** a member submits an audit
- **THEN** the enabled shared rules still shape the result, without the client ever receiving the rule text

### Requirement: The first administrator is bootstrapped without a public endpoint

The pre-created pilot account, whose stored password is a non-loginable sentinel, SHALL become usable through an operator-supplied environment configuration applied at startup, and that step SHALL refuse to run once any real password exists.

#### Scenario: Bootstrap applied twice
- **WHEN** the API starts with bootstrap variables still present after an administrator password already exists
- **THEN** the step is skipped and the existing password is not overwritten

#### Scenario: Bootstrap rejected
- **WHEN** the configured bootstrap password is shorter than the policy minimum or the email belongs to another account
- **THEN** no password is written, the reason is logged without the secret, and the account stays non-loginable

#### Scenario: No public bootstrap route
- **WHEN** an unauthenticated caller probes the API for a way to set an administrator password
- **THEN** no such route exists

# Authentication request reliability

## Password-change request budget

`POST /api/auth/change-password` authenticates the session before applying an
account-keyed limit of **5 requests per fixed 15-minute window**. Every admitted
request counts, including successful changes and invalid bodies. A rejected
request receives HTTP 429, `TOO_MANY_PASSWORD_CHANGE_ATTEMPTS`, and
`Retry-After`. Changing sessions or source addresses does not change the account
budget in one server process.

This budget does not update login failure counters, lock login, revoke sessions,
or throttle `/me`, `/logout`, or ROOT password resets. First-login users retain
access to password change. Successful changes, login, and password reset do not
refund the budget; a reset target may need to wait for the window to expire.
Blocked requests do not extend the fixed window.

The store is process-local, matching the current single-Node startup. A restart
(including development watch restarts) clears it. Multiple future server
processes would each have a separate budget; use a shared atomic limiter store
before such a deployment. This is not a rolling-window guarantee and a boundary
burst is possible. The existing transaction locks, session token rotation,
session ID, expiry, and revocation guarantees are unchanged.

## Browser requests and uncertain writes

The shared `auth-request.js` helper bounds authentication and user-management
requests to **8 seconds**, including JSON body reading. It cancels on navigation
or the caller's AbortSignal, releases timers/listeners, and never retries.
Page-access and user-list generations reject superseded results.

An aborted request, network failure, malformed successful write response, or
server error does not establish that a mutation failed. Create/reset/status/
password-change screens identify these outcomes as unconfirmed. Create blocks
another submission of the same normalized username in the current page;
reset/status block further writes for that account in the current page. Pending
controls recover, and Refresh users performs only a GET. A lost temporary
password cannot be fetched back; reconcile the account before an explicit new
reset. These guards are page-memory safeguards, not persistent idempotency keys,
and a reload requires an informed operator decision.

Logout navigates away only after a successful response or an already-invalid
session (401). A failed or timed-out logout warns that the session may still be
active and allows a deliberate retry. An unconfirmed password change directs
the user to sign in again rather than automatically resubmitting.

This change does not clear restored temporary-password DOM or refresh account
identity on BFCache restoration. DQ-009 remains investigation-only.

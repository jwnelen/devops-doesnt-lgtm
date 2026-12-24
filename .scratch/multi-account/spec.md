# Multi-account: Azure DevOps and GitHub side by side

One running app, several **accounts**, each either an Azure DevOps project or a GitHub user/org. A switcher in the top bar moves between them. Drafts, viewed files and inbox marks keep working per PR, whichever host it lives on.

## Decisions

- **Accounts file.** `accounts.json` (gitignored, next to `.env`) holds a list:
  `[{ "id": "work", "kind": "ado", "org": "...", "project": "...", "pat": "..." }, { "id": "gh", "kind": "github", "token": "...", "owner": "my-org" }]`.
  If it is missing, the existing `ADO_ORG`/`ADO_PROJECT`/`ADO_PAT` in `.env` become one account with id `ado`, so current setups keep working unchanged. Tokens never reach the browser, same as now.
- **Proxy routes by account.** `/api/<accountId>/<path>` → that account's upstream, with that kind's allow-list. `GET /local/accounts` returns `{id, kind, label}` only (no tokens). `/ado/*` goes away.
- **GitHub GraphQL is not passed through.** Resolving or unresolving a thread is only possible over GraphQL, and one endpoint can do anything the token allows. The proxy accepts `POST /api/<id>/graphql/<op>` for a fixed set of named operations whose query text lives in the proxy (`resolveThread`, `unresolveThread`, `reviewThreadIds`). The client sends only variables.
- **Provider seam.** `src/providers/ado.ts` (today's `ado.ts`) and `src/providers/github.ts` each export one `Provider` object with the same functions and the Azure DevOps-shaped types the UI already uses (`PullRequest`, `Thread`, `Change`, …). `useApp()` exposes the current account's `provider`. Components call `provider.listChanges(...)` instead of importing `ado.ts`. GitHub responses are turned into those shapes inside `github.ts`.
- **Capabilities on the provider**, not `kind` checks in components: `statuses` (ADO: 6, GitHub: active/resolved), `votes` (GitHub: Approve / Request changes / Comment), `workItems` (GitHub: none, panel hidden), `commentOutsideHunks` (GitHub: false, so no comment button on expanded context lines), `webName` ("Azure DevOps" / "GitHub").
- **Submit moves into the provider.** `provider.submitReview(pr, drafts, verdict, summary)` returns the drafts that failed. ADO keeps today's one-call-per-draft loop from `PrView`. GitHub sends new threads, the summary and the verdict as **one** review (`POST /pulls/{n}/reviews`), then posts replies and status changes one by one.
- **Routes carry the account:** `#/<accountId>/`, `#/<accountId>/inbox`, `#/<accountId>/pr/<repoId>/<prId>[/files|/commits]`. An old route without an account redirects to the first account.
- **Repo ids.** ADO: GUID. GitHub: the numeric repo id (`owner/name` has a slash that breaks the route). GitHub API calls go through `/repositories/{id}/...`. A GUID and a number never collide, so the `drafts` and `viewed:<repo>:<pr>` keys need no account and no migration.
- **Inbox marks are keyed by comment id**, and numeric ids can collide across hosts. New marks are stored as `<accountId>:<id>`. Unprefixed marks belong to the `ado` account.
- **GitHub mapping, briefly:** no iterations, so the "iteration" is `{ base: merge-base sha, head: head sha }`. Changed files come from `/pulls/{n}/files` (line counts included, no FileDiffs). The old side of a file is read by path at the base sha (`getBlob` takes `(repo, path, ref)` for both providers). Threads are review comments grouped by `in_reply_to_id` plus issue comments as general threads. Outdated comments (`line: null`) are left out, just as ADO threads are tracked to the latest iteration.

## Not in scope

- One inbox or PR list across all accounts (each stays per account).
- Linked GitHub issues in place of work items.
- Adding or editing accounts in the UI (edit `accounts.json`).
- GitLab.

## Tickets

01 accounts + proxy · 02 provider seam + routes + switcher (works with two ADO accounts) · 03 GitHub proxy allow-list · 04 GitHub read path · 05 GitHub write path + capabilities · 06 GitHub inbox · 07 docs

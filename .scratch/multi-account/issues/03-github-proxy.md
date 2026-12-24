# 03 GitHub upstream and allow-list in the proxy

Blocked by: 01

- `kind: "github"` → `https://api.github.com`, `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version`.
- Writes allowed: create review, reply to a review comment, create an issue comment on a PR. Everything else is GET only.
- `POST /api/<id>/graphql/<op>` for the named operations in the spec; the proxy holds the query text and forwards only the `variables`.
- Map a 401 to a clear "token rejected" message, as the 203 is for ADO.
- Tests: allow-list per kind, unknown GraphQL op rejected, a client-supplied `query` field ignored.

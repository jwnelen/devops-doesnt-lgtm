# 01 Accounts file and proxy routing by account

- `loadConfig()` reads `accounts.json`, falling back to one `ado` account from `.env`. It validates each entry (kind, required fields, unique id, safe id characters) and fails at startup with a clear message.
- The proxy serves `/api/<accountId>/...` with the account's own base URL, auth header and allow-list (ADO only for now), plus `GET /local/accounts` without tokens.
- `.gitignore` gets `accounts.json`. Add `accounts.example.json`.
- Tests: config fallback and validation, unknown account → 404, allow-list still enforced per account.

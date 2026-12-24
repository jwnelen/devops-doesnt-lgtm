# 02 Provider seam, account routes and switcher

Blocked by: 01

- Move `src/ado.ts` to `src/providers/ado.ts` as a `Provider` object that takes the account id (fetches `/api/<id>`). Define the `Provider` type with the capability fields from the spec.
- Move the submit loop from `PrView` into `provider.submitReview`.
- `App` loads `/local/accounts`, reads the account from the route, puts `provider` and `account` into `useApp()`, and redirects routes without an account.
- Top-bar switcher (hidden with one account). Switching goes to that account's PR list.
- Update every importer of `ado.ts`. Pure helpers (`stackLinks`, `isTextComment`, `branch`, `fileDiffParam`) can stay shared.
- Done when two ADO accounts in `accounts.json` both work end to end.

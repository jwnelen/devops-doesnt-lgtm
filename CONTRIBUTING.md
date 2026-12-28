# Contributing

Thanks for helping! Bug reports and ideas go in [GitHub issues](https://github.com/jwnelen/devops-doesnt-lgtm/issues). For a bigger change, open an issue first so we can agree on the approach before you write the code.

## Setup

```sh
git clone https://github.com/jwnelen/devops-doesnt-lgtm.git
cd devops-doesnt-lgtm
cp .env.example .env   # see the README for the values
npm install
npm run dev            # http://localhost:5173 with hot reload
```

Node 22 or newer. You need access to an Azure DevOps organization to try changes against real pull requests.

## Checks

Run both before opening a pull request; CI runs them too:

- `npm test`: unit tests (payloads, tree, proxy allow-list, static file serving, sign-in).
- `npm run build`: type-check and build.

If you change what the npm package ships (`bin/`, `server/`, `files` in `package.json`), also try it the way users run it: see the npm section of [docs/plans/release-process.md](docs/plans/release-process.md).

## How it works

- `server/proxy.mjs` holds the token (a PAT, or an Azure CLI token it renews), so it never reaches the browser. It only accepts `localhost` hosts and same-origin requests, and besides reads it allows only: create thread, reply, change thread status, vote, and the read-only FileDiffs call. It also stores drafts and viewed marks in a JSON file, and serves the built app.
- It runs in two ways: mounted into Vite (`npm run dev` / `npm start`, settings from `.env` in the repo), or from `bin/cli.mjs`, the `npx devops-doesnt-lgtm` command (settings in the user's config folder, no Vite).
- `src/ado.ts` is the REST client, `src/drafts.ts` the draft store and payloads, `src/tree.ts` the file tree, `src/DiffPane.tsx` the diff with inline comments (`@git-diff-view/react`).

Adding a write the UI needs? Add it to `ALLOWED` in `server/proxy.mjs`, as narrow as possible, with a test.

## Pull requests

- Branch from `dev` and open the PR against `dev`; `main` only receives releases.
- Keep a PR to one change, and describe what you tested.
- Releases are cut by the maintainer: see [docs/plans/release-process.md](docs/plans/release-process.md).

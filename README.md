# devops-reviewer

### AI writes the code, you need to review it. DevOps isn't great, take devops-reviewer.

Are you used to GitHub or GitLab, and are you now forced to use Azure DevOps? And you don't like it? Then this is for you.

Now that AI writes all the code, reviewing it has become the hard part, and that needs a good review UI. Azure DevOps doesn't have one.

A personal, local-only review UI for Azure DevOps pull requests. It works with any Azure DevOps organization. Everything you write (comments, replies, status changes) is a **draft** in your browser until you click **Submit review**, so the author gets nothing until you are done.

## Features

- **PR list**: PRs per repository or across all repos, colored by what they need, with filters, reviewer votes and your draft count.
- **Stacked PRs**: a PR that targets another open PR's branch is marked as stacked on it, and the PR underneath shows what sits on top, so you know which to merge first.
- **Inbox**: votes, comments and replies others left on your open PRs, with *Read* and *Done* marks.
- **File tree**: resizable tree with change types, +/− lines, comment counts, a filter and *Viewed* checkboxes that reset when a file changes.
- **Favorites**: the repos you starred in Azure DevOps come first, as one-click chips.
- **File icons**: from the VS Code Material Icon Theme.
- **Jupyter notebooks**: diffed cell by cell with rendered Markdown and outputs, comments landing on the right line of the raw `.ipynb`.
- **Diff**: split or unified with Shiki highlighting, expandable context and `j`/`k`/`v` shortcuts; `.csv` and `.parquet` are skipped.
- **Single commits**: view one commit's changes on its own, read-only.
- **Inline comments**: comment on either side of any line, and reply to or change the status of existing threads.
- **Drafts**: comments, replies and status changes stay editable drafts in `.state.json` until you submit.
- **Overview**: description, linked work items, general discussion, all file comments and reviewers in one place.
- **Submit review**: posts all drafts at once with an optional vote, keeping any that fail.
- **Themes**: light and dark, with Instrument Sans and [Lucide](https://lucide.dev) icons.

## Local setup

1. `cp .env.example .env` and fill in `ADO_ORG`, `ADO_PROJECT` and `ADO_PAT` (see below). `.env` is gitignored.
2. `npm install` (once).
3. `npm start`, then open http://localhost:4747.

`npm run dev` runs the same app with hot reload on http://localhost:5173 (both share the same drafts).

Optional in `.env`: `PORT` (default 4747). Requires Node 21.7+.

### Finding your values

Open any repository in Azure DevOps in your browser and look at the URL:

```
https://dev.azure.com/{organization}/{project}/_git/{repository}
```

- **`ADO_ORG`**: the `{organization}` part, e.g. `contoso` for `https://dev.azure.com/contoso/...`. Older organizations use `https://{organization}.visualstudio.com/...`: use the part before `.visualstudio.com`. You can also find it under *Organization settings → Overview* (bottom left in Azure DevOps).
- **`ADO_PROJECT`**: the `{project}` part, as its name (the URL shows spaces as `%20`; write them as plain spaces, e.g. `ADO_PROJECT=My Project`). It is also the name in the project picker at the top left.
- **`ADO_PAT`**: a personal access token. Click the *User settings* icon (top right, next to your avatar) → *Personal access tokens* → *New Token*. Pick your organization, set an expiry date, choose *Custom defined* scopes and tick **Code → Read & write** and **Work Items → Read** (for the linked work items on the overview; without it only that panel shows an error). Copy the token right away: Azure DevOps shows it only once. When it expires, create a new one and replace the value in `.env`.

## How it works

- `server/proxy.mjs` is mounted into Vite (dev and preview) and holds the PAT, so the token never reaches the browser. It only accepts `localhost` hosts and same-origin requests, and besides reads it allows only: create thread, reply, change thread status, vote, and the read-only FileDiffs call.
- `src/ado.ts` is the REST client, `src/drafts.ts` the draft store and payloads, `src/tree.ts` the file tree, `src/DiffPane.tsx` the diff with inline comments (`@git-diff-view/react`).
- Tests: `npm test` (payloads, tree, proxy allow-list). Type-check and build: `npm run build`.

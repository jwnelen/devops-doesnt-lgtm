# devops-reviewer

### AI writes the code, you need to review it. DevOps sucks, take devops-reviewer.

Are you used to GitHub or GitLab, and are you now forced to use Azure DevOps? And you don't like it? Then this is for you.

Now that AI writes all the code, reviewing it has become the hard part, and that needs a good review UI. Azure DevOps doesn't have one.

A personal, local-only review UI for Azure DevOps pull requests. It works with any Azure DevOps organization. Everything you write (comments, replies, status changes) is a **draft** in your browser until you click **Submit review**, so the author gets nothing until you are done.

## Features

- **PR list** per repository, or for *All repositories* (in the picker, or click the selected favorite again to deselect it; it shows each PR's repository), colored by what each PR needs (your review, approved, waiting, draft): filter on *All / Review requested / Created by me* (opens on *Review requested*) or text, reviewers with their votes, your own vote, and your pending draft count.
- **Inbox** (*Inbox* in the top bar): votes, comments and replies others left on your open PRs in every repo, newest first. Unread items are bold; **Read** keeps an item, **Done** (or *Mark all as done*) hides it. It fetches on page load; reload to see new activity. Marks are saved in `.state.json` like drafts.
- **File tree** (drag its right edge to resize, double-click to reset; the width is remembered) with folders (single-child folders merged), change type (A/M/D/R), +/− lines per file and in total, comment counts, a filter, and **Viewed** checkboxes with a progress bar. Each folder has a ⋯ menu (mark all viewed or not viewed, expand or collapse all, copy path) and shows a ✓ once all its files are viewed; a folder collapses as soon as it is fully viewed. *Viewed* resets when a later push changes the file.
- **Favorites**: the repos you starred in Azure DevOps are listed first and as one-click chips.
- **File icons** from the VS Code Material Icon Theme (`material-icon-theme`): the theme's own manifest decides the icon, we only look names up in it.
- **Jupyter notebooks** render cell by cell: Markdown rendered, code cells as highlighted diffs, outputs as in Jupyter (text, tracebacks, images, HTML tables), cells marked added/removed/modified, unchanged cells collapsed. Comments on a cell line are stored on the matching line of the raw `.ipynb`, so they show up correctly in Azure DevOps too. *Raw JSON* shows the plain file diff.
- **Diff**: split or unified (added and deleted files are always unified), optional wrap, syntax highlighting by Shiki (the VS Code engine), expandable context, previous/next file. Keyboard: `j`/`k` next/previous file, `v` toggles *Viewed*. `.csv` and `.parquet` files are not loaded or shown (they can be huge and are not reviewed). The open file is in the URL, so reloads and bookmarks keep it.
- **Single commits**: the picker above the file tree shows *All changes* or one of the PR's commits (newest first), diffed against its parent, with its own +/− counts and *Viewed* marks. The commit is in the URL. Commit diffs are read-only: their line numbers aren't the PR's, so comments there would land in the wrong place.
- **Inline comments**: hover a line and click **+**, on either the old or new side. Existing threads appear under their line (positions tracked to the latest push), with replies and a status dropdown (Active, Resolved, Won't fix, …).
- **Drafts**: new comments, replies and status changes are all drafts: editable, deletable, highlighted. Markdown with preview; ⌘↵ saves. Drafts and *Viewed* marks are saved in `.state.json` in this folder (gitignored), so they survive closing the browser or stopping the server, and every address, browser and profile sees the same ones. Drafts from older versions (kept in the browser) move into the file the first time you open the app. If a save fails, a red banner says so and closing the tab asks first.
- **Overview**: description (markdown) with the linked work items in the sidebar (type, title, state, description, repro steps, acceptance criteria; *Hide work items* collapses the panel and is remembered), general discussion, every file comment, reviewers and votes.
- **Submit review**: posts all drafts in one go, optionally with a vote (Approve, Approve with suggestions, Wait for author, Reject). Each draft is removed only after it posted; on an error it stops and keeps the rest.
- Light and dark theme. UI font Instrument Sans (`@fontsource-variable/instrument-sans`, OFL, self-hosted); code uses your system monospace. Icons from [Lucide](https://lucide.dev) (`lucide-static`, ISC).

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

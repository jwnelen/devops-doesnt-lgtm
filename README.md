# DevOps doesn't LGTM: a better pull request review UI for Azure DevOps

### AI writes the code. You review it. Azure DevOps makes that unnecessarily difficult.

**Review Azure DevOps pull requests the way you would on GitHub:** write all your comments as drafts, then send them in one go with **Submit review**. Until then the author gets nothing, and you can still edit or drop every comment.

It is a small web app that runs on your own machine and opens in your browser. It talks only to Azure DevOps, with your own credentials. There is no hosted service, no account and no telemetry.

Are you used to GitHub or GitLab, and are you now forced to use Azure DevOps? And you don't like it? Then this is for you.

![The PR list: open pull requests with reviewer state, comment counts and inferred stacks](https://raw.githubusercontent.com/jwnelen/devops-doesnt-lgtm/main/docs/screenshots/pr-list.png)

## Quick start

Requires [Node.js](https://nodejs.org) 22 or newer.

```sh
npx devops-doesnt-lgtm
```

The first run asks for your organization, project and how to sign in ([where to find each value](#finding-your-values)), then opens http://localhost:4747. Leave the terminal open while you review; `Ctrl+C` stops it.

- Your settings and drafts are kept in `~/.config/devops-doesnt-lgtm/` (`%APPDATA%\devops-doesnt-lgtm\` on Windows): `config.env` and `state.json`.
- Token expired, or another project? Run `npx devops-doesnt-lgtm setup`.
- Another port: `PORT=4800 npx devops-doesnt-lgtm`.

## Signing in

Pick one:

- **Personal access token (PAT)**, the default. Works everywhere, unless your organization's admins have turned PATs off.
- **Azure CLI** (`ADO_AUTH=azcli`): uses your `az login` session, so there is no token to create, store or renew. Needs the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) and an account in the Entra ID tenant of your Azure DevOps organization. If `az` is signed in to another tenant, set `ADO_TENANT` to the right one (its id or domain).

### Finding your values

Open any repository in Azure DevOps in your browser and look at the URL:

```
https://dev.azure.com/{organization}/{project}/_git/{repository}
```

- **Organization** (`ADO_ORG`): the `{organization}` part, e.g. `contoso` for `https://dev.azure.com/contoso/...`. Older organizations use `https://{organization}.visualstudio.com/...`: use the part before `.visualstudio.com`. You can also find it under *Organization settings → Overview* (bottom left in Azure DevOps).
- **Project** (`ADO_PROJECT`): the `{project}` part, as its name (the URL shows spaces as `%20`; type them as plain spaces, e.g. `My Project`). It is also the name in the project picker at the top left.
- **Personal access token** (`ADO_PAT`): click the *User settings* icon (top right, next to your avatar) → *Personal access tokens* → *New Token*. Pick your organization (not *All accessible organizations*: Microsoft is retiring those global tokens), set an expiry date, choose *Custom defined* scopes and tick **Code → Read & write** and **Work Items → Read** (for the linked work items on the overview; without it only that panel shows an error). Copy the token right away: Azure DevOps shows it only once. When it expires, run `npx devops-doesnt-lgtm setup` with a new one.

## Features

- **PR list**: PRs per repository or across all repos, colored by what they need, with filters, reviewer votes and your draft count.
- **Stacked PRs**: a PR that targets another open PR's branch is marked as stacked on it, and the PR underneath shows what sits on top, so you know which to merge first.
- **Inbox**: votes, comments and replies others left on your open PRs, and comments that were resolved (Azure DevOps does not say by whom), with *Read* and *Done* marks and an unread count in the top bar.
- **File tree**: resizable tree with change types, +/− lines, comment counts, a filter and *Viewed* checkboxes that open the next unviewed file and reset when a file changes.
- **Favorites**: the repos you starred in Azure DevOps come first, as one-click chips.
- **File icons**: from the VS Code Material Icon Theme.
- **Jupyter notebooks**: diffed cell by cell with rendered Markdown and outputs, comments landing on the right line of the raw `.ipynb`.
- **Diff**: split or unified with Shiki highlighting, expandable context and `j`/`k`/`v` shortcuts; `.csv` and `.parquet` are skipped.
- **Commits**: newest first with the latest marked; open one to view its changes on its own, read-only.
- **Inline comments**: comment on either side of any line, or drag from **+** to comment on several (or click a line number, Shift-click another and click **+**), shown as *Lines 7–16*, and reply to or change the status of existing threads.
- **Drafts**: comments, replies and status changes stay editable drafts on your machine until you submit, also across browsers and restarts.
- **Overview**: description, reviewers, linked work items and one timeline of all general, file and line comments, newest first, with comments sent together grouped as one collapsible review. Images pasted into descriptions, comments and work items load through the local proxy, signed in.
- **Submit review**: lists your comments and each thread status you are changing (*Active → Resolved*), then posts all drafts at once with an optional vote, keeping any that fail.
- **Themes**: light and dark, with Instrument Sans and [Lucide](https://lucide.dev) icons.

## What it does not do

- **Azure DevOps Services only** (`dev.azure.com` and `*.visualstudio.com`). Azure DevOps Server (on-premises) is not supported yet.
- **One project at a time.** Switch with `npx devops-doesnt-lgtm setup`.
- **Reviewing, not managing PRs.** It cannot create, edit, complete or abandon pull requests, edit or delete comments once posted, or attach files. Use Azure DevOps for those.

## FAQ

### Can I batch pull request comments in Azure DevOps, like a pending review on GitHub?

With this app, yes. Every comment, reply and status change stays a draft on your machine until you click **Submit review**, which posts them all together with an optional vote.

### Do my teammates or Azure DevOps admins need to install anything?

No. It is not an Azure DevOps extension. You run it yourself, and your comments and votes show up in Azure DevOps as usual, under your own name.

### Does it support stacked pull requests?

It recognizes them: a PR that targets another open PR's branch is marked as stacked on it. It does not create, rebase or merge stacks.

### Does it review the code with AI?

No. It is made for people reviewing code themselves.

## Privacy and security

- Your token or Azure CLI session stays in the local Node process and never reaches the browser.
- The app listens on `localhost` only, and refuses requests from other hosts and other websites (against DNS rebinding).
- Besides reading, it can do only what a review needs: create a comment thread, reply, change a thread's status and vote. Everything else your token could do is blocked.
- Drafts and viewed-file marks are stored on your machine. Nothing is sent anywhere except to Azure DevOps.

Found a security problem? See [SECURITY.md](SECURITY.md).

## Run from source

```sh
git clone https://github.com/jwnelen/devops-doesnt-lgtm.git
cd devops-doesnt-lgtm
cp .env.example .env   # fill in ADO_ORG, ADO_PROJECT and ADO_PAT (or ADO_AUTH=azcli)
npm install
npm start              # http://localhost:4747; `npm run dev` for hot reload on :5173
```

From a clone, settings come from `.env` and drafts are kept in `.state.json` in the repo (both gitignored). [CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is organized and how to test.

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Not affiliated with or endorsed by Microsoft. Azure DevOps is a trademark of Microsoft.

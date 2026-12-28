# Release process

`dev` is where work happens. `main` is always the latest stable release.

## Day to day

Commit or merge features into `dev`. CI (`.github/workflows/ci.yml`) builds and tests every push to `dev` and every PR.

## Releasing

1. On `dev`, run `npm version minor` (or `patch` / `major` / `x.y.z`) and commit `package.json` and `package-lock.json`. `.npmrc` stops npm from tagging, because the release workflow makes the tag.
2. Open a PR from `dev` into `main` and merge it with a merge commit, not a squash, so `dev` and `main` don't drift apart.
3. `.github/workflows/release.yml` runs on every push to `main`. It builds and tests, then creates tag `v<version>` and a GitHub release whose notes list the commits since the previous tag, and publishes the version to npm as `devops-doesnt-lgtm` (so `npx devops-doesnt-lgtm` gets it). Each step skips itself when that version is already tagged or already on npm, so a push to `main` without a version bump publishes nothing, and rerunning a failed run is safe.
4. Bring the merge commit back into `dev`, so both branches point at the same commit: `git switch dev && git pull && git merge --ff-only origin/main && git push`. Skipping this makes every later release PR show the old merge commits as differences.

## npm

The package holds only `bin/`, `server/` and the built `dist/` (see `files` in `package.json`); `prepack` builds it first. Everything the app uses is bundled by Vite, so the package has no runtime dependencies and every dependency is a `devDependency`.

Check what would be published with `npm pack --dry-run`. Try the packed command like a user would: `npm pack`, then `npm install --prefix /tmp/try ./devops-doesnt-lgtm-<version>.tgz` and run `/tmp/try/node_modules/.bin/devops-doesnt-lgtm`.

### One-time setup (before the first release through the workflow)

npm trusted publishing can only be configured for a package that exists, so the first version is published by hand:

1. Release as usual. The workflow creates the GitHub release, then its npm step fails because the package does not exist yet.
2. On an up-to-date `main` checkout: `npm login`, then `npm publish`.
3. On npmjs.com, open the package → *Settings* → *Trusted publisher* → *GitHub Actions*: owner `jwnelen`, repository `devops-doesnt-lgtm`, workflow `release.yml`.
4. In the same settings, set *Publishing access* to *Require two-factor authentication and disallow tokens*, so only the workflow can publish.

## Branch protection

The *Protect main* ruleset lets changes into `main` only through a PR, with a merge commit and a passing CI `check`, and blocks force pushes and deleting the branch.

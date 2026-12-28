# Release process

`dev` is where work happens. `main` is always the latest stable release.

## Day to day

Commit or merge features into `dev`. CI (`.github/workflows/ci.yml`) builds and tests every push to `dev` and every PR.

## Releasing

1. On `dev`, run `npm version minor` (or `patch` / `major` / `x.y.z`) and commit `package.json` and `package-lock.json`. `.npmrc` stops npm from tagging, because the release workflow makes the tag.
2. Open a PR from `dev` into `main` and merge it with a merge commit, not a squash, so `dev` and `main` don't drift apart.
3. `.github/workflows/release.yml` runs on every push to `main`. It builds and tests, then creates tag `v<version>` and a GitHub release whose notes list the commits since the previous tag, and publishes the version to npm as `devops-doesnt-lgtm` (so `npx devops-doesnt-lgtm` gets it). Each step skips itself when that version is already tagged or already on npm, so a push to `main` without a version bump publishes nothing, and rerunning a failed run is safe.
   After a successful npm step, npm first validates the new version: the package's *Versions* tab on npmjs.com shows it as *Validating*, and `npm view` and `npx` don't find it yet. That can take a while. Wait for it; don't rerun the workflow or publish again meanwhile.
4. Bring the merge commit back into `dev`, so both branches point at the same commit: `git switch dev && git pull && git merge --ff-only origin/main && git push`. Skipping this makes every later release PR show the old merge commits as differences.

## npm

The package holds only `bin/`, `server/` and the built `dist/` (see `files` in `package.json`); `prepack` builds it first. Everything the app uses is bundled by Vite, so the package has no runtime dependencies and every dependency is a `devDependency`.

Check what would be published with `npm pack --dry-run`. Try the packed command like a user would: `npm pack`, then `npm install --prefix /tmp/try ./devops-doesnt-lgtm-<version>.tgz` and run `/tmp/try/node_modules/.bin/devops-doesnt-lgtm`.

### How publishing is set up

- The workflow publishes with npm trusted publishing: npm trusts `release.yml` in this repo (`npm trust github devops-doesnt-lgtm --repo jwnelen/devops-doesnt-lgtm --file release.yml --allow-publish`), so no npm token is stored anywhere.
- On npmjs.com, the package's *Publishing access* is *Require two-factor authentication and disallow tokens*, so apart from the workflow only a person with 2FA can publish.
- If the npm step fails, fix the cause and rerun the failed job: the GitHub release step skips itself because the tag exists. To publish by hand instead: `git switch main && git pull && npm ci && npm publish --access public`.
- Keep `actions/setup-node` at v7 or newer in `release.yml`. Older versions set a dummy `NODE_AUTH_TOKEN`, which npm sends instead of using trusted publishing, and the publish fails with a 404 (that is why 0.6.1 first failed).
- A new version shows as *Validating* on npmjs.com for a while before it can be installed; see step 3 above.
- `0.0.0-stage` is a placeholder npm created when the package was first staged. It is deprecated; ignore it.

## Branch protection

The *Protect main* ruleset lets changes into `main` only through a PR, with a merge commit and a passing CI `check`, and blocks force pushes and deleting the branch.

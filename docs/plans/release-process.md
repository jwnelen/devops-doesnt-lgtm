# Release process

`dev` is where work happens. `main` is always the latest stable release.

## Day to day

Commit or merge features into `dev`. CI (`.github/workflows/ci.yml`) builds and tests every push to `dev` and every PR.

## Releasing

1. On `dev`, run `npm version minor` (or `patch` / `major` / `x.y.z`) and commit `package.json` and `package-lock.json`. `.npmrc` stops npm from tagging, because the release workflow makes the tag.
2. Open a PR from `dev` into `main` and merge it with a merge commit, not a squash, so `dev` and `main` don't drift apart.
3. `.github/workflows/release.yml` runs on every push to `main`. It builds and tests, then creates tag `v<version>` and a GitHub release whose notes list the commits since the previous tag. If that version is already tagged, it does nothing, so a push to `main` without a version bump publishes no release.

## Not set up yet

A GitHub ruleset on `main` that allows changes only through a PR and requires CI to pass.

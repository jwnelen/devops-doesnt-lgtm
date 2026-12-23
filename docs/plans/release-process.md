# Release process

Status: plan. The `dev` branch exists; nothing else is set up yet.

## Setup (once)

1. `dev` is the default branch on GitHub, so PRs target it.
2. `.github/workflows/ci.yml` runs `npm ci`, `tsc --noEmit`, `npm test` and `vite build` on every PR.
3. A ruleset on `main` and `dev` allows changes only through a PR, requires CI to pass, and blocks force-pushes.
4. `.github/workflows/release.yml` runs on a pushed `v*` tag and calls `gh release create --generate-notes`.

## Per release

1. Each feature branch gets a PR into `dev`. Squash-merge it.
2. On `dev`, run `npm version <x.y.z>`, then open a PR from `dev` into `main` titled "Release x.y.z".
3. Merge that PR with a merge commit, not a squash. A squash makes `dev` and `main` drift apart.
4. Tag `main` with `git tag vx.y.z && git push --tags`. The release workflow then publishes the release.

## Alternative

Drop `dev`. Feature PRs go into `main`, commits use Conventional Commits, and release-please opens the release PR and keeps `CHANGELOG.md`. Merging that PR tags and publishes the release.

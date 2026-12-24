# 04 GitHub provider: read path

Blocked by: 02, 03

- Account identity (`/user`), repos (`/orgs/{owner}/repos` or `/user/repos`), starred repos as favorites, PR list per repo (with paging), PR detail.
- Changed files with line counts, the old/new file contents by path and sha, commits, single-commit changes.
- Threads: review comments grouped into threads (`threadContext` built from `path`/`line`/`start_line`/`side`), issue comments as general threads, review bodies shown on the overview. Resolved state comes from the `reviewThreadIds` GraphQL op.
- Comment counts in the PR list: note the rate-limit cost (one call per PR). Cut it if it gets near the limit.
- Tests: mapping GitHub comments to `Thread[]` (a reply chain, a multi-line comment, a left-side comment, an outdated comment left out).

# 05 GitHub provider: write path and capabilities in the UI

Blocked by: 04

- `submitReview`: one review with the new line and file comments, the summary as the body and the verdict as the event. Then replies, then resolve/unresolve. Failed drafts stay, as now.
- The UI reads `statuses`, `votes`, `workItems`, `commentOutsideHunks` and `webName` from the provider instead of the ADO constants.
- Tests: the review payload for each draft shape (single line, range, left side, whole file, general).

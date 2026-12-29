// Thin typed client for the Azure DevOps REST calls this app makes (through the local /ado proxy).

const API = 'api-version=7.1';

export type Identity = { id: string; displayName: string; uniqueName?: string };
export type Repo = { id: string; name: string; webUrl: string; isDisabled?: boolean };
export type Reviewer = Identity & { vote: number; isRequired?: boolean; isContainer?: boolean };
export type PullRequest = {
  pullRequestId: number;
  title: string;
  description?: string;
  status: string;
  isDraft: boolean;
  createdBy: Identity;
  creationDate: string;
  sourceRefName: string;
  targetRefName: string;
  mergeStatus?: string;
  reviewers: Reviewer[];
  repository: { id: string; name: string };
  labels?: { name: string; active: boolean }[];
};
export type Iteration = {
  id: number;
  sourceRefCommit: { commitId: string };
  commonRefCommit: { commitId: string };
};
export type Change = {
  changeTrackingId: number;
  changeType: string;
  originalPath?: string;
  sourceServerItem?: string; // commit changes name a rename's old path here
  item: { path: string; objectId?: string; originalObjectId?: string; isFolder?: boolean };
};
export type Position = { line: number; offset: number };
export type Comment = {
  id: number;
  parentCommentId: number;
  author: Identity;
  content?: string;
  publishedDate: string;
  commentType: string | number;
  isDeleted?: boolean;
};
export type Thread = {
  id: number;
  status?: string;
  publishedDate: string;
  lastUpdatedDate?: string;
  comments: Comment[];
  isDeleted?: boolean;
  properties?: Record<string, { $value: string }>;
  threadContext?: {
    filePath: string;
    leftFileStart?: Position;
    leftFileEnd?: Position;
    rightFileStart?: Position;
    rightFileEnd?: Position;
  } | null;
};
export type PrCommit = { commitId: string; comment: string; author: { name: string; date: string } };
export type LineStats = { added: number; deleted: number };

async function ado(path: string, init?: RequestInit): Promise<Response> {
  const r = await fetch('/ado' + path, init);
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}
const json = async <T>(path: string, init?: RequestInit): Promise<T> => (await ado(path, init)).json();
const send = (method: string, path: string, body: unknown) =>
  json(path, { method, body: JSON.stringify(body) });

const repoPath = (repo: string) => `/_apis/git/repositories/${repo}`;
const prPath = (repo: string, pr: number) => `${repoPath(repo)}/pullRequests/${pr}`;

export const getMe = async () =>
  (await json<{ authenticatedUser: { id: string; providerDisplayName: string } }>('/_apis/connectionData')).authenticatedUser;

/** Ids of the repos you starred in Azure DevOps. Empty when the token may not read favorites. */
export const listFavoriteRepoIds = async () =>
  (await json<{ value: { artifactId: string }[] }>('/_apis/Favorite/Favorites?artifactType=Microsoft.TeamFoundation.Git.Repository&api-version=7.1-preview.1')
    .catch(() => ({ value: [] }))).value.map((f) => f.artifactId);

export const listRepos = async () =>
  (await json<{ value: Repo[] }>(`/_apis/git/repositories?${API}`)).value
    .filter((r) => !r.isDisabled)
    .sort((a, b) => a.name.localeCompare(b.name));

export const listPullRequests = async (repo: string) =>
  (await json<{ value: PullRequest[] }>(`${repoPath(repo)}/pullrequests?searchCriteria.status=active&$top=300&${API}`)).value;

/** Active PRs in every repo of the project, optionally only those one person created. */
export const listProjectPullRequests = async (creatorId?: string) =>
  (await json<{ value: PullRequest[] }>(`/_apis/git/pullrequests?searchCriteria.status=active${creatorId ? `&searchCriteria.creatorId=${creatorId}` : ''}&$top=1000&${API}`)).value;

export const getPullRequest = (repo: string, pr: number) => json<PullRequest>(`${prPath(repo, pr)}?${API}`);

export type WorkItem = { id: number; fields: Record<string, string | undefined>; multilineFieldsFormat?: Record<string, string> };

/** Work items linked to the PR, with all fields. Needs the token's Work Items (Read) scope. */
export async function listPrWorkItems(repo: string, pr: number) {
  const refs = (await json<{ value: { id: string }[] }>(`${prPath(repo, pr)}/workitems?${API}`)).value;
  if (!refs.length) return [];
  // Organization level: a linked work item can live in another project.
  return (await json<{ value: WorkItem[] }>(`/_apis/wit/workitems?ids=${refs.map((r) => r.id).join(',')}&errorPolicy=omit&${API}`)).value.filter(Boolean);
}

export const listIterations = async (repo: string, pr: number) =>
  (await json<{ value: Iteration[] }>(`${prPath(repo, pr)}/iterations?${API}`)).value;

export const listChanges = async (repo: string, pr: number, iteration: number) =>
  // shortcut: one page of up to 2000 changed files, add $skip paging if a PR ever exceeds that.
  files((await json<{ changeEntries: Change[] }>(`${prPath(repo, pr)}/iterations/${iteration}/changes?$compareTo=0&$top=2000&${API}`)).changeEntries);

const files = (changes: Change[]) => changes.filter((c) => !c.item.isFolder)
  // Deleted files come back with item.path null and only originalPath set.
  .map((c) => ({ ...c, originalPath: c.originalPath ?? c.sourceServerItem, item: { ...c.item, path: c.item.path ?? c.originalPath! } }));

/** The PR's commits, newest first. */
export const listPrCommits = async (repo: string, pr: number) =>
  (await json<{ value: PrCommit[] }>(`${prPath(repo, pr)}/commits?$top=500&${API}`)).value;

/** What the commits oldest..newest changed together, against oldest's first parent (none for a root commit). These have no changeTrackingId: commits are read-only here. */
export async function getCommitChanges(repo: string, newest: string, oldest = newest) {
  const parent = (await json<{ parents?: string[] }>(`${repoPath(repo)}/commits/${oldest}?${API}`)).parents?.[0];
  if (!parent) { // nothing came before, so every file at newest is an added one
    const { value } = await json<{ value: Change['item'][] }>(`${repoPath(repo)}/items?recursionLevel=Full`
      + `&versionDescriptor.version=${newest}&versionDescriptor.versionType=commit&${API}`);
    return { parent, changes: files(value.map((item) => ({ changeTrackingId: 0, changeType: 'add', item }))) };
  }
  // shortcut: one page of up to 2000 files, like listChanges.
  const res = await json<{ changes: Change[] }>(`${repoPath(repo)}/diffs/commits?baseVersion=${parent}&baseVersionType=commit`
    + `&targetVersion=${newest}&targetVersionType=commit&diffCommonCommit=false&$top=2000&${API}`);
  return { parent, changes: files(res.changes) };
}

/** Threads with positions tracked to the given iteration, so they line up with the diff we show. */
export const listThreads = async (repo: string, pr: number, iteration: number) =>
  (await json<{ value: Thread[] }>(`${prPath(repo, pr)}/threads?$iteration=${iteration}&$baseIteration=0&${API}`)).value
    .filter((t) => !t.isDeleted);

/** All threads of a PR, system ones (votes, pushes) included, without position tracking. */
export const listPrThreads = async (repo: string, pr: number) =>
  (await json<{ value: Thread[] }>(`${prPath(repo, pr)}/threads?${API}`)).value.filter((t) => !t.isDeleted);

/** Number of human comments on a PR, for the list. */
export const countComments = async (repo: string, pr: number) =>
  (await listPrThreads(repo, pr)).reduce((n, t) => n + t.comments.filter(isTextComment).length, 0);

export async function getBlob(repo: string, objectId?: string): Promise<string> {
  if (!objectId) return ''; // added or deleted file
  return (await ado(`${repoPath(repo)}/blobs/${objectId}?$format=octetStream&${API}`)).text();
}

const blobs = new Map<string, Promise<string>>(); // objectIds are content hashes, so caching forever is safe
export function getCachedBlob(repo: string, objectId?: string): Promise<string> {
  if (!objectId) return Promise.resolve('');
  let blob = blobs.get(objectId);
  if (!blob) {
    blobs.set(objectId, (blob = getBlob(repo, objectId)));
    blob.catch(() => blobs.delete(objectId)); // a failed load is tried again next time
  }
  return blob;
}

/** +/- line counts per path, via the same API the Azure DevOps UI uses. It accepts at most 10 files per call. */
export async function getLineStats(repo: string, base: string, target: string, changes: Change[]) {
  const stats = new Map<string, LineStats>();
  const chunks = [];
  for (let i = 0; i < changes.length; i += 10) chunks.push(changes.slice(i, i + 10));
  await Promise.all(chunks.map(async (chunk) => {
    const res = await json<{ value: { path?: string; originalPath?: string; lineDiffBlocks: { changeType: string; originalLinesCount: number; modifiedLinesCount: number }[] }[] }>(
      `${repoPath(repo)}/FileDiffs?${API}`,
      { method: 'POST', body: JSON.stringify({ baseVersionCommit: base, targetVersionCommit: target, fileDiffParams: chunk.map(fileDiffParam) }) },
    );
    res.value.forEach((f, i) => {
      const s = { added: 0, deleted: 0 };
      for (const b of f.lineDiffBlocks) if (b.changeType !== 'none') { s.added += b.modifiedLinesCount; s.deleted += b.originalLinesCount; }
      stats.set(chunk[i].item.path, s);
    });
  }));
  return stats;
}

// FileDiffs rejects a path that does not exist on one side, so added and deleted files name only one side.
export function fileDiffParam(c: Change) {
  if (c.changeType.includes('add')) return { path: c.item.path };
  if (c.changeType.includes('delete')) return { originalPath: c.item.path };
  return { path: c.item.path, originalPath: c.originalPath ?? c.item.path };
}

export const createThread = (repo: string, pr: number, body: unknown) => send('POST', `${prPath(repo, pr)}/threads?${API}`, body);
export const replyToThread = (repo: string, pr: number, thread: number, parentCommentId: number, content: string) =>
  send('POST', `${prPath(repo, pr)}/threads/${thread}/comments?${API}`, { content, parentCommentId, commentType: 1 });
export const setThreadStatus = (repo: string, pr: number, thread: number, status: ThreadStatus) =>
  send('PATCH', `${prPath(repo, pr)}/threads/${thread}?${API}`, { status: STATUS_CODES[status] });
export const vote = (repo: string, pr: number, reviewerId: string, value: number) =>
  send('PUT', `${prPath(repo, pr)}/reviewers/${reviewerId}?${API}`, { vote: value });

export const THREAD_STATUSES = { active: 'Active', pending: 'Pending', fixed: 'Resolved', wontFix: "Won't fix", closed: 'Closed', byDesign: 'By design' } as const;
export type ThreadStatus = keyof typeof THREAD_STATUSES;
const STATUS_CODES: Record<ThreadStatus, number> = { active: 1, fixed: 2, wontFix: 3, closed: 4, byDesign: 5, pending: 6 };

export const VOTES = [
  { value: 10, label: 'Approve' },
  { value: 5, label: 'Approve with suggestions' },
  { value: -5, label: 'Wait for author' },
  { value: -10, label: 'Reject' },
] as const;

/** Attachments (pasted images) need the token, so the browser loads them through the proxy instead of from Azure DevOps. */
export const proxiedImage = (src: string) =>
  src.replace(/^https:\/\/(?:dev\.azure\.com\/[^/]+|[\w-]+\.visualstudio\.com(?:\/DefaultCollection)?)\/[^/]+(\/_apis\/)/i, '/ado$1');
export const isTextComment = (c: Comment) => !c.isDeleted && (c.commentType === 'text' || c.commentType === 1);
/** "5" or "5–10". */
export const lineSpan = (start: number, end = start) => (end > start ? `${start}–${end}` : `${start}`);
export const branch = (ref: string) => ref.replace(/^refs\/heads\//, '');
/** Ticking commit i in a newest-first list keeps the selection one unbroken run [newest, oldest]: outside it extends the run to i,
 *  an end unticks that end, and a commit inside unticks it and everything older. */
export function toggleRange(run: [number, number] | undefined, i: number): [number, number] | undefined {
  if (!run) return [i, i];
  const [a, b] = run;
  if (i < a || i > b) return [Math.min(a, i), Math.max(b, i)];
  if (a === b) return undefined;
  return i === b ? [a, b - 1] : i === a ? [a + 1, b] : [a, i - 1];
}

/** Azure DevOps has no stacked PRs, so infer them: a PR that targets another open PR's source branch sits on top of it. */
export function stackLinks(prs: PullRequest[]) {
  const bySource = new Map(prs.map((p) => [`${p.repository.id} ${p.sourceRefName}`, p]));
  const links = new Map<number, { below?: PullRequest; above: PullRequest[] }>();
  const at = (id: number) => links.get(id) ?? links.set(id, { above: [] }).get(id)!;
  for (const p of prs) {
    const below = bySource.get(`${p.repository.id} ${p.targetRefName}`);
    if (!below || below === p) continue;
    at(p.pullRequestId).below = below;
    at(below.pullRequestId).above.push(p);
  }
  return links;
}

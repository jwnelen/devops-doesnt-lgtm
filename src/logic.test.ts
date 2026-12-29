import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTree, flatten, folderPaths, foldersContaining } from './tree.ts';
import { fileDiffParam, getCommitChanges, lineSpan, proxiedImage, stackLinks, toggleRange, type PullRequest, type Thread } from './ado.ts';
import { isAllowed } from '../server/proxy.mjs';

// drafts.ts touches localStorage on import.
globalThis.localStorage = { getItem: () => null, setItem: () => {} } as unknown as Storage;
const { threadBody, publishOrder } = await import('./drafts.ts');
const { inboxEvents } = await import('./inbox.ts');
const { timeline } = await import('./timeline.ts');

test('tree merges single-child folders and lists folders first', () => {
  const tree = buildTree(['/src/app/b.ts', '/src/app/a.ts', '/src/app/lib/c.ts', '/README.md'], (p) => p);
  assert.deepEqual(tree.map((n) => n.name), ['src/app', 'README.md']);
  assert.deepEqual(tree[0].children.map((n) => n.name), ['lib', 'a.ts', 'b.ts']);
  assert.deepEqual(flatten(tree), ['/src/app/lib/c.ts', '/src/app/a.ts', '/src/app/b.ts', '/README.md']);
});

test('folders containing a file, innermost first, through merged folders', () => {
  const tree = buildTree(['/src/app/b.ts', '/src/app/lib/c.ts', '/srcx/d.ts'], (p) => p);
  assert.deepEqual(foldersContaining(tree, '/src/app/lib/c.ts').map((n) => n.path), ['/src/app/lib', '/src/app']);
  assert.deepEqual(foldersContaining(tree, '/srcx/d.ts').map((n) => n.path), ['/srcx']);
  assert.deepEqual(folderPaths(tree[0]), ['/src/app', '/src/app/lib']);
});

test('right-side comment uses the same shape as the Azure DevOps UI', () => {
  const b = threadBody({ id: 'x', repo: 'r', pr: 1, text: 'hi', path: '/a.cs', side: 'right', start: 3, end: 3, endOffset: 12, trackingId: 7, iteration: 4 });
  assert.deepEqual(b.threadContext, { filePath: '/a.cs', rightFileStart: { line: 3, offset: 1 }, rightFileEnd: { line: 3, offset: 12 } });
  assert.deepEqual(b.pullRequestThreadContext, { changeTrackingId: 7, iterationContext: { firstComparingIteration: 4, secondComparingIteration: 4 } });
});

test('a comment on several lines runs from the start of the first to the end of the last', () => {
  const b = threadBody({ id: 'x', repo: 'r', pr: 1, text: 'hi', path: '/a.cs', side: 'right', start: 3, end: 6, endOffset: 12, iteration: 4 });
  assert.deepEqual(b.threadContext, { filePath: '/a.cs', rightFileStart: { line: 3, offset: 1 }, rightFileEnd: { line: 6, offset: 12 } });
  assert.deepEqual([lineSpan(3, 6), lineSpan(3, 3), lineSpan(3)], ['3–6', '3', '3']);
});

test('left-side comment anchors to the old file; general comment has no file context', () => {
  const left = threadBody({ id: 'x', repo: 'r', pr: 1, text: 'hi', path: '/a.cs', side: 'left', start: 2, end: 2, iteration: 1 });
  assert.ok((left.threadContext as object & { leftFileStart?: unknown }).leftFileStart);
  assert.equal(threadBody({ id: 'x', repo: 'r', pr: 1, text: 'ok', iteration: 1 }).threadContext, undefined);
});

test('file comment has a file path but no lines', () => {
  const b = threadBody({ id: 'x', repo: 'r', pr: 1, text: 'hi', path: '/a.cs', trackingId: 7, iteration: 4 });
  assert.deepEqual(b.threadContext, { filePath: '/a.cs' });
  assert.equal((b.pullRequestThreadContext as { changeTrackingId: number }).changeTrackingId, 7);
});

test('browser drafts merge into the saved file by id, viewed maps by path', async () => {
  const { mergeLocal } = await import('./state.ts');
  assert.deepEqual(mergeLocal('drafts', undefined, [{ id: 'a' }]), [{ id: 'a' }]);
  assert.deepEqual(mergeLocal('drafts', [{ id: 'a', text: 'file' }], [{ id: 'a', text: 'old' }, { id: 'b' }]), [{ id: 'a', text: 'file' }, { id: 'b' }]);
  assert.deepEqual(mergeLocal('viewed:r:1', { '/x': '2' }, { '/x': '1', '/y': '1' }), { '/x': '2', '/y': '1' });
});

test('state file: atomic set, delete with null, survives a new store', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { createStateStore } = await import('../server/proxy.mjs');
  const file = join(await mkdtemp(join(tmpdir(), 'state-')), '.state.json');
  const store = createStateStore(file);
  assert.deepEqual(await store.read(), {});
  await Promise.all([store.set('drafts', [{ id: 'a' }]), store.set('viewed:r:1', { '/x': '1' })]); // queued, neither write lost
  await store.set('viewed:r:1', null);
  assert.deepEqual(await createStateStore(file).read(), { drafts: [{ id: 'a' }] });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { drafts: [{ id: 'a' }] });
});

test('state file: a failed write does not block later writes', async () => {
  const { mkdtemp, mkdir, rmdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { createStateStore } = await import('../server/proxy.mjs');
  const file = join(await mkdtemp(join(tmpdir(), 'state-')), '.state.json');
  const store = createStateStore(file);
  await mkdir(file + '.tmp'); // writing the temp file now fails
  await assert.rejects(store.set('a', 1));
  await rmdir(file + '.tmp');
  await store.set('b', 2);
  assert.deepEqual(await store.read(), { b: 2 });
});

test('a save that failed is retried by the next save, and the error stays until it lands', async () => {
  const { saved } = await import('./state.ts');
  const realFetch = globalThis.fetch;
  const writes: string[] = [];
  let down = true;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (down) throw new Error('server down');
    writes.push(`${decodeURIComponent(url.split('/').pop()!)}=${init.body}`);
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const settle = () => new Promise((r) => setTimeout(r, 0));
  try {
    saved.set('drafts', [{ id: 'a' }]);
    await settle();
    assert.match(saved.error()!, /server down/);
    down = false;
    saved.set('viewed:r:1', { '/x': '1' }); // a different key
    await settle();
    assert.deepEqual(writes.sort(), ['drafts=[{"id":"a"}]', 'viewed:r:1={"/x":"1"}']);
    assert.equal(saved.error(), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('proxy refuses other hosts and sites, and survives a bad request', async () => {
  const { createProxy } = await import('../server/proxy.mjs');
  const proxy = createProxy({ org: 'o', project: 'p', pat: 'secret' });
  // Resolves with the status written, or 0 when the request was passed on with next().
  const call = (headers: Record<string, string>, url = '/local/state/x') => new Promise<number>((resolve) => {
    const req = Object.assign((async function* () {})(), { url, method: 'GET', headers });
    proxy(req, { writeHead: (code: number) => resolve(code), end: () => {} }, () => resolve(0));
  });
  assert.equal(await call({ host: 'evil.com' }), 403);
  assert.equal(await call({ host: 'localhost.evil.com:4747' }), 403);
  assert.equal(await call({ host: 'localhost:4747', origin: 'http://evil.com' }), 403);
  assert.equal(await call({ host: 'localhost:4747' }), 405); // past the checks: GET of one key is not a route
  assert.equal(await call({ host: 'localhost:4747' }, '/local/state/%E0'), 400); // bad escape: an error, not a crash
});

test('state is saved when its folder does not exist yet', async () => {
  const { createStateStore } = await import('../server/proxy.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'lgtm-'));
  try {
    const store = createStateStore(join(dir, 'new', 'state.json'));
    await store.set('k', 1);
    assert.deepEqual(await store.read(), { k: 1 });
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('publish order is threads, replies, statuses', () => {
  const ds = publishOrder([
    { id: '1', repo: 'r', pr: 1, kind: 'status', threadId: 1, status: 'fixed' },
    { id: '2', repo: 'r', pr: 1, kind: 'reply', threadId: 1, parentCommentId: 1, text: 'a' },
    { id: '3', repo: 'r', pr: 1, text: 'b', iteration: 1 },
  ]);
  assert.deepEqual(ds.map((d) => d.id), ['3', '2', '1']);
});

test('FileDiffs params name only the side that exists', () => {
  const c = (changeType: string) => ({ changeTrackingId: 1, changeType, item: { path: '/x' } });
  assert.deepEqual(fileDiffParam(c('add')), { path: '/x' });
  assert.deepEqual(fileDiffParam(c('delete')), { originalPath: '/x' });
  assert.deepEqual(fileDiffParam(c('edit')), { path: '/x', originalPath: '/x' });
});

test('proxy only allows reads and the review writes', () => {
  assert.ok(isAllowed('GET', '/_apis/anything'));
  assert.ok(isAllowed('POST', '/_apis/git/repositories/abc/pullRequests/12/threads'));
  assert.ok(isAllowed('PATCH', '/_apis/git/repositories/abc/pullRequests/12/threads/5'));
  assert.ok(isAllowed('PUT', '/_apis/git/repositories/abc/pullRequests/12/reviewers/me-id'));
  assert.ok(!isAllowed('POST', '/_apis/git/repositories/abc/pushes'));
  assert.ok(!isAllowed('DELETE', '/_apis/git/repositories/abc'));
  assert.ok(!isAllowed('PATCH', '/_apis/git/repositories/abc/pullRequests/12'));
});

const { parseNotebook, diffCells, rawLineIndex } = await import('./notebook.ts');
// Same layout Jupyter writes: indent 1, one JSON line per source line.
const nbText = (cells: object[]) => JSON.stringify({ cells, metadata: { language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5 }, null, 1);
const code = (id: string, src: string[], outputs: object[] = []) => ({ cell_type: 'code', id, execution_count: 1, metadata: {}, outputs, source: src });
const md = (id: string, src: string[]) => ({ cell_type: 'markdown', id, metadata: {}, source: src });

test('notebook source lines map to their raw .ipynb lines', () => {
  const raw = nbText([md('a', ['# Title\n', 'text']), code('b', ['x = 1\n', 'print(x)'], [{ output_type: 'stream', name: 'stdout', text: ['1\n'] }])]);
  const nb = parseNotebook(raw)!;
  const lines = raw.split('\n');
  assert.equal(nb.lang, 'python');
  assert.equal(nb.cells[1].source, 'x = 1\nprint(x)');
  nb.cells.forEach((c) => c.source.split('\n').forEach((l, k) => assert.ok(lines[c.rawLines[k] - 1].includes(JSON.stringify(l).slice(1, -1)), `cell line ${l}`)));
  // The stream output's "text" must not be mistaken for the code cell's source.
  assert.ok(!lines[nb.cells[1].rawLines[0] - 1].includes('1\\n"') || lines[nb.cells[1].rawLines[0] - 1].includes('x = 1'));
  assert.equal(parseNotebook('{not json'), null);
  assert.deepEqual(parseNotebook('')!.cells, []);
});

test('cells pair by id: modified, added, removed, unchanged', () => {
  const a = parseNotebook(nbText([md('a', ['intro']), code('b', ['x = 1']), code('c', ['gone'])]))!;
  const b = parseNotebook(nbText([md('a', ['intro']), code('b', ['x = 2']), code('d', ['new'])]))!;
  const pairs = diffCells(a.cells, b.cells);
  assert.deepEqual(pairs.map((p) => p.status), ['unchanged', 'modified', 'removed', 'added']);
  const index = rawLineIndex(pairs);
  const xLine = b.cells[1].rawLines[0];
  assert.deepEqual(index.new.get(xLine), { cell: 1, line: 1 });
});

test('cells without ids pair by content, edits between matches become modified', () => {
  const strip = (cells: { id?: string }[]) => cells.map(({ id: _, ...c }) => c);
  const a = parseNotebook(nbText(strip([md('', ['A']), code('', ['one']), md('', ['B'])])))!;
  const b = parseNotebook(nbText(strip([md('', ['A']), code('', ['one!']), md('', ['B']), code('', ['extra'])])))!;
  assert.deepEqual(diffCells(a.cells, b.cells).map((p) => p.status), ['unchanged', 'modified', 'unchanged', 'added']);
});

test('inbox lists votes, comments and replies by others, read from the threads', () => {
  const pr = { pullRequestId: 5, repository: { id: 'r', name: 'Repo' } } as Parameters<typeof inboxEvents>[0];
  const me = { id: 'me', displayName: 'Me' }, ann = { id: 'ann', displayName: 'Ann' };
  const c = (id: number, author: typeof me, parentCommentId = 0, commentType: string = 'text') =>
    ({ id, parentCommentId, author, content: `c${id}`, publishedDate: `2026-01-0${id}`, commentType });
  const threads: Thread[] = [
    { id: 1, publishedDate: '', comments: [c(1, ann), c(2, me, 1), c(3, ann, 1)], threadContext: { filePath: '/a.cs' } },
    { id: 2, publishedDate: '', comments: [c(4, ann, 0, 'system')], properties: { CodeReviewThreadType: { $value: 'VoteUpdate' }, CodeReviewVoteResult: { $value: '-5' } } },
    { id: 3, publishedDate: '', comments: [c(5, me, 0, 'system')], properties: { CodeReviewThreadType: { $value: 'VoteUpdate' }, CodeReviewVoteResult: { $value: '10' } } },
    { id: 4, publishedDate: '', comments: [c(6, ann, 0, 'system')], properties: { CodeReviewThreadType: { $value: 'RefUpdate' } } },
    { id: 5, publishedDate: '', comments: [c(7, me)] },
  ];
  assert.deepEqual(inboxEvents(pr, threads, 'me').map((e) => [e.id, e.kind, e.who, e.vote ?? e.path]), [
    ['r/5/1/1', 'comment', 'Ann', '/a.cs'],
    ['r/5/1/3', 'reply', 'Ann', '/a.cs'],
    ['r/5/2', 'vote', 'Ann', -5],
  ]);
});

test('stacked PRs are inferred from one PR targeting another open PR\'s source branch', () => {
  const pr = (id: number, source: string, target: string, repo = 'r') =>
    ({ pullRequestId: id, sourceRefName: `refs/heads/${source}`, targetRefName: `refs/heads/${target}`, repository: { id: repo } }) as PullRequest;
  const links = stackLinks([pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'x', 'a', 'other'), pr(5, 'd', 'main')]);
  assert.equal(links.get(1)?.below, undefined);
  assert.deepEqual(links.get(1)?.above.map((p) => p.pullRequestId), [2]);
  assert.equal(links.get(3)?.below?.pullRequestId, 2);
  assert.equal(links.has(4), false); // same branch name in another repo is not a stack
  assert.equal(links.has(5), false);
});

test('static files: serves inside the root only, also for encoded ../', async () => {
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { serveStatic } = await import('../server/proxy.mjs');
  const { mkdir } = await import('node:fs/promises');
  const base = await mkdtemp(join(tmpdir(), 'pkg-'));
  const root = join(base, 'dist');
  await mkdir(root);
  await mkdir(join(base, 'dist2'));
  await writeFile(join(root, 'index.html'), '<p>app');
  await writeFile(join(base, 'secret'), 'pat');
  await writeFile(join(base, 'dist2', 'x'), 'pat');
  const serve = serveStatic(root);
  const get = async (url: string) => {
    const res = { status: 0, type: '', body: '', writeHead(s: number, h: Record<string, string>) { this.status = s; this.type = h['Content-Type']; }, end(b?: Buffer | string) { this.body = String(b ?? ''); } };
    await serve({ url } as never, res as never);
    return res;
  };
  assert.deepEqual([(await get('/')).status, (await get('/')).type, (await get('/')).body], [200, 'text/html', '<p>app']);
  assert.equal((await get('/..%2fdist%2findex.html')).status, 200); // back inside the root
  assert.equal((await get('/..%2fsecret')).status, 404);
  assert.equal((await get('/..%2fdist2%2fx')).status, 404); // a sibling whose name starts like the root
  assert.equal((await get('/%2e%2e/secret')).status, 404);
  assert.equal((await get('/missing.js')).status, 404);
});

test('config: azcli needs no PAT, and an unknown auth or odd tenant is refused', async () => {
  const { loadConfig } = await import('../server/proxy.mjs');
  const keys = ['ADO_ORG', 'ADO_PROJECT', 'ADO_PAT', 'ADO_AUTH', 'ADO_TENANT'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const load = (env: Record<string, string>) => {
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, env);
    return loadConfig('/nonexistent/.env');
  };
  try {
    assert.equal(load({ ADO_ORG: 'o', ADO_PROJECT: 'p', ADO_AUTH: 'azcli' }).auth, 'azcli');
    assert.throws(() => load({ ADO_ORG: 'o', ADO_PROJECT: 'p' }), /ADO_PAT/);
    assert.throws(() => load({ ADO_ORG: 'o', ADO_PROJECT: 'p', ADO_AUTH: 'oauth' }), /ADO_AUTH/);
    assert.throws(() => load({ ADO_ORG: 'o', ADO_PROJECT: 'p', ADO_AUTH: 'azcli', ADO_TENANT: 'x; rm -rf ~' }), /ADO_TENANT/);
  } finally {
    for (const k of keys) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
});

test('azcli token: one az call for concurrent requests, renewed near expiry, retried after a failure', async () => {
  const { authHeader } = await import('../server/proxy.mjs');
  const calls: string[] = [];
  let expiresOn = Date.now() / 1000 + 3600;
  let fail = false;
  const run = async (cmd: string) => {
    calls.push(cmd);
    if (fail) throw Object.assign(new Error('x'), { stderr: 'Please run az login' });
    return { stdout: JSON.stringify({ accessToken: `t${calls.length}`, expires_on: expiresOn }) };
  };
  const auth = authHeader({ auth: 'azcli', pat: '', tenant: 'contoso.com' }, run as never);
  assert.deepEqual(await Promise.all([auth(), auth()]), ['Bearer t1', 'Bearer t1']);
  await auth(); // cached: t1 expires in an hour
  assert.equal(calls.length, 1);
  assert.match(calls[0], /--tenant contoso\.com$/);

  expiresOn = Date.now() / 1000 + 60; // inside the 5-minute margin: renewed on the next request
  const soon = authHeader({ auth: 'azcli', pat: '', tenant: undefined }, run as never);
  assert.equal(await soon(), 'Bearer t2');
  assert.equal(await soon(), 'Bearer t3');

  fail = true;
  await assert.rejects(soon(), /az login/);
  fail = false;
  assert.equal(await soon(), 'Bearer t5');
});

test('Azure DevOps image attachments load through the proxy; other images do not', () => {
  assert.equal(proxiedImage('https://dev.azure.com/org/6e87-guid/_apis/git/repositories/r/pullRequests/5/attachments/a.png'), '/ado/_apis/git/repositories/r/pullRequests/5/attachments/a.png');
  assert.equal(proxiedImage('https://org.visualstudio.com/DefaultCollection/Proj/_apis/wit/attachments/1?fileName=x.png'), '/ado/_apis/wit/attachments/1?fileName=x.png');
  assert.equal(proxiedImage('https://example.com/org/proj/_apis/x.png'), 'https://example.com/org/proj/_apis/x.png');
});

test('ticking commits keeps one unbroken run', () => {
  assert.deepEqual(toggleRange(undefined, 2), [2, 2]);
  assert.deepEqual(toggleRange([2, 2], 5), [2, 5]); // the commits in between come along
  assert.deepEqual(toggleRange([2, 5], 0), [0, 5]);
  assert.deepEqual(toggleRange([2, 5], 5), [2, 4]);
  assert.deepEqual(toggleRange([2, 5], 2), [3, 5]);
  assert.deepEqual(toggleRange([2, 5], 3), [2, 2]);
  assert.equal(toggleRange([2, 2], 2), undefined);
});

test('a root commit lists every file as added instead of diffing against a missing parent', async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    return Response.json(url.includes('/items?') ? { value: [{ path: '/', isFolder: true }, { path: '/a.ts', objectId: 'o1' }] } : { parents: [] });
  });
  const { parent, changes } = await getCommitChanges('r', 'new', 'root');
  assert.equal(parent, undefined);
  assert.deepEqual(changes.map((c) => [c.changeType, c.item.path, c.item.objectId]), [['add', '/a.ts', 'o1']]);
  assert.ok(urls[1].includes('versionDescriptor.version=new&'));
});

test('timeline groups comments sent together, newest first; replies leave a thread where it started', () => {
  const ann = { id: 'ann', displayName: 'Ann' }, bob = { id: 'bob', displayName: 'Bob' };
  const c = (id: number, author: typeof ann, time: string) =>
    ({ id, parentCommentId: 0, author, publishedDate: `2026-01-01T${time}Z`, commentType: 'text' });
  const threads: Thread[] = [
    { id: 1, publishedDate: '', comments: [c(1, ann, '10:00:00'), c(2, bob, '12:00:00')] },
    { id: 2, publishedDate: '', comments: [c(1, ann, '10:00:08')], threadContext: { filePath: '/a.cs' } },
    { id: 3, publishedDate: '', comments: [c(1, ann, '10:00:16')] }, // 16 s after the first, but 8 s after the previous one
    { id: 4, publishedDate: '', comments: [c(1, bob, '10:00:05')] }, // someone else in between does not split Ann's review
    { id: 5, publishedDate: '', comments: [c(1, ann, '10:01:00')] },
  ];
  assert.deepEqual(timeline(threads).map((r) => [r.author.id, r.threads.map((t) => t.id)]), [['ann', [5]], ['ann', [1, 2, 3]], ['bob', [4]]]);
});

test('inbox lists comments resolved later, not ones posted closed or resolved along with your own reply', () => {
  const pr = { pullRequestId: 5, repository: { id: 'r', name: 'Repo' } } as Parameters<typeof inboxEvents>[0];
  const t = (id: number, status: string, updated: string, replyBy?: string): Thread => ({
    id, status, publishedDate: '2026-01-01T10:00:00Z', lastUpdatedDate: `2026-01-01T${updated}Z`,
    comments: [['me', '10:00:00'], ...(replyBy ? [[replyBy, '11:00:00']] : [])].map(([who, time], i) =>
      ({ id: i + 1, parentCommentId: i, author: { id: who, displayName: who }, publishedDate: `2026-01-01T${time}Z`, commentType: 'text' })),
  });
  const events = inboxEvents(pr, [t(1, 'fixed', '12:00:00'), t(2, 'active', '12:00:00'), t(3, 'closed', '10:00:00'), t(4, 'fixed', '11:00:01', 'me'), t(5, 'closed', '12:00:00', 'me')], 'me');
  assert.deepEqual(events.map((e) => [e.id, e.kind]), [['r/5/1/fixed', 'resolved'], ['r/5/5/closed', 'resolved']]);
});

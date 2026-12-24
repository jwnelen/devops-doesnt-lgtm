// Local-only proxy to Azure DevOps so the PAT never reaches the browser, plus the saved review state
// (drafts, viewed files) in a file, so every address and browser sees the same drafts. Mounted into Vite (dev and preview).
import { readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export function loadConfig() {
  try {
    process.loadEnvFile(new URL('../.env', import.meta.url)); // real env vars still win
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const { ADO_PAT: pat, ADO_ORG: org, ADO_PROJECT: project } = process.env;
  const missing = Object.entries({ ADO_PAT: pat, ADO_ORG: org, ADO_PROJECT: project }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in .env (copy .env.example; the README says where to find each value).`);
  return { org, project, pat };
}

const REPO = String.raw`^/_apis/git/repositories/[^/]+`;
const PR = String.raw`${REPO}/pullRequests/\d+`;
// The only writes the UI needs; anything else your token could do stays unreachable.
const ALLOWED = [
  ['POST', new RegExp(`${PR}/threads$`, 'i')], // new comment thread
  ['POST', new RegExp(`${PR}/threads/\\d+/comments$`, 'i')], // reply
  ['PATCH', new RegExp(`${PR}/threads/\\d+$`, 'i')], // thread status
  ['PUT', new RegExp(`${PR}/reviewers/[^/]+$`, 'i')], // vote
  ['POST', new RegExp(`${REPO}/FileDiffs$`, 'i')], // read-only: line stats
];
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
// Called at organization level: who am I, my favorites, and work items (which can be in any project).
const ORG_LEVEL = ['/_apis/connectionData', '/_apis/Favorite/Favorites', '/_apis/wit/workitems'];

export function isAllowed(method, path) {
  return method === 'GET' || ALLOWED.some(([m, re]) => m === method && re.test(path));
}

const MAX_STATE = 20 * 1024 * 1024;

/** Key-value JSON file. Writes are queued and atomic (temp file + rename), so a crash never leaves half a file. */
export function createStateStore(file) {
  let queue = Promise.resolve();
  const read = async () => {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return {};
      throw e; // a corrupt file must not be silently replaced by an empty one
    }
  };
  const set = (key, value) => {
    const run = queue.then(async () => {
      const state = await read();
      if (value === null) delete state[key]; else state[key] = value;
      await writeFile(file + '.tmp', JSON.stringify(state));
      await rename(file + '.tmp', file);
    });
    queue = run.catch(() => {}); // one failed write must not fail every later one
    return run;
  };
  return { read, set };
}

export function createProxy({ org, project, pat }) {
  const orgBase = `https://dev.azure.com/${org}`;
  const projectBase = `${orgBase}/${encodeURIComponent(project)}`;
  const auth = 'Basic ' + Buffer.from(':' + pat).toString('base64');

  const store = createStateStore(fileURLToPath(new URL('../.state.json', import.meta.url)));

  const handle = async (req, res, next) => {
    const url = new URL(req.url, 'http://local');
    const isState = url.pathname === '/local/state' || url.pathname.startsWith('/local/state/');
    if (!url.pathname.startsWith('/ado/') && !isState) return next();
    const fail = (code, msg) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(msg); };

    // Blocks DNS rebinding and other sites calling this port with your token.
    const host = req.headers.host ?? '';
    if (!LOCAL.includes(host.replace(/:\d+$/, ''))) return fail(403, 'bad host');
    if (req.headers.origin && req.headers.origin !== `http://${host}`) return fail(403, 'bad origin');

    const chunks = [];
    let size = 0;
    for await (const c of req) if ((size += c.length) <= MAX_STATE) chunks.push(c);
    if (size > MAX_STATE) return fail(413, 'too large');

    if (isState) {
      const key = decodeURIComponent(url.pathname.slice('/local/state/'.length));
      try {
        if (req.method === 'GET' && !key) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(await store.read()));
        }
        // PUT /local/state/<key> with a JSON body; null deletes the key.
        if (req.method === 'PUT' && key) {
          await store.set(key, JSON.parse(Buffer.concat(chunks).toString('utf8')));
          res.writeHead(204);
          return res.end();
        }
        return fail(405, 'not allowed');
      } catch (e) {
        return fail(e instanceof SyntaxError ? 400 : 500, String(e));
      }
    }

    const path = url.pathname.slice(4);
    if (!isAllowed(req.method, path)) return fail(405, 'not allowed');
    try {
      const base = ORG_LEVEL.includes(path) ? orgBase : projectBase;
      const r = await fetch(base + path + url.search, {
        method: req.method,
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: req.method === 'GET' ? undefined : Buffer.concat(chunks),
      });
      // Azure DevOps answers a bad or expired PAT with 203 and a sign-in page.
      if (r.status === 203) return fail(401, 'PAT rejected by Azure DevOps (expired or wrong scope?)');
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'text/plain' });
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      fail(502, String(e));
    }
  };
  // Connect ignores the promise; an uncaught error (bad %-escape, aborted upload) would stop the whole server.
  // Answered here, not with next(e): in dev, Vite would show any page's bad request as an error overlay in the app.
  return (req, res, next) => handle(req, res, next).catch((e) => {
    if (!res.headersSent) res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end(String(e));
  });
}

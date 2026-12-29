// Local-only proxy to Azure DevOps so the PAT never reaches the browser, plus the saved review state
// (drafts, viewed files) in a file, so every address and browser sees the same drafts. Mounted into Vite (dev and preview).
import { exec } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, extname, join, sep } from 'node:path';
import { promisify } from 'node:util';

export function loadConfig(envFile) {
  try {
    process.loadEnvFile(envFile); // real env vars still win
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const { ADO_PAT: pat, ADO_ORG: org, ADO_PROJECT: project, ADO_AUTH: auth = 'pat', ADO_TENANT: tenant } = process.env;
  if (auth !== 'pat' && auth !== 'azcli') throw new Error(`ADO_AUTH must be pat or azcli, not "${auth}".`);
  if (tenant && !/^[\w.-]+$/.test(tenant)) throw new Error('ADO_TENANT must be a tenant id or domain.'); // it goes into a shell command
  const required = { ADO_ORG: org, ADO_PROJECT: project, ...(auth === 'pat' && { ADO_PAT: pat }) };
  const missing = Object.entries(required).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in ${envFile} (the README says where to find each value).`);
  return { org, project, pat, auth, tenant };
}

const AZURE_DEVOPS_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798'; // Azure DevOps' fixed application id in Entra ID

/** Returns a function giving the Authorization header: the PAT, or an Entra token from the Azure CLI, renewed before it expires. */
export function authHeader({ pat, auth, tenant }, run = promisify(exec)) {
  if (auth !== 'azcli') {
    const basic = 'Basic ' + Buffer.from(':' + pat).toString('base64');
    return async () => basic;
  }
  let pending, renewAt = 0;
  return () => {
    if (Date.now() >= renewAt) {
      renewAt = Infinity; // requests that arrive meanwhile share this call instead of starting their own az
      // A command string, not execFile: on Windows az is az.cmd, which Node only runs through a shell.
      pending = run(`az account get-access-token --resource ${AZURE_DEVOPS_RESOURCE} -o json${tenant ? ` --tenant ${tenant}` : ''}`).then(
        ({ stdout }) => {
          const t = JSON.parse(stdout);
          // expires_on (epoch seconds) is missing before az 2.54; tokens live at least an hour, so 30 minutes is safe.
          renewAt = (t.expires_on ? t.expires_on * 1000 : Date.now() + 35 * 60_000) - 5 * 60_000;
          return 'Bearer ' + t.accessToken;
        },
        (e) => {
          renewAt = 0;
          throw new Error(`Azure CLI could not get a token (run az login${tenant ? ` --tenant ${tenant}` : ''}): ${e.stderr || e.message}`);
        },
      );
    }
    return pending;
  };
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
      await mkdir(dirname(file), { recursive: true }); // only setup creates the config folder, and env vars skip setup
      await writeFile(file + '.tmp', JSON.stringify(state));
      await rename(file + '.tmp', file);
    });
    queue = run.catch(() => {}); // one failed write must not fail every later one
    return run;
  };
  return { read, set };
}

export function createProxy(config, stateFile) {
  const orgBase = `https://dev.azure.com/${config.org}`;
  const projectBase = `${orgBase}/${encodeURIComponent(config.project)}`;
  const auth = authHeader(config);

  const store = createStateStore(stateFile);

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
        headers: { Authorization: await auth(), 'Content-Type': 'application/json' },
        body: req.method === 'GET' ? undefined : Buffer.concat(chunks),
      });
      // Azure DevOps answers a bad or expired credential with 203 and a sign-in page.
      if (r.status === 203) return fail(401, config.auth === 'azcli'
        ? 'Azure DevOps rejected the Azure CLI token (signed in to the wrong tenant? Set ADO_TENANT)'
        : 'PAT rejected by Azure DevOps (expired or wrong scope?)');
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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

/** Serves the built app from root (the app routes by #hash, so there is no fallback page). */
export function serveStatic(root) {
  root = join(root, sep);
  return async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    const file = join(root, path === '/' ? 'index.html' : path);
    try {
      if (!file.startsWith(root)) throw new Error('outside root'); // %2f-encoded ../ survives URL parsing
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    }
  };
}

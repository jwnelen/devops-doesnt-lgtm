// Drafts stay local (in .state.json) until "Submit review", so nobody is notified while you are still reviewing.
import { useSyncExternalStore } from 'react';
import type { ThreadStatus } from './ado.ts';
import { saved } from './state.ts';

type Base = { id: string; repo: string; pr: number };
/** Field names match the first version of this tool, so drafts saved by it still load. */
export type ThreadDraft = Base & {
  kind?: 'thread';
  text: string;
  iteration: number;
  path?: string;
  trackingId?: number;
  side?: 'left' | 'right';
  start?: number;
  end?: number;
  endOffset?: number;
};
export type ReplyDraft = Base & { kind: 'reply'; threadId: number; parentCommentId: number; text: string };
export type StatusDraft = Base & { kind: 'status'; threadId: number; status: ThreadStatus };
export type Draft = ThreadDraft | ReplyDraft | StatusDraft;
export type NewDraft = Draft extends infer D ? (D extends Draft ? Omit<D, 'id'> : never) : never;

const KEY = 'drafts';
const NONE: Draft[] = []; // stable empty value for useSyncExternalStore
const all = () => saved.get<Draft[]>(KEY) ?? NONE;
const commit = (next: Draft[]) => saved.set(KEY, next);

export const drafts = {
  add: (d: NewDraft) => commit([...all(), { ...d, id: crypto.randomUUID() } as Draft]),
  update: (id: string, patch: Partial<Draft>) => commit(all().map((d) => (d.id === id ? ({ ...d, ...patch } as Draft) : d))),
  remove: (id: string) => commit(all().filter((d) => d.id !== id)),
  /** A thread has at most one pending status change; setting it again replaces it. */
  setStatus: (d: Omit<StatusDraft, 'id' | 'kind'>) =>
    commit([...all().filter((x) => !(x.kind === 'status' && x.threadId === d.threadId && x.pr === d.pr)), { ...d, kind: 'status', id: crypto.randomUUID() }]),
};

export function usePrDrafts(repo: string, pr: number): Draft[] {
  return useSyncExternalStore(saved.subscribe, all).filter((d) => d.repo === repo && d.pr === pr);
}

export const isThreadDraft = (d: Draft): d is ThreadDraft => !d.kind || d.kind === 'thread';

/** Azure DevOps "create thread" payload. No path means a general PR comment; a path without lines, a comment on the whole file. */
export function threadBody(d: ThreadDraft) {
  const body: Record<string, unknown> = { comments: [{ parentCommentId: 0, content: d.text, commentType: 1 }], status: 1 };
  if (!d.path) return body;
  const side = d.side === 'left' ? 'left' : 'right';
  body.threadContext = d.start ? {
    filePath: d.path,
    [`${side}FileStart`]: { line: d.start, offset: 1 },
    [`${side}FileEnd`]: { line: d.end, offset: d.endOffset ?? 1 },
  } : { filePath: d.path };
  // Same shape the Azure DevOps UI sends; lets it keep the comment on the right line after new pushes.
  body.pullRequestThreadContext = {
    changeTrackingId: d.trackingId,
    iterationContext: { firstComparingIteration: d.iteration, secondComparingIteration: d.iteration },
  };
  return body;
}

/** Order drafts are published in: new threads, replies, then status changes. */
export const publishOrder = (ds: Draft[]) =>
  [...ds].sort((a, b) => rank(a) - rank(b));
const rank = (d: Draft) => (isThreadDraft(d) ? 0 : d.kind === 'reply' ? 1 : 2);

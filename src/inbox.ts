// What others did on your PRs, read from each PR's threads: Azure DevOps keeps no notification feed we can read.
import { useSyncExternalStore } from 'react';
import { isTextComment, THREAD_STATUSES, type PullRequest, type Thread, type ThreadStatus } from './ado.ts';
import { saved } from './state.ts';

export type InboxEvent = {
  id: string;
  kind: 'vote' | 'comment' | 'reply' | 'resolved';
  when: string;
  who: string; // for 'resolved': who wrote the comment, as Azure DevOps does not say who resolved it
  pr: PullRequest;
  text?: string;
  path?: string;
  vote?: number;
  status?: ThreadStatus;
};

export const resolvedId = (pr: PullRequest, threadId: number, status: string) => `${pr.repository.id}/${pr.pullRequestId}/${threadId}/${status}`;

/** The thread was resolved after it was posted, and not by your own "reply and resolve". */
function resolvedEvent(pr: PullRequest, t: Thread, meId: string): InboxEvent[] {
  const comments = t.comments.filter(isTextComment);
  if (!comments.length || !t.lastUpdatedDate || !t.status || !(t.status in THREAD_STATUSES) || t.status === 'active' || t.status === 'pending') return [];
  const at = Date.parse(t.lastUpdatedDate);
  const last = comments.at(-1)!;
  if (at - Date.parse(t.publishedDate) < 1000) return []; // posted as already closed, as bots do
  if (last.author.id === meId && at - Date.parse(last.publishedDate) < 5000) return [];
  return [{ id: resolvedId(pr, t.id, t.status), kind: 'resolved', when: t.lastUpdatedDate, who: comments[0].author.displayName, pr,
    text: comments[0].content, path: t.threadContext?.filePath, status: t.status as ThreadStatus }];
}

export function inboxEvents(pr: PullRequest, threads: Thread[], meId: string): InboxEvent[] {
  const base = `${pr.repository.id}/${pr.pullRequestId}`;
  return threads.flatMap((t): InboxEvent[] => {
    if (t.properties?.CodeReviewThreadType?.$value === 'VoteUpdate') {
      const c = t.comments[0]; // the voter is this system comment's author
      return c && c.author.id !== meId
        ? [{ id: `${base}/${t.id}`, kind: 'vote', when: c.publishedDate, who: c.author.displayName, pr, vote: Number(t.properties.CodeReviewVoteResult?.$value) }]
        : [];
    }
    return [...resolvedEvent(pr, t, meId), ...t.comments.filter((c) => isTextComment(c) && c.author.id !== meId).map((c): InboxEvent => ({
      id: `${base}/${t.id}/${c.id}`,
      kind: c.parentCommentId ? 'reply' : 'comment',
      when: c.publishedDate,
      who: c.author.displayName,
      pr,
      text: c.content,
      path: t.threadContext?.filePath,
    }))];
  });
}

type Marks = Record<string, 'read' | 'done'>;
const KEY = 'inbox';
const NONE: Marks = {}; // stable empty value for useSyncExternalStore
const all = () => saved.get<Marks>(KEY) ?? NONE;

// shortcut: marks for merged PRs are never pruned (a few bytes each); prune when .state.json grows.
export const useInbox = () => useSyncExternalStore(saved.subscribe, all);
export const mark = (ids: string[], value: 'read' | 'done') =>
  saved.set(KEY, { ...all(), ...Object.fromEntries(ids.map((id) => [id, value])) });

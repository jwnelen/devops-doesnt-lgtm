// What others did on your PRs, read from each PR's threads: Azure DevOps keeps no notification feed we can read.
import { useSyncExternalStore } from 'react';
import { isTextComment, type PullRequest, type Thread } from './ado.ts';
import { saved } from './state.ts';

export type InboxEvent = {
  id: string;
  kind: 'vote' | 'comment' | 'reply';
  when: string;
  who: string;
  pr: PullRequest;
  text?: string;
  path?: string;
  vote?: number;
};

export function inboxEvents(pr: PullRequest, threads: Thread[], meId: string): InboxEvent[] {
  const base = `${pr.repository.id}/${pr.pullRequestId}`;
  return threads.flatMap((t): InboxEvent[] => {
    if (t.properties?.CodeReviewThreadType?.$value === 'VoteUpdate') {
      const c = t.comments[0]; // the voter is this system comment's author
      return c && c.author.id !== meId
        ? [{ id: `${base}/${t.id}`, kind: 'vote', when: c.publishedDate, who: c.author.displayName, pr, vote: Number(t.properties.CodeReviewVoteResult?.$value) }]
        : [];
    }
    return t.comments.filter((c) => isTextComment(c) && c.author.id !== meId).map((c) => ({
      id: `${base}/${t.id}/${c.id}`,
      kind: c.parentCommentId ? 'reply' : 'comment',
      when: c.publishedDate,
      who: c.author.displayName,
      pr,
      text: c.content,
      path: t.threadContext?.filePath,
    }));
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

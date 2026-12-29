// The overview's history: threads in the order they were started, with those sent together grouped as one review.
import { isTextComment, type Comment, type Identity, type Thread } from './ado.ts';

export type Review = { id: number; author: Identity; when: string; first: Comment; threads: Thread[] };

// shortcut: Azure DevOps does not record which comments were sent together, so a pause of more than 10 s by the same author
// starts a new review. Tag threads with a review id when submitting if this ever groups wrongly.
const MAX_GAP = 10_000;

/** Newest review first; inside a review, the order the comments were posted in (the overall comment comes first). Replies never move a thread. */
export function timeline(threads: Thread[]): Review[] {
  const started = threads.flatMap((thread) => { const first = thread.comments.find(isTextComment); return first ? [{ thread, first }] : []; })
    .sort((a, b) => Date.parse(a.first.publishedDate) - Date.parse(b.first.publishedDate));
  const reviews: Review[] = [];
  const current = new Map<string, Review>(); // each author's last review
  for (const { thread, first } of started) {
    let r = current.get(first.author.id);
    if (!r || Date.parse(first.publishedDate) - Date.parse(r.when) > MAX_GAP) {
      r = { id: thread.id, author: first.author, when: first.publishedDate, first, threads: [] };
      reviews.push(r);
      current.set(first.author.id, r);
    }
    r.when = first.publishedDate;
    r.threads.push(thread);
  }
  return reviews.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
}

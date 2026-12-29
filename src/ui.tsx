// Small shared building blocks: icons, avatar, markdown, async data.
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { proxiedImage } from './ado.ts';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type DependencyList } from 'react';
import arrowLeft from 'lucide-static/icons/arrow-left.svg';
import checkmark from 'lucide-static/icons/check.svg';
import chevronDown from 'lucide-static/icons/chevron-down.svg';
import chevronLeft from 'lucide-static/icons/chevron-left.svg';
import chevronRight from 'lucide-static/icons/chevron-right.svg';
import clock from 'lucide-static/icons/clock.svg';
import code from 'lucide-static/icons/code.svg';
import commit from 'lucide-static/icons/git-commit-horizontal.svg';
import copy from 'lucide-static/icons/copy.svg';
import close from 'lucide-static/icons/x.svg';
import del from 'lucide-static/icons/trash-2.svg';
import edit from 'lucide-static/icons/pencil.svg';
import file from 'lucide-static/icons/file.svg';
import folder from 'lucide-static/icons/folder.svg';
import gitPr from 'lucide-static/icons/git-pull-request.svg';
import layers from 'lucide-static/icons/layers.svg';
import circleDot from 'lucide-static/icons/circle-dot.svg';
import settings from 'lucide-static/icons/settings-2.svg';
import star from 'lucide-static/icons/star.svg';
import external from 'lucide-static/icons/external-link.svg';
import message from 'lucide-static/icons/message-square.svg';
import send from 'lucide-static/icons/send.svg';
import search from 'lucide-static/icons/search.svg';
import dark from 'lucide-static/icons/moon.svg';
import light from 'lucide-static/icons/sun.svg';
import undo from 'lucide-static/icons/undo-2.svg';

const ICONS = { layers, arrowLeft, checkmark, chevronDown, chevronLeft, chevronRight, circleDot, clock, close, code, commit, copy, del, edit, file, folder, external, gitPr, message, send, search, settings, star, dark, light, undo };
export type IconName = keyof typeof ICONS;

/** Lucide SVGs used as a mask, so they take the current text color. */
export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => (
  <span className="icon" aria-hidden style={{ width: size, height: size, maskImage: `url("${ICONS[name]}")` }} />
);

// Each person keeps one hue from the theme (--hue-*), so faces are recognizable across the app.
const AVATAR_HUES = ['blue', 'teal', 'green', 'denim', 'yellow', 'red'];
export const hueOf = (name: string) => AVATAR_HUES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR_HUES.length];

export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  const initials = name.replace(/\[.*?\]\\?/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const style = { width: size, height: size, fontSize: size * 0.42, '--avatar': `var(--hue-${hueOf(name)})` } as CSSProperties;
  return <span className="avatar" title={name} style={style}>{initials || '?'}</span>;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function timeAgo(iso: string) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  for (const [unit, secs] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]] as const)
    if (Math.abs(s) >= secs) return rtf.format(Math.round(s / secs), unit);
  return 'just now';
}

DOMPurify.addHook('afterSanitizeAttributes', (n) => {
  if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
  if (n.tagName === 'IMG' && n.getAttribute('src')) n.setAttribute('src', proxiedImage(n.getAttribute('src')!));
});
/** Comments and descriptions are written by others: always sanitized. */
export const Markdown = ({ text, html }: { text?: string; html?: boolean }) => (
  <div className="markdown" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html ? text ?? '' : marked.parse(text ?? '', { async: false, gfm: true, breaks: true })) }} />
);

export type Async<T> = { data?: T; error?: string; loading: boolean; reload: () => void };
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList): Async<T> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  const lastTick = useRef(0);
  useEffect(() => {
    let live = true;
    const reloading = tick !== lastTick.current; // same deps, so the data on screen is still right if this fails
    lastTick.current = tick;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fn().then((data) => live && setState({ data, loading: false }), (e) => live && setState((s) => ({ data: reloading ? s.data : undefined, error: String(e.message ?? e), loading: false })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

export const Spinner = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="spinner" role="status"><span className="spinner-dot" />{label}</div>
);
export const ErrorBox = ({ error }: { error: string }) => <div className="error-box" role="alert">{error}</div>;

export const VOTE_STYLE: Record<number, { label: string; tone: string }> = {
  10: { label: 'Approved', tone: 'success' },
  5: { label: 'Approved with suggestions', tone: 'success' },
  0: { label: 'No vote', tone: 'neutral' },
  [-5]: { label: 'Waiting for author', tone: 'warning' },
  [-10]: { label: 'Rejected', tone: 'danger' },
};

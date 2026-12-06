/**
 * Help & feedback box (migration 63): anyone signed in sends a question, suggestion, problem or comment to the
 * ARMINO4 team, with the tab it was sent from and an optional screenshot. The team (platform admins) answers in
 * its inbox; the sender reads the reply under "My messages".
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { preparePhoto } from '../bill-photo';
import { safeFileName } from '../permits';
import { uploadFile } from './storageUpload';

export type FeedbackKind = 'question' | 'suggestion' | 'problem' | 'comment';
export type FeedbackStatus = 'new' | 'answered' | 'done';

export const KINDS: { id: FeedbackKind; name: string; hint: string }[] = [
  { id: 'suggestion', name: 'Suggestion', hint: 'An idea or something you want added' },
  { id: 'problem', name: 'Problem', hint: 'Something is wrong or not working' },
  { id: 'comment', name: 'Comment', hint: 'Anything else' },
];
export const kindName = (k: FeedbackKind) => (k === 'question' ? 'Question' : (KINDS.find((x) => x.id === k)?.name ?? k));
export const STATUS_NAME: Record<FeedbackStatus, string> = { new: 'Waiting for reply', answered: 'Answered', done: 'Done' };

export interface FeedbackMessage {
  id: string;
  createdAt: string;
  userId: string;
  fromName: string | null;
  fromEmail: string | null;
  fromOrg: string | null;
  kind: FeedbackKind;
  message: string;
  page: string | null;
  appInfo: string | null;
  screenshotPath: string | null;
  status: FeedbackStatus;
  reply: string | null;
  repliedAt: string | null;
  repliedByName: string | null;
  replySeenAt: string | null;
  /** Instant AI answer (questions only); null until it comes back, or when there was none. */
  aiAnswer: string | null;
  aiTriedAt: string | null;
  aiError: string | null;
  /** The first question of its Ask ARMINO4 conversation (follow-ups only). */
  threadId: string | null;
}

export const MAX_MESSAGE = 2000;
export const NOT_SET_UP = 'The help box is not set up yet: run migration 63 (feedback box) in the Supabase SQL Editor.';
const missing = (msg: string) => /feedback|send_feedback/.test(msg) && /does not exist|schema cache|not find/i.test(msg);
const fail = (msg: string) => new Error(missing(msg) ? NOT_SET_UP : msg);

const BUCKET = 'feedback-files';
const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Screen size and browser, so the team can picture what the sender saw. */
export function appInfo(): string {
  if (typeof window === 'undefined') return '';
  const ua = navigator.userAgent;
  const device = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Other';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${device} · ${browser} · screen ${window.innerWidth}×${window.innerHeight}`.slice(0, 300);
}

const row = (r: Record<string, unknown>): FeedbackMessage => ({
  id: r.id as string,
  createdAt: r.created_at as string,
  userId: r.user_id as string,
  fromName: (r.from_name as string) ?? null,
  fromEmail: (r.from_email as string) ?? null,
  fromOrg: (r.from_org as string) ?? null,
  kind: r.kind as FeedbackKind,
  message: r.message as string,
  page: (r.page as string) ?? null,
  appInfo: (r.app_info as string) ?? null,
  screenshotPath: (r.screenshot_path as string) ?? null,
  status: r.status as FeedbackStatus,
  reply: (r.reply as string) ?? null,
  repliedAt: (r.replied_at as string) ?? null,
  repliedByName: (r.replied_by_name as string) ?? null,
  replySeenAt: (r.reply_seen_at as string) ?? null,
  aiAnswer: (r.ai_answer as string) ?? null,
  aiTriedAt: (r.ai_tried_at as string) ?? null,
  aiError: (r.ai_error as string) ?? null,
  threadId: (r.thread_id as string) ?? null,
});

async function currentUserId(db: SupabaseClient): Promise<string> {
  const { data } = await db.auth.getUser();
  if (!data.user) throw new Error('Sign in first.');
  return data.user.id;
}

/** Sends a message and returns its id; the screenshot (if any) is turned upright, shrunk and uploaded first. */
export async function sendFeedback(
  db: SupabaseClient,
  input: { kind: FeedbackKind; message: string; page: string | null; screenshot: File | null; thread?: string | null },
): Promise<string> {
  const message = input.message.trim();
  if (message.length < 3) throw new Error('Type your message first.');
  if (message.length > MAX_MESSAGE) throw new Error('Please keep the message under 2,000 characters.');
  let path: string | null = null;
  if (input.screenshot) {
    const uid = await currentUserId(db);
    const prepared = await preparePhoto(input.screenshot);
    if (prepared.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
    const f = prepared.file;
    if (!/^image\//.test(f.type)) throw new Error('Attach a photo or screenshot (JPG or PNG).');
    if (f.size > 5 * 1024 * 1024) throw new Error('The screenshot is larger than 5 MB.');
    path = `${uid}/${randomId()}-${safeFileName(f.name)}`;
    const up = await uploadFile(db, BUCKET, path, f, f.type);
    if (up.error) throw new Error(/bucket/i.test(up.error.message) ? NOT_SET_UP : up.error.message);
  }
  const { data, error } = await db.rpc('send_feedback', {
    p_kind: input.kind,
    p_message: message,
    p_page: input.page,
    p_app_info: appInfo(),
    p_screenshot_path: path,
    // Follow-up question in an Ask ARMINO4 conversation (migration 64); left out otherwise so migration 63 alone still works.
    ...(input.thread ? { p_thread: input.thread } : {}),
  });
  if (error) {
    if (path) await db.storage.from(BUCKET).remove([path]);
    throw fail(error.message);
  }
  return data as string;
}

/** The client open on screen, so Ask ARMINO4 can read its last saved design (help-answer, 2026-12-04). */
export interface OpenClientRef {
  id: string;
  name: string;
  /** The screen has changes that are not saved yet (the answer is from the last save). */
  unsaved: boolean;
}

/**
 * Asks for the instant AI answer to a question just sent (help-answer function). With a client, the function reads
 * that client's last saved design with your own sign-in. Never throws: when it is not set up or fails, the team
 * simply replies.
 */
export async function askInstantAnswer(
  db: SupabaseClient,
  messageId: string,
  client?: OpenClientRef | null,
): Promise<{ answer: string; usedDesign: boolean } | null> {
  try {
    const body = client ? { message_id: messageId, client_id: client.id, unsaved: client.unsaved } : { message_id: messageId };
    const { data, error } = await db.functions.invoke('help-answer', { body });
    const r = data as { answer?: string; used_design?: boolean } | null;
    return !error && r?.answer ? { answer: r.answer, usedDesign: r.used_design === true } : null;
  } catch {
    return null;
  }
}

/** The signed-in person's own messages, newest first. */
export async function myFeedback(db: SupabaseClient): Promise<FeedbackMessage[]> {
  const uid = await currentUserId(db);
  const { data, error } = await db.from('feedback_messages').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(100);
  if (error) throw fail(error.message);
  return (data ?? []).map(row);
}

/** Every message (ARMINO4 team only; the database returns only your own to anyone else). */
export async function teamInbox(db: SupabaseClient, show: 'open' | 'all'): Promise<FeedbackMessage[]> {
  let q = db.from('feedback_messages').select('*').order('created_at', { ascending: false }).limit(200);
  if (show === 'open') q = q.neq('status', 'done');
  const { data, error } = await q;
  if (error) throw fail(error.message);
  return (data ?? []).map(row);
}

export async function answerFeedback(db: SupabaseClient, id: string, reply: string | null, status: FeedbackStatus | null): Promise<void> {
  const { error } = await db.rpc('answer_feedback', { p_id: id, p_reply: reply, p_status: status });
  if (error) throw fail(error.message);
}

export async function markRepliesSeen(db: SupabaseClient): Promise<void> {
  await db.rpc('mark_feedback_replies_seen');
}

/** Unread replies for the badge, and new messages for the team. Zero when the migration is not run yet. */
export async function feedbackCounts(db: SupabaseClient): Promise<{ unreadReplies: number; teamNew: number }> {
  const { data, error } = await db.rpc('feedback_counts');
  if (error || !data) return { unreadReplies: 0, teamNew: 0 };
  const r = (Array.isArray(data) ? data[0] : data) as { unread_replies?: number; team_new?: number } | undefined;
  return { unreadReplies: Number(r?.unread_replies ?? 0), teamNew: Number(r?.team_new ?? 0) };
}

export async function screenshotUrl(db: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

export async function isTeam(db: SupabaseClient): Promise<boolean> {
  const { data, error } = await db.rpc('is_platform_admin');
  return !error && data === true;
}

// src/lib/email.ts
// ============================================================
// ARDHI mail helper — messages go through the AIMS server (/mail),
// which stores them per person and delivers them by email (Resend).
// ============================================================

import { personEmail, staffById } from '@/data/roster';
import { apiEnabled, apiRequest } from '@/lib/api';

export interface EmailPayload {
  to: string;
  subject: string;
  body: string;
  replyTo?: string;
}

/** Map a staff member's name to their ARDHI email (single roster source) */
export function nameToEmail(name: string): string {
  return personEmail(name);
}

/** User id -> email (for notifications targeted by userId) */
export function userIdToEmail(userId: string): string {
  const member = staffById(userId);
  if (member) return member.email;
  return `${userId}@ardhi.org.ug`;
}

export interface SendResult {
  ok: boolean;
  mode: 'server' | 'unavailable';
  message: string;
  /** Recipients the email service did not accept. */
  failed?: string[];
}

export interface MailItem {
  id: string;
  folder: 'inbox' | 'sent' | 'trash';
  read: boolean;
  starred: boolean;
  messageId: string;
  senderName: string;
  senderEmail: string;
  recipients: string[];
  subject: string;
  body: string;
  sentAt: string;
}

export type MailFolder = 'inbox' | 'starred' | 'sent' | 'trash';

/**
 * Send a message through AIMS: the server keeps a copy in the sender's Sent
 * folder and in the Inbox of every recipient with an AIMS account, and
 * delivers it by email to every recipient.
 */
export async function sendEmail(payload: EmailPayload): Promise<SendResult> {
  if (!apiEnabled) {
    return { ok: false, mode: 'unavailable', message: 'Mail needs the AIMS server, which is not configured.' };
  }
  const res = await apiRequest<{ recipients: number; inAims: number; emailed: number; failed: string[] }>('/mail', {
    method: 'POST',
    auth: true,
    body: { to: payload.to, subject: payload.subject, body: payload.body },
  });
  if (!res.ok) {
    return { ok: false, mode: 'server', message: res.status === 429 ? 'Too many messages in the last hour. Try again later.' : res.error };
  }
  const { recipients, emailed, failed } = res.data;
  return {
    ok: true,
    mode: 'server',
    failed,
    message: failed.length
      ? `Saved in AIMS. Email delivery failed for ${failed.join(', ')}.`
      : `Delivered to ${emailed} of ${recipients} recipient${recipients === 1 ? '' : 's'}.`,
  };
}

export function listMail(folder: MailFolder) {
  return apiRequest<MailItem[]>(`/mail?folder=${folder}`, { auth: true });
}

export function updateMail(id: string, patch: Partial<Pick<MailItem, 'read' | 'starred' | 'folder'>>) {
  return apiRequest(`/mail/${encodeURIComponent(id)}`, { method: 'PATCH', auth: true, body: patch });
}

export function deleteMail(id: string) {
  return apiRequest<{ deleted: boolean }>(`/mail/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true });
}

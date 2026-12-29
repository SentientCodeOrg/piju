import { createHmac, timingSafeEqual } from 'node:crypto';

/** Mirror of `App\Services\Collab\CollabTicket`: base64url(json) '.' base64url(hmac_sha256(json)). */
export interface Ticket {
  /** user */ u: number;
  /** tenant */ t: number;
  /** room: `note.{id}` | `task.{id}` */ d: string;
  /** role */ r: 'rw' | 'ro';
  /** client schema */ s: number;
  /** expiry, unix seconds */ e: number;
}

export function verifyTicket(ticket: unknown, secret: string): Ticket | null {
  if (typeof ticket !== 'string') {
    return null;
  }

  const [body, mac, extra] = ticket.split('.');

  if (!body || !mac || extra !== undefined) {
    return null;
  }

  const json = Buffer.from(body, 'base64url');
  const want = createHmac('sha256', secret).update(json).digest();
  const got = Buffer.from(mac, 'base64url');

  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    return null;
  }

  try {
    const claims = JSON.parse(json.toString('utf8')) as Ticket;

    return claims.e * 1000 > Date.now() ? claims : null;
  } catch {
    return null;
  }
}

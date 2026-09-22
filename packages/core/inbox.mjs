import { randomUUID } from 'node:crypto';
import { requireValue } from './util.mjs';

const CURSOR = 'inbox_cursor';
const LEASE_MS = 60000;
// ingestEvent has the core delivery signature (db, event, {provider, now}).
export async function reconcileInbox({ db, provider, ingestEvent, clock = () => new Date(), maxPages = 20, pageSize = 100 }) {
  requireValue(Number.isInteger(maxPages) && maxPages > 0 && maxPages <= 1000, 'Invalid inbox page limit');
  requireValue(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= 100, 'Invalid inbox page size');
  const time = () => { const value = new Date(clock()); requireValue(Number.isFinite(value.getTime()), 'Invalid inbox clock'); return value; };
  const owner = randomUUID(); const started = time();
  const lease = await db.transaction(async tx => {
    await tx.query('INSERT INTO controls(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING', [CURSOR, {}]);
    const row = (await tx.query('SELECT value,generation FROM controls WHERE key=$1 FOR UPDATE', [CURSOR])).rows[0];
    if (row.value.owner && new Date(row.value.lease_until).getTime() > started.getTime()) return null;
    const value = { ...row.value, owner, lease_until: new Date(started.getTime() + LEASE_MS).toISOString(), scan_started_at: started.toISOString() };
    const updated = (await tx.query('UPDATE controls SET value=$2,generation=generation+1,updated_at=$3 WHERE key=$1 RETURNING generation', [CURSOR, value, started])).rows[0];
    return { previousHead: row.value.head_id ?? null, generation: updated.generation };
  });
  if (!lease) return { status: 'busy', pages: 0, ingested: 0 };
  const assertLease = async tx => {
    const row = (await tx.query('SELECT value,generation FROM controls WHERE key=$1 FOR UPDATE', [CURSOR])).rows[0];
    requireValue(row?.value.owner === owner && String(row.generation) === String(lease.generation) && new Date(row.value.lease_until).getTime() > time().getTime(), 'Inbox lease lost', 'INBOX_LEASE_LOST');
    return row.value;
  };
  const renew = () => db.transaction(async tx => {
    const value = await assertLease(tx); const current = time();
    await tx.query('UPDATE controls SET value=$2,updated_at=$3 WHERE key=$1', [CURSOR, { ...value, lease_until: new Date(current.getTime() + LEASE_MS).toISOString() }, current]);
  });
  let pages = 0, ingested = 0, after, head = null, covered = false;
  const seen = new Set();
  try {
    while (pages < maxPages && !covered) {
      await renew();
      const page = await provider.listReceived({ ...(after ? { after } : {}), limit: pageSize });
      await renew(); pages++;
      requireValue(Array.isArray(page?.data) && page.data.length <= pageSize && typeof page.has_more === 'boolean' && (!page.has_more || page.data.length > 0), 'Malformed inbox page');
      if (pages === 1) head = page.data[0]?.id ?? null;
      for (const reference of page.data) {
        requireValue(typeof reference.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(reference.id) && !seen.has(reference.id), 'Repeated or invalid inbox cursor');
        seen.add(reference.id);
        if (reference.id === lease.previousHead) { covered = true; break; }
        await renew();
        const email = await provider.getReceivedEmail(reference.id);
        await renew();
        requireValue(email?.id === reference.id && Array.isArray(email.to) && typeof email.from === 'string' && Number.isFinite(Date.parse(email.created_at)), 'Received email does not match inbox reference');
        await ingestEvent(db, { provider_event_id: `receive:${email.id}`, type: 'email.received', created_at: email.created_at, data: { ...email, email_id: email.id } }, { provider: 'resend', now: time() });
        ingested++;
      }
      if (!page.has_more) covered = true;
      after = page.data.at(-1)?.id;
    }
    if (!covered) return { status: 'incomplete', pages, ingested };
    await db.transaction(async tx => {
      const value = await assertLease(tx); const checked = time();
      const { owner: ignoredOwner, lease_until: ignoredLease, ...cursor } = value;
      await tx.query('UPDATE controls SET value=$2,updated_at=$3 WHERE key=$1', [CURSOR, { ...cursor, head_id: head, checked_at: checked.toISOString() }, checked]);
      // Freshness is conservative: messages arriving after the first head read are
      // not covered by this scan, even when processing the pages took a long time.
      const freshness = { verified_at: started.toISOString(), checked_at: checked.toISOString(), head_id: head, pages, ingested };
      await tx.query('INSERT INTO controls(key,value,updated_at) VALUES($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,generation=controls.generation+1', ['inbox_freshness', freshness, checked]);
    });
    return { status: 'complete', pages, ingested, head_id: head };
  } finally {
    // Release only our lease; never clear a newer scanner's owner after expiry.
    await db.query("UPDATE controls SET value=value-'owner'-'lease_until' WHERE key=$1 AND value->>'owner'=$2 AND generation=$3", [CURSOR, owner, lease.generation]);
  }
}

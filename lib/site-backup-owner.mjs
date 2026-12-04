import {PRIMARY_ADMIN_ID} from '../public/process/access-policy.mjs';

// The owner binding is set outside application data. A copied name, a local
// preview header and an admin role cannot satisfy this predicate.
export function backupOwner(actor, ownerId, accounts) {
  if (ownerId !== PRIMARY_ADMIN_ID || actor?.id !== ownerId || actor.sessionType !== 'platform' || actor.primary !== true || actor.role !== 'admin') return false;
  try {
    const matches = JSON.parse(accounts).filter(user => typeof user?.id === 'string' && user.id.trim().toLowerCase() === ownerId);
    const user = matches[0];
    return matches.length === 1 && user.id === ownerId && user.role === 'admin' && user.enabled !== false && !user.disabled && !user.deletedAt && user.authMode !== 'demo';
  } catch { return false; }
}

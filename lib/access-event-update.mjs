// The handler has authenticated the actor and checked the update receipt.
// Preserve both the authorization revision and per-event optimistic lock.
export function accessEventUpdate(db,next,expectedVersion,sourceRevision){
  return db.prepare('UPDATE access_events SET status=?,notes=?,history=?,update_receipts=?,version=version+1,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=?)')
    .bind(next.status,next.notes,next.history,next.update_receipts,next.updated_at,next.id,expectedVersion,sourceRevision);
}
export function writeAccessEventUpdate(db,next,expectedVersion,sourceRevision){
  return accessEventUpdate(db,next,expectedVersion,sourceRevision).run();
}

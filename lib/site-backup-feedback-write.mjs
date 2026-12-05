// Caller owns the authorization and size checks. The isolated alternative
// store reuses this exact business CAS inside its D1 catalog transaction.
export function feedbackStatement(db,revision,payload,authRevision){
  const sql='UPDATE web_feedback_store SET payload=?, revision=revision+1 WHERE id=1 AND revision=?'+(authRevision===undefined?'':' AND EXISTS(SELECT 1 FROM shared_state WHERE id=1 AND revision=?)');
  const q=db.prepare(sql);return authRevision===undefined?q.bind(payload,revision):q.bind(payload,revision,authRevision);
}
export function writeFeedback(db,revision,payload,authRevision){
  return feedbackStatement(db,revision,payload,authRevision).run();
}

// A future reviewed, time-limited grant for an explicitly identified private
// destination replaces null. This independent guard never admits another Site.
const reviewedGrant=null;
export function observationApproval(){
  return reviewedGrant?.project==='appgprj_6ad9abaff47c8191846eb9821034696b'&&reviewedGrant.owner==='frank'?reviewedGrant:null;
}

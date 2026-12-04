// Response-local indexes pin the exact source of each period, including historical
// versions with the same item ID. The persisted jobs always retain their source.
export function routineJobPayload<S extends {id: string}, J extends {itemId: string; source: S}>(
  jobs: J[], sources: S[], compact: boolean,
) {
  if (!compact || !jobs.length || jobs.some(job => typeof job.source === 'number')) return {jobs};
  const indexes = new Map<string, number>();
  let retained = 0;
  function remember(snapshot: string, index: number) {
    if (retained + snapshot.length > 2_000_000) return false;
    indexes.set(snapshot, index);
    retained += snapshot.length;
    return true;
  }
  for (const [index, source] of sources.entries()) remember(JSON.stringify(source), index);
  const historical: S[] = [];
  let references = 0;
  const encoded = jobs.map(job => {
    if (!job.source || job.source.id !== job.itemId) return job;
    const snapshot = JSON.stringify(job.source);
    let index = indexes.get(snapshot);
    if (index === undefined) {
      index = sources.length + historical.length;
      if (!remember(snapshot, index)) return job;
      historical.push(job.source);
    }
    references++;
    return {...job, source: index};
  });
  return references ? {jobs: encoded, jobSourceEncoding: 'index-v1', jobSourceSnapshots: historical} : {jobs};
}

// Transport only. A period keeps its exact frozen source, even if an item has
// the same ID/version as another period with different evidence or labels.
export function routineJobPayload<T extends {source: object}>(jobs: T[], compact: boolean) {
  if (!compact || jobs.length < 2 || jobs.some(({source}) => !source || typeof source !== 'object' || Array.isArray(source))) return {jobs};
  const originals = new Map<string, number>();
  let retained = 0, duplicates = 0;
  const encoded = jobs.map((job, index) => {
    const key = JSON.stringify(job.source);
    const previous = originals.get(key);
    if (previous !== undefined) {
      duplicates++;
      return {...job, source: previous};
    }
    // Bound the temporary index independently of the size of the full model.
    if (retained + key.length <= 2_000_000) {
      originals.set(key, index);
      retained += key.length;
    }
    return job;
  });
  return duplicates ? {jobs: encoded, jobSourceEncoding: 1} : {jobs};
}

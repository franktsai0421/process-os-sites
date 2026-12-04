import {calibrationMetadata} from './piece-calibration-metadata.mjs';

// Keep the original first failing ID, including malformed IDs. Each batch
// finishes before advancing, so a missing photo prevents the write.
export async function firstMissingRoutinePhoto(ids: Iterable<string>, head: (id: string) => Promise<unknown>) {
  for await (const missing of calibrationMetadata([...new Set(ids)], async (id: string) =>
    /^[a-f0-9]{64}$/.test(id) && await head(id) ? null : {id}
  )) {
    if (missing !== null) return missing as {id: string};
  }
  return null;
}

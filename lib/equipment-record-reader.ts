import { createHash } from 'node:crypto';
import { env } from 'cloudflare:workers';
import { isImmutableRecordBody } from './state-records';
import { maximumJsonBytes, readBoundedBody } from './snapshot-redaction.mjs';

export type EquipmentRecordRef = { key: string; sha256: string };
type Open = NonNullable<Awaited<ReturnType<typeof env.STATE_ARCHIVE.get>>>;
const problem = (code: string) => new Error('FIXTURE_STANDARD_RECORD_' + code);
async function open(ref: EquipmentRecordRef) {
  if (!isImmutableRecordBody({ __immutableBody: ref }))
    throw problem('REFERENCE');
  const object = await env.STATE_ARCHIVE.get(ref.key);
  if (!object) throw problem('MISSING');
  if (
    !Number.isSafeInteger(object.size) ||
    object.size <= 0 ||
    object.size > maximumJsonBytes
  ) {
    void object.body.cancel().catch(() => {});
    throw problem('SIZE');
  }
  return object;
}
async function bytes(object: Open, ref: EquipmentRecordRef) {
  const data = await readBoundedBody(object.body, object.size);
  if (
    data.length !== object.size ||
    createHash('sha256').update(data).digest('hex') !== ref.sha256
  )
    throw problem('INTEGRITY');
  return data;
}
function decode(data: Uint8Array): unknown {
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw problem('ENCODING');
  }
  const result: unknown = JSON.parse(raw);
  if (!result || typeof result !== 'object') throw problem('SHAPE');
  return result;
}
export async function checkedEquipmentRecord(ref: EquipmentRecordRef) {
  return decode(await bytes(await open(ref), ref));
}
// Callers select four or six in-flight headers. Declared byte counts
// limit each concurrent stream group to 8 MiB total. Decode one object at a time.
export async function visitEquipmentRecords<
  T extends { ref: EquipmentRecordRef },
>(
  records: T[],
  visit: (record: T, body: unknown) => Promise<void>,
  onRequest?: (count: number) => void,
  width: 4 | 6 = 4,
) {
  for (let offset = 0; offset < records.length; offset += width) {
    const chunk = records.slice(offset, offset + width);
    onRequest?.(chunk.length);
    const opened = await Promise.allSettled(
      chunk.map((entry) => open(entry.ref)),
    );
    const unused = new Set<Open>(
      opened.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      ),
    );
    try {
      const objects = opened.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      });
      for (let start = 0; start < objects.length;) {
        let end = start,
          total = 0;
        while (
          end < objects.length &&
          total + objects[end].size <= maximumJsonBytes
        )
          total += objects[end++].size;
        const group = objects.slice(start, end);
        const verified = await Promise.allSettled(
          group.map((obj, i) => {
            unused.delete(obj);
            return bytes(obj, chunk[start + i].ref);
          }),
        );
        for (let i = 0; i < verified.length; i++) {
          const result = verified[i];
          if (result.status === 'rejected') throw result.reason;
          await visit(chunk[start + i], decode(result.value));
        }
        start = end;
      }
    } finally {
      for (const object of unused) void object.body.cancel().catch(() => {});
    }
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readLedger, stateFor, transition } from '../lib/piece-calibration.mjs';

for (const method of ['internal', 'external']) {
  test('one rejected and later approved report keeps dates and ownership per piece: ' + method, () => {
    const today = '2028-03-02';
    const row = (id, calibrationMethod) => ({
      id, assetCode: 'SYN-SHARED', pieceMark: id, quantity: 1, enabled: true,
      calibratedAt: '2027-09-18', expiresAt: '2028-05-18',
      calibrationCycle: 'monthly', calibrationMethod,
    });
    const selected = row('first', method);
    const sibling = row('second', method);
    const otherMethod = row('third', method === 'internal' ? 'external' : 'internal');
    const master = { id: 'approved-equipment', equipment: [selected, sibling, otherMethod] };
    let ledger = readLedger();
    let sequence = 0;
    function act(actorId, action, fields = {}) {
      ledger = transition(ledger, master, { action, ...fields }, {
        actor: { id: actorId, role: 'staff', name: actorId },
        now: today + 'T09:00:00Z', today, uid: () => String(++sequence),
      });
    }
    const facts = piece => stateFor(ledger, piece, today);
    const original = facts(sibling);
    assert.throws(() => act('writer', 'newPlan', { ids: [selected.id, otherMethod.id] }), /MIXED_METHOD/);
    assert.equal(ledger.docs.length, 0);
    act('writer', 'newPlan', { ids: [selected.id] });
    const plan = ledger.docs[0].id;
    assert.equal(facts(selected).locked, false);
    assert.equal(facts(selected).selectable, false);
    act('writer', 'save', { doc: plan, start: '2028-01-01', end: '2028-01-31' });
    act('writer', 'submit', { doc: plan });
    act('writer', 'withdraw', { doc: plan });
    act('writer', 'submit', { doc: plan });
    act('reviewer', 'approve', { doc: plan });
    const report = ledger.docs.find(doc => doc.kind === 'initial').id;
    const result = { id: selected.id, outcome: 'pass', date: '2028-01-31', photos: ['a'.repeat(64)] };
    act('writer', 'save', { doc: report, rows: [result] });
    act('writer', 'submit', { doc: report });
    assert.throws(() => act('writer', 'approve', { doc: report, selfConfirmed: true }), /REVIEW/);
    act('reviewer', 'return', { doc: report, reason: 'Synthetic review correction' });
    assert.deepEqual(facts(selected).dates, original.dates);
    act('writer', 'save', { doc: report, rows: [result] });
    act('writer', 'submit', { doc: report });
    act('reviewer', 'approve', { doc: report });
    assert.deepEqual(facts(selected).dates, { calibratedAt: '2028-01-31', expiresAt: '2028-02-29' });
    assert.equal(facts(selected).locked, true);
    assert.equal(facts(selected).history.at(-1).review.id, 'reviewer');
    assert.deepEqual(facts(sibling), original);
  });
}

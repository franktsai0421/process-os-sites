import { accessKeys } from '../public/process/access-policy.mjs';
import { createABCFixture } from './ab-c-native-fixture.mjs';

const createdAt = '2026-01-01T00:00:00.000Z';
const approval = {
  creatorId: 'frank', creatorName: 'Synthetic owner', createdAt, updatedAt: createdAt,
  revision: 1, history: [],
};

function addLineB(catalog) {
  const codeB = code => 'B' + code.slice(1);
  const source = catalog.lines[0];
  catalog.lines.push({
    code: 'B', name: 'Synthetic B',
    stages: source.stages.map(stage => ({ code: codeB(stage.code), name: codeB(stage.code) })),
  });
  catalog.categoryGroups.push(...catalog.categoryGroups.map(group => ({
    ...group, line: 'B', defaultStages: group.defaultStages.map(codeB),
  })));
  catalog.products.push(...catalog.products.map(product => ({
    ...product, line: 'B', code: codeB(product.code), stages: product.stages.map(codeB),
  })));
}

function approvedScope(line, group, products) {
  const prefix = line + '-' + group;
  const error = {
    id: 'error-' + prefix, code: prefix + '-A-L1', name: 'Synthetic ' + prefix,
    line, group, stageCode: line + '-A', sourceRows: [], deleted: false,
  };
  const versions = [1, 2].map(number => ({
    ...approval, id: prefix + '-v' + number, number, baseVersionId: number === 1 ? null : prefix + '-v1',
    status: number === 2 ? 'approved' : 'superseded',
    snapshot: {
      errors: [error],
      items: products.map((product, index) => {
        const n = index + 1;
        const frequency = '每批依條件抽樣 / Lấy mẫu theo điều kiện';
        return {
          id: 'item-' + prefix + '-' + n, code: error.code + '-' + String(n).padStart(2, '0'), errorId: error.id,
          standard: 'Synthetic ' + line + ' ' + group + ' inspection ' + n + ' v' + number,
          methodText: 'Synthetic visual check', inspectionMode: 'visual', equipmentId: '', equipmentSnapshot: null,
          standardPhotos: [], methodPhotos: [], productCodes: [product.code],
          rules: [{ id: 'rule-' + n, cadence: 'batch', kind: 'custom', name: 'Synthetic plan', value: frequency }],
          isEnabled: true, deleted: false, reason: '', sourceRows: [], sourceTool: '', sourceMethod: '',
          sourceFrequency: frequency,
        };
      }),
    },
  }));
  return { line, group, activeVersionId: prefix + '-v2', versions };
}

function equipmentControl(load) {
  const { emptyEquipmentControl, reserveMarks } = load('lib/routine-equipment.ts');
  const control = emptyEquipmentControl();
  const equipment = Array.from({ length: 4 }, (_, index) => ({
    id: 'equipment-' + (index + 1), name: 'Synthetic gauge ' + (index + 1),
    assetCode: 'GAUGE-' + String(index + 1).padStart(2, '0'), pieceMark: '01',
    groupId: 'gauge-group', calibrationMethod: 'none', calibratedAt: '', expiresAt: '',
    enabled: true, confirmed: true,
  }));
  control.activeVersionId = 'benchmark-equipment-v1';
  control.versions.push({
    ...approval, id: control.activeVersionId, number: 1, status: 'approved', equipment, issues: [],
    categories: [{ id: 'gauge-category', code: 'G', name: 'Synthetic category' }],
    subcategories: [{ id: 'gauge-subcategory', categoryId: 'gauge-category', name: 'Synthetic gauges' }],
    groups: [{ id: 'gauge-group', categoryId: 'gauge-category', subcategoryId: 'gauge-subcategory', name: 'Synthetic group' }],
  });
  reserveMarks(control, equipment);
  return control;
}

export async function createAbPageBenchmarkFixture(programCommit) {
  const f = await createABCFixture({
    programCommit, products: 16,
    decorate(values, load) {
      const master = JSON.parse(values.masterDataControl);
      const catalog = master.active.AB;
      addLineB(catalog);
      master.versions.find(version => version.scope === 'AB').snapshot = catalog;
      values.masterDataControl = JSON.stringify(master);
      const ab = load('lib/ipqc-ab.ts').emptyAbControl();
      for (const { line, name } of catalog.categoryGroups) {
        const products = catalog.products.filter(product => product.line === line && product.category === name);
        ab.scopes[line + ':' + name] = approvedScope(line, name, products);
      }
      values.ipqcABMasterControl = JSON.stringify(ab);
      values.routineEquipmentControl = JSON.stringify(equipmentControl(load));
      const users = JSON.parse(values.platformUsers);
      const rights = new Set(['view', 'create', 'edit', 'save', 'submit', 'withdraw'].map(op => 'ipqc-ab.' + op));
      rights.add('iqc.view');
      users.push({
        id: 'ab-bench-editor', name: 'Synthetic benchmark editor', role: 'staff', enabled: true,
        authMode: 'platform', authEpoch: 1, inheritRole: false,
        accessOverrides: Object.fromEntries(accessKeys.map(key => [key, rights.has(key)])),
      });
      values.platformUsers = JSON.stringify(users);
    },
  });
  return {
    ...f,
    async readRoot() {
      const row = await f.db.prepare('SELECT "values" FROM shared_state WHERE id=1').first();
      const bucket = await f.mf.getR2Bucket('STATE_ARCHIVE');
      const decoded = await f.load('lib/state-records.ts').decodeRecordValues(bucket, JSON.parse(row.values));
      return JSON.parse(decoded.values.ipqcABMasterControl);
    },
  };
}

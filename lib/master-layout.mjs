// A LINES-only adoption leaves AB and C under their existing approved catalogs.
export function isLinesOnlyMaster(root) {
  if (!root || !Object.hasOwn(root, 'linesDraftLayout')) return false;
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const catalogOwner = scope => scope === 'AB.catalog' || scope === 'C.catalog';
  if (root.linesDraftLayout !== 'lines-v1' || ['pageDraftLayout','page','legacyPageSources'].some(key=>Object.hasOwn(root,key)) ||
      (Object.hasOwn(root,'workflowScopes') && !record(root.workflowScopes)) ||
      Object.keys(root.active || {}).some(catalogOwner) ||
      Object.keys(root.workflowScopes || {}).some(catalogOwner) ||
      (Array.isArray(root.versions) && root.versions.some(version => catalogOwner(version?.scope)))) {
    throw Error('MASTER_EFFECTIVE_BASELINE_CONFLICT');
  }
  return true;
}

export function hasIndependentMasterLines(root) {
  return isLinesOnlyMaster(root) || root?.pageDraftLayout === 'page-v1';
}

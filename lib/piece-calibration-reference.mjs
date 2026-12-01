// Stable equipment record IDs only. These digests address the master-photo bucket,
// never calibration evidence. No borrowing from siblings or groups.
function photoId(row){
 if(!row||row.photoHidden)return null;
 const id=row.photoId||row.photoSource?.webSha256;
 return typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?id:null;
}
function byPiece(master){
 const photos=new Map();
 for(const row of master?.equipment||[])photos.set(row.id,photos.has(row.id)?null:photoId(row));
 return photos;
}
/** @param {Set<string>|null} [ids] */
export function addEquipmentReferences(view,master,ids=null){
 const photos=byPiece(master);
 for(const row of [...view.items,...view.archive])if(!ids||ids.has(row.id))row.equipmentReference={photoId:photos.get(row.id)||null};
}
export function pinEquipmentReferences(doc,master){
 if(doc?.status!=='approved'||!['initial','retest'].includes(doc.kind))return;
 const photos=byPiece(master);
 for(const row of doc.rows)row.equipmentReference={photoId:photos.get(row.id)||null};
}

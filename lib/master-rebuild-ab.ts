import {DraftConflict} from './shared-draft';

type Row = Record<string, unknown>;
function object(value: unknown, keys: string[]): Row {
  if (!value || typeof value!=='object' || Array.isArray(value) ||
      Object.keys(value).some(key=>!keys.includes(key))) throw new DraftConflict('REBUILD_AB_FORMAT',422);
  return value as Row;
}
function string(value: unknown, max: number, blank=false): string {
  if (typeof value!=='string' || value.length>max || (!blank&&!value.trim()) || /[\u0000-\u001f]/.test(value))
    throw new DraftConflict('REBUILD_AB_FORMAT',422);
  return value;
}
function array(value:unknown,max:number): unknown[]{
  if(!Array.isArray(value)||value.length>max)throw new DraftConflict('REBUILD_AB_FORMAT',422);
  return value;
}
export function rebuildABManifest(value:unknown, id:()=>string, scope:'AB'|'C'='AB') {
  const input=object(value,['format','sourceVersion','groups','products']);
  if(input.format!==scope.toLowerCase()+'-rebuild-v1'||!/^V[1-9][0-9]{0,6}$/.test(string(input.sourceVersion,8)))
    throw new DraftConflict('REBUILD_AB_FORMAT',422);
  const lineOf=(value:unknown)=>{if(scope==='AB'?value!=='A'&&value!=='B':value!=='C')throw new DraftConflict('REBUILD_AB_SCOPE',422);return value;};
  const routeOf=(value:unknown)=>array(value,80).map(x=>string(x,100));
  const groupKeys=new Set<string>(),codes=new Set<string>();
  const categoryGroups=array(input.groups,200).map(value=>{
    const row=object(value,['line','name','defaultStages']), line=lineOf(row.line),name=string(row.name,150);
    const key=JSON.stringify([line,name]);
    if(groupKeys.has(key))throw new DraftConflict('REBUILD_AB_DUPLICATE',422);
    groupKeys.add(key);
    return {id:id(),line,name,...(row.defaultStages===undefined?{}:{defaultStages:row.defaultStages===null?null:routeOf(row.defaultStages)})};
  });
  const products=array(input.products,1500).map(value=>{
    const row=object(value,['line','category','code','name','nameVi','specification','unit','stages','routeMode']);
    const line=lineOf(row.line),category=string(row.category,150),code=string(row.code,200);
    if(codes.has(code))throw new DraftConflict('REBUILD_AB_DUPLICATE',422);
    codes.add(code);
    if(!groupKeys.has(JSON.stringify([line,category])))throw new DraftConflict('REBUILD_AB_GROUP_MISSING',422);
    if(row.routeMode!==undefined&&row.routeMode!=='group'&&row.routeMode!=='exception')throw new DraftConflict('REBUILD_AB_FORMAT',422);
    return {id:id(),line,category,code,name:string(row.name,350),stages:routeOf(row.stages),
      ...(row.nameVi===undefined?{}:{nameVi:string(row.nameVi,350,true)}),
      ...(row.specification===undefined?{}:{specification:string(row.specification,350,true)}),
      ...(row.unit===undefined?{}:{unit:string(row.unit,70,true)}),
      ...(row.routeMode===undefined?{}:{routeMode:row.routeMode})};
  });
  if(!products.length||!categoryGroups.length)throw new DraftConflict('REBUILD_AB_FORMAT',422);
  return {products,categoryGroups,source:'TEST '+input.sourceVersion};
}

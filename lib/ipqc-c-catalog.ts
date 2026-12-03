import {approvedMasterPageCatalog,hasIndependentMasterLines} from './master-approved-pages';
import {parse} from './process-state';

type CMaster = {
  products?: {code: string; name?: string; category?: string; stages: string[];inactiveStages?:string[]}[];
  lines?: {stages?: {code: string; name?: string}[]}[];
};

type MasterRoot = Parameters<typeof approvedMasterPageCatalog>[0] & {
  pageDraftLayout?: string;
  active?: {C?: CMaster};
};

export function ipqcCMasterSource(raw: string | undefined,validation=false): CMaster | undefined {
  const master = parse(raw, null) as MasterRoot | null;
  if (master && hasIndependentMasterLines(master)) {
    // C owns the product routes; LINES owns their stage definitions.
    return approvedMasterPageCatalog(master, 'C',validation?'validation':'selectable').content as CMaster;
  }
  const legacy=master?.active?.C;
  if(validation && legacy?.products)return {...legacy,products:legacy.products.map(product=>({...product,inactiveStages:[]}))};
  return legacy;
}

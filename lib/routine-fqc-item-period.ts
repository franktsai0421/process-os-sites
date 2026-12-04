import {calendarPeriodWalker, docContent, nextDate, periodAt, type Content, type Job, type RoutineFqc, type Source} from './routine-fqc';
import {cloneDraft, DraftConflict} from './shared-draft';

export const itemScope = (s: Source) => JSON.stringify(['item', s.line, s.category, s.id]);
export function itemSource(source: Source): Source {
  const snapshot = cloneDraft(source);
  snapshot.samplePolicy = 'one-per-item';
  snapshot.products = [...new Map(snapshot.products.map(p => [p.code,p])).values()];
  return snapshot;
}

export function documentJobs(c: Pick<RoutineFqc,'documents'|'cases'>, page: Content[] = []) {
  const ids = new Set(c.cases.flatMap(item => [item.jobId,...(item.lineageJobIds || [])]));
  for (const snapshot of [...c.documents.filter(d => !d.cancelled).map(docContent), ...page]) {
    for (const line of snapshot.lines) ids.add(line.jobId);
  }
  return ids;
}

export function committed(job: Job, documents: Set<string>) {
  return !!(job.planId || job.completion || job.calendar?.requestId || job.calendar?.retestCaseId || documents.has(job.id));
}

// Only the effective approved catalog may create work. Old IDs stay addressable
// by documents, pending approvals, receipts and audits throughout the upgrade.
export function generateItemPeriods(c: RoutineFqc, sources: Source[], today: string, at: string, page: Content[] = []) {
  if (!c.startDate || c.startDate > today) return 0;
  const policy = c.calendarPolicy || (c.itemPeriodPolicy ||= {version:2,adoptedAt:at,scopes:{}});
  policy.scheduleUnit = 'item';
  const active = new Map(sources.filter(s => s.frequency && s.effectiveDate <= today).map(s => [itemScope(s),s]));
  const documents = documentJobs(c,page);
  const reserved = new Map<string,Job[]>();
  const byId = new Map(c.jobs.map(j => [j.id,j]));
  for (const job of c.jobs) {
    const key = itemScope(job.source);
    if (committed(job,documents)) {
      if (!job.calendar?.retestCaseId) {
        const group = reserved.get(key) || [];
        group.push(job);
        reserved.set(key,group);
      }
      continue;
    }
    const work = job.calendar;
    if (!work || work.stopped) continue;
    const latest = active.get(key);
    const reason = !job.source.samplePolicy ? 'item-schedule-upgrade' : !latest ? 'source-disabled' :
      latest.frequency !== work.frequency ? 'frequency-changed' : '';
    if (reason) work.stopped = {at,reason};
  }
  for (const [key,rule] of Object.entries(policy.scopes)) {
    if (rule.until || active.get(key)?.frequency === rule.source.frequency) continue;
    rule.until = active.get(key)?.effectiveDate || today;
    if (rule.source.samplePolicy) (policy.transitions ||= []).push({scope:key,at,from:rule.source.frequency!,to:active.get(key)?.frequency || null,starts:null});
  }
  const periodFor = calendarPeriodWalker();
  let count = 0;
  for (const [scope,source] of active) {
    const frequency = source.frequency!;
    let rule = policy.scopes[scope];
    if (!rule || rule.until) {
      const day = [c.startDate,source.effectiveDate].sort().at(-1)!;
      let from = periodAt(day,frequency).start;
      if (rule?.until) {
        const end = (reserved.get(scope) || []).filter(job => job.end >= from).map(j => j.end).sort().at(-1);
        if (end) {
          const next = nextDate(end), aligned = periodAt(next,frequency);
          from = aligned.start === next ? next : nextDate(aligned.end);
        }
        const transition = policy.transitions?.slice().reverse().find(t => t.scope === scope && t.at === at);
        if (transition) transition.starts = from;
      }
      rule = policy.scopes[scope] = {source:itemSource(source),from};
    } else rule.source = itemSource(source);
    // A visit can skip multiple master approvals. Never manufacture past
    // work for a period that closed before this active snapshot took effect.
    const approvedPeriod = periodAt(source.effectiveDate,frequency);
    let cursor = rule.from > approvedPeriod.start ? rule.from : approvedPeriod.start;
    const prefix = 'calendar:'+encodeURIComponent(scope)+'@';
    for (let n=0; cursor <= today; n++) {
      if (n >= 600) throw new DraftConflict('SCHEDULE_RANGE_TOO_LARGE',422);
      const {bounds: period, next} = periodFor(cursor, frequency);
      cursor = next;
      const id = prefix + period.period;
      const job = byId.get(id);
      if ((reserved.get(scope) || []).some(j => j.start <= period.end && j.end >= period.start)) {
        if (job?.calendar && !committed(job,documents) && !job.calendar.stopped) {
          job.calendar.stopped = {at,reason:'overlapping-commitment'};
        }
        continue;
      }
      if (job) {
        const work = job.calendar!;
        if (work.stopped && period.end >= today && ['source-disabled','frequency-changed','overlapping-commitment'].includes(work.stopped.reason)) {
          (work.resumeHistory ||= []).push({stopped:work.stopped,resumedAt:at,sourceVersionId:source.versionId});
          delete work.stopped;
        }
        if (!work.stopped && period.end >= today) job.source = itemSource(source);
        continue;
      }
      c.jobs.push({id,itemId:source.id,...period,source:itemSource(source),planId:null,completion:null,createdAt:at,calendar:{scope,productCode:'',frequency}});
      count++;
    }
  }
  return count;
}

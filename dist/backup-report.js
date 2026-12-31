/**
 * What is in this backup, said plainly, without opening it into the journal.
 *
 * A port of the app's `src/export/backup-report.ts`; `tests/check-backup.test.mjs`
 * runs that file beside this one. Pure: it is handed what the file reader
 * produced, touches no storage, and returns nothing that could be written back.
 *
 * It does not repair and it does not guess. "Probably fine" is not something a
 * backup check may say, because somebody would act on it.
 */
import {sortIncoming} from './deleted.js';

export const SAMPLE_SIZE=5;
const FORMATS={archive:'a .zip archive',json:'a journey.json file',protected:'a password-protected transfer'};
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;

/**
 * A file that could not be read at all. Kept apart from the success path so a
 * file that was never understood cannot be shown as one that holds nothing.
 */
export function unreadableBackup(cause){
 const integrity=cause?.name==='ArchiveIntegrityError',detail=cause instanceof Error&&cause.message?cause.message:'The file could not be read.';
 return {readable:false,format:'not recognised',entryCount:0,draftCount:0,recentlyDeletedCount:0,byKind:[],sample:[],concerns:[{kind:integrity?'unverifiable':'not-a-journal',message:integrity?`${detail} Keep the file: a backup that fails this check is usually a copy that did not finish, and an earlier backup may be fine.`:`${detail} Nothing on this device was changed.`,serious:true}]};
}
/** `journey` is a validated journal file; `source` is how it was packed. */
export function describeBackup(journey,source='json'){
 const {live:entries,deleted}=sortIncoming(journey),drafts=journey.drafts||[],concerns=[],say=(kind,serious,message)=>concerns.push({kind,message,serious});
 const counts=new Map();for(const e of entries)counts.set(e.kind,(counts.get(e.kind)||0)+1);
 const dated=entries.map(e=>e.date).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
 // Counted apart and named as what they are: added in, they would promise a restore larger than the one that happens.
 if(deleted.length)say('recently-deleted',false,`${deleted.length} recently deleted ${deleted.length===1?'entry is':'entries are'} in here too, kept apart from the journal. Restoring this backup would put ${deleted.length===1?'it':'them'} in Recently deleted, not back among your entries.`);
 if(!entries.length&&!drafts.length&&!deleted.length)say('empty',true,'This backup holds no entries at all. It is a valid file — it was simply made from an empty journal, or from a filter that matched nothing.');
 if(journey.filter)say('partial',true,'This is a partial export: it was made with a filter, so it holds some of a journal rather than all of it. Keep whichever backup holds everything as well.');
 const undated=entries.length-dated.length;if(undated)say('undated',false,`${undated} ${undated===1?'entry has':'entries have'} no date recorded. They are still here and still readable; they will simply be filed under "Undated".`);
 const untitled=entries.filter(e=>!e.title.trim()).length;if(untitled)say('untitled',false,`${untitled} ${untitled===1?'entry has':'entries have'} no title. Nothing is missing from what was written; they are filed by their date.`);
 if(drafts.length)say('unfinished',false,`${plural(drafts.length,'unfinished draft was','unfinished drafts were')} carried along too.`);
 return {
  readable:true,format:FORMATS[source]??'an unknown format',exportedAt:journey.exportedAt,entryCount:entries.length,draftCount:drafts.length,recentlyDeletedCount:deleted.length,
  byKind:[...counts].map(([kind,count])=>({kind,count})).sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind)),
  earliest:dated[0],latest:dated.at(-1),
  // Newest first, as the journal shows them: what somebody last wrote is what they will recognise.
  sample:[...entries].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)).slice(0,SAMPLE_SIZE).map(e=>({kind:e.kind,title:e.title.trim(),date:e.date})),
  concerns,
 };
}
/** The one sentence somebody wants first. */
export function backupVerdict(report){
 if(!report.readable)return 'This file could not be read as a backup.';
 return report.concerns.some(c=>c.serious)?'This backup was read, but there is something to know about it.':'This backup was read, and nothing is missing or damaged.';
}

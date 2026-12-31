/**
 * Recently deleted: thirty days to change your mind.
 *
 * The same rules the app keeps, because one journal is written in both. An
 * entry is deleted when it carries `deletedAt` and live when it does not, which
 * is what every entry ever written already says. Everything here is pure; the
 * writes are in storage.js, and `now` is passed in so a test can choose it.
 */
import {clone,parseJSON,validateJourney,MAX_BYTES} from './core.js';
import {sameEntry} from './story.js';

export const RECENTLY_DELETED_DAYS=30;
/** How long after opening the journal the sweep waits, so arriving never pays for it. */
export const SWEEP_DELAY_MS=5000;

export const isDeleted=entry=>typeof entry?.deletedAt==='string'&&entry.deletedAt!=='';

/**
 * Days left, rounded up so that zero means the time is up and nothing else does.
 *
 * A date that cannot be read counts as the full term rather than as expired: a
 * corrupt timestamp must not be a reason to destroy writing.
 */
export function daysLeftBeforeSweep(entry,now=new Date()){
 const deleted=entry.deletedAt?Date.parse(entry.deletedAt):NaN;
 if(!Number.isFinite(deleted))return RECENTLY_DELETED_DAYS;
 return Math.max(0,Math.ceil(RECENTLY_DELETED_DAYS-(now.getTime()-deleted)/86400000));
}
/** Which entries the sweep may destroy. The screen's own count, so the two cannot disagree. */
export const sweptByNow=(entries,now=new Date())=>entries.filter(e=>isDeleted(e)&&daysLeftBeforeSweep(e,now)<=0);

/** The same entry, in or out of Recently deleted. `updatedAt` stays: deleting is not an edit. */
export function withDeletedAt(entry,deletedAt){const {deletedAt:_previous,...live}=entry;return deletedAt===null?live:{...live,deletedAt};}

/**
 * The drafts a reader should be shown.
 *
 * Unsaved changes to a deleted entry are deleted with it; offering them under
 * "Continue writing" would put the deleted words back on the front page. They
 * are not destroyed, and come back when the entry does. Unless they were
 * written AFTER the deletion, in another tab: nobody decided to delete those.
 */
export function visibleDrafts(drafts,entries){
 const deleted=new Map(entries.filter(isDeleted).map(e=>[e.id,e.deletedAt]));
 return drafts.filter(d=>{const at=d.entryId===undefined?undefined:deleted.get(d.entryId);return at===undefined||String(d.updatedAt)>at;});
}

/**
 * What to do when two copies of an entry differ only in whether they are deleted.
 *
 * Deleted here and live in the file: importing it is asking for it back. Live
 * here and deleted in the file: a file must never take a live entry away. Any
 * other difference is a real one, and answers null so both versions are kept.
 */
export function deletedApart(current,arriving){
 if(current.deletedAt===arriving.deletedAt)return null;
 if(!sameEntry(withDeletedAt(current,null),withDeletedAt(arriving,null)))return null;
 return isDeleted(current)&&!isDeleted(arriving)?'comes-back':'stays';
}

/**
 * A file's entries sorted into live and deleted, whichever list held them.
 *
 * The entry's own field wins. One listed as deleted with no date is stamped
 * with the file's date, so a file cannot say "these are deleted" and have them
 * arrive live.
 */
export function sortIncoming(journey){
 const live=[],deleted=[];
 for(const e of journey.entries)(isDeleted(e)?deleted:live).push(e);
 for(const e of journey.recentlyDeleted||[])deleted.push(isDeleted(e)?e:{...e,deletedAt:journey.exportedAt||new Date().toISOString()});
 return {live,deleted};
}

/** A prepared export, with the deleted entries added in a list of their own. */
export function withRecentlyDeleted(journey,deletedEntries,deletedDrafts=[]){
 if(!deletedEntries.length)return journey;
 const out={...journey,recentlyDeleted:clone(deletedEntries)};
 if(deletedDrafts.length)out.drafts=[...(out.drafts||[]),...clone(deletedDrafts)];
 validateJourney(parseJSON(JSON.stringify(out)));
 if(new TextEncoder().encode(JSON.stringify(out)).length>MAX_BYTES)throw Error('With the deleted entries included this file is over 16 MB. Leave them out, or choose fewer entries.');
 return out;
}

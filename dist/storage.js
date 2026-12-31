import {clone,same,isObject,validateJourney} from './core.js';
import {isDeleted,withDeletedAt,deletedApart,sortIncoming,sweptByNow} from './deleted.js';
import {COPY_MARK,storyLink,liftStory,liftDraftStory,sameEntry,sameDraft,joinStories,followNewIds,settleLink,withoutLoops} from './story.js';
import {importEnvelopeMetadata,mergeEnvelopeMetadata,metadataFromSettings} from './envelope-metadata.js';
let dbPromise;
export function openDB(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open('lwc-web-companion',1);r.onupgradeneeded=()=>{for(const name of ['entries','drafts','packs','settings'])r.result.createObjectStore(name,{keyPath:'id'});};r.onerror=()=>reject(Error('Storage could not open on this device. Download your writing before closing this page.'));r.onblocked=()=>reject(Error('Close other companion tabs, then reload to open storage.'));r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};});return dbPromise;}
export async function all(store){const db=await openDB();return new Promise((resolve,reject)=>{const t=db.transaction(store);const r=t.objectStore(store).getAll();t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error||Error('Storage could not be read.'));t.onerror=()=>{};});}
// A single readonly transaction gives backups a consistent view across related stores.
export async function readSnapshot(){const db=await openDB();return new Promise((resolve,reject)=>{const names=['entries','drafts','packs','settings'],t=db.transaction(names),requests=Object.fromEntries(names.map(name=>[name,t.objectStore(name).getAll()]));t.oncomplete=()=>resolve(Object.fromEntries(names.map(name=>[name,requests[name].result])));t.onabort=()=>reject(t.error||Error('Storage could not be read.'));t.onerror=()=>{};});}
export async function put(store,value){const snapshot=clone(value),db=await openDB();return new Promise((resolve,reject)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).put(snapshot);t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error||Error('The save did not finish.'));t.onerror=()=>{};});}
export async function remove(store,id){const db=await openDB();return new Promise((resolve,reject)=>{const t=db.transaction(store,'readwrite');t.objectStore(store).delete(id);t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error||Error('The removal did not finish.'));t.onerror=()=>{};});}
/**
 * Move entries in or out of Recently deleted, all or none.
 *
 * Changes that one field on each row as it is stored NOW. Undo used to write
 * back the copy this page was holding, so an Undo pressed after another tab had
 * saved the entry replaced newer words with older ones and reported success.
 * Ids that are no longer here are skipped; answers the ids that were changed.
 */
export async function setDeletedAt(ids,deletedAt){
 const db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction('entries','readwrite'),s=t.objectStore('entries'),changed=[];
  for(const id of new Set(ids)){const r=s.get(id);r.onsuccess=()=>{if(r.result===undefined)return;s.put(withDeletedAt(r.result,deletedAt));changed.push(id);};}
  t.oncomplete=()=>resolve(changed);t.onabort=()=>reject(t.error||Error('Nothing was changed.'));t.onerror=()=>{};
 });
}
/**
 * Destroy one entry that is in Recently deleted. Shared by "Delete forever" and
 * the sweep, so there is one set of precautions rather than two.
 *
 * It looks again inside the transaction: an entry put back in another tab since
 * the list was read is no longer something anybody asked to destroy, and
 * `due` lets the sweep ask its own question of the row as it is now. Its unsaved
 * changes go with it. Words written after the deletion do not; they are let go
 * of and kept as a draft of their own. Answers false when it left the entry.
 */
export async function destroyDeleted(id,due=()=>true){
 const db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['entries','drafts'],'readwrite'),s=t.objectStore('entries'),ds=t.objectStore('drafts');let gone=false;
  const r=s.get(id);
  r.onsuccess=()=>{
   const current=r.result;if(!isDeleted(current)||!due(current))return;
   const all=ds.getAll();
   all.onsuccess=()=>{
    for(const draft of all.result){if(draft.entryId!==id)continue;if(String(draft.updatedAt)>current.deletedAt){const {entryId:_gone,...loose}=draft;ds.put(loose);}else ds.delete(draft.id);}
    s.delete(id);gone=true;
   };
  };
  t.oncomplete=()=>resolve(gone);t.onabort=()=>reject(t.error||Error('That could not be deleted. Nothing was changed.'));t.onerror=()=>{};
 });
}
/**
 * The one thing here that destroys writing without being asked at that moment,
 * so it is small. An unreadable journal means it does nothing, and one entry
 * that will not go is left for the next visit rather than stopping the rest.
 */
export async function sweepRecentlyDeleted(now=new Date()){
 let due;try{due=sweptByNow(await all('entries'),now);}catch{return 0;}
 let swept=0;
 for(const entry of due){try{if(await destroyDeleted(entry.id,current=>sweptByNow([current],now).length===1))swept++;}catch{}}
 return swept;
}
const snapshot=value=>value===undefined?undefined:clone(value);
async function compareAndPut(store,value,expected,label){
 const next=clone(value),base=snapshot(expected),db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(store,'readwrite'),s=t.objectStore(store),r=s.get(next.id);let conflict=false;
  r.onsuccess=()=>{if(!same(snapshot(r.result),base)){conflict=true;t.abort();return;}s.put(next);};
  t.oncomplete=()=>resolve();t.onabort=()=>reject(Error(conflict?`This ${label} changed in another tab. Download it to preserve your current writing.`:`This ${label} could not be saved.`));t.onerror=()=>{};
 });
}
export function putDraft(value,expected){return compareAndPut('drafts',value,expected,'draft');}
export function putPack(value,expected){return compareAndPut('packs',value,expected,'Sermon Pack draft');}
export async function saveEntry(entry,draftId,expected,expectedDraft){
 // A saved entry is a live one, whatever the copy it was built from said.
 const next=settleLink(withDeletedAt(clone(entry),null),expected),base=snapshot(expected),draftBase=snapshot(expectedDraft),db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['entries','drafts'],'readwrite'),s=t.objectStore('entries'),ds=t.objectStore('drafts');let message;
  /* A saved entry's link never points anywhere new, so only a first save could
     close a circle, and only when a file already named this entry's id. */
  const write=()=>{if(base||storyLink(next)===undefined){s.put(next);return;}const all=s.getAll();all.onsuccess=()=>s.put(withoutLoops([next],all.result).entries[0]);};
  const r=s.get(next.id);
  r.onsuccess=()=>{
   if(!same(snapshot(r.result),base)){message='This entry changed in another tab. Reopen it before saving.';t.abort();return;}
   if(!draftId){write();return;}
   const d=ds.get(draftId);
   d.onsuccess=()=>{
    // A missing snapshot must never authorize deleting another tab's draft.
    if(!same(snapshot(d.result),draftBase)){message='This draft changed in another tab. Download your current writing before reopening it.';t.abort();return;}
    write();ds.delete(draftId);
   };
  };
  t.oncomplete=()=>resolve();t.onabort=()=>reject(Error(message||'Could not save.'));t.onerror=()=>{};
 });
}
/**
 * Put the words back, so that saying they were kept is true.
 *
 * A failed save used to announce "your draft has been kept" whatever had
 * happened. In the one case somebody actually meets it — the same entry open
 * in two tabs — it was false: the first tab's save had already turned that
 * draft into an entry and deleted the row, so the second tab said the writing
 * was safe while nothing held it.
 *
 * Writes only when the stored row is absent, or is still the version this tab
 * last wrote. A row somebody else has moved on is a newer account of those
 * words and is left alone; the caller then says something else, because the
 * writing really is only on screen. One transaction, so the check and the
 * write cannot be separated by another tab.
 */
export async function keepDraft(draft,expected){
 const next=clone(draft),base=snapshot(expected),db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction('drafts','readwrite'),s=t.objectStore('drafts');let wrote=false;
  const r=s.get(next.id);
  r.onsuccess=()=>{const stored=snapshot(r.result);if(stored===undefined||same(stored,base)){s.put(next);wrote=true;}};
  t.oncomplete=()=>resolve(wrote);t.onabort=()=>reject(t.error||Error('The draft could not be kept.'));t.onerror=()=>{};
 });
}
function entryCopy(source,id){
 const copy=clone(source),meta=isObject(copy._unmigrated)?copy._unmigrated:{};
 // Keep the legacy marker for ordinary entries, but archive any value it would replace.
 if(source._unmigrated!==undefined&&(!isObject(source._unmigrated)||Object.hasOwn(source._unmigrated,'companionOriginalId')))meta.companionOriginalEntry=clone(source);
 copy.id=id;copy._unmigrated={...meta,companionOriginalId:source.id};return copy;
}
function draftCopy(source,id,entryId){
 const copy=clone(source),meta=isObject(copy._unmigrated)?copy._unmigrated:{};
 copy.id=id;delete copy.entryId;
 if(isObject(meta.companionEntry))meta.companionEntry={...meta.companionEntry,id:entryId};
 // The full original retains unknown fields, prior provenance, and the detached entry link.
 meta.companionOriginalDraft=clone(source);copy._unmigrated=meta;return copy;
}
function identicalCopy(source,saved,store){
 if(saved.id===source.id)return false;
 if(store==='entries')return saved._unmigrated?.companionOriginalId===source.id&&sameEntry(saved,entryCopy(source,saved.id));
 const original=saved._unmigrated?.companionOriginalDraft;
 if(original?.id!==source.id||!same(original,source))return false;
 return sameDraft(saved,draftCopy(source,saved.id,saved._unmigrated?.companionEntry?.id));
}
export function planStoredImport(incoming,existing,store='entries'){
 if(!['entries','drafts'].includes(store))throw Error('Choose entries or drafts for import review.');
 const isEntry=store==='entries',lift=isEntry?liftStory:liftDraftStory,alike=isEntry?sameEntry:sameDraft;
 const saved=existing.map(row=>lift(clone(row))),byId=new Map(saved.map(row=>[row.id,row]));
 return incoming.map(entry=>{
  const source=lift(clone(entry)),current=byId.get(source.id);
  if(alike(current,source))return {entry,status:'duplicate'};
  // Already here as the separate copy an earlier import made. Its id is what a follow-up in this file should name.
  const kept=saved.find(row=>identicalCopy(source,row,store));
  if(kept)return {entry,status:'duplicate',...(isEntry?{id:kept.id}:{})};
  if(store==='entries'&&current){
   const apart=deletedApart(current,source);
   if(apart)return {entry,status:apart==='stays'?'duplicate':'returns',id:current.id};
  }
  if(store==='entries'){
   /* A separate copy made by an earlier import and then deleted. Without this
      the same file would add another copy every time it was opened. */
   const copy=saved.find(row=>isDeleted(row)&&identicalCopy(withDeletedAt(source,null),withDeletedAt(row,null),store));
   if(copy)return {entry,status:isDeleted(source)?'duplicate':'returns',id:copy.id};
  }
  return {entry,status:current?'conflict':'new'};
 });
}
function freshId(used,make=()=>crypto.randomUUID()){for(let attempt=0;attempt<16;attempt++){const id=make();if(!used.has(id)){used.add(id);return id;}}throw Error('Could not create a separate import copy.');}
/* The original id stays readable in the copy's, as in the app, so a link that
   follows the copy is still known for the link it was. An id too long for that
   gets one of its own: an entry is always kept, whatever happens to a link. */
const copyId=(source,used)=>freshId(used,source.id.length>160?undefined:()=>source.id+COPY_MARK+crypto.randomUUID().replaceAll('-','').slice(0,16));
export async function importJourney(journey,keepCopies=true){
 const incoming=validateJourney(clone(journey)),db=await openDB();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['entries','drafts','settings'],'readwrite');
  const requests=Object.fromEntries(['entries','drafts','settings'].map(name=>[name,t.objectStore(name).getAll()]));
  const receipt={entriesAdded:0,entriesSkipped:0,entryCopies:0,draftsAdded:0,draftsSkipped:0,draftCopies:0,metadataMapsAdded:0,recentlyDeletedAdded:0,entriesReturned:0,linksRefused:0};let pending=3;
  // One list of entries from here on: the deleted ones say so themselves.
  const sorted=sortIncoming(incoming),arriving={entries:[...sorted.live,...sorted.deleted].map(liftStory),drafts:(incoming.drafts||[]).map(liftDraftStory)};
  const ready=()=>{
   if(--pending)return;
   try{
    const usedEntryIds=new Set([...requests.entries.result,...arriving.entries].map(row=>row.id));
    for(const draft of [...requests.drafts.result,...(incoming.drafts||[])]){if(draft.entryId)usedEntryIds.add(draft.entryId);if(draft._unmigrated?.companionEntry?.id)usedEntryIds.add(draft._unmigrated.companionEntry.id);}
    const newIds=new Map();
    for(const store of ['entries','drafts']){
     const existing=requests[store].result,rows=arriving[store],used=new Set([...existing,...rows].map(row=>row.id));
     const added=store==='entries'?'entriesAdded':'draftsAdded',skipped=store==='entries'?'entriesSkipped':'draftsSkipped',copies=store==='entries'?'entryCopies':'draftCopies';
     const toAdd=[];
     for(const {entry:source,status,id} of planStoredImport(rows,existing,store)){
      if(store==='entries'&&id!==undefined&&id!==source.id)newIds.set(source.id,id);
      // It is already here, in Recently deleted. Taken out of it, not joined by a twin.
      if(status==='returns'){t.objectStore(store).put(withDeletedAt(existing.find(row=>row.id===id),null));receipt.entriesReturned++;continue;}
      if(status==='duplicate'||(status==='conflict'&&!keepCopies)){receipt[skipped]++;continue;}
      let row=clone(source);
      if(status==='conflict'){row=store==='entries'?entryCopy(source,copyId(source,usedEntryIds)):draftCopy(source,freshId(used),freshId(usedEntryIds));if(store==='entries')newIds.set(source.id,row.id);receipt[copies]++;}
      toAdd.push(row);if(isDeleted(row))receipt.recentlyDeletedAdded++;else receipt[added]++;
     }
     let rowsToWrite=toAdd.map(row=>store==='drafts'?followNewIds(row,newIds):row);
     if(store==='entries'){const story=joinStories(toAdd,existing,newIds);rowsToWrite=story.entries;receipt.linksRefused=story.refused.length;}
     // add() also prevents an unexpected identifier collision from overwriting any writing.
     for(const row of rowsToWrite)t.objectStore(store).add(row);
    }
    const settings=requests.settings.result,existing=metadataFromSettings(settings),metadata=mergeEnvelopeMetadata(existing,importEnvelopeMetadata(incoming));
    receipt.metadataMapsAdded=metadata.length-existing.length;
    if(!same(metadata,existing))t.objectStore('settings').put({id:'journal-envelope-metadata',value:clone(metadata)});

   }catch{t.abort();}
  };
  for(const r of Object.values(requests))r.onsuccess=ready;
  t.oncomplete=()=>resolve({...receipt,count:receipt.entriesAdded,copies:receipt.entryCopies,drafts:receipt.draftsAdded});
  t.onabort=()=>reject(Error('Nothing was imported because the save did not finish.'));t.onerror=()=>{};
 });
}

/**
 * Continue this story: one entry that follows on from another.
 *
 * The same rules the app keeps (its `src/lib/story.ts`), because one journal is
 * written in both. The LATER entry holds the earlier one's id in `continues`;
 * the earlier one holds nothing, and "Continued in" is worked out by looking.
 *
 * A link to an entry that is not here is not a mistake: it may be in Recently
 * deleted, or in the part of a journal that was not exported. The id is kept.
 */
import {isObject,same} from './core.js';

const text=value=>typeof value==='string'&&value!==''?value:undefined;
/** Where a link that would have closed a loop is kept, so nothing is dropped unseen. The app's name for it. */
export const REFUSED_LINK='continuesRefused';
/** What an import adds to an id when both versions are kept. The app's form, so each edition knows the other's. */
export const COPY_MARK='~conflict-';

/** The entry this one continues. An app from before the link existed put it in `_unmigrated`. */
export function storyLink(entry){return entry?.continues!==undefined?text(entry.continues):text(entry?._unmigrated?.continues);}
const without=(entry,key)=>{
 if(!isObject(entry._unmigrated)||!Object.hasOwn(entry._unmigrated,key))return entry;
 const {[key]:_gone,...others}=entry._unmigrated,{_unmigrated:_carried,...rest}=entry;
 return Object.keys(others).length?{...rest,_unmigrated:others}:rest;
};
/** The same entry, continuing `earlier`, or nothing when that is null. */
export function withStoryLink(entry,earlier){
 const {continues:_link,...rest}=entry,next=text(rest._unmigrated?.continues)===undefined?rest:without(rest,'continues');
 return earlier===null?next:{...next,continues:earlier};
}
/** A link an older app put aside, back where it is used. Anything else is returned as it was. */
export const liftStory=entry=>entry.continues===undefined&&storyLink(entry)!==undefined?withStoryLink(entry,storyLink(entry)):entry;
/** The same for an unfinished draft, whose link rides in its form. */
export function liftDraftStory(draft){
 const mirror=draft._unmigrated?.form;
 if(!isObject(mirror)||text(mirror.continues)===undefined)return draft;
 if(draft.form.continues!==undefined&&draft.form.continues!==mirror.continues)return draft;
 const {continues,...others}=mirror,{form:_form,...meta}=draft._unmigrated,{_unmigrated:_carried,...rest}=draft;
 if(Object.keys(others).length)meta.form=others;
 return {...rest,form:{...draft.form,continues},...(Object.keys(meta).length?{_unmigrated:meta}:{})};
}
/** Who continues this entry, newest first. */
export const followUps=(entries,id)=>entries.filter(e=>storyLink(e)===id).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));

function leadsTo(from,target,links){const seen=new Set();for(let at=from;at!==undefined&&!seen.has(at);at=links.get(at)){if(at===target)return true;seen.add(at);}return false;}
/**
 * The arriving entries, minus any link that would close a circle.
 *
 * `settled` is what is already here and is never changed. The entry itself is
 * always kept, and so is the link it lost, under another name.
 */
export function withoutLoops(arriving,settled=[]){
 const links=new Map(settled.filter(e=>storyLink(e)!==undefined).map(e=>[e.id,storyLink(e)])),refused=[];
 const entries=arriving.map(entry=>{
  const earlier=storyLink(entry);if(earlier===undefined)return entry;
  if(!leadsTo(earlier,entry.id,links)){links.set(entry.id,earlier);return entry;}
  refused.push(entry);const unlinked=withStoryLink(entry,null);
  return {...unlinked,_unmigrated:{...(isObject(unlinked._unmigrated)?unlinked._unmigrated:{}),[REFUSED_LINK]:earlier}};
 });
 return {entries,refused};
}

const originalId=id=>id?.split(COPY_MARK)[0];
const said=entry=>originalId(storyLink(entry)??text(entry._unmigrated?.[REFUSED_LINK]));
const withoutStory=entry=>without(withStoryLink(entry,null),REFUSED_LINK);
/**
 * Are these two the same record?
 *
 * Every field counts, timestamps included. The link is compared by what it
 * means, because an import is allowed to change the id it holds; calling that a
 * difference would add another copy every time the same file was opened.
 */
export function sameEntry(a,b){return same(a,b)||(isObject(a)&&isObject(b)&&said(a)===said(b)&&same(withoutStory(a),withoutStory(b)));}
/** The same question about two drafts, whose link is in the form. */
export function sameDraft(a,b){
 if(same(a,b))return true;if(!isObject(a?.form)||!isObject(b?.form))return false;
 const link=d=>originalId(d.form.continues),bare=d=>{const {continues:_link,...form}=d.form;return {...d,form};};
 return link(a)===link(b)&&same(bare(a),bare(b));
}
/** The entries about to be written, following any earlier entry that was given a new id, and never in a circle. */
export function joinStories(arriving,settled,newIds){return withoutLoops(arriving.map(e=>newIds.has(storyLink(e))?withStoryLink(e,newIds.get(storyLink(e))):e),settled);}
/** A draft, following the earlier entry it continues to its new id. */
export function followNewIds(draft,newIds){
 const moved=newIds.get(text(draft.form.continues));if(moved===undefined)return draft;
 return {...draft,form:{...draft.form,continues:moved}};
}
/** What may be saved over an entry: its own link or none. Never a different one, which is how a loop would be made. */
export function settleLink(next,previous){
 const wanted=text(next.continues);if(!previous)return wanted===undefined?withStoryLink(next,null):next;
 const held=storyLink(previous);return withStoryLink(next,wanted!==undefined&&held!==undefined?held:null);
}

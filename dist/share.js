/**
 * One entry, prepared to leave this browser.
 *
 * The same choices, defaults and wording as the app's `src/share/entry-document.ts`;
 * `tests/share.test.mjs` runs that file beside this one and compares. Pure: it
 * is handed one entry and a selection and cannot reach a second entry.
 *
 * What was taught, what it meant, what was prayed and what somebody else handed
 * out each leave under their own heading or do not leave at all.
 */
import {KINDS,scriptureOf} from './core.js';
import {booksById,refToString} from './scripture.js';

/**
 * Reflections, prayers and provided notes need choosing each time, and the
 * choice is never remembered. What has been sent cannot be taken back.
 */
export const PRIVATE_BY_DEFAULT=Object.freeze({includeScripture:true,includeDetails:true,includeNotes:true,includeReflection:false,includePrayer:false,includeProvidedNotes:false,includeLinks:true});
/** The switches, in the order and words the app shows them. */
export const CHOICES=[
 {key:'includeScripture',label:'Scripture references'},
 {key:'includeDetails',label:'Speaker, place and series'},
 {key:'includeNotes',label:'My notes'},
 {key:'includeReflection',label:'My reflection',hint:'What this meant to you'},
 {key:'includePrayer',label:'Prayer',hint:'Off unless you choose it'},
 {key:'includeProvidedNotes',label:'Provided notes',hint:'The material your church handed out'},
 {key:'includeLinks',label:'Links'},
];
const trimmed=value=>(typeof value==='string'?value:'').trim();
const bookName=id=>booksById.get(id)?.name??id;
/** Every reference the entry carries, typed or picked, once each. `heading` is the main passage's title where it has one. */
export function scriptureReferences(entry,heading=''){
 const labels=[...entry.scriptureRefs.map(trimmed),...entry.anchors.flatMap(a=>a?.kind==='scripture'?[refToString(a)]:a?.kind==='book'?[bookName(a.book)+' (whole book)']:[])].filter(Boolean);
 const unique=[...new Set(labels)],main=trimmed(scriptureOf(entry).main);
 return heading&&main?unique.map(label=>label===main?heading:label):unique;
}
/** This edition's notes on the other passages. The reader's own words, so they go with My notes. */
const referenceNotes=entry=>scriptureOf(entry).references.filter(r=>trimmed(r.note)).map(r=>`${r.reference||'Reference'} — ${trimmed(r.note)}`).join('\n\n');
const dayFormat=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'long',year:'numeric'});
function formatDay(iso){const [y,m,d]=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)?.slice(1).map(Number)??[];const date=new Date(y,m-1,d);return date.getMonth()===m-1&&date.getDate()===d?dayFormat.format(date):iso.trim()||'No date recorded';}

/** `selection` only ever removes: it can switch on nothing the entry does not hold. */
export function buildSharedEntry(entry,selection,{heading=''}={}){
 const sections=[],add=(chosen,name,body,provided=false)=>{if(chosen&&trimmed(body))sections.push({heading:name,body:trimmed(body),provided});};
 add(selection.includeNotes,'My notes',entry.notes);
 add(selection.includeNotes,'Reference notes',referenceNotes(entry));
 add(selection.includeReflection,'My reflection',entry.reflection);
 add(selection.includePrayer,'Prayer',entry.prayer);
 // Last, and labelled: somebody else's words never sit under a heading that could be taken for the reader's.
 add(selection.includeProvidedNotes,'Provided notes',entry.sourceMaterial?.body,true);
 return {
  title:trimmed(entry.title)||'Untitled entry',date:formatDay(entry.date),kind:KINDS[entry.kind]??entry.kind,
  scripture:selection.includeScripture?scriptureReferences(entry,heading):[],
  details:selection.includeDetails?[['Speaker',entry.speaker],['Place',entry.place],['Series',entry.sermonSeries]].map(([k,v])=>[k,trimmed(v)]).filter(([,v])=>v):[],
  sections,
  links:selection.includeLinks?entry.links.filter(l=>trimmed(l?.url)).map(l=>({url:trimmed(l.url),label:trimmed(l.label)||trimmed(l.capturedTitle)||trimmed(l.url)})):[],
 };
}
/** Which switches would do nothing, because the entry has no such writing. */
export const emptyChoices=entry=>{const all=buildSharedEntry(entry,Object.fromEntries(CHOICES.map(c=>[c.key,true]))),has=name=>all.sections.some(s=>s.heading===name);
 return {includeScripture:!all.scripture.length,includeDetails:!all.details.length,includeNotes:!has('My notes')&&!has('Reference notes'),includeReflection:!has('My reflection'),includePrayer:!has('Prayer'),includeProvidedNotes:!has('Provided notes'),includeLinks:!all.links.length};};
/** The page as plain text: no Markdown added, and none of the reader's own taken out. */
export function renderSharedText(page){
 const lines=[page.title,page.date];
 if(page.scripture.length)lines.push(page.scripture.join('; '));
 for(const [label,value] of page.details)lines.push(`${label}: ${value}`);
 for(const s of page.sections)lines.push('',s.heading,'',s.body);
 if(page.links.length){lines.push('','Links','');for(const l of page.links)lines.push(l.label===l.url?l.url:`${l.label} — ${l.url}`);}
 return lines.join('\n').trim()+'\n';
}

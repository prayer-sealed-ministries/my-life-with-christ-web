import {makeJourney,parseJSON} from './core.js';
import {exportEnvelopeMetadata} from './envelope-metadata.js';
export function prepareJournalExport(entries,drafts,{totalEntries=entries.length,totalDrafts=drafts.length,metadata=[],allowEmpty=false,carried=[]}={}){
 if(!entries.length&&!drafts.length&&!allowEmpty)throw Error('Choose at least one entry or unfinished draft.');
 const partial=entries.length!==totalEntries||drafts.length!==totalDrafts;
 /*
  * No draft may name an entry this file does not hold. The app refuses a whole
  * journal over one, so the file would be found useless on the day it was
  * needed. It happened two ways: an entry deleted while a draft was open on it,
  * and a draft chosen without its entry. The words travel as writing of their
  * own instead. `carried` is any entry that joins the file afterwards.
  */
 const inFile=new Set([...entries.map(e=>e.id),...carried]);
 const loose=drafts.map(d=>{if(d.entryId===undefined||inFile.has(d.entryId))return d;const {entryId:_notInThisFile,...rest}=d;return rest;});
 let out=makeJourney(entries,loose,partial);
 // Opaque root fields may contain other people's or unselected private writing.
 // Keep them in full backups only; never silently add them to a selection.
 if(!partial)out={...out,...exportEnvelopeMetadata(metadata)};
 parseJSON(JSON.stringify(out));return out;
}

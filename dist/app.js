import {KINDS,KIND_COUNTS,KIND_TABS,kindChoices,SERMON_FORMAT,MAX_BYTES,today,clone,newEntry,parseJSON,validateJourney,validateSermon,sermonEntry,entryDraft,draftEntry,protect,unprotect,makeJourney,safeURL,validDate,validateProtected,readPackDraft,PASTED_SOURCE_FILENAME,scriptureOf,withScripture,primaryLinkOf,withPrimaryLink,validLinkURL,safeHref,providedMaterial,packMaterial,decodeText,textFormat} from './core.js';
import {books,booksById,versification,topics,topicsById,refToString,loadPassage,searchTopics,topicIdsOf,withTopics,anchorLabel,topicSearchText,loadSections,segmentRef,segmentTitle,topicsForSpan,topicsForBook,entriesAnchoredTo,spanId,formatSpan,buildIndex,referenceSpan,fromOrdinal,KJV_ATTRIBUTION,TOPICS_ATTRIBUTION,BSB_ATTRIBUTION,UNCOVERED_NOTE} from './scripture.js';
import * as db from './storage.js';
import {readJournalFile} from './archive.js';
import {CHOICES,PRIVATE_BY_DEFAULT,buildSharedEntry,emptyChoices,renderSharedText} from './share.js';
import {parseReference,referenceLabel} from './references.js';
import {backupVerdict,describeBackup,unreadableBackup} from './backup-report.js';
import {storyLink,withStoryLink,liftStory,followUps} from './story.js';
import {createSaveQueue} from './save-queue.js';
import {metadataFromSettings,importEnvelopeMetadata} from './envelope-metadata.js';
import {prepareJournalExport} from './transfer.js';
import {RECENTLY_DELETED_DAYS,SWEEP_DELAY_MS,isDeleted,daysLeftBeforeSweep,visibleDrafts,sortIncoming,withRecentlyDeleted} from './deleted.js';
const main=document.querySelector('#main'),dialog=document.querySelector('#dialog'),picker=document.querySelector('#file-picker');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=d=>{if(!validDate(d))return d||'Undated';return new Date(d+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});};
const title=e=>e.title||'Untitled '+(KINDS[e.kind]||'entry').toLowerCase();
const splitRefs=s=>s.split(/[;\n]/).map(s=>s.trim()).filter(Boolean);
let entries=[],drafts=[],deletedEntries=[],hiddenDrafts=[],packs=[],settings=[],editor=null,packEditor=null,review=null,protectedInput=null,pickPurpose='journal',queue=Promise.resolve(),pending=0,saveError=false,toastTimer,routeSerial=0,search='',kindFilter='all',journalTab='all',journalSort='newest',journalMenu=false,aboutPanel='',selecting=false,selected=new Set(),confirmingDelete=false,twinWarned=false,deletedBatch=null,journalError='',writeExpanded=false,topicFilter='',bookFilter='',sectionsReady=null,qrSVG='',currentHash=location.hash,packBase=undefined,dialogReturnFocus=null,dialogVersion=0,importReadVersion=0,storageState={supported:false,persisted:null},lastReceipt=null;
const navLabels={home:'Home',journal:'My Journal',deleted:'Recently deleted',bible:'The Bible',topics:'Topics',topic:'Topic',transfer:'Move to My Life With Christ',import:'Bring in notes',church:'Sermon Pack builder',guide:'How it works',privacy:'Backup & Export',check:'Check my backup',entry:'Entry',write:'Write',format:'Open format',about:'About',support:'Support this ministry',more:'More'};
function toast(message){const node=document.querySelector('#toast');node.textContent=message;node.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.hidden=true,5500);}
function errorMessage(e){return e instanceof Error?e.message:'Something went wrong. Your existing writing has not been changed.';}
function showError(e){toast(errorMessage(e));const node=document.querySelector('#form-error');if(node){node.textContent=errorMessage(e);node.focus();}}
function field(name,label,value='',type='text',hint=''){return `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${hint?`aria-describedby="${name}-hint"`:""} ${type==='date'?'min="0001-01-01" max="9999-12-31"':''}>${hint?`<span id="${name}-hint" class="hint">${hint}</span>`:''}</div>`;}
function textarea(name,label,value='',hint='',large=false){return `<div class="field"><label for="${name}">${label}</label><div class="toolbar"><button type="button" data-action="format-text" data-field="${name}" data-format="bold" aria-label="Bold in ${label}"><b>B</b></button><button type="button" data-action="format-text" data-field="${name}" data-format="italic" aria-label="Italic in ${label}"><i>I</i></button><button type="button" data-action="format-text" data-field="${name}" data-format="list" aria-label="List in ${label}">≡</button><span>Markdown supported</span></div><textarea class="${large?'large':''}" id="${name}" name="${name}" spellcheck="true" ${hint?`aria-describedby="${name}-hint"`:""}>${esc(value)}</textarea>${hint?`<span id="${name}-hint" class="hint">${hint}</span>`:''}</div>`;}
/** A small writing box without the formatting toolbar: for a note on one reference, or notes pasted in. */
function plainTextarea(name,label,value='',hint='',rows=3){return `<div class="field"><label for="${name}">${label}</label><textarea class="short" id="${name}" name="${name}" rows="${rows}" spellcheck="true" ${hint?`aria-describedby="${name}-hint"`:''}>${esc(value)}</textarea>${hint?`<span id="${name}-hint" class="hint">${hint}</span>`:''}</div>`;}
function linkLabel(kind){return kind==='sermon'?'Sermon link':'Link';}
/*
 * Somebody else's words, before the reader's and never among them.
 *
 * Rendered as text, not as a box the reader can type into: the moment a church's
 * outline is editable like My notes it stops being a quotation. What can be done
 * to it is to replace it or take it away. The paste panel is the one place text
 * is typed here, and what it produces is provided notes, not notes.
 */
function providedSection(e){const m=e.sourceMaterial;const facts=m?[m.speaker,m.date&&validDate(m.date)?fmt(m.date):'',m.filename===PASTED_SOURCE_FILENAME?'Pasted in':'Imported from '+m.filename].filter(Boolean).join(' · '):'';return `<section class="provided-notes" id="provided-notes" aria-labelledby="provided-heading">${m?`<div class="provided"><h2 id="provided-heading" class="sheet-heading" tabindex="-1">Provided notes${m.church?' · '+esc(m.church):''}</h2><small>${esc(facts)} · Not your own writing.</small><pre>${esc(m.body)}</pre><div class="actions"><button type="button" class="btn small" data-action="pick-provided">Replace from a file</button><button type="button" class="btn small" data-action="paste-provided">Replace by pasting</button><button type="button" class="btn small text danger" data-action="remove-provided">Remove provided notes</button></div></div>`:`<div class="provided-empty"><h2 id="provided-heading" class="sr-only" tabindex="-1">Sermon notes from your church or the preacher?</h2><div class="actions"><button type="button" class="btn small" data-action="pick-provided">Import notes</button><button type="button" class="btn small" data-action="paste-provided">Paste notes</button></div><p class="small-note tight-note">A church handout, kept apart from your own writing.</p></div>`}<div class="paste-panel" id="paste-panel" hidden>${plainTextarea('pasted-notes','Paste the sermon notes here','','Text or Markdown. These are kept as provided notes, not as your own.',6)}${field('pasted-source','Where these notes came from','','text','Optional. A church, a preacher, or a website — shown as “Provided by”.')}<div class="actions"><button type="button" class="btn primary small" data-action="use-pasted">Use these notes</button><button type="button" class="btn small" data-action="cancel-paste">Cancel</button></div></div></section>`;}
function referenceRow(row,index){const n=index+1;return `<fieldset class="reference-row" data-reference-row><legend>Reference ${n}</legend>${field(`ref-${index}-reference`,`Scripture reference ${n}`,row.reference,'text',index===0?'e.g. Psalm 23, or Romans 8:28':'')}<p class="picker-row"><button type="button" class="btn small" data-action="pick-passage" data-target="ref-${index}-reference">Choose a passage<span class="sr-only"> for reference ${n}</span></button></p>${plainTextarea(`ref-${index}-note`,`Note on reference ${n}`,row.note,'What was said about this passage, in your own words.',3)}<button type="button" class="btn small text danger" data-action="remove-reference" data-index="${index}">Remove reference ${n}</button></fieldset>`;}
function referenceList(rows){return rows.length?rows.map(referenceRow).join(''):'<p class="small-note" id="no-references">No reference notes yet. Add one for each passage the message turned to.</p>';}
function renderReferences(){const list=document.querySelector('#reference-list');if(list)list.innerHTML=referenceList(editor.referenceRows);}
function renderProvided(){const node=document.querySelector('#provided-notes');if(node)node.outerHTML=providedSection(editor.entry);}
function head(eyebrow,heading,description,action=''){return `<div class="page-head"><div><div class="eyebrow">${eyebrow}</div><h1>${heading}</h1><p class="intro">${description}</p></div>${action}</div>`;}
/*
 * Every "New entry" leads to the choice, never straight to a sermon.
 *
 * It used to point at `#write/sermon`, so a button that said nothing about a
 * sermon produced one — a speaker field and a series box in front of somebody
 * who sat down to pray. The app fixed the same bug in its own routes; this is
 * the companion's half.
 */
function newButton(){return '<a class="btn primary" href="#write">New entry <span aria-hidden="true">＋</span></a>';}

/** The three kinds a reader can choose, as cards. Matches the app's Write screen. */
function writeChoice(){const choices=[['sermon','Start sermon notes','Hold on to what was taught, and what it meant to you.'],['reflection','Reflection','Keep a thought close to the Scripture that inspired it.'],['prayer','Prayer','A quiet place for what is on your heart today.']];return head('A PAGE OF YOUR OWN','Write','What are you writing? You can change it later.')+`<div class="start-grid">${choices.map(([kind,label,blurb])=>`<a class="start-card" href="#write/${kind}"><span class="arrow" aria-hidden="true">↗</span><h3>${esc(label)}</h3><p>${esc(blurb)}</p></a>`).join('')}</div><p class="small-note spaced">Writing about a passage or a topic starts from <a href="#bible">the Bible</a> or <a href="#topics">Topics</a>, and files the entry under it for you.</p>`;}
function section(label,body){return body?`<section class="detail-section"><h2>${label}</h2><div class="detail-body">${esc(body)}</div></section>`:'';}
function status(message,error=false){const el=document.querySelector('#save-status');if(el){el.textContent=message;el.classList.toggle('error',error);}}
const saver=createSaveQueue(state=>{pending=state.pending;saveError=state.failed;status(pending?'Saving on this device…':saveError?'Not saved — download your draft before leaving.':'Draft saved on this device',!pending&&saveError);},showError);
function enqueue(task){queue=saver.enqueue(task);return queue;}
/* `entries` is what a reader has: every list, count, search, topic and Bible
   page reads it, so taking the deleted ones out here is what hides them, once,
   everywhere. `deletedEntries` is for the one screen and the exports that ask. */
async function refresh(){let stored;({entries:stored,drafts,packs,settings}=await db.readSnapshot());entries=stored.filter(e=>!isDeleted(e));deletedEntries=stored.filter(isDeleted).sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt));{const shown=visibleDrafts(drafts,stored);hiddenDrafts=drafts.filter(d=>!shown.includes(d));drafts=shown;}entries.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));drafts.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));document.querySelector('#entry-count').textContent=entries.length||'';}
function breadcrumbs(page,label,trail=[]){const parts=[['Home','#home'],...trail];
 /* An entry belongs to My Journal. Write does not, since 2026-12-30: it is
    one of the four places of its own, and a trail saying otherwise offers a
    step back to somewhere the reader did not come from. */
 if(page==='entry'||page==='deleted')parts.push(['My Journal','#journal']);if(page==='format')parts.push(['Sermon Pack builder','#church']);if(page==='check')parts.push(['Backup & Export','#privacy']);if(page==='topic')parts.push(['Topics','#topics']);if(page!=='home')parts.push([label||navLabels[page]||'Home',null]);document.querySelector('#breadcrumbs').innerHTML=parts.map(([t,url],i)=>(i?'<span aria-hidden="true">/</span>':'')+(url&&i<parts.length-1?`<a href="${url}">${esc(t)}</a>`:`<span aria-current="page">${esc(t)}</span>`)).join('');
 /*
   Which navigation item is "here", in both navigations.

   Two maps, because they answer different questions. The sidebar has a line
   per destination, so a topic marks Topics and an entry marks My Journal. The
   bottom bar has five, so everything that is not one of the four is More —
   and a reader on a phone should never see no tab lit at all.
 */
 const navFor={check:'privacy',entry:'journal',deleted:'journal',format:'church',topic:'bible',topics:'bible'}[page]||page;
 for(const a of document.querySelectorAll('[data-nav]')){a.removeAttribute('aria-current');if(a.dataset.nav===navFor)a.setAttribute('aria-current','page');}
 const tabFor=page==='home'?'home':page==='write'?'write':page==='entry'||page==='journal'||page==='deleted'?'journal':page==='bible'||page==='topics'||page==='topic'?'bible':'more';
 for(const a of document.querySelectorAll('[data-tab]')){a.removeAttribute('aria-current');if(a.dataset.tab===tabFor)a.setAttribute('aria-current','page');}}
function home(){const recent=entries.slice(0,3);return `<div class="date-label">${esc(new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'}))}</div><section class="hero"><div><div class="eyebrow">YOUR WALK, REMEMBERED.</div><h1>A little space.<br><em>For what matters.</em></h1><p class="intro">The words that stayed with you. The prayer on your heart. The quiet ways God is at work. Make room to remember them.</p><div class="actions">${drafts.length?`<a class="btn primary" href="#write/draft/${encodeURIComponent(drafts[0].id)}">Continue writing</a>`:newButton()}<button class="btn" data-action="pick-sermon">Import church notes</button></div><div class="actions spaced"><a class="btn small" href="#journal">Find in My Journal</a><a class="btn small" href="#transfer">Move My Journal to the app</a><button class="btn small" data-action="backup-all">Export journal backup</button></div></div><div class="quiet-card"><blockquote>These are your words.<br>Your prayers.<br>Your story.</blockquote><small>A record to carry with you.</small></div></section><div class="section-heading"><h2>Where would you like to begin?</h2><span class="heading-links"><a href="#bible">Read the Bible →</a><a href="#topics">Scripture by topic →</a></span></div><div class="start-grid"><a class="start-card" href="#write/sermon"><span class="symbol" aria-hidden="true">▤</span><span class="arrow" aria-hidden="true">↗</span><h3>Start sermon notes</h3><p>Hold on to what was taught, and what it meant to you.</p></a><a class="start-card" href="#write/reflection"><span class="symbol" aria-hidden="true">◫</span><span class="arrow" aria-hidden="true">↗</span><h3>Reflection</h3><p>Keep a thought close to the Scripture that inspired it.</p></a><a class="start-card" href="#write/prayer"><span class="symbol" aria-hidden="true">✧</span><span class="arrow" aria-hidden="true">↗</span><h3>Prayer</h3><p>A quiet place for what is on your heart today.</p></a></div><div class="home-bottom"><section><div class="section-heading"><h2>Pick up where you left off</h2><a href="#journal">All of My Journal →</a></div>${drafts.slice(0,2).map(d=>draftRow(d)).join('')}${recent.length?recent.map(e=>`<a class="recent-row" href="#entry/${encodeURIComponent(e.id)}"><strong>${esc(title(e))}</strong><small>${esc(KINDS[e.kind])} <span aria-hidden="true">·</span> ${esc(fmt(e.date))}</small></a>`).join(''):!drafts.length?'<div class="empty"><h3>Your story starts with a page.</h3><p>Your entries and unfinished drafts will appear here. Begin wherever you are.</p><a class="btn small" href="#write/reflection">Write a reflection</a></div>':''}</section><section class="panel soft church-teaser"><div class="eyebrow">FOR CHURCHES &amp; PASTORS</div><h2>Let the message<br>travel with them.</h2><p>Turn your sermon outline into notes your congregation can carry into their own journal.</p><a class="btn small" href="#church">Create a Sermon Pack <span aria-hidden="true">↗</span></a></section></div>`;}
function draftRow(d){return `<div class="draft-banner"><div><strong>${esc(d.form?.title||'Untitled draft')}</strong><small>Unfinished writing · ${esc(KINDS[d.form?.kind]||'Entry')}</small></div><a class="btn small" href="#write/draft/${encodeURIComponent(d.id)}">Continue writing</a></div>`;}
/*
 * My Journal: everything written, narrowed by tab and by words.
 *
 * Tabs rather than a dropdown, because a reader should be able to see what
 * they have without opening anything, and the counts are part of the answer.
 * Drafts sit alongside the kinds: unfinished writing is still writing, and it
 * used to be a separate band above the list that scrolled away.
 *
 * They are filters, not ARIA tabs. The tab role promises arrow-key navigation
 * between tabs; `aria-pressed` promises only what is true.
 */
function journalTabs(){const counts=new Map();for(const e of entries)counts.set(e.kind,(counts.get(e.kind)||0)+1);const kinds=Object.keys(KINDS).filter(k=>counts.has(k)).map(k=>({tab:k,label:KIND_TABS[k],count:counts.get(k)}));return [{tab:'all',label:'All',count:entries.length},...kinds,{tab:'drafts',label:'Drafts',count:drafts.length}];}

/** How many of the chosen tab exist, before the search box narrows it. */
function inTabCount(){if(journalTab==='drafts')return drafts.length;if(journalTab==='all')return entries.length;return entries.filter(e=>e.kind===journalTab).length;}

function sortEntries(list){const by=journalSort;return [...list].sort((a,b)=>by==='oldest'?(a.date||'').localeCompare(b.date||'')||a.createdAt.localeCompare(b.createdAt):by==='title'?title(a).localeCompare(title(b),undefined,{sensitivity:'base'}):(b.date||'').localeCompare(a.date||'')||b.createdAt.localeCompare(a.createdAt));}

function journal(){const tabs=journalTabs();
 /* A tab that disappears takes the reader with it: deleting the last prayer
    removes the Prayers tab, and somebody left standing on it would see an
    empty list with no way to tell whether their journal was empty or their
    filter was. */
 if(!tabs.some(t=>t.tab===journalTab))journalTab='all';
 const shown=journalTab==='drafts'?matchingDrafts():matchingEntries();
 /*
   A heading and the way in, and nothing else above the list.

   The eyebrow and the sentence under the title said what the list says by
   being there, and on a phone they were part of why the first entry started
   737px down. `tight` is the page-head without them.
 */
 return `<div class="page-head tight"><h1>My Journal</h1>${newButton()}</div>`
 +(lastReceipt?`<section class="notice" role="status"><h2>Import receipt</h2><p>${esc(receiptText(lastReceipt))}</p><button class="btn small" data-action="dismiss-receipt">Dismiss receipt</button></section>`:'')
 +(deletedBatch?`<section class="notice" role="status"><p><strong>${esc(deletedMessage(deletedBatch))}</strong> Undo is available until you reload or close this page. After that, ${deletedBatch.ids.length===1?'it waits':'they wait'} in <a href="#deleted">Recently deleted</a> for ${RECENTLY_DELETED_DAYS} days.</p><div class="actions"><button class="btn primary small" data-action="undo-delete">Undo</button><button class="btn text small" data-action="dismiss-undo">Dismiss</button></div></section>`:'')
 +(journalError?`<p class="notice error" role="alert">${esc(journalError)}</p>`:'')
 +(entries.length||drafts.length?`<div class="tabs one-line" role="group" aria-label="Show">${tabs.map(t=>`<a href="#journal" data-action="journal-tab" data-tab="${esc(t.tab)}" class="${t.tab===journalTab?'active':''}" aria-pressed="${t.tab===journalTab}">${esc(t.label)} (${t.count})</a>`).join('')}</div>`:'')
 +`<div class="journal-controls"><div class="field"><label for="search">Search your journal</label><input id="search" type="search" value="${esc(search)}" placeholder="A title, or John 4"></div><div class="field sort"><label for="journal-sort">Sort</label><select id="journal-sort"><option value="newest" ${journalSort==='newest'?'selected':''}>Newest first</option><option value="oldest" ${journalSort==='oldest'?'selected':''}>Oldest first</option><option value="title" ${journalSort==='title'?'selected':''}>By title</option></select></div>${journalTab==='drafts'||selecting?'':`<div class="journal-menu"><button class="btn small" data-action="journal-menu" aria-label="More actions" aria-expanded="${journalMenu?'true':'false'}" aria-controls="journal-menu-panel">\u22ef</button>${journalMenu?`<div class="menu-panel" id="journal-menu-panel" role="group" aria-label="More actions"><button class="btn small" data-action="start-selecting" ${entries.length?'':'disabled'}>Select entries</button><a class="btn small" href="#deleted">Recently deleted</a></div>`:''}</div>`}</div>`
 +(journalTab==='drafts'||!selecting?'':`<div class="actions spaced">${confirmingDelete?`<span class="small-note">Delete ${selected.size===1?'this entry':'these '+selected.size+' entries'}?</span><button class="btn danger small" data-action="confirm-delete">Yes, delete</button><button class="btn small" data-action="cancel-confirm">Keep them</button>`:`<button class="btn danger small" data-action="ask-delete" ${selected.size?'':'disabled'}>Delete${selected.size?' ('+selected.size+')':''}</button><button class="btn small" data-action="stop-selecting">Cancel</button><span class="small-note" role="status" aria-live="polite">${selected.size?selected.size+' selected.':'No entries selected.'}</span>`}</div>`)
 +`<p id="search-status" role="status" aria-live="polite" aria-atomic="true">${journalCountMessage(shown.length)}</p><div id="journal-results">${journalResults()}</div>`;}

/*
 * Thirty days to change your mind.
 *
 * It says out loud how long is left, and that nothing goes until this site is
 * next opened, because nothing here can run while it is closed. "Delete
 * forever" asks first: it is the one control that destroys writing at once.
 */
function deletedView(){const now=new Date();
 return `<div class="page-head tight"><h1>Recently deleted</h1></div><p>A deleted entry waits here for ${RECENTLY_DELETED_DAYS} days, with every word still in it. Put it back at any time before that.</p><p class="small-note">Nothing is removed while this site is closed: an entry whose time is up goes the next time you open it in this browser. Until then it is still here, and still yours to restore.</p>`
 +(journalError?`<p class="notice error" role="alert">${esc(journalError)}</p>`:'')
 +(deletedEntries.length?`<div id="deleted-list">${deletedEntries.map(e=>{const left=daysLeftBeforeSweep(e,now);return `<article class="entry-card deleted-card"><h2>${esc(title(e))}</h2><p class="small-note">${esc(KINDS[e.kind])} \u00b7 ${esc(fmt(e.date))}</p><p><span class="pill">${left===0?'Goes when this site is next opened':countLabel(left,'day','days')+' left'}</span></p><div class="actions"><button class="btn primary small" data-action="put-back" data-id="${esc(e.id)}">Put it back<span class="sr-only">: ${esc(title(e))}</span></button><button class="btn danger small" data-action="delete-forever" data-id="${esc(e.id)}">Delete forever<span class="sr-only">: ${esc(title(e))}</span></button></div></article>`;}).join('')}</div>`
 :`<div class="empty"><h2>Nothing here.</h2><p>Entries you delete will wait here for ${RECENTLY_DELETED_DAYS} days. <a href="#journal">My Journal</a> is where they are now.</p></div>`);}
/** The address of an entry that is in Recently deleted. It is not lost, and saying "not here" would say it was. */
function deletedEntryView(){return head('AN ENTRY','This entry was deleted.','Every word of it is still here, waiting in Recently deleted. Put it back there to open it again.')+'<a class="btn primary" href="#deleted">Recently deleted</a>';}
const goneOrMissing=id=>deletedEntries.some(e=>e.id===id)?deletedEntryView():notFound();
/** An entry that has left Recently deleted is no longer something Undo can speak for. */
function settleBatch(id){if(!deletedBatch)return;const ids=deletedBatch.ids.filter(x=>x!==id);deletedBatch=ids.length?{ids}:null;}

function deletedMessage(batch){const n=batch.ids.length;return n===1?'1 entry deleted.':n+' entries deleted.';}

/** What the status line says — about the list on screen, not the whole journal. */
function journalCountMessage(shown){const noun=n=>n===1?'entry':'entries';if(journalTab==='drafts')return shown+' unfinished '+(shown===1?'draft':'drafts')+' found.';const total=entries.length;if(journalTab==='all'&&!search.trim())return total+' saved '+noun(total)+' in your journal.';return 'Showing '+shown+' of '+total+' saved '+noun(total)+'.';}

function matchingDrafts(){const q=search.trim().toLowerCase();return drafts.filter(d=>!q||[d.form?.title,d.form?.notes,d.form?.reflection,d.form?.prayer].join(' ').toLowerCase().includes(q));}

function matchingEntries(){const q=search.trim().toLowerCase();const inTab=journalTab==='all'||journalTab==='drafts'?entries:entries.filter(e=>e.kind===journalTab);return sortEntries(inTab.filter(e=>!q||[e.title,e.notes,e.reflection,e.prayer,e.speaker,e.place,...e.scriptureRefs,...scriptureOf(e).references.map(r=>r.note),...e.links.map(l=>l?.url||''),...e.tags,e.sourceMaterial?.body,e.sourceMaterial?.church,topicSearchText(e),...e.anchors.map(anchorLabel)].join(' ').toLowerCase().includes(q)));}
/** One saved entry as a card, on the journal page and under a topic. */
function entryCard(e){
 /* While selecting, the card carries a checkbox and its heading stops being a
    link: a row that both opens an entry and ticks it is a row where the wrong
    one happens, and on a phone the two targets are millimetres apart. */
 if(selecting)return `<article class="entry-card"><label class="check"><input type="checkbox" data-action="toggle-entry" data-id="${esc(e.id)}" ${selected.has(e.id)?'checked':''}><span><strong>${esc(title(e))}</strong><small>${esc(KINDS[e.kind])} · ${esc(fmt(e.date))}</small></span></label></article>`;
 /*
   A card is a way back into an entry, not a reading of it.

   It used to be 250px tall on a phone — a pill, a date, a 24px title, the
   passage, the topics, a 150-character paragraph and two buttons — so the
   first one started 737px down an 844px screen and nothing else fitted. The
   owner's measure of 2026-12-31 is two entries without scrolling, the same as
   the app, so this is the app's card: title, one line of facts, one line of
   the entry, and the whole card opens it.

   "Edit" went with the buttons. The entry it opens has its own Edit, which is
   where somebody who has read it decides to change it.
 */
 const passage=(()=>{const t=passageTitleOf(mainAnchorOf(e),sectionsReady);return t?' \u00b7 '+t:'';})();
 const preview=esc((e.notes||e.reflection||e.prayer||e.sourceMaterial?.body||'').replace(/\s+/g,' ').trim());
 /* The topics stay on the card, on the same line as the rest of the facts:
    taking them off would be making the card smaller by making it say less. */
 const topicNames=topicIdsOf(e).map(id=>topicsById.get(id)?.name||id);
 return `<article class="entry-card"><a class="entry-open" href="#entry/${encodeURIComponent(e.id)}"><strong>${esc(title(e))}</strong><span class="entry-facts">${esc(KINDS[e.kind])} \u00b7 ${esc(fmt(e.date))}${esc(passage)}${topicNames.length?`<span class="entry-topics"> \u00b7 ${esc(topicNames.join(' \u00b7 '))}</span>`:''}</span>${preview?`<span class="entry-preview">${preview}</span>`:''}</a></article>`;}
// --- Topics: life met by Scripture --------------------------------------------
const passageCount=n=>`${n} passage${n===1?'':'s'}`;
function topicsStatus(){const n=searchTopics(topicFilter).length;return topicFilter.trim()?`${n} of ${topics.length} topics match.`:`Showing all ${topics.length} topics.`;}
function topicCards(){const hits=searchTopics(topicFilter);if(!hits.length)return `<div class="empty"><h2>No topic matches “${esc(topicFilter.trim())}”.</h2><p>Try a shorter word. The filter looks at topic names, their other names, and the line beside each passage.</p></div>`;return `<div class="topic-grid">${hits.map(({topic,matchedAlias})=>{const mine=entries.filter(e=>topicIdsOf(e).includes(topic.id)).length;return `<a class="topic-card" href="#topic/${encodeURIComponent(topic.id)}"><h2>${esc(topic.name)}</h2><p>${esc(topic.description)}</p><small>${passageCount(topic.refs.length)}${mine?` · <b>${mine} of your entries</b>`:''}${matchedAlias?` · also “${esc(matchedAlias)}”`:''}</small></a>`;}).join('')}</div>`;}
function topicsView(){return head('LIFE, MET BY SCRIPTURE','Topics','Money, grief, marriage, doubt, thankfulness. Each topic leads to the passages that speak to it, and to what you have written about it.')+`<div class="filters"><div class="field"><label for="topic-filter">Find a topic</label><input id="topic-filter" type="search" value="${esc(topicFilter)}" autocomplete="off" placeholder="A word for what you are facing…"></div></div><p id="topics-status" role="status" aria-live="polite" aria-atomic="true">${topicsStatus()}</p><div id="topics-list">${topicCards()}</div><p class="attribution">${esc(TOPICS_ATTRIBUTION)}</p>`;}
function topicView(id){const topic=topicsById.get(id);if(!topic)return head('A TOPIC TO FIND','This topic is not here.','There is no topic by that name in this edition.')+'<a class="btn primary" href="#topics">See all topics</a>';const mine=entries.filter(e=>topicIdsOf(e).includes(id));return head('TOPIC',esc(topic.name),esc(topic.description),`<a class="btn primary" href="#write/topic/${encodeURIComponent(id)}">Write about ${esc(topic.name)}</a>`)+`<p><a class="back-link" href="#topics"><span aria-hidden="true">←</span>&nbsp;All topics</a></p><section aria-labelledby="passages-heading"><h2 id="passages-heading">Passages</h2><p class="small-note">${passageCount(topic.refs.length)}, with a line on why each one is here. The text is the King James Version.</p><p id="passages-status" role="status" aria-live="polite" aria-atomic="true">Loading the passages…</p><ol class="passage-list">${topic.refs.map((ref,i)=>`<li class="passage-card" data-ref="${i}"><h3>${esc(refToString(ref))}</h3>${ref.note?`<p class="why">${esc(ref.note)}</p>`:''}<div class="verses" data-passage="${i}"><p class="pending">Loading the passage…</p></div></li>`).join('')}</ol></section><section aria-labelledby="mine-heading"><h2 id="mine-heading">Your entries on this topic</h2>${mine.length?`<div class="entry-list">${mine.map(entryCard).join('')}</div>`:`<div class="empty"><h3>Nothing written under ${esc(topic.name)} yet.</h3><p>An entry filed under this topic will appear here.</p><a class="btn small" href="#write/topic/${encodeURIComponent(id)}">Write about ${esc(topic.name)}</a></div>`}</section><p class="attribution">${esc(KJV_ATTRIBUTION)} ${esc(TOPICS_ATTRIBUTION)}</p>`;}
/*
 * Fill in the verses after the page is on screen. Each book is its own module,
 * imported on demand, so the topic's prose and references appear at once and
 * the text follows. A passage that cannot be loaded says so in its own place;
 * the reference above it still stands, because a curated reference must never
 * become a dead end. Writes are guarded by the route serial so a page the
 * reader has already left is never written into.
 */
async function loadTopicPassages(topic,serial){let failed=0;await Promise.all(topic.refs.map(async(ref,i)=>{let verses=null;try{verses=await loadPassage(ref);}catch{verses=null;}if(serial!==routeSerial)return;const box=document.querySelector(`.verses[data-passage="${i}"]`);if(!box)return;if(!verses||!verses.length){failed++;box.innerHTML='<p class="unavailable">The text of this passage could not be loaded. The reference above still stands.</p>';return;}box.innerHTML=versesHtml(verses);}));if(serial!==routeSerial)return;const status=document.querySelector('#passages-status');if(status)status.textContent=failed?`${topic.refs.length-failed} of ${topic.refs.length} passages loaded. ${failed} could not be loaded.`:`All ${topic.refs.length} passages loaded.`;}
/** Verses as reading text: superscript numbers, and a chapter mark only where a passage crosses one. */
function versesHtml(verses){const spans=verses[0].chapter!==verses[verses.length-1].chapter;let chapter=null;return verses.map(v=>{const mark=spans&&v.chapter!==chapter?`<span class="chapter-mark">Chapter ${v.chapter}</span>`:'';chapter=v.chapter;return `${mark}<p><sup>${v.number}</sup>${esc(v.text)}</p>`;}).join('');}
/*
 * The divisions, about a megabyte, fetched from the bundle the first time a
 * page needs them and remembered for the session. `sectionsReady` is the
 * synchronous view for renderers that can do something useful without them.
 */
async function sectionsLoaded(){sectionsReady=await loadSections();return sectionsReady;}
/** Turn a topic page's passage headings into links to the passage pages once the divisions are here. */
async function linkTopicPassages(topic,serial){let sections;try{sections=await sectionsLoaded();}catch{return;}if(serial!==routeSerial)return;topic.refs.forEach((ref,i)=>{const heading=document.querySelector(`.passage-card[data-ref="${i}"] h3`);const target=refSpanId(ref)||sections.segmentContaining(ref.book,ref.chapterStart,ref.verseStart)?.id;if(!heading||!target||heading.querySelector('a'))return;heading.innerHTML=`<a href="#bible/${esc(ref.book)}/${encodeURIComponent(target)}">${esc(heading.textContent)}</a>`;});}
// --- The Bible: every book broken into titled passages --------------------------
const countLabel=(n,one,many)=>`${n} ${n===1?one:many}`;
const bookNormalize=v=>String(v).toLowerCase().replace(/[^a-z0-9]/g,'');
/*
 * What was typed, read as a place. Only when a place was named, not merely a
 * book: "1 Samuel" is served by the list, one tap on the book.
 */
function typedReference(){const cleaned=bookFilter.trim().replace(/[.,]$/,'');return /\d\s*$/.test(cleaned)?parseReference(cleaned):null;}
/** The page that holds a verse. The book itself where no passage does, never a dead end. */
function placeHref(sections,{book,chapterStart,verseStart}){const segment=sections.segmentContaining(book,chapterStart,verseStart);return `#bible/${esc(book)}${segment?'/'+encodeURIComponent(segment.id):''}`;}
/** A link rather than a silent jump: it can be read out, opened in a new tab, and reached without pressing Enter. */
function goToReference(sections){const ref=typedReference();return ref?`<a class="btn primary" href="${placeHref(sections,ref)}">Go to ${esc(referenceLabel(ref))}</a>`:'';}
/** The books the box asks for. A reference names one, so the list agrees with the button above it. */
function matchingBooks(){const ref=typedReference();if(ref)return [booksById.get(ref.book)];const needle=bookNormalize(bookFilter);return needle?books.filter(b=>bookNormalize(b.name+' '+b.id).includes(needle)):books;}
function booksStatus(){if(!bookNormalize(bookFilter))return `Showing all ${books.length} books.`;return `${countLabel(matchingBooks().length,'book matches','books match')} “${esc(bookFilter.trim())}”.`;}
function bookLists(sections){const matched=matchingBooks();if(!matched.length)return `<div class="empty"><h2>No book matches “${esc(bookFilter.trim())}”.</h2><p>Try part of a book name, such as “john” or “1 sam”.</p></div>`;return [['OT','Old Testament'],['NT','New Testament']].map(([key,label])=>{const list=matched.filter(b=>b.testament===key);return list.length?`<section aria-labelledby="books-${key}"><h2 id="books-${key}">${label}</h2><ul class="book-list">${list.map(b=>`<li><a class="book-row" href="#bible/${esc(b.id)}"><span class="book-name">${esc(b.name)}</span><span class="sr-only">, </span><span class="book-facts">${countLabel(versification[b.id].length,'chapter','chapters')}, ${countLabel(sections.entryCountFor(b.id),'passage','passages')}</span></a></li>`).join('')}</ul></section>`:'';}).join('');}
/*
  Topics, at the top of the Bible, where somebody looking for them will be.

  The owner's layout of 2026-12-30 took Topics off the main navigation and put
  it inside the Bible: it is a way into Scripture rather than a place somebody
  heads straight for. "Inside the Bible" is only true if it can be seen on
  arrival, so this sits above the book list rather than below sixty-six rows,
  and `#topics` keeps working for anything that linked to it.
*/
function bibleView(sections){return head('EVERY BOOK, EVERY PASSAGE','The Bible','All 66 books in canonical order, each broken into titled passages. Open a book to read a passage in the King James Version and write about it.')+`<p class="topics-doorway"><a href="#topics">Scripture by topic <span aria-hidden="true">&rarr;</span></a><span class="small-note">Forty themes, each gathering the passages that speak to it.</span></p><div class="filters"><div class="field"><label for="book-filter">Find a book, or type a reference</label><input id="book-filter" type="search" value="${esc(bookFilter)}" autocomplete="off" enterkeyhint="go" aria-describedby="book-filter-hint"><span class="hint" id="book-filter-hint">A name like “John”, or a place like “John 3” or “1 Sam 17:4”.</span></div></div><p id="go-to-reference">${goToReference(sections)}</p><p id="books-status" role="status" aria-live="polite" aria-atomic="true">${booksStatus()}</p><div id="books-list">${bookLists(sections)}</div><p class="attribution">${esc(BSB_ATTRIBUTION)} ${esc(KJV_ATTRIBUTION)}</p>`;}
function bookView(sections,bookId){const book=booksById.get(bookId);const segments=book?sections.segmentsForBook(bookId):[];if(!book||!segments.length)return head('A BOOK TO FIND','That book is not here.',`There is no book called “${esc(bookId)}” in this edition.`)+'<a class="btn primary" href="#bible">All books</a>';const paragraphs=sections.introFor(bookId).split(/\n{2,}/).map(t=>t.trim()).filter(Boolean);const mine=entries.filter(e=>e.anchors.some(a=>a?.kind==='scripture'&&a.book===bookId));const counts=new Map(segments.map(s=>[s.id,entriesAnchoredTo(mine,segmentRef(s,bookId)).length]));const bookTopics=topicsForBook(bookId);
 return head(book.testament==='OT'?'OLD TESTAMENT':'NEW TESTAMENT',esc(book.name),`${countLabel(versification[bookId].length,'chapter','chapters')}, read as ${countLabel(segments.length,'passage','passages')}.`)+`<p><a class="back-link" href="#bible"><span aria-hidden="true">←</span>&nbsp;All books</a></p>${paragraphs.length?`<div class="prose intro-prose">${paragraphs.map(t=>`<p>${esc(t)}</p>`).join('')}</div>`:''}${bookTopics.length?`<section aria-labelledby="book-topics"><h2 id="book-topics" class="sheet-heading">Topics in ${esc(book.name)}</h2><ul class="chip-list">${bookTopics.map(t=>`<li><a class="chip" href="#topic/${encodeURIComponent(t.topic.id)}">${esc(t.topic.name)} · ${countLabel(t.passages,'passage','passages')}</a></li>`).join('')}</ul></section>`:''}<section aria-labelledby="chapters-heading"><h2 id="chapters-heading">Chapters <span class="count">(${countLabel(versification[bookId].length,'chapter','chapters')})</span></h2><ul class="chapter-list" aria-labelledby="chapters-heading">${versification[bookId].map((_,i)=>`<li><a href="${placeHref(sections,{book:bookId,chapterStart:i+1,verseStart:1})}" aria-label="${esc(book.name)} ${i+1}">${i+1}</a></li>`).join('')}</ul></section><section aria-labelledby="passages-heading"><h2 id="passages-heading">Passages <span class="count">(${countLabel(segments.length,'passage','passages')})</span></h2><p id="book-status" role="status" aria-live="polite" aria-atomic="true">${mine.length?`${countLabel(mine.length,'entry','entries')} of yours in ${esc(book.name)}.`:`Nothing of yours in ${esc(book.name)} yet.`}</p><ul class="passage-rows">${segments.map(s=>{const t=segmentTitle(s),n=counts.get(s.id)||0;return `<li><a class="passage-row${s.kind==='uncovered'?' untitled':''}" href="#bible/${esc(bookId)}/${encodeURIComponent(s.id)}"><span class="passage-title">${esc(t)}</span>${t!==s.ref?`<span class="sr-only">, </span><span class="passage-ref">${esc(s.ref)}</span>`:''}${s.kind==='uncovered'?`<span class="sr-only">, </span><span class="passage-ref">${esc(UNCOVERED_NOTE)}</span>`:''}${n?`<span class="sr-only">, </span><span class="pill">${countLabel(n,'entry','entries')}</span>`:''}</a></li>`;}).join('')}</ul></section><p class="attribution">${esc(BSB_ATTRIBUTION)}${paragraphs.length?' '+esc(TOPICS_ATTRIBUTION):''}</p>`;}
/**
 * A verse range, as a segment the passage page can render.
 *
 * Segment ids and span ids are the same shape — `hebrews-11-1-6` — so a range
 * that is NOT one of the BSB headings can still be addressed the same way. A
 * topic's passage is exactly that case: Faith cites Hebrews 11:1-6, which no
 * single heading covers, and linking it to the heading that happens to hold
 * its first verse opened Hebrews 11:1-3 instead. The topic said one thing and
 * the page showed another.
 *
 * Returns undefined for anything that is not a real range in this book, so the
 * caller still falls through to the not-found page it had before.
 */
function spanSegment(bookId,id){
 const book=booksById.get(bookId),counts=versification[bookId];
 if(!book||!counts||typeof id!=='string')return undefined;
 const prefix=bookId+'-';
 if(!id.startsWith(prefix))return undefined;
 const nums=id.slice(prefix.length).split('-').map(Number);
 if(!nums.length||nums.some(n=>!Number.isInteger(n)||n<1))return undefined;
 let from,to;
 if(nums.length===3){from={chapter:nums[0],verse:nums[1]};to={chapter:nums[0],verse:nums[2]};}
 else if(nums.length===4){from={chapter:nums[0],verse:nums[1]};to={chapter:nums[2],verse:nums[3]};}
 else return undefined;
 const index=buildIndex(counts);
 const span=referenceSpan(index,{chapterStart:from.chapter,verseStart:from.verse,chapterEnd:to.chapter,verseEnd:to.verse});
 if(!span)return undefined;
 return {kind:'range',id,ref:formatSpan(index,book.name,span.start,span.end),chapterStart:from.chapter,verseStart:from.verse,chapterEnd:to.chapter,verseEnd:to.verse};
}
/** The span id for a reference, whatever parts of it were given. */
function refSpanId(ref){
 const counts=versification[ref.book];if(!counts)return undefined;
 const index=buildIndex(counts);
 const span=referenceSpan(index,ref);if(!span)return undefined;
 return spanId(ref.book,fromOrdinal(index,span.start),fromOrdinal(index,span.end));
}
function passageView(sections,bookId,segmentId){const book=booksById.get(bookId);const segment=book?(sections.findSegment(bookId,segmentId)||spanSegment(bookId,segmentId)):undefined;
 if(!book||!segment){const nearest=book?sections.nearestTo(bookId,segmentId):undefined;return head('A PASSAGE TO FIND','That passage is not here.',`There is no passage “${esc(segmentId)}” in ${esc(book?book.name:'that book')}. A heading’s id can change when the headings are re-read, but the Scripture it named has not gone anywhere.`)+(nearest?`<p><a class="btn primary" href="#bible/${esc(bookId)}/${encodeURIComponent(nearest.id)}">Read ${esc(segmentTitle(nearest))}, which contains it</a></p>`:'')+`<p><a class="btn" href="${book?'#bible/'+esc(bookId):'#bible'}">${book?'All of '+esc(book.name):'All books'}</a></p>`;}
 const all=sections.segmentsForBook(bookId),at=all.indexOf(segment),previous=at>=0?all[at-1]:undefined,next=at>=0?all[at+1]:undefined;const ref=segmentRef(segment,bookId),title=segmentTitle(segment),reference=refToString(ref);const touches=topicsForSpan(bookId,ref.chapterStart,ref.verseStart,ref.chapterEnd,ref.verseEnd);const mine=entriesAnchoredTo(entries.filter(e=>e.anchors.some(a=>a?.kind==='scripture'&&a.book===bookId)),ref);const writeHref=`#write/passage/${esc(bookId)}/${encodeURIComponent(segment.id)}`;
 return head(esc(book.name).toUpperCase(),esc(title),title===reference?(segment.kind==='uncovered'?esc(UNCOVERED_NOTE):`A passage of ${esc(book.name)}.`):esc(reference),`<a class="btn primary" href="${writeHref}">Write about this passage</a>`)+`<p><a class="back-link" href="#bible/${esc(bookId)}"><span aria-hidden="true">←</span>&nbsp;All of ${esc(book.name)}</a></p>${touches.length?`<ul class="chip-list" aria-label="Topics touching this passage">${touches.map(t=>`<li><a class="chip" href="#topic/${encodeURIComponent(t.topic.id)}">${esc(t.topic.name)}</a></li>`).join('')}</ul>`:''}<article class="writing-sheet passage-text" aria-labelledby="text-heading"><h2 id="text-heading" class="sheet-heading">${esc(reference)} <span class="version">King James Version</span></h2><p id="passage-status" role="status" aria-live="polite" aria-atomic="true">Loading the passage…</p><div class="verses" id="passage-verses"></div></article><section aria-labelledby="mine-heading"><h2 id="mine-heading">Your entries on this passage</h2>${mine.length?`<div class="entry-list">${mine.map(entryCard).join('')}</div>`:`<div class="empty"><h3>Nothing written on ${esc(reference)} yet.</h3><p>An entry filed under this passage will appear here.</p><a class="btn small" href="${writeHref}">Write about this passage</a></div>`}</section><nav aria-label="Passages in ${esc(book.name)}" class="passage-nav">${previous?`<a href="#bible/${esc(bookId)}/${encodeURIComponent(previous.id)}" rel="prev"><span class="eyebrow">Previous</span>${esc(segmentTitle(previous))}</a>`:'<span></span>'}<a href="#bible/${esc(bookId)}" class="middle">All of ${esc(book.name)}</a>${next?`<a href="#bible/${esc(bookId)}/${encodeURIComponent(next.id)}" rel="next" class="next"><span class="eyebrow">Next</span>${esc(segmentTitle(next))}</a>`:'<span></span>'}</nav><p class="attribution">${esc(KJV_ATTRIBUTION)} ${esc(BSB_ATTRIBUTION)}</p>`;}
/** The text of one passage, filled in after the page is on screen. A reference that resolves to nothing says so; the page still stands and can still be written about. */
async function loadPassageText(ref,serial){let verses;try{verses=await loadPassage(ref);}catch{verses=[];}if(serial!==routeSerial)return;const box=document.querySelector('#passage-verses'),status=document.querySelector('#passage-status');if(!box||!status)return;if(!verses.length){box.innerHTML='';status.textContent=`${refToString(ref)} did not resolve to any verses in the King James text on this device. You can still write about it.`;return;}status.textContent=`${countLabel(verses.length,'verse','verses')}.`;box.innerHTML=versesHtml(verses);}
function topicChips(ids){return ids.length?ids.map(id=>{const name=topicsById.get(id)?.name||id;return `<li><span class="chip">${esc(name)}<button type="button" class="remove" data-action="remove-topic" data-id="${esc(id)}" aria-label="Remove topic ${esc(name)}"><span aria-hidden="true">✕</span></button></span></li>`;}).join(''):'<li class="small-note" id="no-topics">No topics yet.</li>';}
function renderTopicChips(){const list=document.querySelector('#topic-chips');if(list)list.innerHTML=topicChips(editor.topicIds);}
function updateSearch(){const results=document.querySelector('#journal-results');if(!results)return;results.innerHTML=journalResults();const shown=journalTab==='drafts'?matchingDrafts():matchingEntries();document.querySelector('#search-status').textContent=journalCountMessage(shown.length);}
function journalResults(){if(journalTab==='drafts'){const shown=matchingDrafts();if(!shown.length)return `<div class="empty"><h2>${drafts.length?'No drafts match this search.':'Nothing unfinished.'}</h2><p>${drafts.length?'Try a different word.':'A page you start and leave will wait for you here.'}</p></div>`;return `<section class="draft-list">${shown.map(draftRow).join('')}</section>`;}
 const shown=matchingEntries();
 if(!shown.length){const inTab=inTabCount();
  /* "Nothing matches" is not "nothing written". An unexplained empty list
     reads as a lost journal, so the number the tab actually holds is said. */
  if(!entries.length)return `<div class="empty"><h2>There is room for your first entry.</h2><p>Write a few lines, or bring a journal file from your app.</p>${newButton()}</div>`;
  return `<div class="empty"><h2>Nothing here matches.</h2><p>${inTab?'None of your '+inTab+' '+(journalTab==='all'?(inTab===1?'entry':'entries'):(inTab===1?KIND_COUNTS[journalTab].one:KIND_COUNTS[journalTab].many))+' '+(inTab===1?'matches':'match')+' those words.':'You have not written any '+(journalTab==='all'?'entries':KIND_COUNTS[journalTab].many)+' yet.'}</p><button class="btn small" data-action="show-everything">Show everything</button></div>`;}
 return `<div class="entry-list">${shown.map(entryCard).join('')}</div>`;}
/**
 * Fields that belong to a sermon — shown for a sermon, and wherever they
 * already hold something.
 *
 * A prayer does not have a speaker or a series, and offering those boxes on
 * every entry made the sheet longer than the writing. But hiding a field that
 * HAS something in it would be worse than clutter: it would put a person's
 * words out of reach, and `collectEntry` would then have no form value to read
 * for them. So content always wins over tidiness.
 */
function sermonFields(e){
 const sermon=e.kind==='sermon';
 return {
  speaker:sermon||!!e.speaker,
  series:sermon||!!e.sermonSeries,
  provided:sermon||!!e.sourceMaterial,
 };
}

/** The box a kind is actually about, and the one the cursor goes to. */
function mainBoxOf(kind){return kind==='prayer'?'prayer':kind==='reflection'?'reflection':'notes';}

/** Helper text that fits the kind — no "What was taught" above a prayer. */
function boxHint(field,kind){
 if(field==='notes')return kind==='sermon'?'What was taught, or what you noticed.':'Anything else you want to keep.';
 if(field==='reflection')return 'What this means in your own life.';
 return 'Your words, as you choose to write them.';
}

/**
 * Which fields a kind puts on the sheet, and which wait behind "Add more".
 *
 * A prayer is one box and a few facts. Offering a speaker, a sermon series,
 * reference notes and three prose boxes to somebody who sat down to pray made
 * the sheet longer than the writing, and buried the one box they came for
 * under everything they did not.
 *
 * Two rules override the kind, in this order, and they are the reason this is
 * a function with its own tests rather than a few ternaries in the markup:
 *
 *   1. A FIELD HOLDING WORDS ALWAYS SHOWS. Kinds change. Somebody writes a
 *      sermon note, fills in the speaker, then decides it was a reflection —
 *      and that name must not vanish from the screen while staying in the
 *      file, which is how a person comes to believe their writing was lost.
 *   2. "Add more" shows everything. One button, not a field-by-field reveal.
 *
 * Nothing here decides what is SAVED. `collectEntry` reads the form and keeps
 * the stored value for any field the form does not carry, so a hidden box
 * never writes a blank over somebody's words.
 */
function fieldPlan(e,expanded){
 const simple=e.kind==='prayer'||e.kind==='reflection';
 const sermonish=sermonFields(e);
 const has=v=>typeof v==='string'?v.trim()!=='':Array.isArray(v)?v.length>0:!!v;
 const link=primaryLinkOf(e);
 const mainBox=mainBoxOf(e.kind);
 const extra=f=>!simple||expanded||f;
 return {
  mainBox,
  /* "Add more" means everything: on a prayer or a reflection the speaker and
     the series wait behind it rather than being withheld. They are still not
     offered up front, because a prayer has neither. */
  speaker:simple?(expanded||has(e.speaker)):sermonish.speaker,
  place:extra(has(e.place)),
  series:simple?(expanded||has(e.sermonSeries)):sermonish.series,
  tags:extra(has(e.tags)),
  link:extra(has(link&&link.url)),
  references:extra(editor.referenceRows.some(r=>has(r.reference)||has(r.note))),
  provided:sermonish.provided,
  notes:mainBox==='notes'||extra(has(e.notes)),
  reflection:mainBox==='reflection'||extra(has(e.reflection)),
  prayer:mainBox==='prayer'||extra(has(e.prayer)),
  /* The disclosure is the sermon's; the button is the other two kinds'. */
  simple,
 };
}
/**
 * Choose a book, then one of its passages, and fill a reference in.
 *
 * The app has had this since the beginning; the companion had a bare text box.
 * Somebody who knows the message was about the woman at the well should not
 * have to remember that it is John 4:1-26.
 *
 * Deliberately the SAME `segmentsForBook` the Bible page lists, including the
 * uncovered gaps between headings — leaving those out would make a passage
 * pickable everywhere on the site except here, and a reader who found
 * "Jesus and the Samaritan Woman" by browsing sees that same wording in this
 * list. Option text follows the app: the heading and its reference, or just
 * the reference where a span has no heading of its own.
 *
 * It never types for anybody. The only thing that writes into a field is the
 * confirm button, so a reference typed by hand — a verse range no heading
 * covers — survives opening and cancelling this untouched.
 */
/**
 * The heading a passage carries, looked up rather than stored.
 *
 * Picking "The Seventh Day — Genesis 2:1-3" used to keep only the reference:
 * the title vanished the moment it was chosen. The title is not ours to store
 * — it belongs to the Scripture divisions, which ship with the site and can be
 * re-read — so it is looked up from the anchor every time it is shown. The
 * saved entry and the export are unchanged.
 *
 * Returns '' when there is no heading to add, so callers can fall back to the
 * bare reference without repeating it twice.
 */
function passageTitleOf(anchor,sections){
 if(!anchor||anchor.kind!=='scripture'||!sections)return '';
 const reference=refToString(anchor);
 let segment;
 if(anchor.outlineEntryId)segment=sections.findSegment(anchor.book,anchor.outlineEntryId);
 if(!segment)segment=spanSegment(anchor.book,refSpanId(anchor)||'');
 if(!segment)return '';
 const title=segmentTitle(segment);
 return title&&title!==reference?`${title} — ${reference}`:'';
}
/** The scripture anchor this editor manages, if the entry has one. */
function mainAnchorOf(entry){
 return (entry.anchors||[]).find(a=>a?.kind==='scripture');
}
function passagePicker(targetId){
 const target=document.getElementById(targetId);
 if(!target)return;
 modal(`<h2>Choose a passage</h2>
<p class="small-note">Pick a book, then one of its passages. What you have typed is left alone unless you choose one.</p>
<div class="field"><label for="picker-book">Book</label><select id="picker-book"><option value="">Choose a book…</option>${books.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></div>
<div class="field"><label for="picker-passage">Passage</label><select id="picker-passage" disabled><option value="">Choose a book first</option></select></div>
<p id="picker-status" role="status" aria-live="polite" aria-atomic="true"></p>
<div class="dialog-actions"><button class="btn" data-dialog="cancel">Cancel</button><button class="btn primary" id="picker-use" disabled>Use this passage</button></div>`);

 const bookSelect=document.querySelector('#picker-book');
 const passageSelect=document.querySelector('#picker-passage');
 const useButton=document.querySelector('#picker-use');
 const status=document.querySelector('#picker-status');
 let segments=[];

 bookSelect.addEventListener('change',async()=>{
  const bookId=bookSelect.value;
  segments=[];useButton.disabled=true;
  if(!bookId){passageSelect.disabled=true;passageSelect.innerHTML='<option value="">Choose a book first</option>';status.textContent='';return;}
  passageSelect.disabled=true;passageSelect.innerHTML='<option value="">Loading passages…</option>';
  status.textContent='Loading the passages of '+(booksById.get(bookId)?.name||bookId)+'…';
  let sections;
  try{sections=await sectionsLoaded();}catch{
   status.textContent='The passage list could not be loaded. You can still type a reference by hand.';
   passageSelect.innerHTML='<option value="">Unavailable</option>';return;}
  if(bookSelect.value!==bookId)return;
  segments=sections.segmentsForBook(bookId);
  passageSelect.innerHTML='<option value="">Choose a passage…</option>'+segments.map(seg=>{
   const reference=refToString(segmentRef(seg,bookId)),title=segmentTitle(seg);
   return `<option value="${esc(seg.id)}">${esc(title&&title!==reference?`${title} — ${reference}`:reference)}</option>`;
  }).join('');
  passageSelect.disabled=false;
  status.textContent=countLabel(segments.length,'passage','passages')+' in '+(booksById.get(bookId)?.name||bookId)+'.';
  passageSelect.focus();
 });

 passageSelect.addEventListener('change',()=>{useButton.disabled=!passageSelect.value;});

 useButton.addEventListener('click',()=>{
  const segment=segments.find(seg=>seg.id===passageSelect.value);
  if(!segment)return;
  const bookId=bookSelect.value;
  const ref=segmentRef(segment,bookId);
  const reference=refToString(ref);
  closeDialog();
  /*
    Main Scripture is filed, not merely typed in.

    "Write about this passage" anchors the entry to the verse range and carries
    the heading's id alongside it. Picking has to do the same thing or the two
    routes produce different entries from the same choice: no "Filed under"
    line, no appearance on the passage's own page, and no heading to look up
    later. The range is what is stored; the heading id only ever rides on top.
  */
  if(targetId==='mainScripture'&&editor){
   const e=editor.entry;
   e.anchors=(e.anchors||[]).filter(a=>a?.kind!=='scripture');
   e.anchors.push(segment.kind==='outline'?{kind:'scripture',...ref,outlineEntryId:segment.id}:{kind:'scripture',...ref});
   editor.mainAnchorRef=reference;
  }
  // Writing it the way a person would, so the draft saves exactly as it does
  // for anything typed. Nothing else on the sheet is touched.
  target.value=reference;
  target.dispatchEvent(new Event('input',{bubbles:true}));
  if(targetId==='mainScripture'&&editor){
   const main=document.querySelector('#main');
   if(main){main.innerHTML=writeView();document.querySelector('#'+targetId)?.focus({preventScroll:true});}
  }else target.focus();
  toast(reference+' filled in. Nothing else was changed.');
 });
}
/*
  What this entry is about, in one row.

  The sheet carried a Main Scripture field, a "Choose a passage" button, a
  "Filed under" line, a Topics heading with a paragraph under it, a chip list
  and a topic select — all of them open, above the box somebody came to type
  in. Measured at 390x844: a prayer's box started 1193px down an 844px screen.

  The owner's rule of 2026-12-31 is one "Add passage" button beside one "Add
  topic", each opening its picker when asked, and whatever is chosen shown as a
  tag that can be removed. Nothing was taken away: the picker, the typed
  reference and the topic list are all inside.
*/
function aboutRow(e,main){
 const filed=(e.anchors||[]).filter(a=>a?.kind!=='topic').map(anchorLabel).filter(Boolean);
 /* The tag carries the passage's TITLE where there is one, which is the
    owner's decision of 2026-12-29 — "show title everywhere" — with the
    reference beside it, because the reference is what is actually stored. */
 const titled=passageTitleOf(mainAnchorOf(e),sectionsReady);
 const label=main.trim()?(titled&&titled!==main.trim()?`${titled} · ${main.trim()}`:main.trim()):'';
 const hasAny=Boolean(label)||filed.length>0||editor.topicIds.length>0;
 const tags=hasAny?[
  ...(label?[`<li class="chip passage-heading"><span>${esc(label)}</span><button type="button" class="chip-remove" data-action="clear-main-scripture" aria-label="Remove ${esc(label)}">✕</button></li>`]:[]),
  ...(!label?filed.map(each=>`<li class="chip"><span>${esc(each)}</span></li>`):[]),
  ...(editor.topicIds.length?[topicChips(editor.topicIds)]:[]),
 ].join(''):'';
 return `<h2 id="topics-heading" class="sheet-heading${tags?'':' sr-only'}">What this entry is about</h2>`
  +(tags?`<ul class="chip-list" id="topic-chips" aria-labelledby="topics-heading">${tags}</ul>`:`<ul class="chip-list" id="topic-chips" aria-labelledby="topics-heading" hidden></ul>`)
  +`<p class="about-actions"><button type="button" class="btn small" data-action="about-passage" aria-expanded="${aboutPanel==='passage'}" aria-controls="about-passage-panel">Add passage</button><button type="button" class="btn small" data-action="about-topic" aria-expanded="${aboutPanel==='topic'}" aria-controls="about-topic-panel">Add topic</button></p>`
  +(aboutPanel==='passage'?`<div class="about-panel" id="about-passage-panel" role="group" aria-label="Ways to find a passage">${field('mainScripture','Main Scripture',main,'text','By reference, e.g. John 15:1–8 — or choose one below.')}<p class="picker-row"><button type="button" class="btn small" data-action="pick-passage" data-target="mainScripture">Choose a passage<span class="sr-only"> for Main Scripture</span></button></p></div>`:'')
  +(aboutPanel==='topic'?`<div class="about-panel" id="about-topic-panel" role="group" aria-label="The topic list"><div class="field"><label for="topic-choice">Add a topic</label><select id="topic-choice" name="topic-choice"><option value="">Choose a topic…</option>${topics.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div><button type="button" class="btn small" data-action="add-topic">Add the chosen topic</button></div>`:'');
}

function writeView(){const e=editor.entry,{main}=scriptureOf(e),link=primaryLinkOf(e),moreLinks=Math.max(0,e.links.length-(link?1:0)),show=fieldPlan(e,writeExpanded);/* A heading and nothing else above the sheet: the eyebrow and the sentence
   under it were 90px of a phone screen that the writing box needed. */
 return `<div class="page-head tight"><h1>${editor.base?'Continue your entry':'Put it into words.'}</h1></div>`+editorStory()+`<div class="writing-layout"><form id="entry-form" class="writing-sheet"><p id="form-error" role="alert" tabindex="-1"></p><div class="field-grid two-up"><div class="field"><label for="kind">What are you writing?</label><select id="kind" name="kind">${kindChoices(e.kind).map(k=>`<option value="${k}" ${e.kind===k?'selected':''}>${KINDS[k]}</option>`).join('')}</select></div>${field('date','Date',e.date,'date')}</div>${field('title','A title for this entry',e.title)}${aboutRow(e,main)}
 ${/* Topics are not inside a closed section, on any kind: filing an entry
       under what it is about is part of writing it, not an extra. */''}
 <hr class="editor-divider">${show.provided?providedSection(e):''}
 ${/* The main box first, and the cursor in it: a prayer is one box and a few
       facts, and burying it under three others is how somebody loses the
       thing they sat down to write. */''}
 ${show.mainBox==='prayer'?textarea('prayer','My prayer',e.prayer,boxHint('prayer',e.kind),true):''}
 ${show.mainBox==='reflection'?textarea('reflection','My reflection',e.reflection,boxHint('reflection',e.kind),true):''}
 ${show.mainBox==='notes'&&show.notes?textarea('notes','My notes',e.notes,boxHint('notes',e.kind),true):''}
 ${show.simple?`<p class="spaced"><button type="button" class="btn small" data-action="write-expand" aria-expanded="${writeExpanded}">${writeExpanded?'Fewer fields':'Add more'}</button></p>`:''}
 ${show.mainBox!=='notes'&&show.notes?textarea('notes','My notes',e.notes,boxHint('notes',e.kind)):''}
 ${show.references?`<section class="reference-notes" aria-labelledby="reference-heading"><h2 id="reference-heading" class="sheet-heading">Reference notes</h2><p class="small-note">Other passages the message turned to, each with your own note on it.</p><div id="reference-list">${referenceList(editor.referenceRows)}</div><button type="button" class="btn small" data-action="add-reference">Add a reference</button></section>`:''}
 ${show.mainBox!=='reflection'&&show.reflection?textarea('reflection','My reflection',e.reflection,boxHint('reflection',e.kind)):''}
 ${show.mainBox!=='prayer'&&show.prayer?textarea('prayer','My prayer',e.prayer,boxHint('prayer',e.kind)):''} ${/* The optional facts sit after the writing, not before it.

       Speaker, place, series, tags and the link used to come between the
       sheet's own heading and the box somebody came to type in; on a phone
       that put a sermon's notes 1381px down an 844px screen. They are the
       same fields in the same order, read after the words rather than before
       them — which is also the order the app puts them in. */''}
 ${show.simple?(show.speaker||show.place||show.series||show.tags||show.link?`<div class="spaced">${show.link?`<div class="field-grid">${field('link',linkLabel(e.kind),link?.url||'','url','A recording, livestream, or the church’s page for this message. Optional.')}${field('linkTitle','What this link is',link?.capturedTitle||'','text','Recorded now, so this entry still says what it pointed to if the link dies.')}</div>`:''}<div class="field-grid">${show.speaker?field('speaker','Speaker',e.speaker):''}${show.place?field('place','Church or place',e.place):''}</div>${show.series?field('sermonSeries','Sermon series',e.sermonSeries):''}${show.tags?field('tags','Tags',e.tags.join(', '),'text','Separate tags with commas.'):''}</div>`:''):`<details ${e.speaker||e.place||e.sermonSeries||e.tags.length?'open':''}><summary>More details <span class="small-note">· ${[show.speaker?'speaker':'',' place',show.series?'series':'','tags','link'].filter(x=>x&&x.trim()).join(', ')}</span></summary><div class="spaced">${show.link?`<div class="field-grid">${field('link',linkLabel(e.kind),link?.url||'','url','A recording, livestream, or the church’s page for this message. Optional.')}${field('linkTitle','What this link is',link?.capturedTitle||'','text','Recorded now, so this entry still says what it pointed to if the link dies.')}</div>`:''}<div class="field-grid">${show.speaker?field('speaker','Speaker',e.speaker):''}${show.place?field('place','Church or place',e.place):''}</div>${show.series?field('sermonSeries','Sermon series',e.sermonSeries):''}${show.tags?field('tags','Tags',e.tags.join(', '),'text','Separate tags with commas.'):''}</div></details>`}<label class="check"><input type="checkbox" id="forDescendants" name="forDescendants" ${e.forDescendants?'checked':''}><span>Set this entry aside for those who come after me.</span></label><div class="savebar spaced"><span id="save-status" class="save-status" role="status" aria-live="polite" aria-atomic="true">${editor.draft?'Draft saved on this device':'Your draft will save as you write'}</span><button class="btn primary" type="submit">Save entry <span aria-hidden="true">✓</span></button></div></form><aside class="writing-aside"><div class="side-note"><div class="eyebrow">A QUIET REMINDER</div><h2>There is no perfect<br>way to begin.</h2><p>A sentence is enough. Write what you want to remember, in your own words.</p></div><div class="side-note"><h2>With you, on your device.</h2><p>Drafts save here as you write. Save your entry when you are ready to add it to your journal.</p><p>Keep a downloaded copy, too. Clearing site data can remove this writing.</p><button class="btn small" data-action="download-draft">Download this draft</button></div><div class="small-note">${e.anchors.some(a=>a?.kind!=='topic')?'Existing Scripture and book anchors are preserved when you save. ':''}${moreLinks?moreLinks+' more saved link'+(moreLinks===1?' is':'s are')+' preserved when you save. ':''}<a href="#transfer">Move saved entries to your app →</a></div>${editor.draft?'<button class="btn text small spaced" data-action="discard-draft">Discard this draft</button>':''}</aside></div>`;}
/*
 * Where an entry's story came from, and where it went. The app's words.
 *
 * An earlier entry that is not here is said to be missing rather than passed
 * over. Its title is not shown while it is deleted: deleted writing is shown in
 * one place. `edit` is the sheet, where the link can be taken off.
 */
function storyBox({link,later=[],removed=false,edit=false}){
 if(link===undefined&&!later.length)return '';
 const to=e=>`<a href="#entry/${encodeURIComponent(e.id)}">${esc(title(e))}</a>, ${esc(fmt(e.date))}`;
 let earlier='';
 if(link!==undefined){
  const e=entries.find(e=>e.id===link);
  if(e)earlier=(removed?'Once you save, this no longer continues ':'Continues ')+to(e);
  else if(deletedEntries.some(e=>e.id===link))earlier=(removed?'Once you save, this no longer continues an entry in ':'Continues an entry that was deleted. It is in ')+'<a href="#deleted">Recently deleted</a>'+(removed?'.':', and this link works again if you put it back.');
  else earlier=removed?'Once you save, the link to the missing entry is gone.':'Continues an earlier entry that is no longer in this journal.';
  earlier=`<div class="story-row"><p>${earlier}</p>${edit?`<button type="button" class="btn text small" data-action="toggle-story">${removed?'Keep the link':'Remove link'}</button>`:''}</div>`;
 }
 return `<div class="story-links" id="story-links">${earlier}${later.length===1?`<p>Continued in ${to(later[0])}</p>`:later.length?`<p>Continued in</p><ul>${later.map(e=>`<li>${to(e)}</li>`).join('')}</ul>`:''}</div>`;
}
/** The sheet's own box. A link just taken off is still named until a save makes that true. */
function editorStory(){const link=storyLink(editor.entry);return storyBox({link:link??editor.unlinked,removed:link===undefined,edit:true});}
/** The next chapter of an entry opens as the same kind, except after a sermon: only "Start sermon notes" starts those. */
const nextKind=kind=>kind==='sermon'?'reflection':kind;
function readEntry(id){const e=entries.find(e=>e.id===id);if(!e)return goneOrMissing(id);const {main,references}=scriptureOf(e),context=[e.speaker,e.place,e.sermonSeries].filter(Boolean);return head(esc(KINDS[e.kind]),esc(title(e)),esc(fmt(e.date)),`<a class="btn primary" href="#write/edit/${encodeURIComponent(e.id)}">Edit entry</a>`)+storyBox({link:storyLink(e),later:followUps(entries,e.id)})+`<article class="writing-sheet prose">${context.length?`<div class="detail-context">${context.map(esc).join(' · ')}</div>`:''}${main?`<p class="main-scripture"><span class="eyebrow">Main Scripture</span>${esc(passageTitleOf(mainAnchorOf(e),sectionsReady)||main)}</p>`:''}${e.anchors.some(anchorLabel)?`<ul class="chip-list" aria-label="Filed under">${e.anchors.map(a=>{const label=anchorLabel(a);if(!label)return '';if(a.kind==='topic')return `<li><a class="chip" href="#topic/${encodeURIComponent(a.topicId)}">${esc(label)}</a></li>`;if(a.kind==='book'&&booksById.has(a.book))return `<li><a class="chip" href="#bible/${esc(a.book)}">${esc(label)}</a></li>`;const segment=a.kind==='scripture'&&sectionsReady?sectionsReady.segmentContaining(a.book,a.chapterStart,a.verseStart):undefined;return segment?`<li><a class="chip" href="#bible/${esc(a.book)}/${encodeURIComponent(segment.id)}">${esc(label)}</a></li>`:`<li><span class="chip">${esc(label)}</span></li>`;}).join('')}</ul>`:''}${e.sourceMaterial?`<div class="provided"><h2>Provided notes</h2><small>${esc([e.sourceMaterial.church,e.sourceMaterial.speaker].filter(Boolean).join(' · '))}</small><pre>${esc(e.sourceMaterial.body)}</pre></div>`:''}${section('My notes',e.notes)}${references.length?`<section class="detail-section"><h2>Reference notes</h2>${references.map(r=>`<div class="reference-note"><strong>${esc(r.reference||'Reference')}</strong>${r.note?`<div class="detail-body">${esc(r.note)}</div>`:''}</div>`).join('')}</section>`:''}${section('My reflection',e.reflection)}${section('My prayer',e.prayer)}${e.links.length?`<section class="detail-section"><h2>Links</h2>${e.links.map(l=>{const href=safeHref(l.url);return `<p>${esc(l.label||l.capturedTitle||'Saved link')}<br>${href?`<a class="small-note" href="${esc(href)}" rel="noopener noreferrer">${esc(l.url)}</a>`:`<span class="small-note">${esc(l.url)}</span>`}</p>`;}).join('')}</section>`:''}${e.forDescendants?'<p class="small-note spaced">Set aside for those who come after you.</p>':''}<section class="detail-section"><h2>What happened next</h2><p>An answered prayer, a change of mind, the same thing years later. Write it as an entry of its own, and each will link to the other.</p><a class="btn small" href="#write/continue/${encodeURIComponent(e.id)}">Continue this story</a></section><div class="actions spaced"><a class="btn" href="#transfer/${encodeURIComponent(e.id)}">Move to my app</a><button class="btn" data-action="share-entry" data-id="${esc(e.id)}">Share this entry</button><button class="btn text danger" data-action="delete-entry" data-id="${esc(e.id)}">Delete entry</button></div></article>`;}
function transfer(selected){return head('YOUR WORDS GO WITH YOU','Move to My Life With Christ','Select your writing, review the file, then import it on the receiving device.')+`<div class="two-col"><section class="panel"><h2>1. Choose saved entries</h2><div class="field-grid">${field('transfer-from','From date','','date')}${field('transfer-to','Through date','','date')}</div><button class="btn small" data-action="select-dates">Select entries in this date range</button>${entries.length?`<label class="check spaced"><input type="checkbox" id="select-all" ${!selected?'checked':''}><span>Select all saved entries</span></label><div class="selection-list" tabindex="0" role="group" aria-label="Saved entries">${entries.map(e=>`<label class="check selection-row"><input type="checkbox" name="transfer-entry" value="${esc(e.id)}" ${!selected||selected===e.id?'checked':''}><span>${esc(title(e))}<small>${esc(KINDS[e.kind])} · ${esc(fmt(e.date))}</small></span></label>`).join('')}</div>`:'<p>Your saved entries will appear here.</p>'}<h2 class="spaced">2. Choose unfinished drafts separately</h2>${drafts.length?`<label class="check"><input type="checkbox" id="include-drafts"><span>Select all unfinished drafts</span></label><div class="selection-list" tabindex="0" role="group" aria-label="Unfinished drafts">${drafts.map(d=>`<label class="check selection-row"><input type="checkbox" name="transfer-draft" value="${esc(d.id)}"><span>${esc(d.form.title||'Untitled draft')}<small>Unfinished ${esc(KINDS[d.form.kind]||'entry')} · ${esc(fmt(d.form.date))}</small></span></label>`).join('')}</div>`:'<p>No unfinished drafts on this device.</p>'}<p class="notice">This full-fidelity transfer includes all content fields in each selected item, including personal reflections and prayers. Drafts stay unfinished. For a shareable copy with fewer fields, open an entry and choose “Share this entry.”</p><h2>3. Review and choose a file</h2><p class="small-note">A file supports up to 5,000 entries and 5,000 drafts, within 16 MiB for JSON or 11 MiB of journal content for a protected transfer. Split larger journals into clearly labelled selections and retain the original full archive.</p><div class="actions"><button class="btn primary" data-action="export-app" ${!entries.length&&!drafts.length?'disabled':''}>Review plain file</button><button class="btn" data-action="export-protected" ${!entries.length&&!drafts.length?'disabled':''}>Review password-protected file</button><button class="btn" data-action="export-readable" ${!entries.length?'disabled':''}>Share selected entries</button></div><p class="small-note spaced" id="last-export">${exportStatus()}</p></section><aside class="panel soft"><h2>Finish on the receiving device</h2><ol class="steps"><li><strong>Check your download</strong>The browser offers a file. This does not confirm that it was saved or received by the app.</li><li><strong>Move the file privately</strong>iPhone/iPad: use Files or AirDrop. Android: use Downloads or a USB cable. Desktop: copy the file with a method you trust. Keep personal files out of public URLs and QR codes.</li><li><strong>Open My Life With Christ</strong>Open Your journal → Journal file to read and choose the file. Use an app build that supports protected transfers to open .lwc files. This feature is being prepared in review code and may not be in your installed build. Other builds can import plain journal JSON. OS tap/Open In and share-to-app routes are for church handouts, not this journal import. Keep your password separately.</li><li><strong>Review before importing</strong>Review duplicates and changed entries. Keep changed writing as separate copies when offered, preserving both versions.</li><li><strong>Check the import receipt</strong>The receiving app reports what it saved or skipped. Open an entry and unfinished draft there before removing any original.</li></ol><h3>Older installed app?</h3><p class="small-note">Unlock the protected file in this companion, then prepare a plain JSON transfer. The plain file is readable by anyone who has it. Compatibility with a specific phone build still needs checking.</p><a class="btn" href="#privacy">Backup &amp; Export</a></aside></div>`;}
function exportStatus(){const saved=settings.find(s=>s.id==='last-export');if(!saved)return 'No download has been recorded here. Browser storage is not a backup.';const value=saved.value,at=typeof value==='string'?value:value.at;return 'Last download offered: '+esc(new Date(at).toLocaleString())+(value?.entries!==undefined?' · '+value.entries+' entries and '+value.drafts+' drafts'+(value.metadataMaps?' and '+value.metadataMaps+' journal metadata records':''):'')+'. Saving the file and restoring an external copy have not been verified.';}
function transferReview(out){return `${out.filter?'<p class="notice">This selection excludes journal-wide metadata because it may refer to unselected private writing. Metadata within each selected entry and draft is preserved. Use a full backup to preserve the whole journal.</p>':importEnvelopeMetadata(out).length?`<p class="notice">This full journal file includes journal-wide metadata as well as the records below.</p><details class="review-card"><summary>Review all journal-wide metadata</summary><pre>${esc(JSON.stringify(importEnvelopeMetadata(out),null,2))}</pre></details>`:''}<p>${out.entries.length} saved entries · ${(out.drafts||[]).length} unfinished drafts${out.recentlyDeleted?' · '+out.recentlyDeleted.length+' recently deleted':''}</p><div class="selection-list">${out.entries.map(e=>`<details class="review-card"><summary>${esc(title(e))} · ${esc(fmt(e.date))}</summary>${['notes','reflection','prayer'].map(k=>e[k]?`<h3>${esc(k)}</h3><pre>${esc(e[k])}</pre>`:'').join('')}${scriptureOf(e).references.some(r=>r.note)?`<h3>Reference notes</h3><pre>${esc(scriptureOf(e).references.map(r=>r.reference+(r.note?' — '+r.note:'')).join('\n'))}</pre>`:''}${e.sourceMaterial?`<h3>Provided notes</h3><pre>${esc(e.sourceMaterial.body)}</pre>`:''}<p class="small-note">IDs, dates, Scripture, links, tags, provenance, and unknown fields are preserved.</p><details><summary>Full record and metadata</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details></details>`).join('')}${(out.drafts||[]).map(d=>`<details class="review-card"><summary>Unfinished: ${esc(d.form.title||'Untitled draft')}</summary>${['notes','reflection','prayer'].map(k=>d.form[k]?`<h3>${esc(k)}</h3><pre>${esc(d.form[k])}</pre>`:'').join('')}<details><summary>Full unfinished record and metadata</summary><pre>${esc(JSON.stringify(d,null,2))}</pre></details></details>`).join('')}${deletedReview(out.recentlyDeleted||[])}</div>`;}
/** Deleted entries in a file, listed apart and labelled, wherever a file is reviewed. */
function deletedReview(list){return list.map(e=>`<details class="review-card"><summary>Recently deleted: ${esc(title(e))} · ${esc(fmt(e.date))}</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details>`).join('');}
function receiptText(r){return `${r.entriesAdded} entries saved (${r.entryCopies} separate copies); ${r.entriesSkipped} entries skipped. ${r.draftsAdded} unfinished drafts saved (${r.draftCopies} separate copies); ${r.draftsSkipped} drafts skipped. Existing writing was preserved.${r.entriesReturned?' '+countLabel(r.entriesReturned,'entry','entries')+' you had deleted came back.':''}${r.recentlyDeletedAdded?' '+countLabel(r.recentlyDeletedAdded,'deleted entry','deleted entries')+' added to Recently deleted, not to your journal.':''}${r.linksRefused?' '+countLabel(r.linksRefused,'entry continues','entries continue')+' a story that would lead back to itself, so '+(r.linksRefused===1?'that link was':'those links were')+' left off. The writing is kept.':''}${r.metadataMapsAdded?' '+r.metadataMapsAdded+' journal metadata records preserved.':''}`;}
function importView(){return head('MAKE ROOM FOR WHAT YOU HAVE','Bring in notes','Open a journal export, your own notes, or a church’s Sermon Pack. Review everything before saving.')+`<div class="two-col"><section><p id="form-error" role="alert" tabindex="-1"></p><div class="dropzone"><div class="symbol" aria-hidden="true">↓</div><h2>Your writing, welcomed here.</h2><p>Journal JSON or ZIP · Protected .lwc files<br>Your own plain text or Markdown notes</p><button class="btn primary" data-action="pick-journal">Choose my file</button></div><div class="panel spaced"><h2>Notes from your church?</h2><p class="small-note">A Sermon Pack, or a .txt or .md file of the notes, goes into “Provided notes.” Your personal notes, reflection, and prayer begin empty. You can also paste notes straight into an entry while you write.</p><button class="btn" data-action="pick-sermon">Import church notes</button></div>${review?reviewView():''}</section><aside class="panel soft"><h2>Always your decision.</h2><p class="small-note">Files are read on this device. You will see what was found before anything is added to your writing.</p><p class="small-note">Identical entries are skipped. If an entry has changed, you can keep the incoming version as a separate copy. Your existing entry stays intact.</p><hr class="rule"><h3>Coming from the phone app?</h3><p class="small-note">Use its exported ZIP archive, or the data/journey.json file inside it. Both carry the same journal record.</p><h3>Have a PDF or Word document?</h3><p class="small-note">Use the installed app’s document importer for those formats. This companion currently opens text, Markdown, structured sermon notes, and journal files.</p></aside></div>`;}
function reviewView(){if(review.type==='pack-draft')return `<section class="panel spaced" id="import-review"><h2>Restore this church draft?</h2><h3>${esc(review.raw.title||'Untitled church draft')}</h3><p>This creates a separate draft in the Sermon Pack builder. Your personal journal and existing outlines remain unchanged. Only supported public v1 fields are restored; unknown file fields are excluded.</p><details open><summary>Review restored outline and fields</summary><pre>${esc(JSON.stringify(review.raw,null,2))}</pre></details><p>An unfinished outline can be recovered here. It must pass validation before you download a publishable Sermon Pack.</p><div class="actions"><button class="btn primary" data-action="confirm-pack-draft">Restore as a new church draft</button><button class="btn" data-action="cancel-import">Cancel</button></div></section>`;if(review.type==='provided')return `<section class="panel spaced" id="import-review"><span class="pill gold">PROVIDED NOTES</span><h2 class="spaced">${esc(review.material.filename)}</h2><p class="small-note">Text read from the file on this device. No church or speaker is recorded unless a file states one.</p><div class="review-card"><pre>${esc(review.material.body)}</pre></div><p class="small-note">This will start a new sermon entry. Your own notes, reflection, and prayer will be empty.</p><div class="actions"><button class="btn primary" data-action="confirm-provided">Start my entry with these notes</button><button class="btn" data-action="cancel-import">Cancel</button></div></section>`;if(review.type==='sermon')return `<section class="panel spaced" id="import-review"><span class="pill gold">PROVIDED NOTES</span><h2 class="spaced">${esc(review.raw.title||'Sermon notes')}</h2><p class="small-note">${esc([review.raw.church,review.raw.speaker,review.raw.date].filter(Boolean).join(' · '))}</p><div class="review-card"><pre>${esc(review.raw.bodyMarkdown)}</pre></div><p class="small-note">The church and speaker names are claims in the file, not verified identities. This will start a new draft. Your own notes, reflection, and prayer will be empty.</p><div class="actions"><button class="btn primary" data-action="confirm-sermon">Start my entry with these notes</button><button class="btn" data-action="cancel-import">Cancel</button></div></section>`;const draftPlan=db.planStoredImport(review.journey.drafts||[],[...drafts,...hiddenDrafts],'drafts'),draftChanges=draftPlan.filter(p=>p.status==='conflict').length;const {live:arriving,deleted:arrivingDeleted}=sortIncoming(review.journey),stored=[...entries,...deletedEntries],plan=db.planStoredImport(arriving,stored),deletedPlan=db.planStoredImport(arrivingDeleted,stored),returns=plan.filter(p=>p.status==='returns').length,n=plan.filter(p=>p.status==='new').length,c=[...plan,...deletedPlan].filter(p=>p.status==='conflict').length,du=plan.filter(p=>p.status==='duplicate').length;return `<section class="panel spaced" id="import-review"><div class="eyebrow">REVIEW BEFORE ADDING</div><h2>${arriving.length} entr${arriving.length===1?'y':'ies'} found</h2><p class="small-note">${n} new · ${du} identical · ${c} changed · ${(review.journey.drafts||[]).length} unfinished drafts</p>${returns?`<p class="notice">${countLabel(returns,'entry','entries')} you deleted here will come back into your journal.</p>`:''}${arrivingDeleted.length?`<div class="notice"><p>${countLabel(arrivingDeleted.length,'entry was','entries were')} in Recently deleted when this file was made. ${arrivingDeleted.length===1?'It comes':'They come'} back as deleted, under Recently deleted, for what is left of the ${RECENTLY_DELETED_DAYS} days, and will not appear in your journal.</p>${deletedReview(arrivingDeleted)}</div>`:''}${review.journey.filter?'<div class="notice">This file is a partial journal export.</div>':''}${importEnvelopeMetadata(review.journey).length?`<details class="review-card"><summary>${importEnvelopeMetadata(review.journey).length} journal metadata records will be preserved</summary><pre>${esc(JSON.stringify(importEnvelopeMetadata(review.journey),null,2))}</pre></details>`:''}<div class="selection-list" tabindex="0" role="group" aria-label="Entry import review">${plan.map(p=>`<div class="review-card"><span class="pill">${p.status==='conflict'?'Changed entry':p.status==='duplicate'?'Already here':p.status==='returns'?'Coming back':'New entry'}</span><h3 class="spaced">${esc(title(p.entry))}</h3><p class="small-note">${esc(fmt(p.entry.date))}</p><details><summary>Review all entry fields</summary><pre>${esc(JSON.stringify(p.entry,null,2))}</pre></details></div>`).join('')}</div>${draftPlan.map(p=>`<div class="review-card"><span class="pill">Unfinished draft · ${p.status==='duplicate'?'Already here':p.status==='conflict'?'Changed draft':'New draft'}</span><h3>${esc(p.entry.form.title||'Untitled draft')}</h3><details><summary>Review all unfinished draft fields</summary><pre>${esc(JSON.stringify(p.entry,null,2))}</pre></details></div>`).join('')}${c||draftChanges?'<label class="check"><input type="checkbox" id="keep-copies" checked><span>Keep changed entries and drafts as separate copies, preserving both versions.</span></label>':''}<div class="actions spaced"><button class="btn primary" data-action="confirm-import">Add to My Journal</button><button class="btn" data-action="cancel-import">Cancel</button></div></section>`;}
function packListContent(){return `<h2>Your pack drafts</h2>${packs.filter(p=>!p.template).map(p=>`<div class="pack-row"><strong>${esc(p.value.title||'Untitled Sermon Pack')}</strong><div class="actions"><button class="btn small" data-action="open-pack" data-id="${esc(p.id)}">Open</button><button class="btn small" data-action="delete-pack" data-id="${esc(p.id)}">Delete</button></div></div>`).join('')||'<p>No saved pack drafts yet. Start your outline above.</p>'}<div class="actions spaced"><button class="btn small" data-action="new-pack">Start another pack</button><button class="btn small" data-action="pick-pack-draft">Restore a church draft file</button></div><h2 class="spaced">Reusable templates</h2>${packs.filter(p=>p.template).map(p=>`<div class="pack-row"><strong>${esc(p.value.title||'Untitled template')}</strong><div class="actions"><button class="btn small" data-action="use-template" data-id="${esc(p.id)}">Use as new draft</button><button class="btn small" data-action="delete-pack" data-id="${esc(p.id)}">Delete</button></div></div>`).join('')||'<p>Save an outline as a template, then use a fresh copy each week.</p>'}`;}
function churchView(){const p=packEditor?.value||{format:SERMON_FORMAT,version:1,title:'',church:'',speaker:'',date:today(),scripture:[],bodyMarkdown:''};return head('FOR CHURCHES & PASTORS','Let the message travel.','Prepare an outline, preview what people receive, then publish the file on your church’s own website.')+`<div class="writing-layout"><div><form id="pack-form" class="writing-sheet"><p id="form-error" role="alert" tabindex="-1"></p>${field('pack-title','Sermon title',p.title)}<div class="field-grid">${field('pack-church','Church',p.church)}${field('pack-speaker','Speaker',p.speaker)}</div><div class="field-grid">${field('pack-date','Sermon date',p.date,'date')}${field('pack-scripture','Scripture references',(p.scripture||[]).join('; '),'text','Separate references with semicolons.')}</div>${textarea('pack-body','Provided notes',p.bodyMarkdown,'Add your outline, questions, and reuse permission. Use Scripture references for Bible passages.',true)}<div class="savebar"><span id="save-status" class="save-status" role="status" aria-live="polite" aria-atomic="true">${packEditor?'Pack draft saved on this device':'Your pack draft saves on this device'}</span><div class="actions"><button class="btn" data-action="preview-pack" type="button">Preview recipient’s notes</button><button class="btn primary" type="submit">Download Sermon Pack ↓</button></div></div><div class="actions spaced"><button class="btn small" data-action="save-template" type="button">Save reusable template</button><button class="btn small" data-action="download-pack-draft" type="button">Download draft recovery copy</button></div><p class="small-note spaced">Drafts and templates are stored separately from your personal journal. A journal backup does not include pastor drafts. Download a recovery copy of each outline you want to preserve.</p></form><section class="pack-list" id="pack-list">${packListContent()}</section></div><aside><div class="side-note"><h2>One outline.<br>Many personal stories.</h2><p>Your notes arrive under “Provided notes.” A reader’s own notes, reflection, and prayer begin empty.</p><p>Share only material your church has permission to distribute. A church name in a file is not verified identity.</p><div class="actions"><a class="btn small" href="publishing-guide.md" download>Download publishing guide</a><a class="btn small" href="example-sermon-notes.json" download>Download fictional example</a></div><a href="#format">Read the open format →</a></div><section class="panel"><div class="eyebrow">A QR FOR YOUR BULLETIN</div><h2>Make it easy to find.</h2><p class="small-note">Download the pack and upload it to your church website. Paste its existing public HTTPS file URL below. This generator does not upload the file or verify that the URL works.</p>${field('pack-url','Public pack download link','','url','Use only public church material, never a personal journal link.')}<button class="btn" data-action="make-qr">Create QR code</button><p id="qr-status" role="status" aria-live="polite" aria-atomic="true"></p><div id="qr-result"></div></section></aside></div>`;}
/*
  The ministry's own facts, and the one place the companion asks for anything.

  Copied from the app's `src/lib/ministry.ts`, which copied them from
  prayersealed.org/support.html. The Florida notice is reproduced verbatim,
  capitals and all: a solicitation disclosure that has been reworded for a
  narrow screen no longer says what the statute requires.
*/
const MINISTRY={
 name:'Prayer Sealed Ministries, Inc.',
 place:'Tallahassee, Florida',
 ein:'43-2201329',
 flDocument:'N26000013210',
 flRegistration:'CH85549',
 disclosure:'A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE WITHIN THE STATE. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.',
 helplineLabel:'1-800-HELP-FLA (435-7352)',
 helplineHref:'tel:+18004357352',
 fdacsLabel:'FDACS.gov',
 fdacsHref:'https://www.fdacs.gov/',
 giveLabel:'Give at prayersealed.org',
 giveUrl:'https://www.prayersealed.org/support.html#donate',
 deductible:'Contributions are tax deductible to the extent allowed by law.',
};

/* Said the same way on both pages that carry it, from one function. */
function supportBlock(){return `<p><a class="btn primary" href="${MINISTRY.giveUrl}" rel="noreferrer noopener">${esc(MINISTRY.giveLabel)}</a></p><p class="small-note">Giving happens on prayersealed.org, in your own browser. This page takes no payment and never sees your card. ${esc(MINISTRY.deductible)}</p><div class="disclosure"><p class="small-note"><strong>Florida charitable solicitation disclosure &middot; ${esc(MINISTRY.flRegistration)}</strong></p><p class="small-note">${esc(MINISTRY.disclosure)}</p><p class="small-note"><a href="${MINISTRY.helplineHref}">${esc(MINISTRY.helplineLabel)}</a> <span aria-hidden="true">&middot;</span> <a href="${MINISTRY.fdacsHref}" rel="noreferrer noopener">${esc(MINISTRY.fdacsLabel)}</a></p></div>`;}

function supportView(){return head('FREELY GIVEN','Support this ministry','The companion is free and always will be. If you would like to help keep it that way, you can give on our website.')+`<div class="prose"><p>My Life With Christ is a ministry of ${esc(MINISTRY.name)}, ${esc(MINISTRY.place)}. ${esc(MINISTRY.name)} is a 501(c)(3) public charity, EIN ${esc(MINISTRY.ein)}.</p>${supportBlock()}</div>`;}

function aboutView(){return head('WHAT THIS IS','About','A writing space that keeps your words on your own device, and hands them to the app you carry.')+`<div class="prose"><h2>What the companion is</h2><p>A comfortable place to write on a laptop, connected to the journal you keep in My Life With Christ. Everything you write here is stored in this browser, on this device. There is no account, and nothing is uploaded.</p><p>Because of that, the copy you download is the one you own. <a href="#transfer">Move it to the app</a> whenever you like, or keep a backup file of your own.</p><h2>Who makes it</h2><p>My Life With Christ is a ministry of ${esc(MINISTRY.name)}, ${esc(MINISTRY.place)}.</p><p>${esc(MINISTRY.name)} is a 501(c)(3) public charity, EIN ${esc(MINISTRY.ein)}.</p><p class="small-note">Florida document no. ${esc(MINISTRY.flDocument)}</p><h2>Where these words came from</h2><p class="small-note">${esc(BSB_ATTRIBUTION)} ${esc(KJV_ATTRIBUTION)}</p><h2>Support this ministry</h2><p>The companion is free and always will be. If you would like to help keep it that way, you can give on our website.</p>${supportBlock()}<h2>Reading more</h2><p><a href="#privacy">Backup &amp; Export</a> says how to take a copy, and what is kept where. <a href="privacy.html">The privacy policy</a> is the full document. <a href="#guide">How it works</a> walks through the companion itself.</p><p class="small-note">Web Companion &middot; First edition</p></div>`;}

/*
  Everything that is not one of the four places, on one page.

  It exists for the bottom bar's "More" tab: a tab has to lead somewhere a
  reader can arrive at, go back from, and link to. On a wide screen the same
  destinations are in the sidebar and nobody needs this page — which is why it
  is a plain list rather than a second home.
*/
/*
 * Check a backup without opening it.
 *
 * Restoring was the only way to find out whether a file was any good, which is
 * the worst moment to discover a download that stopped half way. Nothing here
 * reads or writes the journal: the file is read, described and forgotten when
 * the page is left.
 */
let checking=null,checkVersion=0;
function checkView(){return head('BEFORE YOU NEED IT','Check my backup','Open a backup file and see what is inside it. This never changes your journal, and never imports anything. It reads the file and tells you what it holds.')+`<section class="panel"><div class="field"><label for="check-file">Choose a backup to check</label><input id="check-file" type="file" accept=".zip,.json,.lwc,application/zip,application/json,application/octet-stream" aria-describedby="check-file-hint"><span class="hint" id="check-file-hint">A .zip archive, a journal .json file, or a password-protected .lwc transfer.</span></div></section><div id="check-result" tabindex="-1">${checkResult()}</div>`;}
function checkResult(){
 if(!checking)return `<div class="empty spaced"><h2>Nothing checked yet</h2><p>Choose a file above. If you have not made a backup yet, <a href="#privacy">Backup &amp; Export</a> is where one comes from.</p></div>`;
 if(checking.reading)return '<p class="spaced" role="status">Reading the backup…</p>';
 if(checking.locked)return `<form id="check-unlock" class="panel spaced"><h2>This transfer has a password</h2><p>It is used here only to open the file for this report. It is not stored and goes nowhere.</p>${field('check-password','Password','','password')}<p id="check-error" class="error-text" role="alert"></p><button class="btn primary" type="submit">Open it for checking</button></form>`;
 const r=checking.report,day=iso=>fmt(iso.slice(0,10)),fact=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`,list=(heading,items)=>items.length?`<h3 class="spaced">${heading}</h3><ul class="check-notes">${items.map(c=>`<li>${esc(c.message)}</li>`).join('')}</ul>`:'';
 return `<section class="panel spaced" aria-labelledby="check-verdict"><h2 id="check-verdict">${esc(backupVerdict(r))}</h2><p class="small-note">${esc(checking.name)}</p>${r.readable?`<dl class="check-facts">${fact('Format',r.format)}${fact('Written',r.exportedAt?day(r.exportedAt):'not recorded')}${fact('Entries',r.entryCount)}${fact('Unfinished drafts',r.draftCount)}${r.recentlyDeletedCount?fact('Recently deleted',r.recentlyDeletedCount):''}${r.earliest?fact('Covering',`${day(r.earliest)} to ${day(r.latest)}`):''}</dl>${r.byKind.length?`<p class="check-kinds">${r.byKind.map(k=>`<span class="pill">${KINDS[k.kind]}: ${k.count}</span>`).join(' ')}</p>`:''}${r.sample.length?`<h3 class="spaced" id="check-sample">A few of them</h3><ul class="check-sample" aria-labelledby="check-sample">${r.sample.map(s=>`<li><strong>${esc(s.title||'Untitled')}</strong><small>${KINDS[s.kind]} · ${esc(fmt(s.date))}</small></li>`).join('')}</ul>`:''}`:''}${list('What to know',r.concerns.filter(c=>c.serious))}${list('Also worth knowing',r.concerns.filter(c=>!c.serious))}<p class="small-note spaced">Nothing on this device was changed by this check.</p></section>`;
}
function showCheck(focus){const box=document.querySelector('#check-result');if(!box)return;box.innerHTML=checkResult();(focus?document.querySelector(focus):box)?.focus({preventScroll:true});}
async function checkFile(file){
 const version=++checkVersion;checking={reading:true};showCheck();let next;
 try{
  // Too large for this page is not a fault in the file, and must not read as one.
  if(file.size>MAX_BYTES)throw Error('This page checks files up to 16 MB and this one is larger. That does not mean anything is wrong with it: keep it, and check it in the app.');
  const bytes=new Uint8Array(await file.arrayBuffer()),isZip=bytes[0]===0x50&&bytes[1]===0x4b;let raw;
  if(!isZip){try{raw=parseJSON(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('This file is not a journal backup, or it is not all there.');}}
  if(raw?.format==='lwc-companion-protected'){validateProtected(raw);next={name:file.name,locked:raw};}
  else next={name:file.name,report:describeBackup(isZip?await readJournalFile(bytes):validateJourney(raw),isZip?'archive':'json')};
 }catch(cause){next={name:file.name,report:unreadableBackup(cause)};}
 // A slow read never replaces the answer about a file chosen later.
 if(version!==checkVersion)return;checking=next;showCheck(next.locked?'#check-password':undefined);
}
async function checkLocked(password){
 const version=++checkVersion,{locked,name}=checking;
 try{const journey=await unprotect(locked,password);if(version!==checkVersion)return;checking={name,report:describeBackup(journey,'protected')};showCheck();}
 catch(cause){if(version!==checkVersion)return;const box=document.querySelector('#check-error');if(box)box.textContent=errorMessage(cause);document.querySelector('#check-password')?.focus();}
}
function moreView(){const rows=[
 ['#transfer','⇄','Move to my app','Hand this writing to My Life With Christ on your phone.'],
 ['#import','↓','Bring in notes','Open a backup, a sermon pack, or notes from somewhere else.'],
 ['#deleted','↺','Recently deleted',`Entries you deleted wait here for ${RECENTLY_DELETED_DAYS} days.`],
 ['#church','♧','Sermon Pack builder','For churches: turn an outline into notes a congregation can carry.'],
 ['#privacy','◇','Backup &amp; Export','Download a copy of your journal — and what is kept, where, and what can remove it.'],
 ['#check','✓','Check my backup','See what is inside a backup file without opening it into your journal.'],
 ['#guide','◫','How it works','The companion, start to finish.'],
 ['#about','◉','About','What this is, and who makes it.'],
 ['#support','♥','Support this ministry','The companion is free. Giving happens on our website.'],
];
 return head('EVERYTHING ELSE','More','The rest of the companion. Your four main places are along the bottom.')+`<div class="more-list"><button type="button" class="more-row" data-action="backup-all"><span class="symbol" aria-hidden="true">↧</span><span><strong>Export journal backup</strong><small>Download everything you have written, as a file you keep.</small></span></button>${rows.map(([href,symbol,label,note])=>`<a class="more-row" href="${href}"><span class="symbol" aria-hidden="true">${symbol}</span><span><strong>${label}</strong><small>${note}</small></span></a>`).join('')}</div><p class="small-note spaced"><a href="#topics">Scripture by topic</a> lives inside <a href="#bible">The Bible</a>.</p>`;}

function guide(){return head('A SIMPLE COMPANION','Write here. Carry it with you.','A comfortable place for longer writing, connected to the journal you keep in My Life With Christ.')+`<div class="prose"><h2>Read the Bible</h2><p><a href="#bible">The Bible</a> lists all 66 books, each broken into the same titled passages the app uses: the section headings of the Berean Standard Bible, which were dedicated to the public domain in 2023. Open a passage to read it in the King James Version, see which topics touch it, and write about it; the entry is filed under that passage here and in the app.</p><h2>Scripture by topic</h2><p>The <a href="#topics">Topics</a> page holds the same ${topics.length} life topics as the app, each with the passages that speak to it and a line on why. The verses are shown in the King James Version, loaded one book at a time from this site; nothing is fetched from anywhere else. File an entry under a topic while you write, or start one from the topic’s page, and it appears there and in the app.</p><h2>For your own writing</h2><ol class="steps"><li><strong>Start a page</strong>Choose sermon, prayer, or reflection. Name the main Scripture, keep the sermon’s link, and add a note on each passage the message turned to. Drafts save on this device as you write.</li><li><strong>Save it to My Journal</strong>When you are ready, choose Save entry. Notes your church handed out can be imported from a file or pasted in, and stay under Provided notes; your own notes, reflection, and prayer stay in their own separate fields.</li><li><strong>Continue it later</strong>Some things take years to finish. On a saved entry, Continue this story starts a new entry that links back to it, and the earlier one shows what came after.</li><li><strong>Take it into your app</strong>Move to my app creates the journal JSON format the existing app imports. Transfer it to your phone, then preview and merge in the app.</li><li><strong>Keep a copy</strong><a href="#privacy">Backup &amp; Export</a> downloads everything in this browser as one file. Writing kept only in a browser is one cleared setting away from gone, so take a copy and keep it somewhere of your own.</li></ol><h2>For churches and pastors</h2><p>The <a href="#church">Sermon Pack builder</a> creates the version 1 sermon-notes file already supported by My Life With Christ. Place the downloaded file on your church website and make a QR code for that link. A reader downloads the file and opens it with the app’s provided-notes importer.</p><p>A church pack includes the sermon title, church, speaker, date, Scripture references, and provided notes. This edition is a text format; it does not embed PDF attachments.</p><h2>Files you can keep</h2><table class="format-table"><thead><tr><th>File</th><th>Open it with</th><th>What it contains</th></tr></thead><tbody><tr><td>Journal .json</td><td>The app or this companion</td><td>Selected entries and optional drafts, readable as text. Unencrypted.</td></tr><tr><td>Protected .lwc</td><td>This companion or a compatible updated app + your password</td><td>An encrypted journal transfer. Updated app builds can unlock it; older builds use the companion to unlock and export plain JSON.</td></tr><tr><td>Sermon Pack .json</td><td>The app’s provided-notes importer or this companion</td><td>Church material intended for distribution. Unencrypted.</td></tr><tr><td>Shared .txt or PDF</td><td>Anything that opens text or a PDF</td><td>What you ticked from one entry, under clearly labelled headings.</td></tr></tbody></table><h2>A companion, with a clear purpose</h2><p>Your browser and phone each keep their own copy. Moving a file is a deliberate transfer. After editing on both devices, review the versions before merging. This edition does not automatically synchronize them.</p><p><a href="#privacy">Learn about device storage and privacy →</a></p></div>`;}
function privacy(){const request=settings.find(s=>s.id==='persistence-request')?.value;return head('YOUR WORDS STAY WITH YOU','Backup &amp; Export','A public website. Your writing saved in this browser, on this device.')+`<div class="prose"><p class="notice">This page explains how your writing is stored here. The <strong>privacy policy</strong> for My Life With Christ &mdash; the app and this companion together &mdash; is a separate document: <a href="privacy.html">read the privacy policy</a>.</p><section class="panel"><h2>On this device</h2><p>${entries.length} saved entries · ${drafts.length} unfinished drafts · ${packs.filter(p=>!p.template).length} church pack drafts · ${packs.filter(p=>p.template).length} templates · ${metadataFromSettings(settings).length} journal metadata records${deletedEntries.length?` · ${deletedEntries.length} <a href="#deleted">recently deleted</a>`:''}</p><p>These live in this browser’s IndexedDB. A different browser, profile, device, or domain has separate storage. Browser storage is not a backup.</p><p id="persistence-result" role="status" aria-live="polite">Checking the browser’s persistent-storage report…</p><button class="btn" data-action="request-persistence">Request persistent storage</button><p class="small-note spaced">${request?'Last request recorded here: '+esc(new Date(request.at).toLocaleString())+'. The browser reported '+(request.granted?'granted':'not granted')+'.':'No persistent-storage request has been recorded here. Status may have changed outside this companion.'}</p></section><section class="spaced"><h2>Keep a portable backup</h2><p>${exportStatus()}</p><p>A journal backup keeps entries, drafts, metadata, and every personal field. Keep it in a safe place. A readable sharing copy may omit fields and cannot replace that backup. <strong>Sermon Pack drafts and templates are not included</strong> — they have their own backup in the <a href="#church">Sermon Pack builder</a>.</p><div class="actions"><button class="btn primary" data-action="backup-all">Export journal backup</button><a class="btn" href="#transfer">Choose entries and dates</a><a class="btn" href="#import">Restore a journal file</a><a class="btn" href="#check">Check my backup</a></div><ol class="steps spaced"><li><strong>Export a file</strong>Confirm the download exists. For protected transfers, keep the password separately.</li><li><strong>Check it</strong><a href="#check">Check my backup</a> shows what is inside a file, and whether anything is missing or damaged, without changing your journal.</li><li><strong>Keep the original</strong>Restoring adds new items and skips duplicates. Changed items can become separate copies. It does not replace your existing journal.</li></ol><p>For the enduring <strong>My Journey With Christ</strong> archive and printable book, import this journal into the installed app and use its preservation/export tools. The companion’s plain JSON remains the app’s established transfer format.</p></section><h2>Privacy and encryption</h2><p>Your notes are never uploaded. There is no account, no analytics, and no third-party requests of any kind: this page's content policy forbids outgoing connections entirely, and every script, style, font and image is served from this site. The host that serves the website receives the ordinary requests needed to deliver these files.</p><p>Local writing is not encrypted at rest. Someone with access to this unlocked browser profile may be able to read it. Native App Lock is an access control and is separate from backup encryption or synchronization.</p><p>A protected .lwc file uses your password locally. There is no password recovery. Encryption does not protect copies already unlocked or an untrusted device, and this implementation has not had an independent security review. Plain journal JSON and readable copies are unencrypted.</p><p><a href="privacy.html">The full privacy policy</a> covers the app and this companion together, including what the app does on a phone, which this page does not.</p><h2>If a save fails</h2><p>Keep this tab open. Download the current draft recovery copy before leaving or reloading. A local-save message confirms an IndexedDB transaction completed, not that another device received anything. Full storage and browser data clearing can cause loss without an external copy.</p><h2>Offline and changing domains</h2><p>An already loaded page can keep writing while offline, but this edition has no offline installation or service worker. Reloading offline is not guaranteed. Download a backup before updating or moving to another address.</p><p>This companion lives at journal.prayersealed.org. Browser storage never moves between addresses on its own, so if you wrote at an older address, export there and import here, and keep access to the old address until you have checked the import.</p><h2>Church QR codes</h2><p>QR codes contain only the public church-file URL you enter. They do not publish or upload anything. Never put private writing in a URL or QR code.</p><h2>Scripture text</h2><p>${esc(KJV_ATTRIBUTION)} The text is served from this site, one book at a time, and is never fetched from anywhere else. Its provenance is recorded in <a href="kjv/SOURCE.md">kjv/SOURCE.md</a>.</p><p>${esc(BSB_ATTRIBUTION)} The headings and their provenance are recorded in <a href="bsb/SOURCE.md">bsb/SOURCE.md</a>.</p><p>${esc(TOPICS_ATTRIBUTION)}</p></div>`;}
function formatView(){return head('OPEN & PORTABLE','The Sermon Pack format','A simple format a church can create and a reader can keep.')+`<div class="prose"><p>The current app already recognizes <code>my-life-with-christ-sermon-notes</code>, version <code>1</code>. This companion uses that exact format. “Sermon Pack” is the friendly name for a plain JSON file.</p><table class="format-table"><thead><tr><th>Field</th><th>Meaning</th></tr></thead><tbody><tr><td><code>format</code></td><td>Exactly <code>my-life-with-christ-sermon-notes</code></td></tr><tr><td><code>version</code></td><td>1</td></tr><tr><td><code>bodyMarkdown</code></td><td>Required, nonempty notes; up to 200,000 characters.</td></tr><tr><td><code>title, church, speaker</code></td><td>Optional plain text.</td></tr><tr><td><code>date</code></td><td>Optional YYYY-MM-DD calendar date.</td></tr><tr><td><code>scripture</code></td><td>Optional array of Scripture reference strings.</td></tr></tbody></table><p>The installed app accepts sermon files up to 8 MB. Unknown fields are ignored there; attachments, package identifiers, and revision tracking are not part of this version. Put permission or attribution wording in the provided notes so it travels visibly with the text.</p><div class="actions"><a class="btn primary" href="sermon-notes-format.md" download>Download the specification</a><a class="btn" href="example-sermon-notes.json" download>Download an example</a></div><h2>For church website developers</h2><p>Serve the JSON file over HTTPS with a stable download URL. A QR can link directly to that file. No account, callback, tracking pixel, or proprietary server is required. The reader explicitly chooses when to import it.</p><p>Provided notes always remain distinct from a person’s own notes, reflection, and prayer.</p><a class="btn" href="#church">Open the builder →</a></div>`;}
function notFound(){return head('A PAGE TO FIND','This entry is not here.','It may be saved on a different device or in another browser.')+'<a class="btn primary" href="#journal">Back to My Journal</a>';}
async function route(){const serial=++routeSerial;await saver.settledRead(refresh);if(serial!==routeSerial)return;if(saveError&&(editor||packEditor)){window.history.replaceState(null,'',currentHash||'#home');toast('Your latest writing could not be saved. Download a copy before leaving this page.');return;}const [page='home',a,b,c]=(location.hash.slice(1)||'home').split('/').map(s=>decodeURIComponent(s));editor=null;if(page!=='check'){checking=null;checkVersion++;}let html,trail=[];
 /*
  * Pages that ARE the divisions wait for them. A failure is said once, with
  * a way to try again, rather than rendered as an empty Bible.
  */
 const needsSections=page==='bible'||(page==='write'&&a==='passage')||(page==='entry'&&entries.find(e=>e.id===a)?.anchors.some(x=>x?.kind==='scripture'));
 if(needsSections){
  /* Say where the reader has arrived BEFORE waiting for the divisions.

     The await below can take a second on a first visit, and until it returns
     the previous page is still on screen — heading and all. Somebody who
     tapped The Bible from My Journal was left looking at "My Journal" while
     it loaded, which reads as a tap that did not work. Measured on the live
     site, 2026-12-31. The destination's own heading goes up first; the real
     page replaces it when the data arrives. */
  if(!sectionsReady){
   const waiting=page==='bible'?head('THE BIBLE','The Bible','Opening the passages each book divides into\u2026')
    :page==='write'?head('YOUR OWN WRITING','Put it into words.','Opening the passage you chose\u2026')
    :head('AN ENTRY',esc(entries.find(e=>e.id===a)?.title||'Your entry'),'Opening this entry\u2026');
   main.innerHTML=waiting;breadcrumbs(page);
  }
  try{await sectionsLoaded();}catch(e){if(page==='entry'){/* chips simply stay text */}else{if(serial!==routeSerial)return;main.innerHTML=head('THE BIBLE','The Scripture divisions could not be loaded.','The headings that divide each book into passages did not arrive. Your writing is untouched.')+`<p class="notice error">${esc(errorMessage(e))}</p><a class="btn primary" href="${esc(location.hash)}" data-action="retry-route">Try again</a>`;currentHash=location.hash;breadcrumbs(page);return;}}if(serial!==routeSerial)return;}
 if(page==='write'&&!a){
  /* `#write` with nothing after it is the CHOICE, not a sermon.

     It used to fall through to `newEntry(undefined)`, which defaults to
     'sermon' — so every "New entry" button produced sermon notes whatever it
     said. The kinds with their own route (#write/sermon and the rest) are
     untouched, and so is every link somebody bookmarked. */
  main.innerHTML=writeChoice();currentHash=location.hash;breadcrumbs(page);document.title='Write · My Life With Christ';main.focus({preventScroll:true});window.scrollTo?.(0,0);return;
 }
 if(page==='write'){
 let e,d,base,storedDraft;if(a==='edit'){base=entries.find(e=>e.id===b);if(!base){main.innerHTML=goneOrMissing(b);return;}d=drafts.find(d=>d.entryId===base.id);e=d?draftEntry(d,base):clone(base);}else if(a==='draft'){d=drafts.find(d=>d.id===b);if(!d){main.innerHTML=notFound();return;}base=d.entryId?entries.find(e=>e.id===d.entryId):undefined;e=draftEntry(d,base);if(d.entryId&&!base){/* Its entry was deleted, or never came with it. Saving under the old id would be refused as a clash with the deleted one, so these words become an entry of their own. */storedDraft=d;const {entryId:_gone,...loose}=d;d=loose;e.id=crypto.randomUUID();}}else if(a==='continue'){
  // Only something that is here to be continued: an address can be typed, and a page outlives a deletion.
  const earlier=entries.find(e=>e.id===b);if(!earlier){main.innerHTML=goneOrMissing(b);return;}e={...newEntry(nextKind(earlier.kind)),continues:earlier.id};}else if(a==='topic'){
  // "Write about Grief": a new entry already filed under the topic, as the app does it.
  if(!topicsById.has(b)){main.innerHTML=topicView(b);return;}e=withTopics(newEntry('reflection'),[b]);}else if(a==='passage'){
  // "Write about this passage": the entry is anchored to the passage's verse range, as the app anchors it. The heading's id rides along only as an enhancement.
  const segment=booksById.has(b)?(sectionsReady.findSegment(b,c??'')||spanSegment(b,c??'')):undefined;if(!segment){main.innerHTML=passageView(sectionsReady,b,c??'');return;}const ref=segmentRef(segment,b);e=withScripture(newEntry('reflection'),refToString(ref),[]);e.anchors=[segment.kind==='outline'?{kind:'scripture',...ref,outlineEntryId:segment.id}:{kind:'scripture',...ref}];}else e=newEntry(a);
 /* A fresh sheet starts folded: "Add more" is a choice about THIS entry. */
 e=liftStory(e);
 editor={entry:e,unlinked:base&&storyLink(base),draft:d,persistedDraft:d?clone(storedDraft||d):undefined,base:base?clone(base):undefined,referenceRows:scriptureOf(e).references,topicIds:topicIdsOf(e)};writeExpanded=false;twinWarned=false;html=writeView();
 }else if(page==='entry')html=readEntry(a);else if(page==='bible'){html=!a?bibleView(sectionsReady):!b?bookView(sectionsReady,a):passageView(sectionsReady,a,b);if(a)trail.push(['The Bible','#bible']);if(b&&booksById.has(a))trail.push([booksById.get(a).name,'#bible/'+a]);}else if(page==='topics')html=topicsView();else if(page==='topic')html=topicView(a);else if(page==='journal')html=journal();else if(page==='deleted')html=deletedView();else if(page==='transfer')html=transfer(a);else if(page==='import')html=importView();else if(page==='church'){if(!packEditor&&packs.some(p=>!p.template)){packEditor=clone(packs.find(p=>!p.template));packBase=clone(packEditor);}html=churchView();}else if(page==='guide')html=guide();else if(page==='privacy')html=privacy();else if(page==='check')html=checkView();else if(page==='about')html=aboutView();else if(page==='support')html=supportView();else if(page==='more')html=moreView();else if(page==='format')html=formatView();else html=home();
 if(serial!==routeSerial)return;main.innerHTML=html;currentHash=location.hash;const topicName=page==='topic'?topicsById.get(a)?.name:undefined;const bibleSegment=page==='bible'&&a&&b?sectionsReady.findSegment(a,b):undefined;const bibleLabel=page==='bible'?(bibleSegment?segmentTitle(bibleSegment):a?(booksById.get(a)?.name||'Book'):undefined):undefined;breadcrumbs(page,page==='entry'?title(entries.find(e=>e.id===a)||{}):topicName||bibleLabel,trail);document.title=(topicName||bibleLabel||navLabels[page]||'Home')+' · My Life With Christ';main.focus({preventScroll:true});if(page==='write'&&editor)document.querySelector('#'+mainBoxOf(editor.entry.kind))?.focus({preventScroll:true});if(page==='privacy')await refreshStorageStatus();if(page==='topic'&&topicsById.has(a)){void loadTopicPassages(topicsById.get(a),serial);void linkTopicPassages(topicsById.get(a),serial);}if(bibleSegment)void loadPassageText(segmentRef(bibleSegment,a),serial);window.scrollTo?.(0,0);
}
/* The words of an entry, for telling a second copy from a second entry.

   An unfinished draft outlives the sheet it came from: nothing stops somebody
   writing the same sermon again on a fresh sheet and then, later, continuing
   the draft from Home. Measured on 2026-12-31 \u2014 that is the one way the
   journal ends up holding one entry twice, and it is why this exists. Only
   the words are compared; a date or a tag that differs is a different entry,
   and an empty field equals a missing one. */
function sameWords(a,b){
 if(!a||!b||a.id===b.id||a.kind!==b.kind)return false;
 const text=e=>[e.title,e.notes,e.reflection,e.prayer].map(v=>(v||'').trim()).join('\u0000');
 const words=text(a);
 return words.replace(/\u0000/g,'').length>0&&words===text(b);
}
function collectEntry(){const form=document.querySelector('#entry-form');if(!form||!editor)return;const f=new FormData(form),e=editor.entry;/* Only what the form actually carries. A field hidden for this entry kind is
   absent from the FormData, and `f.get` would return null — writing '' would
   erase a speaker or a series the moment somebody changed the kind. */
 for(const k of ['kind','title','date','place','speaker','sermonSeries','notes','reflection','prayer'])if(f.has(k))e[k]=String(f.get(k)||'');
 /* Each of these follows the same rule as the loop above and used not to.

    `tags` read `f.get(...)||''` unguarded, so the moment the box was not on
    the sheet it wrote an empty list over somebody's tags. The reference rows
    were worse: they were rebuilt from the DOM every time, so a sheet without
    that section replaced every reference note with nothing. Neither mattered
    while every field was on every kind; both are live the moment one is not. */
 if(f.has('tags'))e.tags=String(f.get('tags')||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(form.querySelector('#forDescendants'))e.forDescendants=f.has('forDescendants');
 // Rows are kept as typed, empty ones included, so adding a second reference cannot throw away a first that has no text yet. The entry itself gets only the rows that say something.
 if(form.querySelector('[data-reference-row]')||form.querySelector('#reference-list'))editor.referenceRows=[...form.querySelectorAll('[data-reference-row]')].map(row=>({reference:row.querySelector('input').value,note:row.querySelector('textarea').value}));
 /*
   The main text comes from the field when the field is there, and from the
   entry when it is not.

   Main Scripture waits behind "Add passage" since 2026-12-31, so it is absent
   from the FormData whenever that picker is closed — which is most of the
   time. Reading `f.get` unguarded would hand `withScripture` an empty string
   and erase the passage the entry is filed under.

   Skipping the call instead is the other way to get it wrong: `withScripture`
   writes the reference notes as well, and those have their own section behind
   "Add more". The first version of this guard did exactly that and a
   reference note typed with the passage picker closed was never saved.
 */
 withScripture(e,f.has('mainScripture')?String(f.get('mainScripture')||''):scriptureOf(e).main,editor.referenceRows);
 if(f.has('link'))withPrimaryLink(e,String(f.get('link')||''),String(f.get('linkTitle')||''));
 /*
   A filing follows its reference, and is dropped when the reference changes.

   The anchor this editor set says "this entry is about Genesis 2:1-3". If
   somebody types something else over it, or empties the box, that is no longer
   true, and leaving the old heading and the old "Filed under" line behind
   would be worse than never having shown them. Only the anchor THIS editor put
   there is touched: an anchor that arrived with an import belongs to whoever
   made it.
 */
 if(f.has('mainScripture')&&editor.mainAnchorRef!==undefined&&String(f.get('mainScripture')||'').trim()!==editor.mainAnchorRef){
  e.anchors=(e.anchors||[]).filter(a=>a?.kind!=='scripture'||refToString(a)!==editor.mainAnchorRef);
  editor.mainAnchorRef=undefined;
 }
 // The chips are the topics; every other anchor on the entry is left exactly as it was.
 editor.topicIds=[...form.querySelectorAll('#topic-chips [data-action="remove-topic"]')].map(button=>button.dataset.id);
 withTopics(e,editor.topicIds);}
/* After a save that did not happen, put the words back where the message says
   they are. Returns whether storage really holds them; the wording below
   depends on the answer rather than assuming it. */
async function keepDraftAfterFailedSave(){
 if(!editor)return false;
 try{
  const d=entryDraft(editor.entry,editor.draft);
  if(editor.base)d.entryId=editor.base.id;
  const kept=await db.keepDraft(d,editor.persistedDraft);
  if(kept){editor.draft=d;editor.persistedDraft=clone(d);}
  return kept;
 }catch{return false;}
}
function persistDraft(){collectEntry();const d=entryDraft(editor.entry,editor.draft);if(editor.base)d.entryId=editor.base.id;editor.draft=d;const snap=clone(d),session=editor;enqueue(async()=>{await db.putDraft(snap,session.persistedDraft);session.persistedDraft=snap;});}
function collectPack(){const form=document.querySelector('#pack-form');if(!form)return null;const f=new FormData(form);return {format:SERMON_FORMAT,version:1,title:String(f.get('pack-title')||''),church:String(f.get('pack-church')||''),speaker:String(f.get('pack-speaker')||''),date:String(f.get('pack-date')||''),scripture:splitRefs(String(f.get('pack-scripture')||'')),bodyMarkdown:String(f.get('pack-body')||'')};}
function persistPack(){const value=collectPack();if(!value)return;if(!packEditor)packEditor={id:crypto.randomUUID()};Object.assign(packEditor,{value,updatedAt:new Date().toISOString()});const snap=clone(packEditor),session=packEditor;enqueue(async()=>{await db.putPack(snap,packBase);if(packEditor===session)packBase=snap;packs=packs.filter(p=>p.id!==snap.id).concat(clone(snap));const list=document.querySelector('#pack-list');if(list)list.innerHTML=packListContent();});}
function download(name,data,type='application/json'){const blob=new Blob([typeof data==='string'||data instanceof Uint8Array?data:JSON.stringify(data,null,2)],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);}
function fileStem(s){return s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'sermon-notes';}
function closeDialog(){dialogVersion++;dialog.close();document.querySelector('#dialog-body').replaceChildren();protectedInput=null;dialogReturnFocus?.isConnected&&dialogReturnFocus.focus();}
function modal(html){dialogVersion++;dialogReturnFocus=document.activeElement;document.querySelector('#dialog-body').innerHTML=html;const heading=dialog.querySelector('h2');if(heading){heading.id='dialog-heading';heading.tabIndex=-1;dialog.setAttribute('aria-labelledby','dialog-heading');}dialog.showModal();(dialog.querySelector('input[type=password]')||heading||dialog.querySelector('input,button'))?.focus();}
function confirmModal(heading,text,label,action,after){modal(`<h2>${heading}</h2><p>${text}</p><div class="dialog-actions"><button class="btn" data-dialog="cancel">Keep it</button><button class="btn danger" data-dialog="confirm">${label}</button></div>`);dialog.querySelector('[data-dialog="confirm"]').onclick=async()=>{try{await action();closeDialog();if(after)await after();}catch(e){showError(e);}};}
async function confirmAction(heading,text,action){confirmModal(heading,text,'Delete',action,route);}
function selectedWriting(){const selected=[...document.querySelectorAll('[name="transfer-entry"]:checked')].map(c=>c.value),selectedDrafts=[...document.querySelectorAll('[name="transfer-draft"]:checked')].map(c=>c.value);return {es:entries.filter(e=>selected.includes(e.id)),ds:drafts.filter(d=>selectedDrafts.includes(d.id))};}
/** Deleted entries stay out unless asked for, and then travel in a list of their own. */
function journeyWithMetadata(es,ds,allowEmpty=false,includeDeleted=false){const out=prepareJournalExport(es,ds,{totalEntries:entries.length,totalDrafts:drafts.length,metadata:metadataFromSettings(settings),allowEmpty,carried:includeDeleted?deletedEntries.map(e=>e.id):[]});return includeDeleted?withRecentlyDeleted(out,deletedEntries,hiddenDrafts):out;}
const exportOf=({es,ds},allowEmpty=false)=>includeDeleted=>journeyWithMetadata(es,ds,allowEmpty,includeDeleted);
/** Says how many are left out, always, and offers to include them, off by default. */
function deletedChoice(){const n=deletedEntries.length;if(!n)return '';return `<div class="deleted-choice"><label class="check"><input type="checkbox" id="include-deleted"><span>Include recently deleted</span></label><p class="small-note" id="deleted-note" role="status" aria-live="polite">${deletedNote(false)}</p></div>`;}
function deletedNote(included){const n=deletedEntries.length,one=n===1;return included?`${one?'1 deleted entry':n+' deleted entries'} will be in the file, in a separate list marked as deleted. ${one?'It comes':'They come'} back as deleted, never as part of the journal.`:`${one?'1 deleted entry':n+' deleted entries'} will be left out of the file.`;}

async function recordExport(out,method){const value={at:new Date().toISOString(),method,stage:'offered-to-browser',entries:out.entries.length,drafts:(out.drafts||[]).length,metadataMaps:importEnvelopeMetadata(out).length};try{await db.put('settings',{id:'last-export',value});settings=settings.filter(s=>s.id!=='last-export').concat({id:'last-export',value});const line=document.querySelector('#last-export');if(line)line.textContent=exportStatus();return true;}catch{toast('The browser was offered your file, but its download record could not be saved. Check the file yourself.');return false;}}
function dialogIsCurrent(version,form){return version===dialogVersion&&dialog.open&&form.isConnected&&dialog.contains(form);}
function offerTransfer(build,protectedFile=false){
 let out=build(false);
 const watchChoice=()=>{const box=document.querySelector('#include-deleted');if(!box)return;box.onchange=()=>{try{out=build(box.checked);document.querySelector('#transfer-contents').innerHTML=transferReview(out);document.querySelector('#deleted-note').textContent=deletedNote(box.checked);}catch(e){box.checked=!box.checked;document.querySelector('#deleted-note').textContent=errorMessage(e);}};};
 if(protectedFile){modal(`<h2>Review password-protected transfer</h2>${deletedChoice()}<div id="transfer-contents">${transferReview(out)}</div><p>Use a strong password of at least 12 characters. Keep it separately; there is no password recovery. Your selected private fields are included.</p><form id="protect-form">${field('protect-password','Password','','password')}${field('protect-again','Confirm password','','password')}<p id="protect-error" role="alert"></p><div class="dialog-actions"><button class="btn" type="button" data-dialog="cancel">Cancel</button><button class="btn primary" type="submit">Protect &amp; offer download</button></div></form>`);watchChoice();document.querySelector('#protect-form').onsubmit=async e=>{e.preventDefault();const btn=e.submitter,form=e.target,version=dialogVersion;btn.disabled=true;try{let pass=form.querySelector('#protect-password').value;if(pass!==form.querySelector('#protect-again').value)throw Error('The passwords do not match.');const encrypted=await protect(out,pass);pass='';if(!dialogIsCurrent(version,form))return;form.querySelector('#protect-password').value='';form.querySelector('#protect-again').value='';download('my-writing-'+today()+'.lwc',encrypted);closeDialog();if(await recordExport(out,'protected'))toast('Protected file offered to your browser. Check it saved; the app has not confirmed receipt.');}catch(err){if(!dialogIsCurrent(version,form))return;form.querySelector('#protect-error').textContent=errorMessage(err);btn.disabled=false;}};return;}
 modal(`<h2>Review plain journal file</h2>${deletedChoice()}<div id="transfer-contents">${transferReview(out)}</div><p>This file contains the selected notes, reflections, prayers, and provided notes. Anyone who has it can read them. Use a private file-transfer method.</p><div class="dialog-actions"><button class="btn" data-dialog="cancel">Cancel</button><button class="btn primary" id="download-confirm">Offer journal download</button></div>`);watchChoice();document.querySelector('#download-confirm').onclick=async()=>{download('journey-export-'+today()+'.json',out);closeDialog();if(await recordExport(out,'plain-json'))toast('Journal file offered to your browser. Check it saved; the app has not confirmed receipt.');};
}
/*
 * Share one entry, or the entries chosen on the Move page.
 *
 * The app's switches, defaults and preview (dist/share.js). The preview is the
 * exact text that leaves, by every button. Nothing is remembered for next time.
 */
function sharingOptions(value){
 const selected=Array.isArray(value)?value:[value],one=selected.length===1;
 if(!selected.length)throw Error('Choose at least one saved entry to share. Unfinished drafts remain in journal backups.');
 const nothing=selected.map(emptyChoices),empty=Object.fromEntries(CHOICES.map(c=>[c.key,nothing.every(n=>n[c.key])])),idOf=key=>'share-'+key.replace(/^include/,'').replace(/^ProvidedNotes$/,'provided').toLowerCase();
 const canShare=typeof navigator.share==='function';
 modal(`<h2>${one?'Share this entry':`Share ${selected.length} entries`}</h2><p>${one?'One entry, and only what you tick.':'Only these entries, and only what you tick for all of them.'} Nothing else from your journal goes with ${one?'it':'them'}. What you have sent cannot be taken back.</p><fieldset class="share-choices"><legend>What to include</legend>${CHOICES.map(c=>`<label class="check"><input id="${idOf(c.key)}" data-choice="${c.key}" type="checkbox" ${PRIVATE_BY_DEFAULT[c.key]?'checked':''} ${empty[c.key]?'disabled':''}><span>${c.label}${empty[c.key]||c.hint?`<small>${empty[c.key]?'Nothing written here':c.hint}</small>`:''}</span></label>`).join('')}</fieldset><h3>What will be sent</h3><pre class="preview-body" id="share-preview"></pre><p id="share-error" class="error-text" role="alert"></p><div class="dialog-actions share-actions"><button class="btn" data-dialog="cancel">Cancel</button><button class="btn" id="share-download">Download as text</button><button class="btn" id="share-text">${canShare?'Share as text':'Copy text'}</button><button class="btn primary" id="share-print">Print or save as PDF</button></div>`);
 const at=id=>document.querySelector('#'+id);
 const pages=()=>{const selection=Object.fromEntries([...dialog.querySelectorAll('[data-choice]')].map(el=>[el.dataset.choice,el.checked]));return selected.map(e=>buildSharedEntry(e,selection,{heading:passageTitleOf(mainAnchorOf(e),sectionsReady)}));};
 const content=()=>pages().map(renderSharedText).join('\n---\n\n');
 const preview=()=>{const now=pages(),none=now.every(p=>!p.sections.length);at('share-preview').textContent=none&&now.every(p=>!p.scripture.length)?'Nothing selected yet.':content();for(const id of ['share-download','share-text','share-print'])at(id).disabled=none;};
 dialog.querySelectorAll('[data-choice]').forEach(el=>el.addEventListener('change',preview));preview();
 const name=()=>one?title(selected[0]):'Selected writing, '+fmt(today());
 at('share-download').onclick=()=>{download(fileStem(one?title(selected[0]):'selected-writing-'+today())+'.txt',content(),'text/plain');closeDialog();toast('The text was offered to your browser as a file. Only what you ticked is in it.');};
 at('share-text').onclick=async()=>{const version=dialogVersion;at('share-error').textContent='';
  try{if(canShare)await navigator.share({title:name(),text:content()});else await navigator.clipboard.writeText(content());}
  catch(e){/* Dismissing the share sheet is a choice, not a fault. */if(e?.name!=='AbortError'&&version===dialogVersion)at('share-error').textContent=canShare?'That could not be shared. Nothing has left this browser, and your entry is unchanged.':'That could not be copied. Select the text above and copy it, or download it.';return;}
  if(version===dialogVersion)closeDialog();toast(canShare?'Shared.':'Copied. Paste it where you want to send it.');};
 at('share-print').onclick=()=>{printPages(pages(),name());};
}
/**
 * The same page on paper, or as a PDF: the browser's own print window makes
 * both, in any alphabet. Only this sheet prints, and it is taken away when the
 * dialog closes rather than when printing ends, because a phone says printing
 * has ended while its print window is still open.
 */
function printPages(pages,name){
 document.querySelector('#print-sheet')?.remove();
 const sheet=document.createElement('div');sheet.id='print-sheet';sheet.setAttribute('aria-hidden','true');
 sheet.innerHTML=pages.map(p=>`<article><p class="print-mark">My Life With Christ</p><h1>${esc(p.title)}</h1><p class="print-meta">${esc(p.date)}</p>${p.scripture.length?`<p class="print-meta"><em>${esc(p.scripture.join('; '))}</em></p>`:''}${p.details.map(([k,v])=>`<p class="print-meta">${esc(k)}: ${esc(v)}</p>`).join('')}${p.sections.map(s=>`<h2>${esc(s.heading)}</h2><div class="print-body">${esc(s.body)}</div>`).join('')}${p.links.length?`<h2>Links</h2>${p.links.map(l=>`<p>${l.label===l.url?'':esc(l.label)+' — '}${esc(l.url)}</p>`).join('')}`:''}</article>`).join('');
 document.body.append(sheet);printedTitle??=document.title;document.title=name;window.print();
}
let printedTitle;
dialog.addEventListener('close',()=>{document.querySelector('#print-sheet')?.remove();if(printedTitle!==undefined){document.title=printedTitle;printedTitle=undefined;}});
async function refreshStorageStatus(){storageState.supported=!!navigator.storage?.persisted;storageState.failed=false;try{storageState.persisted=storageState.supported?await navigator.storage.persisted():null;}catch{storageState.persisted=null;storageState.failed=true;}const node=document.querySelector('#persistence-result');if(node)node.textContent=storageState.failed?'The browser’s persistent-storage check failed. Try again later and keep downloaded backups.':storageState.persisted===true?'This browser reports persistent storage is granted. It is still not an external backup.':storageState.persisted===false?'This browser reports persistent storage is not granted. Keep downloaded backups.':'This browser cannot report persistent-storage status. Keep downloaded backups.';}
/*
 * Provided notes arriving inside the editor, from a file or from the clipboard.
 *
 * The entry's own fields may be seeded from what a Sermon Pack states, and only
 * where the reader has not already put something there. Prose never is: notes,
 * reflection and prayer are not touched on any path through here. Nothing is
 * saved by this either — the draft's own autosave writes what it always writes.
 */
async function providedProposal(raw,filename,bytes,isText){
 if(isText)return {material:await providedMaterial({body:decodeText(bytes),filename,format:textFormat(filename),bytes}),suggested:{}};
 if(raw?.format===SERMON_FORMAT)return packMaterial(raw,filename,bytes);
 throw Error('Choose the church’s Sermon Pack (.json), or a .txt or .md file of the notes.');
}
function applyProvided(proposal,message){
 if(!editor||!document.querySelector('#entry-form'))throw Error('Open the entry you are writing first, then bring in its notes.');
 const apply=()=>{collectEntry();const e=editor.entry,s=proposal.suggested||{};e.sourceMaterial=proposal.material;
  const seed=(id,value)=>{const el=document.getElementById(id);if(el&&value&&!el.value.trim())el.value=value;};
  seed('title',s.title);seed('speaker',s.speaker);seed('place',s.church);
  // The pack's date is the sermon's date, which is exactly what the entry's date means.
  if(s.date){const el=document.getElementById('date');if(el)el.value=s.date;}
  const main=document.getElementById('mainScripture');
  if(main&&!main.value.trim()&&!editor.referenceRows.some(r=>r.reference.trim())&&s.scripture?.length){main.value=s.scripture[0];editor.referenceRows=s.scripture.slice(1).map(reference=>({reference,note:''}));renderReferences();}
  renderProvided();persistDraft();toast(message);};
 const focusProvided=()=>document.querySelector('#provided-heading')?.focus();
 if(editor.entry.sourceMaterial)confirmModal('Replace the provided notes?','This entry already has provided notes. Replacing them removes the earlier ones. Your own notes, reflection and prayer are untouched.','Replace',apply,focusProvided);
 else{apply();focusProvided();}
}
async function openFile(file,version){if(!file)return;if(file.size>MAX_BYTES)throw Error('Choose a file smaller than 16 MB.');const bytes=new Uint8Array(await file.arrayBuffer()),isZip=bytes[0]===0x50&&bytes[1]===0x4b,isText=/\.(txt|md|markdown)$/i.test(file.name);if(version!==importReadVersion)return;let raw,nextReview;if(!isZip&&!isText)raw=parseJSON(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(pickPurpose==='pack-draft'){nextReview={type:'pack-draft',raw:readPackDraft(raw)};if(version!==importReadVersion)return;review=nextReview;if(location.hash!=='#import')location.hash='#import';else await route();return;}
 // Into the entry being written, not into a new draft.
 if(pickPurpose==='provided'){const proposal=await providedProposal(raw,file.name,bytes,isText);if(version!==importReadVersion)return;applyProvided(proposal,'Provided notes added. Your own notes, reflection and prayer are still yours to write.');return;}
 if(raw?.format==='lwc-companion-protected'){validateProtected(raw);protectedInput=raw;modal(`<h2>Unlock your writing</h2><p>This file is unlocked on this device. Your password is never saved.</p><form id="unlock-form">${field('unlock-password','File password','','password')}<p id="unlock-error" class="small-note" role="alert"></p><div class="dialog-actions"><button type="button" class="btn" data-dialog="cancel">Cancel</button><button class="btn primary" type="submit">Unlock file</button></div></form>`);return;}
 if(raw?.format===SERMON_FORMAT){validateSermon(raw);nextReview={type:'sermon',raw,filename:file.name,bytes};}else if(pickPurpose==='sermon'){if(!isText)throw Error('Choose the church’s Sermon Pack (.json), or a .txt or .md file of the notes.');nextReview={type:'provided',material:await providedMaterial({body:decodeText(bytes),filename:file.name,format:textFormat(file.name),bytes})};}else if(isText){const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(!text.trim())throw Error('This note is empty.');const e=newEntry('reflection');e.title=file.name.replace(/\.(txt|md|markdown)$/i,'');e.notes=text;e.source={filename:file.name,format:textFormat(file.name),importedAt:new Date().toISOString(),itemIndex:1,parserVersion:1};nextReview={type:'journal',journey:makeJourney([e])};}else{nextReview={type:'journal',journey:isZip?await readJournalFile(bytes):validateJourney(raw)};}
 if(version!==importReadVersion)return;review=nextReview;
 if(location.hash!=='#import')location.hash='#import';else await route();document.querySelector('#import-review')?.scrollIntoView?.({block:'start'});
}
main.addEventListener('input',e=>{if(e.target.closest('#entry-form')){try{persistDraft();}catch(err){showError(err);}}else if(e.target.closest('#pack-form'))persistPack();else if(e.target.id==='search'){search=e.target.value;updateSearch();}else if(e.target.id==='topic-filter'){topicFilter=e.target.value;document.querySelector('#topics-list').innerHTML=topicCards();document.querySelector('#topics-status').textContent=topicsStatus();}else if(e.target.id==='book-filter'&&sectionsReady){bookFilter=e.target.value;document.querySelector('#books-list').innerHTML=bookLists(sectionsReady);document.querySelector('#go-to-reference').innerHTML=goToReference(sectionsReady);document.querySelector('#books-status').textContent=booksStatus();}});
// Enter in a reference moves to its note, and Enter in the paste panel's source line uses the notes. Neither is a reason to save the whole entry mid-sentence.
main.addEventListener('keydown',e=>{if(e.key!=='Enter')return;/* Enter on a place goes there. Enter on a book name does not guess which one was meant. */if(e.target.id==='book-filter'){document.querySelector('#go-to-reference a')?.click();return;}if(/^ref-\d+-reference$/.test(e.target.id)){e.preventDefault();document.getElementById(e.target.id.replace('-reference','-note'))?.focus();}else if(e.target.id==='pasted-source'){e.preventDefault();document.querySelector('[data-action="use-pasted"]')?.click();}});
main.addEventListener('change',e=>{if(e.target.id==='check-file'){const file=e.target.files?.[0];if(file)void checkFile(file);return;}if(e.target.id==='kind-filter'){kindFilter=e.target.value;updateSearch();}if(e.target.id==='journal-sort'){journalSort=e.target.value;updateSearch();}if(e.target.id==='kind'&&e.target.closest('#entry-form')){
  /*
    Re-draw the sheet, because which fields belong has just changed.

    Everything typed so far is read into the entry FIRST, and the parts that do
    not live in the DOM at all — the Scripture and topic anchors, the reference
    rows, the draft record — hang off `editor`, so they survive untouched. A
    passage or topic this entry was started from is still filed under it after
    the kind changes, which is the whole point of collecting before re-drawing.
  */
  try{collectEntry();persistDraft();}catch(err){showError(err);}
  const main=document.querySelector('#main');
  if(main){main.innerHTML=writeView();const select=document.querySelector('#kind');if(select)select.focus({preventScroll:true});}
 }if(e.target.id==='select-all')for(const c of document.querySelectorAll('[name="transfer-entry"]'))c.checked=e.target.checked;if(e.target.id==='include-drafts')for(const c of document.querySelectorAll('[name="transfer-draft"]'))c.checked=e.target.checked;});
main.addEventListener('submit',async event=>{event.preventDefault();const button=event.submitter;try{button&&(button.disabled=true);if(event.target.id==='check-unlock')await checkLocked(document.querySelector('#check-password').value);else if(event.target.id==='entry-form'){collectEntry();if(!validDate(editor.entry.date))throw Error('Choose a real date before saving.');validLinkURL(document.querySelector('#link')?.value);if(![editor.entry.title,editor.entry.notes,editor.entry.reflection,editor.entry.prayer,editor.entry.sourceMaterial?.body,...scriptureOf(editor.entry).references.map(r=>r.note)].some(s=>s?.trim()))throw Error('Write something before saving this entry.');await saver.settle();const saved={...clone(editor.entry),updatedAt:new Date().toISOString()};const twin=editor.base?undefined:entries.find(x=>sameWords(x,saved));if(twin&&!twinWarned){twinWarned=true;throw Error(`You already have an entry with these words \u2014 \u201c${twin.title||'Untitled'}\u201d, saved ${fmt(twin.date)}. Press Save again to keep a second copy.`);}twinWarned=false;try{await db.saveEntry(saved,editor.draft?.id,editor.base,editor.persistedDraft);}catch(failure){const kept=await keepDraftAfterFailedSave();throw Error(errorMessage(failure)+(kept?' Your writing is kept as a draft on this device.':' Your writing is only on this page \u2014 download it before closing this tab.'));}saveError=false;toast('Entry saved on this device.');location.hash='#entry/'+encodeURIComponent(saved.id);}else if(event.target.id==='pack-form'){persistPack();await saver.settle();const value=validateSermon(collectPack());download(fileStem(value.title)+'.sermon-notes.json',value);toast('Sermon Pack download prepared.');}}catch(e){showError(e);}finally{if(button)button.disabled=false;}});
main.addEventListener('click',async event=>{const b=event.target.closest('[data-action]');if(!b)return;const action=b.dataset.action;try{
 if(action==='format-text'){const el=document.getElementById(b.dataset.field),a=el.selectionStart,z=el.selectionEnd,text=el.value.slice(a,z),type=b.dataset.format;const replacement=type==='list'?'- '+(text||''):type==='bold'?'**'+text+'**':'*'+text+'*';el.setRangeText(replacement,a,z,'select');el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();}
 if(action==='download-draft'){collectEntry();const d=entryDraft(editor.entry,editor.draft);if(editor.base)d.entryId=editor.base.id;download('journey-draft-'+today()+'.json',makeJourney([],[d],true));toast('Draft download prepared.');}
 if(action==='pick-passage'){passagePicker(b.dataset.target);return;}
 if(action==='toggle-story'){
  collectEntry();const link=storyLink(editor.entry);
  if(link!==undefined)editor.unlinked=link;
  // Empty rather than absent: a draft has to be able to say the link was taken off.
  editor.entry=withStoryLink(editor.entry,link!==undefined?'':editor.unlinked);
  persistDraft();document.querySelector('#story-links').outerHTML=editorStory();document.querySelector('[data-action="toggle-story"]')?.focus({preventScroll:true});return;}
 if(action==='add-reference'){collectEntry();editor.referenceRows.push({reference:'',note:''});renderReferences();document.querySelector(`#ref-${editor.referenceRows.length-1}-reference`)?.focus();}
 if(action==='remove-reference'){collectEntry();const index=Number(b.dataset.index);editor.referenceRows.splice(index,1);renderReferences();persistDraft();(document.querySelector(`#ref-${Math.min(index,editor.referenceRows.length-1)}-reference`)||document.querySelector('[data-action="add-reference"]'))?.focus();toast('Reference '+(index+1)+' removed.');}
 if(action==='retry-route')await route();
 if(action==='add-topic'){const select=document.querySelector('#topic-choice'),id=select.value;if(!id)throw Error('Choose a topic to add.');collectEntry();if(!editor.topicIds.includes(id))editor.topicIds.push(id);renderTopicChips();select.value='';persistDraft();select.focus();toast((topicsById.get(id)?.name||id)+' added.');}
 if(action==='remove-topic'){collectEntry();const id=b.dataset.id;editor.topicIds=editor.topicIds.filter(x=>x!==id);renderTopicChips();persistDraft();document.querySelector('#topic-choice')?.focus();toast((topicsById.get(id)?.name||id)+' removed.');}
 if(action==='pick-provided'){pickPurpose='provided';picker.accept='.json,.txt,.md,.markdown';picker.value='';picker.click();}
 if(action==='paste-provided'){document.querySelector('#paste-panel').hidden=false;document.querySelector('#pasted-notes').focus();}
 if(action==='cancel-paste'){document.querySelector('#paste-panel').hidden=true;document.querySelector('#pasted-notes').value='';document.querySelector('#pasted-source').value='';document.querySelector('[data-action="paste-provided"]')?.focus();}
 if(action==='use-pasted'){const body=document.querySelector('#pasted-notes').value.replace(/\r\n?/g,'\n'),church=document.querySelector('#pasted-source').value.trim();const material=await providedMaterial({body,filename:PASTED_SOURCE_FILENAME,format:'txt',church});applyProvided({material,suggested:{}},'Pasted notes added as provided notes. Your own notes, reflection and prayer are still yours to write.');}
 if(action==='remove-provided')confirmModal('Remove the provided notes?','They come off this entry only. Your own notes, reflection and prayer are untouched.','Remove',()=>{collectEntry();delete editor.entry.sourceMaterial;renderProvided();persistDraft();toast('Provided notes removed. Your own writing is untouched.');},()=>document.querySelector('#provided-heading')?.focus());
 if(action==='confirm-provided'){b.disabled=true;const e=newEntry('sermon');e.sourceMaterial=review.material;const d=entryDraft(e);await db.put('drafts',d);review=null;location.hash='#write/draft/'+encodeURIComponent(d.id);toast('Provided notes added to a new draft.');}
 if(action==='discard-draft')await confirmAction('Discard this draft?','This removes only the unfinished draft. Any saved entry remains.',async()=>{await db.remove('drafts',editor.draft.id);location.hash='#journal';});
 if(action==='share-entry')sharingOptions(entries.find(e=>e.id===b.dataset.id));
 if(action==='delete-entry')await confirmAction('Delete this entry?',`My Journal will offer to put it back straight away, and it waits in Recently deleted for ${RECENTLY_DELETED_DAYS} days.`,async()=>{const id=b.dataset.id;await db.setDeletedAt([id],new Date().toISOString());deletedBatch={ids:[id]};journalError='';location.hash='#journal';});
 if(action==='pick-journal'||action==='pick-sermon'||action==='pick-pack-draft'){pickPurpose=action==='pick-sermon'?'sermon':action==='pick-pack-draft'?'pack-draft':'journal';picker.accept=pickPurpose==='journal'?'.json,.lwc,.zip,.txt,.md':pickPurpose==='sermon'?'.json,.txt,.md,.markdown':'.json';picker.value='';picker.click();}
 if(action==='cancel-import'){importReadVersion++;review=null;await route();}
 if(action==='confirm-pack-draft'){b.disabled=true;const restored={id:crypto.randomUUID(),value:clone(review.raw),updatedAt:new Date().toISOString()};await db.putPack(restored,undefined);packEditor=restored;packBase=clone(restored);review=null;location.hash='#church';toast('Church draft restored as a separate outline on this device. Validate it before publishing.');}
 if(action==='confirm-sermon'){b.disabled=true;const e=await sermonEntry(review.raw,review.filename,review.bytes),d=entryDraft(e);await db.put('drafts',d);review=null;location.hash='#write/draft/'+encodeURIComponent(d.id);toast('Provided notes added to a new draft.');}
 if(action==='confirm-import'){b.disabled=true;lastReceipt=await db.importJourney(review.journey,document.querySelector('#keep-copies')?.checked!==false);review=null;location.hash='#journal';toast(receiptText(lastReceipt));}
 if(action==='export-app')offerTransfer(exportOf(selectedWriting()));
 if(action==='export-readable')sharingOptions(selectedWriting().es);
 if(action==='export-protected')offerTransfer(exportOf(selectedWriting()),true);
 if(action==='backup-all'){await saver.settledRead(refresh);offerTransfer(exportOf({es:entries,ds:drafts},true));}
 /*
   The two pickers, opened on request and never both at once.

   Re-drawn in place like "Add more" below, not through `route()`, which
   rebuilds the editor from scratch and would throw away whatever has been
   typed since the last settle.
 */
 if(action==='about-passage'||action==='about-topic'){
  const want=action==='about-passage'?'passage':'topic';
  collectEntry();
  aboutPanel=aboutPanel===want?'':want;
  const main=document.querySelector('#main');
  if(main){main.innerHTML=writeView();document.querySelector(aboutPanel==='passage'?'#mainScripture':aboutPanel==='topic'?'#topic-choice':`[data-action="${action}"]`)?.focus({preventScroll:true});}
  return;
 }
 if(action==='clear-main-scripture'){
  collectEntry();
  const e=editor.entry;
  withScripture(e,'',editor.referenceRows);
  if(editor.mainAnchorRef!==undefined){
   e.anchors=(e.anchors||[]).filter(a=>a?.kind!=='scripture'||refToString(a)!==editor.mainAnchorRef);
   editor.mainAnchorRef=undefined;
  }
  persistDraft();
  const main=document.querySelector('#main');
  if(main){main.innerHTML=writeView();document.querySelector('[data-action="about-passage"]')?.focus({preventScroll:true});}
  return;
 }
 if(action==='write-expand'){
  /*
    Re-draw the sheet in place, exactly as a kind change does — not through
    `route()`, which rebuilds the editor from scratch and would fold the sheet
    back up on the very click that opened it.

    Everything typed so far is read in first, so the fields arriving and the
    fields leaving both keep their words.
  */
  writeExpanded=!writeExpanded;
  try{collectEntry();persistDraft();}catch(err){showError(err);}
  const host=document.querySelector('#main');
  if(host){host.innerHTML=writeView();document.querySelector('[data-action="write-expand"]')?.focus({preventScroll:true});}
  return;}
 if(action==='dismiss-receipt'){lastReceipt=null;await route();}

 /* ---- My Journal: tabs, selecting, deleting, undo ---- */
 if(action==='journal-tab'){event.preventDefault();journalTab=b.dataset.tab;selecting=false;selected=new Set();confirmingDelete=false;journalError='';await route();return;}
 if(action==='show-everything'){journalTab='all';search='';journalMenu=false;await route();return;}
 /*
   The small menu, and the one thing in it.

   "Select entries" was a row of its own under the filters, and on a phone
   that row was part of why the list started below the fold. It is behind the
   \u22ef now, which closes as soon as something is chosen.
 */
 if(action==='journal-menu'){journalMenu=!journalMenu;await route();if(journalMenu)document.querySelector('#journal-menu-panel .btn')?.focus();return;}
 if(action==='start-selecting'){selecting=true;journalMenu=false;selected=new Set();confirmingDelete=false;await route();return;}
 if(action==='stop-selecting'){selecting=false;journalMenu=false;selected=new Set();confirmingDelete=false;await route();return;}
 if(action==='toggle-entry'){const id=b.dataset.id;if(selected.has(id))selected.delete(id);else selected.add(id);await route();return;}
 if(action==='ask-delete'){if(!selected.size)return;confirmingDelete=true;await route();return;}
 if(action==='cancel-confirm'){confirmingDelete=false;await route();return;}
 if(action==='confirm-delete'){
  /* One transaction, so "Nothing was deleted" is true when it is said: this
     used to remove them one by one and could stop half way. */
  journalError='';
  let ids;
  try{ids=await db.setDeletedAt([...selected],new Date().toISOString());}
  catch{journalError='Nothing was deleted. Your journal is unchanged.';confirmingDelete=false;await refresh();await route();return;}
  deletedBatch=ids.length?{ids}:null;selecting=false;selected=new Set();confirmingDelete=false;
  await refresh();await route();return;}
 if(action==='undo-delete'){
  const batch=deletedBatch;deletedBatch=null;
  if(!batch)return;
  try{await db.setDeletedAt(batch.ids,null);}
  catch{deletedBatch=batch;journalError='That could not be put back. Try Undo again.';}
  await refresh();await route();return;}
 if(action==='put-back'){
  const id=b.dataset.id,name=title(deletedEntries.find(e=>e.id===id)||{});journalError='';b.disabled=true;
  try{const changed=await db.setDeletedAt([id],null);settleBatch(id);toast(changed.length?name+' is back in your journal.':name+' had already been deleted for good.');}
  catch{journalError='That could not be put back. Nothing was changed.';}
  await route();return;}
 if(action==='delete-forever'){
  const id=b.dataset.id,e=deletedEntries.find(e=>e.id===id);if(!e)return;const unsaved=hiddenDrafts.some(d=>d.entryId===id);journalError='';
  confirmModal('Delete this for good?',`\u201c${esc(title(e))}\u201d ${unsaved?'and the unsaved changes to it ':''}will be gone from this browser. It cannot be undone.`,'Delete forever',async()=>{const gone=await db.destroyDeleted(id);settleBatch(id);toast(gone?title(e)+' was deleted for good.':title(e)+' was not deleted: it is no longer in Recently deleted.');},route);return;}
 if(action==='dismiss-undo'){deletedBatch=null;await route();return;}
 if(action==='select-dates'){const from=document.querySelector('#transfer-from').value,to=document.querySelector('#transfer-to').value;if(from&&!validDate(from)||to&&!validDate(to)||from&&to&&from>to)throw Error('Choose a valid date range, with the start before the end.');for(const c of document.querySelectorAll('[name="transfer-entry"]')){const e=entries.find(e=>e.id===c.value);c.checked=(!from||e.date>=from)&&(!to||e.date<=to);}document.querySelector('#select-all')&&(document.querySelector('#select-all').checked=[...document.querySelectorAll('[name="transfer-entry"]')].every(c=>c.checked));toast('Saved entry selection updated. Unfinished draft choices are unchanged.');}
 if(action==='preview-pack'){const value=validateSermon(collectPack());modal(`<div class="eyebrow">PROVIDED NOTES PREVIEW</div><h2>${esc(value.title||'Sermon notes')}</h2><p>${esc([value.church,value.speaker,value.date].filter(Boolean).join(' · '))}</p><p>${esc(value.scripture.join('; '))}</p><div class="preview-body">${esc(value.bodyMarkdown)}</div><div class="dialog-actions"><button class="btn" data-dialog="cancel">Back to editing</button></div>`);}
 if(action==='new-pack'){await saver.settle();if(saveError)throw Error('Download your current pack draft before starting another.');packEditor=null;packBase=undefined;main.innerHTML=churchView();document.querySelector('#pack-title').focus();}
 if(action==='open-pack'){await saver.settle();if(saveError)throw Error('Download your current pack draft before opening another.');packEditor=clone(packs.find(p=>p.id===b.dataset.id));packBase=clone(packEditor);await route();}
 if(action==='delete-pack')await confirmAction('Delete this pack draft?','Downloaded copies and your personal journal remain unchanged.',async()=>{await db.remove('packs',b.dataset.id);if(packEditor?.id===b.dataset.id){packEditor=null;packBase=undefined;}});
 if(action==='download-pack-draft'){const value=collectPack();download(fileStem(value.title)+'-draft.json',value);toast('Draft recovery copy offered to your browser. Validate its outline before publishing; an incomplete draft may not import as a Sermon Pack.');}
 if(action==='save-template'){const value=validateSermon(collectPack());const template={id:crypto.randomUUID(),template:true,value:clone(value),updatedAt:new Date().toISOString()};await db.putPack(template,undefined);await refresh();toast('Reusable template saved on this device. Your current draft is unchanged.');await route();}
 if(action==='use-template'){await saver.settle();if(saveError)throw Error('Download your current pack draft before using a template.');const template=packs.find(p=>p.id===b.dataset.id);packEditor={id:crypto.randomUUID(),value:{...clone(template.value),date:today()},updatedAt:new Date().toISOString()};await db.putPack(packEditor,undefined);packBase=clone(packEditor);await route();document.querySelector('#pack-title').focus();toast('A new draft was created. The reusable template is unchanged.');}
 if(action==='make-qr'){const url=safeURL(document.querySelector('#pack-url').value);if(url.length>1500)throw Error('Use a shorter public download link.');const qr=window.qrcode(0,'M');qr.addData(url,'Byte');qr.make();qrSVG=qr.createSvgTag({cellSize:5,margin:20,scalable:true});document.querySelector('#qr-result').innerHTML=`<div class="qr" role="img" aria-label="QR code for the church download link">${qrSVG}</div><p class="small-note">Links to: ${esc(url)}<br>Open and test this link before printing your bulletin.</p><button class="btn small" data-action="download-qr">Download QR image</button>`;document.querySelector('#qr-status').textContent='QR code prepared for the public link shown below. No file was uploaded or published.';}
 if(action==='download-qr')download('sermon-pack-qr.svg',qrSVG,'image/svg+xml');
 if(action==='request-persistence'){if(!navigator.storage?.persist)throw Error('This browser does not offer a persistent-storage request. Keep downloaded backups.');const ok=await navigator.storage.persist();try{await db.put('settings',{id:'persistence-request',value:{at:new Date().toISOString(),granted:ok}});}catch{}await refresh();await route();}
 }catch(e){showError(e);b.disabled=false;}});
picker.addEventListener('change',()=>{const file=picker.files[0];if(!file)return;const version=++importReadVersion;review=null;document.querySelector('#import-review')?.remove();toast('Reading your file on this device…');openFile(file,version).catch(async e=>{if(version!==importReadVersion)return;review=null;if(location.hash==='#import')await route();if(version===importReadVersion)showError(e);});});
dialog.addEventListener('click',e=>{if(e.target.closest('[data-dialog="cancel"]'))closeDialog();});
dialog.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
dialog.addEventListener('submit',async e=>{if(e.target.id!=='unlock-form')return;e.preventDefault();const b=e.submitter,form=e.target,version=dialogVersion,raw=protectedInput,pass=form.querySelector('#unlock-password').value;b.disabled=true;try{const j=await unprotect(raw,pass);if(!dialogIsCurrent(version,form))return;form.querySelector('#unlock-password').value='';review={type:'journal',journey:j};closeDialog();if(location.hash!=='#import')location.hash='#import';else await route();}catch(err){if(!dialogIsCurrent(version,form))return;form.querySelector('#unlock-error').textContent=errorMessage(err);b.disabled=false;}});
/*
  The one action the navigation carries, wired on its own.

  Action delegation listens on <main>, and the navigation is outside it. A
  second copy of that listener would mean two places keeping one long list of
  actions in step, so this wires the single action the sidebar has, calling
  exactly what the delegated branch calls.
*/
document.querySelector('.sidebar [data-action="backup-all"]')?.addEventListener('click',async()=>{try{await saver.settledRead(refresh);offerTransfer(exportOf({es:entries,ds:drafts},true));}catch(e){showError(e);}});
document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();main.focus();});
// An event for an address already left behind is not acted on: the one that follows it draws the page, once.
window.addEventListener('hashchange',event=>{if(event.newURL&&event.newURL!==location.href)return;if(location.hash!=='#import')importReadVersion++;route().catch(showError);});
window.addEventListener('beforeunload',e=>{if(pending||saveError){e.preventDefault();e.returnValue='';}});
window.addEventListener('focus',()=>{if(!editor&&!document.querySelector('#pack-form'))refresh().catch(()=>{});});
/* Entries whose thirty days are up go now, a few seconds after opening rather
   than during it. Only this screen needs to notice. */
function startSweep(){const timer=setTimeout(async()=>{if(await db.sweepRecentlyDeleted()&&location.hash==='#deleted')await route().catch(showError);},SWEEP_DELAY_MS);timer?.unref?.();}
window.lwcReady=(async()=>{try{await db.openDB();await route();startSweep();}catch(e){main.innerHTML=`${head('YOUR WRITING SPACE','Storage could not open.','This companion needs local storage before it can safely save your writing.')}<div class="notice error">${esc(errorMessage(e))}</div><p>Check your browser’s storage settings and reload this page. Existing files on your device have not been changed.</p>`;}})();

/**
 * "John 3", "1 Sam 17:4": where somebody says they are, read as a place.
 *
 * A port of the app's `src/lib/book-aliases.ts` and the reference half of its
 * `src/lib/search.ts`, so one spelling cannot work there and fail here.
 * `tests/references.test.mjs` runs the app's own table beside this one.
 */
import {books,versification,buildIndex,referenceSpan,normalize,bookName} from './scripture.js';

/** Abbreviations that cannot be worked out from the name. */
const SHORT_FORMS={
 genesis: ['gen', 'gn'],
 exodus: ['ex', 'exod'],
 leviticus: ['lev', 'lv'],
 numbers: ['num', 'nm', 'nb'],
 deuteronomy: ['deut', 'dt'],
 joshua: ['josh', 'jos'],
 judges: ['judg', 'jdg'],
 ruth: ['rt'],
 '1-samuel': ['1 sam', '1 sm'],
 '2-samuel': ['2 sam', '2 sm'],
 '1-kings': ['1 kgs', '1 kg'],
 '2-kings': ['2 kgs', '2 kg'],
 '1-chronicles': ['1 chron', '1 chr'],
 '2-chronicles': ['2 chron', '2 chr'],
 ezra: ['ezr'],
 nehemiah: ['neh'],
 esther: ['esth', 'est'],
 job: ['jb'],
 psalms: ['ps', 'psa', 'psalm', 'pss'],
 proverbs: ['prov', 'prv', 'pr'],
 ecclesiastes: ['eccl', 'ecc', 'qoheleth'],
 'song-of-solomon': ['song of songs', 'song', 'songs', 'canticles', 'sos', 'sng'],
 isaiah: ['isa', 'is'],
 jeremiah: ['jer', 'jr'],
 lamentations: ['lam'],
 ezekiel: ['ezek', 'eze', 'ezk'],
 daniel: ['dan', 'dn'],
 hosea: ['hos'],
 joel: ['jl'],
 amos: ['am'],
 obadiah: ['obad', 'ob'],
 jonah: ['jon'],
 micah: ['mic'],
 nahum: ['nah', 'na'],
 habakkuk: ['hab'],
 zephaniah: ['zeph', 'zep'],
 haggai: ['hag'],
 zechariah: ['zech', 'zec'],
 malachi: ['mal'],
 matthew: ['matt', 'mt'],
 mark: ['mk', 'mrk'],
 luke: ['lk'],
 john: ['jn', 'jhn'],
 acts: ['act', 'acts of the apostles'],
 romans: ['rom', 'rm'],
 '1-corinthians': ['1 cor', '1 co'],
 '2-corinthians': ['2 cor', '2 co'],
 galatians: ['gal', 'galations'],
 ephesians: ['eph'],
 philippians: ['phil', 'php'],
 colossians: ['col'],
 '1-thessalonians': ['1 thess', '1 thes', '1 th'],
 '2-thessalonians': ['2 thess', '2 thes', '2 th'],
 '1-timothy': ['1 tim', '1 ti'],
 '2-timothy': ['2 tim', '2 ti'],
 titus: ['tit'],
 philemon: ['philem', 'phm'],
 hebrews: ['heb'],
 james: ['jas', 'jm'],
 '1-peter': ['1 pet', '1 pt'],
 '2-peter': ['2 pet', '2 pt'],
 '1-john': ['1 jn', '1 jhn'],
 '2-john': ['2 jn', '2 jhn'],
 '3-john': ['3 jn', '3 jhn'],
 jude: ['jud', 'jd'],
 revelation: ['rev', 'rv', 'revelations', 'apocalypse'],
};
const ORDINALS={1:['1st','first','i'],2:['2nd','second','ii'],3:['3rd','third','iii']};
const LOOKUP=new Map();
const add=(spelling,id)=>{const key=normalize(spelling);if(!key)return;for(const k of [key,key.replace(/ /g,'')])if(!LOOKUP.has(k))LOOKUP.set(k,id);};
for(const {id,name} of books){
 const forms=[name,...(SHORT_FORMS[id]||[])];
 add(name,id);add(id.replace(/-/g,' '),id);forms.slice(1).forEach(form=>add(form,id));
 // Every "1 X" also answers to "1st X", "first X" and "I X".
 for(const form of forms.filter(form=>/^[123]\s/.test(form)))for(const ordinal of ORDINALS[form[0]])add(`${ordinal} ${form.slice(2)}`,id);
}
export const resolveBook=query=>LOOKUP.get(normalize(query))??null;
export const spellings=()=>[...LOOKUP.keys()];

/** A typed reference, or null when it is not one. A verse that does not exist, or a range that runs backwards, is not one. */
export function parseReference(query){
 const cleaned=String(query).trim().replace(/[.,]$/,'');
 const match=/^(.+?)\s*(\d+)(?:\s*[:.]\s*(\d+))?(?:\s*[-–—]\s*(?:(\d+)\s*[:.]\s*)?(\d+))?$/.exec(cleaned);
 if(!match)return null;
 const [,rawBook,rawChapter,rawVerse,rawEndChapter,rawEnd]=match,book=resolveBook(rawBook);
 if(!book)return null;
 const counts=versification[book],chapter=Number(rawChapter);
 if(chapter<1||chapter>counts.length)return null;
 if(!rawVerse)return {book,chapterStart:chapter,verseStart:1,chapterEnd:chapter,verseEnd:counts[chapter-1]};
 const verse=Number(rawVerse);
 if(verse<1||verse>counts[chapter-1])return null;
 if(!rawEnd)return {book,chapterStart:chapter,verseStart:verse,chapterEnd:chapter,verseEnd:verse};
 const endChapter=rawEndChapter?Number(rawEndChapter):chapter,endVerse=Number(rawEnd);
 if(endChapter<chapter||endChapter>counts.length||endVerse<1||endVerse>counts[endChapter-1])return null;
 const ref={book,chapterStart:chapter,verseStart:verse,chapterEnd:endChapter,verseEnd:endVerse};
 return referenceSpan(buildIndex(counts),ref)?ref:null;
}
/** The way a person would write it: "John 3", "John 3:16", "John 3:16-18". */
export function referenceLabel(ref){
 const name=bookName(ref.book),whole=ref.verseStart===1&&ref.verseEnd===versification[ref.book]?.[ref.chapterEnd-1];
 if(ref.chapterStart!==ref.chapterEnd)return `${name} ${ref.chapterStart}:${ref.verseStart}-${ref.chapterEnd}:${ref.verseEnd}`;
 if(whole)return `${name} ${ref.chapterStart}`;
 return `${name} ${ref.chapterStart}:${ref.verseStart}${ref.verseStart===ref.verseEnd?'':'-'+ref.verseEnd}`;
}

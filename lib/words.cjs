// Word search: the fallback when the embedding model is off or does not answer, and the only search for
// lessons that still wait for approval. Also the one place that turns a prompt into "what the user asked".
'use strict';
const path = require('node:path');

// Agent apps wrap the user's message in their own text. That text must never drive the search.
function stripHostBlocks(text) {
  return String(text)
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, ' ')
    .replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content[^>]*>/gi, ' ')
    .replace(/<local-command-(?:caveat|stdout)>[\s\S]*?<\/local-command-(?:caveat|stdout)>/gi, ' ')
    .replace(/<command-(?:name|message|args)>[\s\S]*?<\/command-(?:name|message|args)>/gi, ' ')
    .replace(/<task-notification>[\s\S]*?<\/task-notification>/gi, ' ');
}

// The request itself: an IDE context block ("# Context from my IDE setup: ... ## My request: ...") is cut away.
function requestText(prompt) {
  const raw = stripHostBlocks(prompt);
  const request = raw.split(/^#{1,6}[ \t]+My request:[ \t]*\r?$/mi).at(-1);
  return request === raw ? raw.replace(/^#{1,6}[ \t]+Context from my IDE setup:[\s\S]*$/mi, '') : request;
}

// Arabic is written with or without vowel marks and with several alef forms. Both sides of a word match are
// folded, so "رجّع" finds "رجع" and "إعداد" finds "اعداد".
function fold(text) {
  return String(text).replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا')
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660));
}

// Joined particles are cut from the front of an Arabic word, the longest first ("للكارت" is "كارت", not
// "لكارت"). A single letter is cut only from a longer word, where it is rarely part of the word itself.
const ARTICLE = /^(?:وال|بال|فال|كال|لل|ال)(?=[\u0600-\u06FF]{3,})/u;
const PARTICLE = /^[وفبلك](?=[\u0600-\u06FF]{4,})/u;
function stemOnce(word) { const cut = word.replace(ARTICLE, ''); return cut !== word ? cut : word.replace(PARTICLE, ''); }
function stem(word) {
  if (!/^\p{Script=Arabic}+$/u.test(word)) return word;
  return stemOnce(stemOnce(word));
}

const STOP = new Set(['about', 'after', 'again', 'agent', 'agents', 'being', 'between', 'bring', 'called', 'could', 'every', 'files', 'from', 'into',
  'just', 'please', 'should', 'that', 'their', 'there', 'these', 'thing', 'this', 'what', 'when', 'where', 'which', 'with', 'would', 'your',
  'only', 'still', 'some', 'file', 'without', 'project', 'folder', 'directory', 'have', 'does', 'will', 'want', 'need', 'them', 'then',
  // Arabic function words and Egyptian colloquial fillers.
  ...['في', 'من', 'على', 'إلى', 'عن', 'مع', 'إن', 'أن', 'إحنا', 'انا', 'أنا', 'انت', 'هو', 'هي', 'هم', 'ده', 'دي', 'دول', 'اللي', 'الي', 'بس', 'لو', 'مش',
    'عشان', 'علشان', 'ازاي', 'يعني', 'طيب', 'تمام', 'كده', 'كدا', 'كمان', 'برضو', 'برضه', 'خالص', 'حاجة', 'حاجه', 'حاجات', 'عايز', 'عايزين', 'عاوز',
    'محتاج', 'محتاجين', 'ممكن', 'لازم', 'كان', 'كانت', 'يكون', 'تكون', 'فيه', 'فيها', 'فيهم', 'ليه', 'ليها', 'اوكي', 'دلوقتي', 'بعدين', 'قبل', 'بعد',
    'لحد', 'حتى', 'كل', 'أي', 'ايه', 'مين', 'فين', 'امتى', 'هنا', 'هناك', 'نفس', 'غير', 'زي', 'زى', 'عند', 'عندنا', 'عندي', 'بتاع', 'بتاعة', 'بتاعت',
    'اللى', 'والله', 'خلاص', 'اصلا', 'فعلا', 'جدا', 'الأول', 'التاني', 'الثاني'].map(fold)]);

const NEGATIONS = new Set(['مش','لا','ما','بلاش']);

// Up to 12 searchable words of a request, folded and without joined particles.
function termsFor(prompt, cwd = '') {
  const raw = fold(`${requestText(prompt)} ${path.basename(cwd || '')}`.toLowerCase());
  const terms = [];
  for (const token of raw.match(/[\p{L}\p{N}_@./-]{2,}/gu) || []) {
    const bare = token.replace(/^[@./-]+|[@./-]+$/g, '');
    const clean = stem(bare.replace(/^(?:لل|ال|بال|وال)(?=[a-z]+$)/u, ''));
    if (terms.includes(clean)) continue;
    if (!NEGATIONS.has(clean) && !/^\d{2,}$/.test(clean)) {
      if (clean.length < 3 || STOP.has(bare) || STOP.has(clean)) continue;
      if (/^[a-z0-9_@./-]+$/.test(clean) && clean.length < 4) continue;
    }
    terms.push(clean);
    if (terms.length >= 12) break;
  }
  return terms;
}

// Every Arabic word of a text, as written and with its joined particles cut, the way termsFor cuts a term.
function arabicWords(hay) {
  const words = new Set();
  for (const word of hay.match(/[\u0600-\u06FF]{3,}/g) || []) {
    const once = stemOnce(word);
    words.add(word).add(once).add(stemOnce(once));
  }
  return [...words];
}

// Ten points for each term the text holds as a word.
function scoreText(content, terms) {
  const hay = fold(String(content).toLowerCase());
  let words = null;
  let score = 0;
  for (const term of terms) {
    // A negation alone cannot establish a topic match.
    if (NEGATIONS.has(term)) continue;
    if (/^[\u0600-\u06FF]+$/.test(term)) {
      // A Latin word boundary sees no boundary between Arabic letters, so "عمل" would match inside "تعامل".
      // An Arabic term must start a word; endings (ات، ين، ها) may follow.
      words ||= arabicWords(hay);
      if (words.some((word) => word.startsWith(term))) score += 10;
      continue;
    }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-z0-9_])${escaped}(?=$|[^a-z0-9_])`).test(hay)) score += 10;
  }
  return score;
}

module.exports = { stripHostBlocks, requestText, fold, termsFor, scoreText };

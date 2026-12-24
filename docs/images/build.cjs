#!/usr/bin/env node
// Draws the README pictures: one source, a light and a dark file each.
//
//   node docs/images/build.cjs <plex-dir> <mono-dir>
//
// plex-dir: files/ of the npm package @fontsource/ibm-plex-sans-arabic. mono-dir: a folder with
// JetBrainsMono-400.woff2 and JetBrainsMono-700.woff2. Both fonts are under the SIL Open Font License; only the
// letters a picture uses are embedded in it, so it looks the same everywhere and needs no network.
// Needs uv (https://docs.astral.sh/uv) for the font tools.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [plex, mono] = process.argv.slice(2);
if (!plex || !mono) { console.error('usage: build.cjs <plex-dir> <mono-dir>'); process.exit(64); }
const FONTS = [
  ['L', 500, `${plex}/ibm-plex-sans-arabic-latin-500-normal.woff2`], ['L', 700, `${plex}/ibm-plex-sans-arabic-latin-700-normal.woff2`],
  ['A', 500, `${plex}/ibm-plex-sans-arabic-arabic-500-normal.woff2`], ['A', 700, `${plex}/ibm-plex-sans-arabic-arabic-700-normal.woff2`],
  ['M', 400, `${mono}/JetBrainsMono-400.woff2`], ['M', 700, `${mono}/JetBrainsMono-700.woff2`],
];

const THEMES = {
  light: { bg: '#EBEFFA', card: '#FFFFFF', line: '#BFC8E8', ink: '#141B3C', soft: '#515B86', stamp: '#2E3FC2', gold: '#A86200', goldBg: '#FFE9B8', off: '#CDD5EF', term: '#141B3C' },
  dark: { bg: '#11162B', card: '#1C2447', line: '#3B4678', ink: '#EEF1FF', soft: '#A9B3DC', stamp: '#9AA7FF', gold: '#FFC65C', goldBg: '#3B3018', off: '#333D69', term: '#0A0E1E' },
};

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let c; // the colours of the theme being drawn
// Right-to-left text: x is its right edge, unless it is centred.
const text = (x, y, value, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 24}" font-weight="${o.bold ? 700 : o.mono ? 400 : 500}" fill="${o.fill || c.ink}"${o.mono ? ' class="m"' : ''}${o.middle ? ' text-anchor="middle"' : ''}${o.rtl ? ' direction="rtl"' : ''}${o.more || ''} xml:space="preserve">${esc(value)}</text>`;
const lines = (x, y, values, o = {}) => values.map((value, i) => text(x, y + i * (o.gap || (o.size || 24) * 1.35), value, o)).join('');
const box = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r ?? 14}" fill="${o.fill || c.card}" stroke="${o.stroke || c.line}" stroke-width="${o.width || 2}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
const wire = (d, o = {}) => `<path d="${d}" fill="none" stroke="${o.stroke || c.soft}" stroke-width="${o.width || 2.5}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${o.end === false ? '' : ` marker-end="url(#${o.head || 'a'})"`}/>`;
// The approval stamp, tilted like one put down by hand.
const stamp = (x, y, r, turn = -12) => `<g transform="translate(${x} ${y}) rotate(${turn})" fill="none" stroke="${c.stamp}"><circle r="${r}" fill="${c.card}" stroke-width="${r * 0.075}"/><circle r="${r * 0.82}" stroke-width="${r * 0.03}"/><g stroke="none">${text(0, r * 0.1, 'معتمد', { size: r * 0.56, bold: true, fill: c.stamp, middle: true, rtl: true })}${text(0, r * 0.46, 'approved', { size: r * 0.26, bold: true, fill: c.stamp, middle: true })}</g></g>`;

const PICTURES = {
  hero: [1200, 430, 'zakera: approved lessons for every coding agent, found by meaning, all on your Mac', () => {
    const agents = [['Claude Code', 600, 166], ['Codex', 788, 102], ['Cursor', 912, 110], ['9 more', 1044, 96]];
    return [
      text(56, 172, 'zakera', { size: 118, bold: true }),
      text(58, 264, 'ذاكرة', { size: 76, bold: true, fill: c.stamp, more: ' text-anchor="end" direction="rtl"' }),
      lines(58, 334, ['Approved lessons for every coding agent,', 'found by meaning, all on your Mac.'], { size: 25, fill: c.soft }),
      ...agents.map(([, x, w]) => wire(`M870 216 C870 290 ${x + w / 2} 262 ${x + w / 2} 330`, { stroke: c.stamp, head: 's' })),
      box(600, 56, 540, 160),
      text(632, 100, 'lesson, all projects', { size: 20, mono: true, fill: c.soft }),
      lines(632, 146, ['Store timestamps in UTC and', 'convert only when showing them'], { size: 27, bold: true, gap: 37 }),
      stamp(1086, 74, 58),
      ...agents.map(([name, x, w]) => box(x, 338, w, 50, { r: 25, stroke: c.stamp }) + text(x + w / 2, 370, name, { size: 21, bold: true, middle: true })),
    ];
  }],

  meaning: [1200, 648, 'A question in Egyptian Arabic finds a lesson written in English. Word search finds 0 of 24 such questions, search by meaning finds 24 of 24', () => {
    const dots = (x, y, right, fill) => Array.from({ length: 24 }, (_, i) => `<circle cx="${x + (i % 12) * 27}" cy="${y + Math.floor(i / 12) * 27}" r="9.5" fill="${i < right ? fill : 'none'}" stroke="${i < right ? fill : c.off}" stroke-width="2.5"/>`).join('');
    const cell = (x, y, right, fill) => dots(x, y, right, fill) + text(x + 330, y + 26, `${right}`, { size: 36, bold: true, fill: right ? c.ink : c.soft });
    return [
      text(60, 66, 'You ask, in your own words', { size: 23, fill: c.soft }),
      box(60, 88, 470, 124, { fill: c.goldBg, stroke: c.gold, r: 22 }),
      text(504, 140, 'العميل اتخصم منه مرتين', { size: 32, bold: true, rtl: true }),
      text(504, 186, 'لما عدنا المحاولة', { size: 32, bold: true, rtl: true }),
      text(60, 246, '“The customer was charged twice when we retried.”', { size: 19, fill: c.soft }),
      wire('M532 150 C590 150 604 150 654 150', { stroke: c.gold, width: 4, head: 'g' }),
      text(670, 66, 'The agent gets the lesson', { size: 23, fill: c.soft }),
      box(670, 88, 470, 158),
      lines(698, 136, ['Make retried writes idempotent', 'with a request key'], { size: 26, bold: true, gap: 35 }),
      text(698, 216, 'A retried payment charged twice.', { size: 20, fill: c.soft }),
      stamp(1092, 214, 46),
      `<path d="M60 306H1140" stroke="${c.line}" stroke-width="2"/>`,
      text(60, 356, 'Right lesson found, out of 24 questions', { size: 27, bold: true }),
      text(280, 404, 'Asked in English', { size: 22, fill: c.soft }), text(728, 404, 'Asked in Egyptian Arabic', { size: 22, fill: c.soft }),
      text(60, 462, 'Matching words', { size: 24 }), cell(290, 440, 20, c.soft), cell(738, 440, 0, c.soft),
      text(60, 556, 'By meaning', { size: 24, bold: true }), cell(290, 534, 24, c.stamp), cell(738, 534, 24, c.stamp),
      text(60, 616, 'Bundled exam: 24 sample lessons, right lesson among the first three. Run it yourself: zakera exam', { size: 18, fill: c.soft }),
    ];
  }],

  'how-it-works': [1200, 664, 'The parts of zakera: you approve lessons, they are Markdown files, zakera reads them and answers the hooks of your agents, with a local engine, an index and word search behind it', () => {
    const part = (x, y, w, h, title, body, o = {}) => box(x, y, w, h, o) + text(x + 22, y + 42, title, { size: 26, bold: true, fill: o.title }) + lines(x + 22, y + 76, body, { size: 19, fill: c.soft, gap: 26 });
    return [
      box(24, 24, 1152, 616, { fill: 'none', dash: '10 9', r: 24 }),
      text(56, 70, 'zakera runs entirely on your Mac', { size: 22, bold: true, fill: c.soft }),
      wire('M1026 150 V104 H146 V146', { dash: '7 7' }),
      `<rect x="470" y="88" width="296" height="32" fill="${c.bg}"/>`, text(618, 111, 'an agent proposes a lesson', { size: 20, middle: true, fill: c.soft }),
      part(56, 150, 192, 158, 'You', ['read it, then', 'type yes', 'in a terminal']),
      part(316, 150, 236, 158, 'Lessons', ['Markdown files,', 'one folder per project.', 'The source of truth']),
      part(620, 150, 230, 158, 'zakera', ['one small program,', 'no dependencies.', 'One command for all'], { fill: c.stamp, stroke: c.stamp }).replaceAll(`fill="${c.soft}"`, `fill="${c.card}"`).replace(`fill="${c.ink}"`, `fill="${c.card}"`),
      part(918, 150, 226, 158, 'Your agents', ['Claude Code, Codex,', 'Cursor and 9 more,', 'through their hooks']),
      wire('M248 236 H308'), wire('M552 236 H612'), wire('M850 236 H910'),
      stamp(250, 292, 38),
      wire('M735 308 V386', { end: false }), wire('M735 386 H434 V440'), wire('M735 386 H1031 V440'), wire('M735 380 V440'),
      part(316, 448, 236, 158, 'Index', ['one SQLite file.', 'A cache: delete it and', 'it fills itself again']),
      part(596, 448, 278, 158, 'Engine', ['EmbeddingGemma 300M.', 'Private socket, no port.', 'Sleeps when idle']),
      part(918, 448, 226, 158, 'Word search', ['answers when the', 'engine is asleep,', 'slow or switched off'], { dash: '7 7' }),
      lines(56, 490, ['Found by meaning.', 'If the engine is', 'away, by words.', 'No network needed.'], { size: 21, fill: c.soft, gap: 30 }),
    ];
  }],

  moments: [1200, 470, 'When an agent gets a lesson: at session start, with the first message, and after a failed tool call', () => {
    const at = (x, title, body, kind, say, lesson) => [
      `<circle cx="${x + 14}" cy="76" r="13" fill="${c.stamp}"/>`,
      text(x, 134, title, { size: 29, bold: true }), lines(x, 170, body, { size: 21, fill: c.soft, gap: 29 }),
      box(x, 232, 340, 78, { fill: kind === 'error' ? c.term : c.goldBg, stroke: kind === 'error' ? c.term : c.gold, r: 16 }),
      lines(x + 20, say.length > 1 ? 265 : 278, say, { size: kind === 'error' ? 18 : 20, mono: kind === 'error', fill: kind === 'error' ? '#FFB4A8' : c.ink, gap: 27 }),
      wire(`M${x + 40} 310 V344`),
      box(x, 350, 340, 84, { stroke: c.stamp, width: 2.5 }), lines(x + 22, 384, lesson, { size: 20, bold: true, gap: 28 }),
    ].join('');
    return [
      `<path d="M74 76H1126" stroke="${c.line}" stroke-width="4"/>`,
      at(60, 'A session starts', ['The lessons of this project,', 'then the ones for all projects'], 'open', ['You open the shop project'], ['Prices are stored as', 'whole piastres']),
      at(430, 'Your first message', ['The lessons that match', 'what you asked, by meaning'], 'say', ['“An old coupon still', 'gives a discount”'], ['Check discount codes again', 'on the server at payment']),
      at(800, 'A tool call fails', ['The lesson that recorded', 'this exact error line'], 'error', ['error TS2550: Property', "'findLast' does not exist"], ['Set the build target', 'to ES2023']),
    ];
  }],

  lesson: [1200, 330, 'The life of a lesson: proposed, approved by you, shown to agents, and expired after 180 days unless it is learned again', () => {
    const stage = (x, w, title, body, o = {}) => box(x, 60, w, 128, o) + text(x + 22, 104, title, { size: 26, bold: true }) + lines(x + 22, 138, body, { size: 19, fill: c.soft, gap: 26 });
    return [
      stage(40, 236, 'Proposed', ['by you or an agent;', 'no agent sees it yet'], { dash: '7 7' }), wire('M276 124 H392'), text(332, 108, 'yes', { size: 21, bold: true, middle: true, fill: c.stamp }),
      stage(400, 260, 'Approved', ['a file you can read,', 'edit and move'], { stroke: c.stamp, width: 3 }), stamp(634, 70, 40), wire('M660 124 H732'),
      stage(740, 180, 'In use', ['for 180 days, in', 'every agent']), wire('M920 124 H968'),
      stage(976, 184, 'Expired', ['no longer shown;', 'the file stays']),
      wire('M158 188 V262 H392'), text(332, 246, 'no', { size: 21, bold: true, middle: true, fill: c.soft }),
      box(400, 226, 340, 72, { fill: 'none', dash: '7 7' }), text(422, 270, 'Rejected: not proposed again', { size: 21, fill: c.soft }),
      wire('M868 188 V234 H792 V196', { stroke: c.gold, head: 'g' }), text(800, 272, 'learned again: 180 days more', { size: 21, fill: c.soft }),
    ];
  }],

  // The words of a real run, shortened. Each part appears once and stays; with reduced motion all of it is there at once.
  install: [1200, 692, 'Terminal: one install command, one question, the agents are connected, and the demo finds English lessons from Arabic questions', () => {
    const out = []; let y = 92; let at = 0.2;
    const P = '#EEF1FF'; const S = '#A9B3DC'; const B = '#9AA7FF'; const G = '#FFC65C';
    const put = (value, fill = S, o = {}) => { out.push(`<g class="in" style="animation-delay:${at.toFixed(2)}s">${typeof value === 'string' ? text(44, y, value, { size: 19.5, mono: true, fill, bold: o.bold }) : value(y)}</g>`); y += o.gap || 29; at += o.wait ?? 0.12; };
    const pair = (label, value, fill, rtl) => (line) => text(66, line, label, { size: 19.5, mono: true, fill: S }) + (rtl ? text(622, line, value, { size: 23, fill, rtl: true, bold: true }) : text(160, line, value, { size: 19.5, mono: true, fill }));
    put('$ curl -fsSL https://raw.githubusercontent.com/Hany-R-Mahmoud/zakera/main/install.sh | sh', P, { bold: true, gap: 42, wait: 0.9 });
    put('This will:', P);
    put('  - put the program in ~/.zakera and the command in /opt/homebrew/bin');
    put('  - install with Homebrew: llama.cpp');
    put('  - download the EmbeddingGemma model from Hugging Face (313 MB)');
    put('  - start the local engine now and at login (no network port)');
    put('  - connect: Claude Code, Codex, Cursor', S, { gap: 40, wait: 0.6 });
    put('Continue and accept the Gemma terms? [y/N] y', G, { bold: true, gap: 40, wait: 1.1 });
    put('  Claude Code  connected', B); put('  Codex        connected', B); put('  Cursor       connected', B, { gap: 40, wait: 0.5 });
    put('Ready.', P, { bold: true, gap: 46, wait: 1.1 });
    put('$ zakera demo', P, { bold: true, gap: 42, wait: 0.8 });
    put(pair('asked', 'العميل اتخصم منه مرتين لما عدنا المحاولة', G, true), G, { gap: 32, wait: 0.5 });
    put(pair('lesson', 'Make retried writes idempotent with a request key', P), P, { gap: 42, wait: 0.7 });
    put(pair('asked', 'الأيقونة ظاهرة في الناحية الغلط في النسخة العربي', G, true), G, { gap: 32, wait: 0.5 });
    put(pair('lesson', 'For right-to-left pages use logical CSS properties', P), P);
    return [box(12, 12, 1176, 668, { fill: c.term, stroke: c.line, r: 18 }), ...['#FF6F61', '#FFC65C', '#5BD08D'].map((fill, i) => `<circle cx="${44 + i * 24}" cy="42" r="7" fill="${fill}"/>`), ...out];
  }],
};

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-images-'));
function fontFaces(svg) {
  const letters = path.join(scratch, 'letters.txt');
  fs.writeFileSync(letters, [...new Set(svg.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))].join(''));
  return FONTS.filter(([family, weight]) => (family === 'M' ? svg.includes('class="m"') && (weight === 400 || /font-weight="700"[^>]*class="m"/.test(svg)) : family === 'L' || /[\u0600-\u06FF]/.test(svg))).map(([family, weight, file]) => {
    const target = path.join(scratch, 'subset.woff2');
    execFileSync('uv', ['run', '--offline', '--no-project', '--with', 'fonttools', '--with', 'brotli', 'pyftsubset', file, `--text-file=${letters}`, '--layout-features=*', '--flavor=woff2', `--output-file=${target}`], { stdio: ['ignore', 'ignore', 'inherit'] });
    return `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(target).toString('base64')})}`;
  }).join('');
}

try {
  for (const [name, [w, h, label, draw]] of Object.entries(PICTURES)) {
    let faces = '';
    for (const [theme, colours] of Object.entries(THEMES)) {
      c = colours;
      const head = (id, fill) => `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="${fill}"/></marker>`;
      const body = draw().join('\n');
      faces ||= fontFaces(body);
      const style = `${faces}text{font-family:L,A,"IBM Plex Sans",sans-serif}.m{font-family:M,A,ui-monospace,monospace;font-variant-ligatures:none}${body.includes('class="in"') ? '@keyframes in{from{opacity:0}to{opacity:1}}.in{animation:in .25s both}@media (prefers-reduced-motion:reduce){.in{animation:none}}' : ''}`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">\n<style>${style}</style>\n<defs>${head('a', c.soft)}${head('g', c.gold)}${head('s', c.stamp)}</defs>\n<rect width="${w}" height="${h}" rx="24" fill="${c.bg}"/>\n${body}\n</svg>\n`;
      fs.writeFileSync(path.join(__dirname, `${name}-${theme}.svg`), svg);
      console.log(`${name}-${theme}.svg ${(svg.length / 1024).toFixed(0)} KB`);
    }
  }
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }

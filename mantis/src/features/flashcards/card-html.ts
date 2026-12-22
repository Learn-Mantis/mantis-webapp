import type { Colors } from '@/lib/theme';
import type { StudyCard } from './api';
import { escapeHtml } from './html';

/**
 * Builds the HTML document a card is shown in. Anki decks carry their own HTML
 * and note-type CSS (rendered from the note's templates at import time); cards
 * made in the app are plain text and get the Mantis card styling.
 */

function plainFront(card: StudyCard) {
  return `<div class="m-q">${escapeHtml(card.front)}</div>`;
}

/** Notes added in Mantis (pearl, mnemonic), shown under any answer. */
function notes(card: StudyCard) {
  return [
    card.clinical_pearl && `<p class="m-pearl">${escapeHtml(card.clinical_pearl)}</p>`,
    card.mnemonic && `<p class="m-mnem">${escapeHtml(card.mnemonic)}</p>`,
  ]
    .filter(Boolean)
    .join('');
}

function plainBack(card: StudyCard) {
  const extra = (card.explanation ? `<p class="m-x">${escapeHtml(card.explanation)}</p>` : '') + notes(card);
  return `${plainFront(card)}<hr id="answer"><div class="m-a">${escapeHtml(card.back)}</div>${extra}`;
}

export function cardBody(card: StudyCard, side: 'front' | 'back'): string {
  if (side === 'front') return card.front_html ?? plainFront(card);
  return card.back_html ? card.back_html + notes(card) : plainBack(card);
}

export function cardDocument(card: StudyCard, side: 'front' | 'back', c: Colors, dark: boolean): string {
  const body = cardBody(card, side);
  const isAnki = Boolean(card.front_html);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
html,body{margin:0;padding:0;background:transparent;}
body{color:${c.fg};font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:19px;line-height:1.5;
  -webkit-text-size-adjust:100%;word-wrap:break-word;padding:4px 2px 24px;}
.card{background:transparent !important;color:${c.fg};}
img{max-width:100%;height:auto;}
hr#answer{border:0;border-top:1px solid ${c.line2};margin:18px 0;}
a{color:${c.link};}
.cloze{font-weight:600;color:${dark ? '#a9d872' : '#267333'};}
table{border-collapse:collapse;max-width:100%;} td,th{border:1px solid ${c.line2};padding:4px 6px;}
.m-q{font-size:20px;font-weight:500;text-align:center;}
.m-a{font-size:18px;text-align:center;}
.m-x{font-size:15px;color:${c.fg2};text-align:center;}
.m-pearl{font-size:14px;color:${c.fg3};text-align:center;}
.m-mnem{font-size:14px;color:${c.onHighlight};text-align:center;}
details{margin-top:8px;color:${c.fg2};}
</style>
${isAnki && card.css ? `<style>${card.css}</style>` : ''}
${isAnki ? `<style>.card{background:transparent !important;}${dark ? `.card{color:${c.fg} !important;}` : ''}</style>` : ''}
</head><body class="card${dark ? ' nightMode night_mode' : ''}">${body}</body></html>`;
}

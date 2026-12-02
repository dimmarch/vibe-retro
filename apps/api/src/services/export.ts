import { CARD_TYPES, CARD_TYPE_COLORS, CARD_TYPE_LABELS, groupStacks, orderStacks, type CardDto, type RoomDto } from '@campfire/shared';

export type ExportData = { room: RoomDto; cards: CardDto[]; exportedAt: Date; tz: string };

const resolveTz = (tz: string): string => {
  try {
    new Intl.DateTimeFormat('ru-RU', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
};

export function formatTime(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: resolveTz(tz),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

function dateParts(d: Date, tz: string): { year: string; month: string; day: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: resolveTz(tz),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { year: get('year'), month: get('month'), day: get('day') };
}

export const formatDate = (d: Date, tz: string): string => {
  const { year, month, day } = dateParts(d, tz);
  return `${day}.${month}.${year}`;
};

export const formatIsoDate = (d: Date, tz: string): string => {
  const { year, month, day } = dateParts(d, tz);
  return `${year}-${month}-${day}`;
};

const formatStamp = (d: Date, tz: string): string => `${formatDate(d, tz)} ${formatTime(d, tz)}`;

const participants = (cards: CardDto[]): string[] =>
  [...new Set(cards.map((c) => c.author.name))].sort((a, b) => a.localeCompare(b, 'ru'));

const escapeMd = (s: string): string => s.replace(/[\\*_`[\]<>]/g, '\\$&');

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const votesSuffix = (n: number): string => (n > 0 ? ` ★ ${n}` : '');

const mdItem = (c: CardDto, indent: string, suffix: string, tz: string): string => {
  const text = escapeMd(c.text.replace(/\r\n?/g, '\n')).split('\n').join(`\n${indent}  `);
  return `${indent}- ${text} — *${escapeMd(c.author.name)}*, ${formatTime(new Date(c.createdAt), tz)}${suffix}`;
};

const htmlItem = (c: CardDto, suffix: string, nested: string, tz: string): string =>
  `<li><div class="text">${escapeHtml(c.text)}</div><div class="meta">${escapeHtml(c.author.name)}, ${formatTime(new Date(c.createdAt), tz)}${suffix}</div>${nested}</li>`;

export function renderMarkdown({ room, cards, exportedAt, tz }: ExportData): string {
  const names = participants(cards).map(escapeMd);
  const out: string[] = [
    `# ${escapeMd(room.name)}`,
    '',
    `Экспорт: ${formatStamp(exportedAt, tz)}`,
    `Участники: ${names.length ? names.join(', ') : '—'}`,
  ];
  for (const type of CARD_TYPES) {
    out.push('', `## ${CARD_TYPE_LABELS[type]}`, '');
    const items = cards.filter((c) => c.type === type);
    if (!items.length) {
      out.push('_Нет карточек_');
      continue;
    }
    for (const stack of orderStacks(groupStacks(items), room.sortByVotes)) {
      const count = stack.cards.length;
      out.push(mdItem(stack.top, '', `${count > 1 ? ` (×${count})` : ''}${votesSuffix(stack.votes)}`, tz));
      for (const c of stack.cards.slice(1)) out.push(mdItem(c, '  ', '', tz));
    }
  }
  return out.join('\n') + '\n';
}

export function renderHtml({ room, cards, exportedAt, tz }: ExportData): string {
  const columns = CARD_TYPES.map((type) => {
    const items = cards.filter((c) => c.type === type);
    const body = items.length
      ? orderStacks(groupStacks(items), room.sortByVotes)
          .map((stack) => {
            const rest = stack.cards.slice(1);
            const nested = rest.length
              ? `<ul class="stack">${rest.map((c) => htmlItem(c, '', '', tz)).join('')}</ul>`
              : '';
            return htmlItem(stack.top, `${rest.length ? ` (×${stack.cards.length})` : ''}${votesSuffix(stack.votes)}`, nested, tz);
          })
          .join('')
      : '<li class="empty">Нет карточек</li>';
    return `<section style="border-top-color:${CARD_TYPE_COLORS[type]}"><h2 style="color:${CARD_TYPE_COLORS[type]}">${CARD_TYPE_LABELS[type]}</h2><ul>${body}</ul></section>`;
  }).join('\n');
  const names = participants(cards).map(escapeHtml);
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${escapeHtml(room.name)}</title>
<style>
body { font-family: system-ui, sans-serif; background: #1d1a17; color: #eee; margin: 0; padding: 24px; }
h1 { margin: 0 0 4px; }
.sub { color: #aaa; margin: 2px 0; }
.cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 24px; align-items: start; }
section { background: #2a2622; border-top: 4px solid; border-radius: 6px; padding: 12px 16px; }
h2 { margin: 0 0 8px; font-size: 18px; }
ul { list-style: none; margin: 0; padding: 0; }
li { background: #35302b; border-radius: 4px; padding: 8px 10px; margin-bottom: 8px; }
.stack { margin-top: 8px; margin-left: 12px; }
.stack li { margin-bottom: 4px; }
.text { white-space: pre-wrap; overflow-wrap: anywhere; }
.meta { color: #aaa; font-size: 12px; margin-top: 4px; }
.empty { color: #888; font-style: italic; background: none; }
</style>
</head>
<body>
<h1>${escapeHtml(room.name)}</h1>
<div class="sub">Экспорт: ${formatStamp(exportedAt, tz)}</div>
<div class="sub">Участники: ${names.length ? names.join(', ') : '—'}</div>
<div class="cols">
${columns}
</div>
</body>
</html>
`;
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugify(name: string): string {
  const slug = [...name.toLowerCase()]
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'room';
}

/** Unicode-preserving variant of the slug, for the RFC 5987 filename* parameter. */
const unicodeSlug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'room';

export function contentDisposition(roomName: string, date: string, ext: string): string {
  const ascii = `retro-${slugify(roomName)}-${date}.${ext}`;
  const utf8 = encodeURIComponent(`retro-${unicodeSlug(roomName)}-${date}.${ext}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

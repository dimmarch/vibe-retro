import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_ROOM_SETTINGS, type CardDto, type RoomDto, type UserDto } from '@campfire/shared';
import { formatTime, renderHtml, renderMarkdown, type ExportData } from '../src/services/export';
import { buildTestApp } from './helpers';

const mkCard = (id: string, type: CardDto['type'], text: string, author: string, createdAt: string): CardDto => ({
  id,
  roomId: 'room0001',
  type,
  text,
  author: { id: `u-${author}`, name: author, avatar: { kind: 'preset', ref: 'bottts-1' } },
  createdAt,
  updatedAt: createdAt,
  stackId: null,
  stackPos: null,
  votes: 0,
  votesRev: 0,
});

const fixture = (cards: CardDto[], tz = 'Europe/Moscow'): ExportData => ({
  room: { id: 'room0001', name: 'Ретро спринта', adminId: 'u-admin', voting: false, sortByVotes: false, settings: DEFAULT_ROOM_SETTINGS, createdAt: '2026-12-01T09:00:00.000Z' },
  cards,
  exportedAt: new Date('2026-12-01T10:30:00Z'),
  tz,
});

const base = [
  mkCard('1', 'good', 'Релиз прошёл гладко', 'Боря', '2026-12-01T10:05:00Z'),
  mkCard('2', 'good', 'Хорошая командная работа', 'Аня', '2026-12-01T10:06:00Z'),
  mkCard('3', 'bad', 'Долгое ревью', 'Аня', '2026-12-01T10:07:00Z'),
];

describe('export rendering', () => {
  it('renders markdown snapshot', () => {
    expect(renderMarkdown(fixture(base))).toMatchInlineSnapshot(`
      "# Ретро спринта

      Экспорт: 01.12.2026 13:30
      Участники: Аня, Боря

      ## Хорошо

      - Релиз прошёл гладко — *Боря*, 13:05
      - Хорошая командная работа — *Аня*, 13:06

      ## Плохо

      - Долгое ревью — *Аня*, 13:07

      ## Предложения

      _Нет карточек_
      "
    `);
  });

  it('renders stacks nested in markdown and html', () => {
    const t = { ...mkCard('t', 'good', 'Верх', 'Аня', '2026-12-01T10:05:00Z'), stackId: 's1', stackPos: 0 };
    const o1 = { ...mkCard('o1', 'good', 'Вложенная\n*вторая*', 'Боря', '2026-12-01T10:06:00Z'), stackId: 's1', stackPos: 1 };
    const md = renderMarkdown(fixture([t, o1]));
    expect(md).toContain('- Верх — *Аня*, 13:05 (×2)\n  - Вложенная\n    \\*вторая\\* — *Боря*, 13:06\n');
    const html = renderHtml(fixture([t, o1]));
    expect(html).toContain(
      '<li><div class="text">Верх</div><div class="meta">Аня, 13:05 (×2)</div><ul class="stack"><li><div class="text">Вложенная\n*вторая*</div><div class="meta">Боря, 13:06</div></li></ul></li>',
    );
  });

  it('formats time in tz and falls back to UTC for invalid tz', () => {
    const d = new Date('2026-12-01T10:05:00Z');
    expect(formatTime(d, 'Europe/Moscow')).toBe('13:05');
    expect(formatTime(d, 'Mars/Olympus')).toBe('10:05');
    const md = renderMarkdown(fixture(base, 'Mars/Olympus'));
    expect(md).toContain('Экспорт: 01.12.2026 10:30');
    expect(md).toContain('*Боря*, 10:05');
  });

  it('neutralizes markup in html and markdown', () => {
    const evil = mkCard('9', 'idea', '<script>alert(1)</script>\n*жирно* | x', 'Эй_*', '2026-12-01T10:05:00Z');
    const html = renderHtml(fixture([evil]));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('white-space: pre-wrap');
    const md = renderMarkdown(fixture([evil]));
    const lines = md.split('\n');
    const i = lines.findIndex((l) => l.startsWith('- \\<script'));
    expect(i).toBeGreaterThan(-1);
    expect(lines[i + 1]!.startsWith('  \\*жирно\\* | x')).toBe(true);
    expect(md).toContain('— *Эй\\_\\**, 13:05');
    expect(lines[i + 1]!.startsWith('  ')).toBe(true);
  });

  it('html is self-contained with all three columns', () => {
    const html = renderHtml(fixture(base));
    expect(html).toContain('Ретро спринта');
    expect(html).toContain('#4fa34f');
    expect(html).not.toMatch(/https?:\/\//);
  });
});

describe('export votes', () => {
  const voted = (c: CardDto, votes: number): CardDto => ({ ...c, votes });
  const fx = (cards: CardDto[], sortByVotes: boolean): ExportData => {
    const f = fixture(cards);
    return { ...f, room: { ...f.room, sortByVotes } };
  };

  it('prints ★ N after the stack marker, in md and html', () => {
    const t = { ...voted(mkCard('t', 'good', 'Верх', 'Аня', '2026-12-01T10:05:00Z'), 1), stackId: 's1', stackPos: 0 };
    const o = { ...voted(mkCard('o', 'good', 'Низ', 'Боря', '2026-12-01T10:06:00Z'), 2), stackId: 's1', stackPos: 1 };
    const plain = mkCard('p', 'good', 'Без', 'Аня', '2026-12-01T10:07:00Z');
    const md = renderMarkdown(fx([t, o, plain], false));
    expect(md).toContain('- Верх — *Аня*, 13:05 (×2) ★ 3\n');
    expect(md).not.toContain('★ 0');
    expect(renderHtml(fx([t, o, plain], false))).toContain('Аня, 13:05 (×2) ★ 3</div>');
    expect(renderMarkdown(fx([voted(plain, 3)], false))).toContain('13:07 ★ 3\n');
  });

  it('orders units by votes when sortByVotes is on', () => {
    const old = mkCard('1', 'good', 'Старая', 'Аня', '2026-12-01T10:05:00Z');
    const fresh = voted(mkCard('2', 'good', 'Новая', 'Аня', '2026-12-01T10:06:00Z'), 2);
    const byTime = renderMarkdown(fx([old, fresh], false));
    expect(byTime.indexOf('Старая')).toBeLessThan(byTime.indexOf('Новая'));
    const byVotes = renderMarkdown(fx([old, fresh], true));
    expect(byVotes.indexOf('Новая')).toBeLessThan(byVotes.indexOf('Старая'));
    const html = renderHtml(fx([old, fresh], true));
    expect(html.indexOf('Новая')).toBeLessThan(html.indexOf('Старая'));
  });
});

describe('export route', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    ({ app } = await buildTestApp());
  });
  afterAll(() => app.close());

  it('validates format, room, and sets attachment headers', async () => {
    const u = (
      await app.inject({
        method: 'POST',
        url: '/api/users',
        payload: {
          name: 'Аня',
          avatar: { kind: 'preset', ref: 'bottts-1' },
          outfit: { top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' },
        },
      })
    ).json<UserDto>();
    const room = (
      await app.inject({ method: 'POST', url: '/api/rooms', headers: { 'x-user-id': u.id }, payload: { name: 'Ретро №1' } })
    ).json<RoomDto>();
    await app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/cards`,
      headers: { 'x-user-id': u.id },
      payload: { type: 'good', text: 'ok' },
    });

    expect((await app.inject({ url: `/api/rooms/${room.id}/export?format=pdf` })).statusCode).toBe(400);
    expect((await app.inject({ url: `/api/rooms/${room.id}/export` })).statusCode).toBe(400);
    const missing = await app.inject({ url: '/api/rooms/zzzzzzzz/export?format=md' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'Комната не найдена' });
    expect((await app.inject({ url: '/api/rooms/bad/export?format=md' })).statusCode).toBe(404);

    const md = await app.inject({ url: `/api/rooms/${room.id}/export?format=md&tz=Europe/Moscow` });
    expect(md.statusCode).toBe(200);
    expect(md.headers['content-type']).toBe('text/markdown; charset=utf-8');
    const cd = md.headers['content-disposition'] as string;
    expect(cd).toMatch(/^attachment; filename="retro-retro-1-\d{4}-\d{2}-\d{2}\.md"; filename\*=UTF-8''/);
    expect(md.body).toContain('# Ретро №1');
    expect(md.body).toContain('*Аня*');

    const html = await app.inject({ url: `/api/rooms/${room.id}/export?format=html` });
    expect(html.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(html.headers['content-disposition']).toContain('.html"');
  });
});

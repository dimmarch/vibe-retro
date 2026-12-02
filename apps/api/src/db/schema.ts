import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { CardType, Outfit } from '@campfire/shared';

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  avatarKind: text('avatar_kind').$type<'upload' | 'preset'>().notNull(),
  avatarRef: text('avatar_ref').notNull(),
  outfit: jsonb('outfit').$type<Outfit>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rooms = pgTable('rooms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  adminId: uuid('admin_id')
    .notNull()
    .references(() => users.id),
  voting: boolean('voting').notNull().default(false),
  sortByVotes: boolean('sort_by_votes').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const roomVisits = pgTable(
  'room_visits',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id),
    lastVisitedAt: timestamp('last_visited_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roomId] }),
    index('room_visits_user_last_visited_idx').on(t.userId, t.lastVisitedAt),
  ],
);

export const cards = pgTable(
  'cards',
  {
    id: uuid('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    type: text('type').$type<CardType>().notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by')
      .notNull()
      .references(() => users.id),
    stackId: uuid('stack_id'),
    stackPos: integer('stack_pos'),
    votes: integer('votes').notNull().default(0),
  },
  (t) => [
    index('cards_room_id_idx').on(t.roomId),
    index('cards_room_stack_idx').on(t.roomId, t.stackId),
    check('cards_stack_fields_check', sql`(${t.stackId} is null) = (${t.stackPos} is null)`),
  ],
);

export const roomPins = pgTable(
  'room_pins',
  {
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    pinsLeft: integer('pins_left').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    check('room_pins_pins_left_check', sql`${t.pinsLeft} between 0 and 3`),
  ],
);

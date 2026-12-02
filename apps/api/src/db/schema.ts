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

export const rooms = pgTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    /** The creator, made the first admin. Permissions come from room_admins, not from this column. */
    adminId: uuid('admin_id')
      .notNull()
      .references(() => users.id),
    voting: boolean('voting').notNull().default(false),
    sortByVotes: boolean('sort_by_votes').notNull().default(false),
    pinsPerUser: integer('pins_per_user').notNull().default(3),
    maxVotesPerCard: integer('max_votes_per_card').notNull().default(10),
    oneVotePerCard: boolean('one_vote_per_card').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('rooms_pins_per_user_check', sql`${t.pinsPerUser} between 1 and 20`),
    check('rooms_max_votes_per_card_check', sql`${t.maxVotesPerCard} between 1 and 50`),
  ],
);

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
    // Bumped with every change to votes (same UPDATE), so clients can order vote counts.
    votesRev: integer('votes_rev').notNull().default(0),
  },
  (t) => [
    index('cards_room_id_idx').on(t.roomId),
    index('cards_room_stack_idx').on(t.roomId, t.stackId),
    check('cards_stack_fields_check', sql`(${t.stackId} is null) = (${t.stackPos} is null)`),
  ],
);

/** Room admins: the creator plus everyone an admin granted the rights to. Never revoked. */
export const roomAdmins = pgTable(
  'room_admins',
  {
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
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
    bonus: integer('bonus').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    check('room_pins_bonus_check', sql`${t.bonus} >= 0`),
  ],
);

export const cardVotes = pgTable(
  'card_votes',
  {
    cardId: uuid('card_id')
      .notNull()
      .references(() => cards.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    count: integer('count').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.cardId, t.userId] }),
    index('card_votes_user_idx').on(t.userId),
    check('card_votes_count_check', sql`${t.count} > 0`),
  ],
);

/** Shared gallery of uploaded photos; a row is never removed, only marked deleted (the file stays on disk). */
export const photos = pgTable('photos', {
  ref: text('ref').primaryKey(),
  authorId: uuid('author_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

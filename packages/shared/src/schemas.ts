import { z } from 'zod';
import { BOTTOM_KINDS, CARD_TYPES, LIMITS, PALETTE, SETTINGS_LIMITS, TOP_KINDS, type ColorId } from './constants';

const text = (max: number) => z.string().trim().min(1).max(max);
const colorIds = PALETTE.map((c) => c.id) as [ColorId, ...ColorId[]];

export const OutfitSchema = z.object({
  top: z.enum(TOP_KINDS),
  topColor: z.enum(colorIds),
  bottom: z.enum(BOTTOM_KINDS),
  bottomColor: z.enum(colorIds),
  /** Seed of the random accessory mix; absent = seeded by the user id. */
  gearSeed: z.string().min(1).max(64).optional(),
});

export const AvatarSchema = z.object({
  kind: z.enum(['upload', 'preset']),
  ref: z.string().min(1).max(128),
});
export type Avatar = z.infer<typeof AvatarSchema>;

export const CreateUserBody = z.object({
  name: text(LIMITS.name),
  avatar: AvatarSchema,
  outfit: OutfitSchema,
});
export const UpdateUserBody = CreateUserBody.partial();


export const CreateCardBody = z.object({
  type: z.enum(CARD_TYPES),
  text: text(LIMITS.cardText),
});
export const UpdateCardBody = z
  .object({ text: text(LIMITS.cardText), type: z.enum(CARD_TYPES) })
  .partial()
  .refine((v) => v.text !== undefined || v.type !== undefined, { message: 'at least one field is required' });

export const SetAdminBody = z.object({ userId: z.string().uuid() });
export const BanBody = z.object({ userId: z.string().uuid() });
export const VotingBody = z
  .object({ voting: z.boolean().optional(), sortByVotes: z.boolean().optional() })
  .refine((v) => v.voting !== undefined || v.sortByVotes !== undefined, { message: 'at least one field is required' });
export const MergeStacksBody = z.object({
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
  whole: z.boolean(),
});

const ranged = ([min, max]: readonly [number, number]) => z.number().int().min(min).max(max);
export const RoomSettingsFields = z.object({
  pinsPerUser: ranged(SETTINGS_LIMITS.pinsPerUser).optional(),
  maxVotesPerCard: ranged(SETTINGS_LIMITS.maxVotesPerCard).optional(),
  oneVotePerCard: z.boolean().optional(),
});
export const RoomSettingsBody = RoomSettingsFields.refine((v) => Object.values(v).some((x) => x !== undefined), {
  message: 'at least one field is required',
});
export const CreateRoomBody = z.object({ name: text(LIMITS.roomName), settings: RoomSettingsFields.optional() });
export const GrantPinsBody = z.object({ userId: z.string().uuid(), amount: ranged(SETTINGS_LIMITS.grant) });

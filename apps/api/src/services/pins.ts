import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { roomPins } from '../db/schema';

/** Pins the user still holds in the room, or null if they have not taken any yet. */
export async function getPins(db: Db, roomId: string, userId: string): Promise<number | null> {
  const [row] = await db
    .select({ pinsLeft: roomPins.pinsLeft })
    .from(roomPins)
    .where(and(eq(roomPins.roomId, roomId), eq(roomPins.userId, userId)))
    .limit(1);
  return row ? row.pinsLeft : null;
}

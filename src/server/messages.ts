import { db, UserError } from "./db";
import { roomKey } from "./actions";
import { canEnterRoom } from "./visibility";
import type { Me } from "./state";
import type { Message, RoomKind } from "@/lib/types";

/** The latest messages in a room, oldest first. */
export async function readMessages(me: Me, kind: RoomKind, memberIds: string[]): Promise<Message[]> {
  if (!canEnterRoom(me.id, kind, memberIds)) throw new UserError("That conversation isn't for you.", 403);
  const rows = await db()`
    select m.id, m.author_id, m.body, m.item_id, m.created_at from wishlist.messages m
    join wishlist.conversations c on c.id = m.conversation_id
    where c.family_id = ${me.familyId} and c.key = ${roomKey(kind, memberIds)}
    order by m.id desc limit 300`;
  return rows.reverse().map((m) => ({
    id: Number(m.id),
    authorId: m.author_id,
    body: m.body,
    itemId: m.item_id,
    at: m.created_at.toISOString(),
  }));
}

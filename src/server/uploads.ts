import { db, UserError, type Tx } from "./db";
import type { Me } from "./state";

// The browser shrinks pictures to well under this first.
const MAX_BYTES = 600_000;
const MAX_PER_FAMILY = 1_000;
const PATH = "/api/picture/";
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Goes by what's in the file, not what it says it is. */
function pictureType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function saveUpload(me: Me, req: Request): Promise<string> {
  const tooBig = () => new UserError("That picture is too big. Try a screenshot of it.", 413);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) throw tooBig();
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > MAX_BYTES) throw tooBig();
  const type = pictureType(data);
  if (!type) throw new UserError("That doesn't look like a picture.");

  const sql = db();
  // Pictures nobody ended up using, like from a form that was closed.
  await sql`delete from wishlist.uploads u where family_id = ${me.familyId} and created_at < now() - interval '1 day'
    and not exists (select 1 from wishlist.items where image = ${PATH} || u.id)
    and not exists (select 1 from wishlist.item_options where image = ${PATH} || u.id)`;
  const [{ n }] = await sql`select count(*)::int as n from wishlist.uploads where family_id = ${me.familyId}`;
  if (n >= MAX_PER_FAMILY) throw new UserError("Your family has run out of room for pictures. Remove some old gifts first.");
  const [row] = await sql`insert into wishlist.uploads (family_id, type, data) values (${me.familyId}, ${type}, ${data}) returning id`;
  return PATH + row.id;
}

/**
 * Any of the family can open a picture if they have its address. Addresses
 * can't be guessed, and only go out with gifts the person is allowed to see.
 */
export async function readUpload(me: Me, id: string): Promise<{ type: string; data: Buffer }> {
  const [row] = UUID.test(id) ? await db()`select type, data from wishlist.uploads where id = ${id} and family_id = ${me.familyId}` : [];
  if (!row) throw new UserError("That picture isn't here any more.", 404);
  return { type: row.type, data: row.data };
}

/** Uploads named in a change have to be this family's own. */
export async function checkUploads(tx: Tx, familyId: string, images: (string | null | undefined)[]) {
  const ids = [...new Set(images.filter((i): i is string => !!i?.startsWith(PATH)).map((i) => i.slice(PATH.length)))];
  if (!ids.length) return;
  const rows = await tx`select id from wishlist.uploads where family_id = ${familyId} and id = any(${ids}::uuid[])`;
  if (rows.length !== ids.length) throw new UserError("That picture isn't here any more. Add it again.");
}

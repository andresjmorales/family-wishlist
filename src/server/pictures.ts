import { db } from "./db";
import { lookUp } from "./link";

/** Finds pictures for a few gifts whose links nobody has looked at yet. */
export async function fillPictures(familyId: string, look: typeof lookUp = lookUp): Promise<number> {
  const sql = db();
  // Marked before looking, so two visitors never fetch the same page.
  const todo = await sql`
    update wishlist.items set looked_at = now() where id in (
      select id from wishlist.items where family_id = ${familyId} and url is not null and looked_at is null
      order by sort limit 6 for update skip locked)
    returning id, url, image`;
  const found = (await Promise.all(todo.filter((i) => !i.image).map(async (i) => ({ id: i.id, url: i.url, image: (await look(i.url)).image })))).filter((f) => f.image);
  // Moving rev on, even with nothing found, brings screens back for the next few.
  if (found.length || todo.length === 6) {
    await sql.begin(async (tx) => {
      await tx`update wishlist.families set rev = rev + 1 where id = ${familyId}`;
      for (const f of found) await tx`update wishlist.items set image = ${f.image} where id = ${f.id} and url = ${f.url} and image is null`;
    });
  }
  return todo.length;
}

/** For after a response has gone out: a missing picture is never worth an error. */
export const tryPictures = (familyId: string) => fillPictures(familyId).then(() => {}, (e) => console.error("pictures", e));

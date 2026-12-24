import { db, type Tx } from "./db";
import { canEnterRoom, canRestore, canSeeClaims, canSeeItem, groupsOf, type VisItem } from "./visibility";
import type { Claim, FamilyEvent, Item, Member, Room, State, Unit } from "@/lib/types";

/** How long a removed gift can be put back. */
export const RESTORE_DAYS = 30;

export interface Me {
  id: string;
  familyId: string;
  session?: string; // which sign-in this is
}

export async function currentRev(me: Me): Promise<number> {
  const [f] = await db()`select rev from wishlist.families where id = ${me.familyId}`;
  return Number(f.rev);
}

export async function readState(me: Me): Promise<State> {
  return (await db().begin("isolation level repeatable read read only", (tx) => loadState(tx, me))) as State;
}

/** The family's groups, with only the people still in the family. Households come first. */
export async function loadUnits(tx: Tx, familyId: string): Promise<Unit[]> {
  const rows = await tx`
    select u.id, u.name, u.household,
      (select coalesce(array_agg(m.id::text order by m.created_at, m.name), '{}') from wishlist.unit_members um
        join wishlist.members m on m.id = um.member_id where um.unit_id = u.id and m.archived_at is null) as member_ids
    from wishlist.units u where u.family_id = ${familyId} order by u.household desc, u.name`;
  return rows.map((u) => ({ id: u.id, name: u.name, household: u.household, memberIds: u.member_ids }));
}

export async function loadEvents(tx: Tx, familyId: string): Promise<FamilyEvent[]> {
  const rows = await tx`
    select e.id, e.name, e.day::text as day, e.everyone, e.closed_at is not null as closed,
      (select coalesce(array_agg(m.id::text order by m.created_at, m.name), '{}') from wishlist.event_members em
        join wishlist.members m on m.id = em.member_id where em.event_id = e.id) as member_ids
    from wishlist.events e where e.family_id = ${familyId}
    order by e.closed_at desc nulls first, e.day nulls last, e.created_at`;
  return rows.map((e) => ({ id: e.id, name: e.name, day: e.day, everyone: e.everyone, memberIds: e.member_ids, closed: e.closed }));
}

/** Everything `me` is allowed to know about their family, and nothing else. */
export async function loadState(tx: Tx, me: Me): Promise<State> {
  const fid = me.familyId;
  const [family] = await tx`select name, invite_code, pins_required, rev from wishlist.families where id = ${fid}`;
  const units = await loadUnits(tx, fid);
  const memberRows = await tx`
    select id, name, wrap, address, home_from::text as home_from, about,
           pin_hash is not null as has_pin, is_organizer, archived_at is not null as archived
    from wishlist.members where family_id = ${fid} order by created_at, name`;
  const events = await loadEvents(tx, fid);
  const itemRows = await tx`
    select i.*, (select closed_at from wishlist.events where id = i.closed_event_id) as closed_at, coalesce(array_agg(r.member_id::text) filter (where r.member_id is not null), '{}') as recipients
    from wishlist.items i left join wishlist.item_recipients r on r.item_id = i.id
    where i.family_id = ${fid} group by i.id order by i.favorite desc, i.sort`;
  const optionRows = await tx`
    select o.* from wishlist.item_options o join wishlist.items i on i.id = o.item_id
    where i.family_id = ${fid} order by o.sort`;
  const claimRows = await tx`
    select c.* from wishlist.claims c join wishlist.items i on i.id = c.item_id
    where i.family_id = ${fid} order by c.created_at`;
  const giverRows = await tx`
    select g.* from wishlist.claim_givers g
    join wishlist.claims c on c.id = g.claim_id join wishlist.items i on i.id = c.item_id
    where i.family_id = ${fid}`;
  const roomRows = await tx`
    select c.id, c.kind,
      (select coalesce(array_agg(m.member_id::text), '{}') from wishlist.conversation_members m
        where m.conversation_id = c.id) as member_ids,
      (select count(*)::int from wishlist.messages m
        where m.conversation_id = c.id and m.author_id <> ${me.id}
          and m.id > coalesce((select last_message_id from wishlist.reads r
            where r.conversation_id = c.id and r.member_id = ${me.id}), 0)) as unread,
      l.author_id, l.body, l.created_at as last_at
    from wishlist.conversations c
    left join lateral (select * from wishlist.messages m where m.conversation_id = c.id
      order by m.id desc limit 1) l on true
    where c.family_id = ${fid} order by l.id desc nulls last`;

  const members: Member[] = memberRows.map((m) => ({
    id: m.id,
    name: m.name,
    wrap: m.wrap,
    address: m.address,
    homeFrom: m.home_from,
    about: m.about,
    hasPin: m.has_pin,
    isOrganizer: m.is_organizer,
    archived: m.archived,
  }));
  const groups = groupsOf(units);
  const gone = new Set(members.filter((m) => m.archived).map((m) => m.id));
  const viewer = { id: me.id };

  const claimsByItem = new Map<string, Claim[]>();
  for (const c of claimRows) {
    const claim: Claim = {
      id: c.id,
      status: c.status,
      delivery: c.delivery,
      openToJoin: c.open_to_join,
      inStore: c.in_store,
      boughtBy: c.bought_by,
      paid: c.paid === null ? null : Number(c.paid),
      note: c.note,
      optionIds: c.option_ids,
      amount: c.amount === null ? null : Number(c.amount),
      eventId: c.event_id,
      createdAt: c.created_at.toISOString(),
      givers: giverRows
        .filter((g) => g.claim_id === c.id)
        .map((g) => ({ memberId: g.member_id, state: g.state, invitedBy: g.invited_by, settled: g.settled })),
    };
    claimsByItem.set(c.item_id, [...(claimsByItem.get(c.item_id) ?? []), claim]);
  }

  const items: Item[] = [];
  const history: Item[] = [];
  const removed: State["removed"] = [];
  for (const i of itemRows) {
    const claims = claimsByItem.get(i.id) ?? [];
    if (i.recipients.every((r: string) => gone.has(r))) continue;
    const vis: VisItem = {
      kind: i.kind,
      audience: i.audience,
      unitId: i.unit_id,
      addedBy: i.added_by,
      withdrawn: i.withdrawn_at !== null,
      removedBy: i.removed_by,
      closed: i.closed_event_id !== null,
      payers: claims.flatMap((c) => c.boughtBy ?? []),
      recipients: i.recipients,
      participants: claims.flatMap((c) => c.givers.map((g) => g.memberId)),
    };
    const restorable = canRestore(viewer, vis) && !i.relisted && Date.now() - (i.closed_at ?? i.withdrawn_at ?? new Date(0)).getTime() < RESTORE_DAYS * 86_400_000;
    if (!canSeeItem(viewer, vis, groups)) {
      if (restorable) removed.push({ id: i.id, title: i.title, isCard: i.is_card, recipients: i.recipients, closedEventId: i.closed_event_id });
      continue;
    }
    const giving = canSeeClaims(viewer, i as unknown as { recipients: string[] });
    (vis.closed ? history : items).push({
      id: i.id,
      kind: i.kind,
      audience: i.audience,
      unitId: i.unit_id,
      isCard: i.is_card,
      title: i.title,
      url: i.url,
      image: i.image,
      price: i.price === null ? null : Number(i.price),
      // One that lingers after they took it off means someone is getting it.
      options: optionRows.filter((o) => o.item_id === i.id && (giving || !o.withdrawn_at)).map((o) => ({
        id: o.id, title: o.title, url: o.url, image: o.image, price: o.price === null ? null : Number(o.price), withdrawn: o.withdrawn_at !== null,
      })),
      pick: i.pick,
      notes: i.notes,
      favorite: i.favorite,
      addedBy: i.added_by,
      withdrawn: i.withdrawn_at !== null,
      canRestore: restorable,
      closedEventId: i.closed_event_id,
      ownerEditedAt: i.owner_edited_at?.toISOString() ?? null,
      recipients: i.recipients,
      claims: giving ? claims : null,
    });
  }

  const rooms: Room[] = roomRows
    .filter((r) => canEnterRoom(me.id, r.kind, r.member_ids))
    .map((r) => ({
      kind: r.kind,
      memberIds: r.member_ids,
      unread: r.unread,
      last: r.author_id ? { authorId: r.author_id, body: r.body, at: r.last_at.toISOString() } : null,
    }));

  return {
    rev: Number(family.rev),
    me: me.id,
    family: { name: family.name, inviteCode: family.invite_code, pinsRequired: family.pins_required },
    members,
    units,
    events,
    items,
    history,
    removed,
    rooms,
  };
}

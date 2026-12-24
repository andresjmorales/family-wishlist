// What the browser gets. Built per viewer in src/server/state.ts.

export type Status = "thinking" | "committed" | "purchased" | "given";
export type Delivery = "wrap" | "ship" | "printout"; // in person, shipped before the day, card on the day
export type RoomKind = "sans" | "dm";

export interface Member {
  id: string;
  name: string;
  wrap: number;
  address: string;
  homeFrom: string | null; // prefers deliveries from this day on, YYYY-MM-DD
  about: string; // the notes at the top of their wishlist
  hasPin: boolean;
  isOrganizer: boolean;
  archived: boolean;
}

/** People who give together: a household, or any other group, like siblings. */
export interface Unit {
  id: string;
  name: string;
  household: boolean; // shares money and gets gifts together; at most one each
  memberIds: string[]; // only people still in the family
}

/** What the gifts are for: Christmas, or someone's birthday. */
export interface FamilyEvent {
  id: string;
  name: string;
  day: string | null; // YYYY-MM-DD
  everyone: boolean; // everyone's getting gifts, rather than only memberIds
  memberIds: string[];
  closed: boolean; // wrapped up
}

export interface Claim {
  id: string;
  status: Status;
  delivery: Delivery;
  openToJoin: boolean;
  inStore: boolean;
  boughtBy: string | null;
  paid: number | null; // what it really came to; null: the listed price will do
  note: string;
  optionIds: string[]; // empty until they've decided which
  amount: number | null; // gift cards only
  eventId: string | null; // null: not for any event in particular
  createdAt: string;
  givers: { memberId: string; state: "in" | "invited"; invitedBy: string | null; settled: boolean }[]; // in, with invitedBy: put down by them; settled: paid back their share
}

export interface Option {
  id: string;
  title: string;
  url: string | null;
  image: string | null;
  price: number | null;
  withdrawn: boolean; // never sent to recipients
}

export interface Item {
  id: string;
  kind: "wish" | "idea";
  audience: "family" | "unit" | "me"; // me: only whoever added it
  unitId: string | null; // which group, when the audience is one
  isCard: boolean; // a gift card; the title is the store
  title: string;
  url: string | null;
  image: string | null;
  price: number | null;
  options: Option[];
  pick: "one" | "any"; // how many of the options they'd like
  notes: string;
  favorite: boolean;
  addedBy: string;
  withdrawn: boolean;
  canRestore: boolean; // only ever true when withdrawn
  closedEventId: string | null; // the event it was given at, once that's wrapped up
  ownerEditedAt: string | null;
  recipients: string[];
  /** null when the viewer is a recipient: they are never told about claims. */
  claims: Claim[] | null;
}

export interface Room {
  kind: RoomKind;
  memberIds: string[]; // sans: who is left out. dm: who is in it.
  unread: number;
  last: { authorId: string; body: string; at: string } | null;
}

export interface State {
  rev: number;
  me: string;
  family: { name: string; inviteCode: string; pinsRequired: boolean };
  members: Member[];
  units: Unit[];
  events: FamilyEvent[]; // open ones first, soonest first
  items: Item[];
  /** Gifts from past events that the viewer gave, or paid for. */
  history: Item[];
  /** Gifts the viewer could put back and can't otherwise see. */
  removed: Pick<Item, "id" | "title" | "isCard" | "recipients" | "closedEventId">[];
  rooms: Room[];
}

export interface Message {
  id: number;
  authorId: string;
  body: string;
  itemId: string | null;
  at: string;
}

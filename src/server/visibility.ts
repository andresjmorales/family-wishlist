// The one place that decides who may know what. Keep it small and boring:
// every read and every write goes through these functions.

export interface VisItem {
  kind: "wish" | "idea";
  audience: "family" | "unit" | "me";
  unitId: string | null; // which group, when the audience is one
  addedBy: string;
  withdrawn: boolean; // removed, though it can still be put back
  removedBy: string | null; // null: from before this was kept
  closed: boolean; // given at an event that's been wrapped up
  payers: string[]; // whoever bought it, who may not be giving it
  recipients: string[];
  participants: string[]; // everyone in, or invited to, any claim on it
}

export interface Viewer {
  id: string;
}

/** Who belongs together. Built from the people currently in the family. */
export interface Groups {
  /** The same person, or the same household. Being in some other group together doesn't count. */
  together(a: string, b: string): boolean;
  inUnit(unitId: string | null, id: string): boolean;
}

export function groupsOf(units: { id: string; household: boolean; memberIds: string[] }[]): Groups {
  return {
    together: (a, b) => a === b || units.some((u) => u.household && u.memberIds.includes(a) && u.memberIds.includes(b)),
    inUnit: (unitId, id) => units.some((u) => u.id === unitId && u.memberIds.includes(id)),
  };
}

export function isRecipient(viewer: Viewer, item: { recipients: string[] }): boolean {
  return item.recipients.includes(viewer.id);
}

export function canSeeItem(viewer: Viewer, item: VisItem, groups: Groups): boolean {
  if (isRecipient(viewer, item)) {
    // Being a recipient beats everything else, including being in the group
    // it was shared with.
    return item.kind === "wish" && !item.withdrawn && !item.closed;
  }
  // Once it's been given, it's between the people who gave it.
  if (item.closed) return item.participants.includes(viewer.id) || item.payers.includes(viewer.id);
  if (item.withdrawn) {
    // It only stays up, marked, for people who'd otherwise be left holding a
    // gift. Whoever removed it knows, and so does their household. When it's
    // the owner who removed it, their household may well be the ones giving.
    const knows = (p: string) => item.removedBy !== null && !item.recipients.includes(item.removedBy) && groups.together(p, item.removedBy);
    if (item.kind === "idea" || [...item.participants, ...item.payers].every(knows)) return false;
  }
  if (item.audience === "family") return true;
  if ([item.addedBy, ...item.participants, ...item.payers].includes(viewer.id)) return true;
  // Leaving a group takes your private ideas with you.
  return item.audience === "unit" && groups.inUnit(item.unitId, viewer.id) && groups.inUnit(item.unitId, item.addedBy);
}

/** Whoever removed it, or whose wishlist it was on. Being able to says nothing about claims. */
export function canRestore(viewer: Viewer, item: VisItem): boolean {
  // After the event, its owner can ask for it again. That's how they find out it was
  // taken, which is why wrapping up waits until everyone has opened their gifts.
  if (item.closed) return isRecipient(viewer, item) && item.kind === "wish";
  if (!item.withdrawn) return false;
  if (isRecipient(viewer, item)) return item.kind === "wish";
  return (item.removedBy ?? item.addedBy) === viewer.id;
}

export function canSeeClaims(viewer: Viewer, item: { recipients: string[] }): boolean {
  return !isRecipient(viewer, item);
}

export function canEnterRoom(viewerId: string, kind: "sans" | "dm", memberIds: string[]): boolean {
  return kind === "sans" ? !memberIds.includes(viewerId) : memberIds.includes(viewerId);
}

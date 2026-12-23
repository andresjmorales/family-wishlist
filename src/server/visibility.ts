// The one place that decides who may know what. Keep it small and boring:
// every read and every write goes through these functions.

export interface VisItem {
  kind: "wish" | "idea";
  audience: "family" | "unit" | "me";
  addedBy: string;
  withdrawn: boolean; // removed, though it can still be put back
  removedBy: string | null; // null: from before this was kept
  recipients: string[];
  participants: string[]; // everyone in, or invited to, any claim on it
}

export interface Viewer {
  id: string;
  unitId: string | null;
}

export function isRecipient(viewer: Viewer, item: { recipients: string[] }): boolean {
  return item.recipients.includes(viewer.id);
}

export function canSeeItem(viewer: Viewer, item: VisItem, unitOf: (id: string) => string | null): boolean {
  if (isRecipient(viewer, item)) {
    // Being a recipient beats everything else, including being in the same unit
    // as whoever added it.
    return item.kind === "wish" && !item.withdrawn;
  }
  if (item.withdrawn) {
    // It only stays up, marked, for people who'd otherwise be left holding a
    // gift. Whoever removed it knows, and so does their household. When it's
    // the owner who removed it, their household may well be the ones giving.
    const knows = (p: string) => item.removedBy !== null && !item.recipients.includes(item.removedBy) &&
      (p === item.removedBy || (unitOf(p) !== null && unitOf(p) === unitOf(item.removedBy)));
    if (item.kind === "idea" || item.participants.every(knows)) return false;
  }
  if (item.audience === "family") return true;
  if (item.addedBy === viewer.id || item.participants.includes(viewer.id)) return true;
  return item.audience === "unit" && viewer.unitId !== null && unitOf(item.addedBy) === viewer.unitId;
}

/** Whoever removed it, or whose wishlist it was on. Being able to says nothing about claims. */
export function canRestore(viewer: Viewer, item: VisItem): boolean {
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

// The one place that decides who may know what. Keep it small and boring:
// every read and every write goes through these functions.

export interface VisItem {
  kind: "wish" | "idea";
  audience: "family" | "unit" | "me";
  addedBy: string;
  withdrawn: boolean;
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
  if (item.withdrawn && item.participants.length === 0) return false;
  if (item.audience === "family") return true;
  if (item.addedBy === viewer.id || item.participants.includes(viewer.id)) return true;
  return item.audience === "unit" && viewer.unitId !== null && unitOf(item.addedBy) === viewer.unitId;
}

export function canSeeClaims(viewer: Viewer, item: { recipients: string[] }): boolean {
  return !isRecipient(viewer, item);
}

export function canEnterRoom(viewerId: string, kind: "sans" | "dm", memberIds: string[]): boolean {
  return kind === "sans" ? !memberIds.includes(viewerId) : memberIds.includes(viewerId);
}

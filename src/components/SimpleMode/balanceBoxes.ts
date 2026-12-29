// Batch 3 (D2) — a box that holds a balance beside other figures (the Safety card's Strike box, Quick Setup) says of it only what was changed there. One shown
// and left alone wasn't read off the lender: it isn't logged again, and keeps the date it has.
export function changedHere<K extends string>(draft: Record<K, number>, shown: Record<K, number>): Partial<Record<K, number>> {
  return Object.fromEntries((Object.keys(draft) as K[]).filter((k) => draft[k] !== shown[k]).map((k) => [k, draft[k]])) as Partial<Record<K, number>>;
}

// The "Undo" notice at the bottom of the screen. Anything that removes or marks something can offer one.
export type UndoOffer = { label: string; undo: () => Promise<{ ok: boolean; error?: string }> };
export const UNDO_EVENT = "app:undo";
export const offerUndo = (offer: UndoOffer) => window.dispatchEvent(new CustomEvent<UndoOffer>(UNDO_EVENT, { detail: offer }));

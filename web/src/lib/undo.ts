// The notice at the bottom of the screen. With `undo` it has an Undo button; with `href` it has a link to what it is about.
export type UndoOffer = { label: string; undo?: () => Promise<{ ok: boolean; error?: string }>; href?: string };
export const UNDO_EVENT = "app:undo";
export const offerUndo = (offer: UndoOffer) => window.dispatchEvent(new CustomEvent<UndoOffer>(UNDO_EVENT, { detail: offer }));

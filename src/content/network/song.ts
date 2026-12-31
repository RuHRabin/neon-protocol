/**
 * The eight notes, first one first: true is the high one. Read as ones and noughts with the first note as the
 * smallest, the way a wire carries a letter, they are a K.
 */
export const EIGHT_NOTES: readonly boolean[] = [true, true, false, true, false, false, true, false];
/** The same, as people here write it down. */
export const NOTES_TEXT = EIGHT_NOTES.map((n) => (n ? 'up' : 'down')).join(' ');
/** Any letter in the same code. */
export const notesFor = (letter: string): string => Array.from({ length: 8 }, (_, i) => ((letter.charCodeAt(0) >> i) & 1 ? 'up' : 'down')).join(' ');

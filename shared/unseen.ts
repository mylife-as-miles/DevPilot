/**
 * Characters that show as nothing or turn the text round. Text somebody decides about must show all it
 * holds, and a key with one of them inside is still a key: they go before anything else is looked for.
 */

/** Never needed to read a text: controls, soft hyphens, fillers, marks of direction, and the tags of U+E0000 on, which spell whole sentences nobody sees. */
// eslint-disable-next-line no-control-regex, no-misleading-character-class
const NEVER = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0d\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
/** Joiners and the two emoji selectors: some scripts and emoji need them, plain Latin text and a long run of them do not (a digit's keycap does). */
// eslint-disable-next-line no-control-regex, no-misleading-character-class
const JOINERS = /(?<=^|[\t\n -~])[\u200c\u200d\ufe0e\ufe0f]+(?!\u20e3)|[\u200c\u200d\ufe0e\ufe0f]{3,}/gu;
/** A terminal's colours and titles. */
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?)/g;

/** The text as a person sees it, with plain line breaks. */
export const dropUnseen = (text: string) => text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(ANSI, '').replace(NEVER, '').replace(JOINERS, '');

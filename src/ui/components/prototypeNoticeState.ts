/**
 * Wording for the prototype notice dialog (`PrototypeNotice.tsx`). Kept free
 * of React and the DOM so the unit tests can import it directly.
 *
 * English-only on purpose, like the disclaimer footer: the notice appears
 * before the worker picks a language, so it stays out of the translation files.
 */
export const prototypeNoticeTitle = "Prototype only";

export const prototypeNoticeParagraphs = [
  "MSI360 is a prototype for testing and demonstration. Its questions, scores, and report have not been validated, and they are not professional advice.",
  "Do not make business decisions or changes to work, equipment, or workplaces based on this app without first consulting a qualified professional, such as an ergonomist or an occupational health and safety professional."
] as const;

export const prototypeNoticeConfirmLabel = "I understand";

/** The parts of `window` the frame check reads, so tests can pass a fake. */
export type FrameWindow = {
  self: unknown;
  top: unknown;
  location: { origin: string };
  parent: { location: { origin: string } };
};

/**
 * Whether this page should show the prototype notice.
 *
 * The Desktop / Mobile preview loads a second copy of the app in an iframe on
 * the same page. That page already shows the notice, so the copy in the frame
 * skips it; otherwise Mobile mode asks twice. A frame on any other site still
 * shows it: reading a cross-origin parent's location throws, and a different
 * origin does not count as our preview.
 */
export function shouldShowPrototypeNotice(win: FrameWindow): boolean {
  if (win.self === win.top) return true;
  try {
    return win.parent.location.origin !== win.location.origin;
  } catch {
    return true;
  }
}

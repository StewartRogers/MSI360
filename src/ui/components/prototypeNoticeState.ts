/**
 * Text and storage helpers for the prototype notice dialog
 * (`PrototypeNotice.tsx`). Kept free of React and the DOM so the unit tests can
 * import them directly.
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

/**
 * Session storage key. Acceptance lasts for the browser tab's session, so a
 * reload does not ask again but a new visit does.
 */
export const PROTOTYPE_NOTICE_STORAGE_KEY = "msi360.prototypeNoticeAccepted";

/** The part of the Storage API the helpers use, so tests can pass a plain object. */
export type NoticeStorage = Pick<Storage, "getItem" | "setItem">;

/** True when the notice was already accepted in this session. Blocked storage counts as not accepted. */
export function hasAcceptedPrototypeNotice(storage: NoticeStorage | undefined): boolean {
  try {
    return storage?.getItem(PROTOTYPE_NOTICE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

/** Remembers acceptance for this session; failing to store it only means the notice shows again. */
export function rememberPrototypeNoticeAccepted(storage: NoticeStorage | undefined): void {
  try {
    storage?.setItem(PROTOTYPE_NOTICE_STORAGE_KEY, "true");
  } catch {
    // Blocked storage (private mode, policies): the notice simply shows again next load.
  }
}

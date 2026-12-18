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

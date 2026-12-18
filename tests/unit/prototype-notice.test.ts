/**
 * Unit coverage for the prototype notice dialog's wording and its
 * once-per-session acceptance storage.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  PROTOTYPE_NOTICE_STORAGE_KEY,
  hasAcceptedPrototypeNotice,
  prototypeNoticeConfirmLabel,
  prototypeNoticeParagraphs,
  rememberPrototypeNoticeAccepted,
  type NoticeStorage
} from "../../src/ui/components/prototypeNoticeState";

function memoryStorage(): NoticeStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    }
  };
}

test("prototype notice says the app is a prototype and to consult a professional", () => {
  const text = prototypeNoticeParagraphs.join(" ");

  assert.match(text, /prototype/);
  assert.match(text, /not professional advice/);
  assert.match(text, /Do not make business decisions or changes/);
  assert.match(text, /consulting a qualified professional/);
  assert.equal(prototypeNoticeConfirmLabel, "I understand");
});

test("prototype notice acceptance is remembered for the session", () => {
  const storage = memoryStorage();

  assert.equal(hasAcceptedPrototypeNotice(storage), false);
  rememberPrototypeNoticeAccepted(storage);
  assert.equal(storage.values.get(PROTOTYPE_NOTICE_STORAGE_KEY), "true");
  assert.equal(hasAcceptedPrototypeNotice(storage), true);
});

test("prototype notice shows again when storage is missing, blocked, or holds another value", () => {
  const blocked: NoticeStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("SecurityError");
    }
  };
  const other = memoryStorage();
  other.setItem(PROTOTYPE_NOTICE_STORAGE_KEY, "yes");

  assert.equal(hasAcceptedPrototypeNotice(undefined), false);
  assert.equal(hasAcceptedPrototypeNotice(blocked), false);
  rememberPrototypeNoticeAccepted(blocked); // must not throw
  assert.equal(hasAcceptedPrototypeNotice(other), false);
});

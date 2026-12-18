/**
 * Unit coverage for the prototype notice dialog's wording. The dialog keeps no
 * state between page loads, so the wording is the only logic to test.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { prototypeNoticeConfirmLabel, prototypeNoticeParagraphs } from "../../src/ui/components/prototypeNoticeState";

test("prototype notice says the app is a prototype and to consult a professional", () => {
  const text = prototypeNoticeParagraphs.join(" ");

  assert.match(text, /prototype/);
  assert.match(text, /not professional advice/);
  assert.match(text, /Do not make business decisions or changes/);
  assert.match(text, /consulting a qualified professional/);
  assert.equal(prototypeNoticeConfirmLabel, "I understand");
});

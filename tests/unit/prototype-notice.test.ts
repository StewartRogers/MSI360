/**
 * Unit coverage for the prototype notice dialog: its wording, and the check
 * that skips it inside our own Mobile preview frame (so it is asked once).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { prototypeNoticeConfirmLabel, prototypeNoticeParagraphs, shouldShowPrototypeNotice } from "../../src/ui/components/prototypeNoticeState";

test("prototype notice says the app is a prototype and to consult a professional", () => {
  const text = prototypeNoticeParagraphs.join(" ");

  assert.match(text, /prototype/);
  assert.match(text, /not professional advice/);
  assert.match(text, /Do not make business decisions or changes/);
  assert.match(text, /consulting a qualified professional/);
  assert.equal(prototypeNoticeConfirmLabel, "I understand");
});

/** A fake window: `topLevel` false puts it in a frame whose parent has `parentOrigin`. */
function fakeWindow(topLevel: boolean, parentOrigin: string | Error) {
  const self = {};
  return {
    self,
    top: topLevel ? self : {},
    location: { origin: "https://msi-360.vercel.app" },
    parent: {
      location: {
        get origin() {
          if (parentOrigin instanceof Error) throw parentOrigin;
          return parentOrigin;
        }
      }
    }
  };
}

test("prototype notice shows on the top-level page and skips only our own preview frame", () => {
  // The normal page, and the Desktop view, always show it.
  assert.equal(shouldShowPrototypeNotice(fakeWindow(true, "https://msi-360.vercel.app")), true);
  // The Mobile preview frame sits inside our own page, which already showed it.
  assert.equal(shouldShowPrototypeNotice(fakeWindow(false, "https://msi-360.vercel.app")), false);
  // Framed by another site: the browser blocks reading its location, so show it.
  assert.equal(shouldShowPrototypeNotice(fakeWindow(false, new Error("SecurityError"))), true);
  assert.equal(shouldShowPrototypeNotice(fakeWindow(false, "https://other.example")), true);
});

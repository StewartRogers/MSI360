/**
 * Unit coverage for the prototype Desktop / Mobile preview bar helpers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  PREVIEW_DEVICES,
  fitPhoneScale,
  getPreviewDevice,
  parseSavedPreview,
  serializePreview,
  toFramePath
} from "../../src/ui/components/previewToggleState";

test("saved preview choice round-trips through storage", () => {
  const saved = { mobile: true, deviceId: "360" } as const;
  assert.deepEqual(parseSavedPreview(serializePreview(saved)), saved);
});

test("missing, malformed or unknown saved preview values fall back to desktop on the default phone", () => {
  const fallback = { mobile: false, deviceId: PREVIEW_DEVICES[0].id };
  assert.deepEqual(parseSavedPreview(null), fallback);
  assert.deepEqual(parseSavedPreview("not json"), fallback);
  assert.deepEqual(parseSavedPreview("[]"), fallback);
  assert.deepEqual(parseSavedPreview('{"mobile":"yes","device":"999"}'), fallback);
  assert.deepEqual(parseSavedPreview('{"mobile":true,"device":"999"}'), { mobile: true, deviceId: PREVIEW_DEVICES[0].id });
});

test("phone scale fits the window height without enlarging past 1:1", () => {
  const phone = getPreviewDevice("390");
  assert.equal(fitPhoneScale(2000, phone.height), 1);
  const scaled = fitPhoneScale(700, phone.height);
  assert.ok(scaled > 0 && scaled < 1);
  // The scaled phone (bezel included) fits under the 40px bar with its gap.
  assert.ok((phone.height + 20) * scaled <= 700 - 40 - 32 + 0.001);
  assert.equal(fitPhoneScale(50, phone.height), 0.25);
});

test("toFramePath keeps the phone frame on the app's own origin", () => {
  assert.equal(toFramePath("/", ""), "/");
  assert.equal(toFramePath("/report", "?lang=fr"), "/report?lang=fr");
  // Protocol-relative paths would load another site inside the frame.
  assert.equal(toFramePath("//evil.example/", ""), "/evil.example/");
  assert.equal(toFramePath("///evil.example", "?a=1"), "/evil.example?a=1");
  assert.equal(toFramePath("/\\evil.example", ""), "/evil.example");
  assert.equal(toFramePath("\\\\evil.example", ""), "/evil.example");
  assert.equal(toFramePath("", ""), "/");
});

/**
 * Unit coverage for the non-affiliation notice shown on every screen.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { disclaimerText } from "../../src/ui/components/DisclaimerFooter";

test("disclaimer states MSISafe and MSI360 are not affiliated with WorkSafeBC", () => {
  assert.match(disclaimerText, /^MSISafe and MSI360 are not affiliated with/);
  assert.match(disclaimerText, /WorkSafeBC\.$/);
});

/**
 * Unit coverage for api/send-report.ts's pure validation helpers (email
 * format, PDF size cap, HTML escaping, rate limiting). The request handler is
 * covered in tests/unit/proxy-handlers.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, isPdfBase64, isRateLimited, isValidEmail, isWithinPdfSizeCap, MAX_PDF_BASE64_LENGTH } from "../../api/send-report";

test("isValidEmail accepts well-formed addresses and rejects malformed ones", () => {
  assert.equal(isValidEmail("sam@example.com"), true);
  assert.equal(isValidEmail("sam.lee+report@mail.example.co.uk"), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail(""), false);
  assert.equal(isValidEmail("sam@example"), false);
  assert.equal(isValidEmail("sam lee@example.com"), false);
  assert.equal(isValidEmail("sam@exa mple.com"), false);
  assert.equal(isValidEmail("@example.com"), false);
  assert.equal(isValidEmail("sam@@example.com"), false);
  // 254 characters is the longest allowed address; 255 is rejected.
  const domain = "@example.com";
  assert.equal(isValidEmail("a".repeat(254 - domain.length) + domain), true);
  assert.equal(isValidEmail("a".repeat(255 - domain.length) + domain), false);
});

test("isWithinPdfSizeCap enforces the base64 length ceiling", () => {
  assert.equal(isWithinPdfSizeCap("a".repeat(100)), true);
  assert.equal(isWithinPdfSizeCap(""), false);
  assert.equal(isWithinPdfSizeCap("a".repeat(MAX_PDF_BASE64_LENGTH)), true);
  assert.equal(isWithinPdfSizeCap("a".repeat(MAX_PDF_BASE64_LENGTH + 1)), false);
});

test("isPdfBase64 accepts only base64 that starts like a PDF", () => {
  assert.equal(isPdfBase64("JVBERi0xLjQK"), true);
  assert.equal(isPdfBase64("JVBERi0xLjQKJeLjz9M="), true);
  assert.equal(isPdfBase64(""), false);
  assert.equal(isPdfBase64("UEsDBBQAAAAI"), false);
  assert.equal(isPdfBase64("PGh0bWw+"), false);
  assert.equal(isPdfBase64("JVBERi0 xLjQK"), false);
  assert.equal(isPdfBase64("JVBERi0xLjQK==="), false);
});

test("escapeHtml neutralizes markup-significant characters", () => {
  assert.equal(escapeHtml(`<b>"quote" & 'tick'</b>`), "&lt;b&gt;&quot;quote&quot; &amp; &#39;tick&#39;&lt;/b&gt;");
});

test("isRateLimited allows requests under the limit and blocks beyond it", () => {
  const clientId = `test-client-${Date.now()}`;
  for (let i = 0; i < 5; i++) assert.equal(isRateLimited(clientId), false);
  assert.equal(isRateLimited(clientId), true);
});

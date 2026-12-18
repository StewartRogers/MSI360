/**
 * Non-affiliation notice shown at the bottom of every screen.
 *
 * Kept as one fixed English sentence rather than a translation key so the
 * legal wording reads exactly the same in every language. `lang` and `dir`
 * keep it laid out correctly when the rest of the page is right-to-left.
 */
export const disclaimerText = "MSISafe and MSI360 are not affiliated with, endorsed by, or sponsored by WorkSafeBC.";

export function DisclaimerFooter() {
  return (
    <footer className="disclaimer-footer" lang="en" dir="ltr">
      {disclaimerText}
    </footer>
  );
}

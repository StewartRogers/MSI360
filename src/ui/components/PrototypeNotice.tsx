import { useEffect, useRef, useState } from "react";
import { prototypeNoticeConfirmLabel, prototypeNoticeParagraphs, prototypeNoticeTitle, shouldShowPrototypeNotice } from "./prototypeNoticeState";

/**
 * Modal prototype disclaimer shown every time the app loads: a refresh, a new
 * tab, or a new visit. Nothing is remembered. The copy of the app inside the
 * Mobile preview frame skips it, since the page around the frame already asked.
 * It must be confirmed: there is no close button, and Escape is ignored. Uses
 * the native <dialog> with showModal(), which makes the page behind it inert
 * and keeps keyboard focus inside the dialog.
 */
export function PrototypeNotice() {
  const [open, setOpen] = useState(() => shouldShowPrototypeNotice(window));
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmedRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);

  if (!open) return null;

  function confirm() {
    confirmedRef.current = true;
    dialogRef.current?.close();
    setOpen(false);
  }

  return (
    <dialog
      ref={dialogRef}
      className="prototype-notice"
      aria-labelledby="prototype-notice-title"
      aria-describedby="prototype-notice-body"
      lang="en"
      dir="ltr"
      // Escape fires "cancel"; the notice has to be confirmed instead.
      onCancel={(event) => event.preventDefault()}
      // Chrome lets a repeated Escape close a dialog anyway; reopen it until confirmed.
      onClose={() => {
        if (!confirmedRef.current) dialogRef.current?.showModal();
      }}
    >
      <h2 id="prototype-notice-title">{prototypeNoticeTitle}</h2>
      <div id="prototype-notice-body">
        {prototypeNoticeParagraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      <button type="button" className="primary-button" autoFocus onClick={confirm}>
        {prototypeNoticeConfirmLabel}
      </button>
    </dialog>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  PREVIEW_BAR_PX,
  PREVIEW_BEZEL_PX,
  PREVIEW_DEVICES,
  PREVIEW_STORAGE_KEY,
  fitPhoneScale,
  getPreviewDevice,
  isPreviewDeviceId,
  parseSavedPreview,
  serializePreview,
  toFramePath,
  type PreviewDeviceId
} from "./previewToggleState";

/**
 * Prototype-only bar: switch between the normal (desktop) view and the app as
 * it looks on a phone. Mobile view loads the app into an iframe the width of a
 * real phone, so the `max-width: 439px` breakpoint and every wrap behave as on
 * the device (a narrow div wouldn't: media queries follow the viewport).
 *
 * The desktop app stays mounted underneath the phone, so its in-progress
 * assessment survives a round trip to Mobile. The phone frame is a separate
 * copy of the app that starts at the intro screen; its progress is lost when
 * switching back to Desktop (the user is asked first).
 *
 * Shown only on screens 768px and wider, never inside its own frame, and
 * English-only because it is team tooling rather than part of the assessment.
 * Turn it off with VITE_PREVIEW_TOGGLE=off (read at build time). Touch-only
 * details still need a real phone.
 */
const PREVIEW_ENABLED = import.meta.env.VITE_PREVIEW_TOGGLE !== "off";

/** Whether the app inside the phone frame has any answer that switching away would lose. */
function frameHasProgress(frame: HTMLIFrameElement | null): boolean {
  try {
    const doc = frame?.contentDocument;
    if (!doc) return false;
    // Answer rows are buttons with role="radio"; checkboxes and text fields are real inputs.
    if (doc.querySelector('[aria-checked="true"]')) return true;
    const fields = [...doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input")];
    return fields.some((field) =>
      field instanceof HTMLInputElement && (field.type === "radio" || field.type === "checkbox")
        ? field.checked
        : field.type !== "hidden" && field.value.trim() !== ""
    );
  } catch {
    return false;
  }
}

const currentPath = () => toFramePath(window.location.pathname, window.location.search);

export function PreviewToggle() {
  // Whether the window is currently wide enough (768px+) to offer the preview.
  const [wide, setWide] = useState(false);
  const [ready, setReady] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [deviceId, setDeviceId] = useState<PreviewDeviceId>(PREVIEW_DEVICES[0].id);
  // Changing the src (and key) reloads the phone frame from the intro screen.
  const [frameSrc, setFrameSrc] = useState("");
  const [scale, setScale] = useState(1);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const device = getPreviewDevice(deviceId);

  // Track the window width. Never active inside the preview frame itself.
  useEffect(() => {
    if (!PREVIEW_ENABLED || window.self !== window.top) return;
    const query = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Restore the last choice the first time the window is wide enough, so real
  // phones never see the preview.
  useEffect(() => {
    if (!wide || ready) return;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
    } catch {
      // Storage can be blocked (private mode, policies); just start on Desktop.
    }
    const saved = parseSavedPreview(raw);
    setDeviceId(saved.deviceId);
    if (saved.mobile) {
      setFrameSrc(currentPath());
      setMobile(true);
    }
    setReady(true);
  }, [wide, ready]);

  // If the window narrows below 768px the bar disappears, so leave the phone
  // preview too; otherwise its fixed frame would cover the app with no way back.
  useEffect(() => {
    if (!wide && mobile) setMobile(false);
  }, [wide, mobile]);

  // Tell the page layout (base.css) how much height the bar takes while shown.
  const barShown = PREVIEW_ENABLED && ready && wide;
  useEffect(() => {
    if (!barShown) return;
    const root = document.documentElement;
    root.style.setProperty("--preview-bar-height", `${PREVIEW_BAR_PX}px`);
    return () => {
      root.style.removeProperty("--preview-bar-height");
    };
  }, [barShown]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(PREVIEW_STORAGE_KEY, serializePreview({ mobile, deviceId }));
    } catch {
      // Not remembering the choice is harmless.
    }
  }, [ready, mobile, deviceId]);

  // Fit the phone to the window's height, and stop the desktop page behind it from scrolling.
  useEffect(() => {
    if (!mobile) return;
    const fit = () => setScale(fitPhoneScale(window.innerHeight, device.height));
    fit();
    window.addEventListener("resize", fit);
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", fit);
      root.style.overflow = previousOverflow;
    };
  }, [mobile, device.height]);

  if (!barShown) return null;

  function showMobile() {
    if (mobile) return;
    setFrameSrc(currentPath());
    setMobile(true);
  }

  function showDesktop() {
    if (!mobile) return;
    if (
      frameHasProgress(frameRef.current) &&
      !window.confirm("Switch to desktop view? Answers entered in the phone preview will be lost.")
    ) {
      return;
    }
    setMobile(false);
  }

  const frameWidth = device.width + PREVIEW_BEZEL_PX * 2;
  const frameHeight = device.height + PREVIEW_BEZEL_PX * 2;

  return (
    <>
      <div className="preview-bar" style={{ height: PREVIEW_BAR_PX }}>
        <span className="preview-bar-label">Prototype preview</span>
        <div role="group" aria-label="Preview size" className="preview-segmented">
          <button type="button" className="preview-segment" aria-pressed={mobile} onClick={showMobile}>
            <PhoneIcon /> Mobile
          </button>
          <button type="button" className="preview-segment" aria-pressed={!mobile} onClick={showDesktop}>
            <MonitorIcon /> Desktop
          </button>
        </div>
        {mobile && (
          <label className="preview-device-picker">
            <span className="preview-visually-hidden">Phone size</span>
            <select
              value={deviceId}
              onChange={(event) => {
                if (isPreviewDeviceId(event.target.value)) setDeviceId(event.target.value);
              }}
            >
              {PREVIEW_DEVICES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {mobile && (
        <div className="preview-stage" style={{ top: PREVIEW_BAR_PX }}>
          {/* Outer box reserves the scaled size so the phone stays centred. */}
          <div style={{ width: frameWidth * scale, height: frameHeight * scale }}>
            <div
              className="preview-phone"
              style={{ width: frameWidth, height: frameHeight, padding: PREVIEW_BEZEL_PX, transform: `scale(${scale})` }}
            >
              <iframe
                ref={frameRef}
                key={frameSrc}
                src={frameSrc}
                title={`Mobile preview, ${device.width} pixels wide`}
                style={{ width: device.width, height: device.height }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function PhoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="6" y="2" width="12" height="20" rx="2" />
      <line x1="11" y1="18" x2="13" y2="18" />
    </svg>
  );
}

function MonitorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
    </svg>
  );
}

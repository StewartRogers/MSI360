/**
 * Pure helpers for the prototype Desktop / Mobile preview bar
 * (`PreviewToggle.tsx`). Kept free of DOM and `import.meta.env` access so the
 * Node test runner can exercise them directly.
 */

/** Phone sizes offered in the preview. The first entry is the default. */
export const PREVIEW_DEVICES = [
  { id: "390", label: "Phone · 390", width: 390, height: 844 },
  { id: "360", label: "Small Android · 360", width: 360, height: 740 },
  { id: "430", label: "Large phone · 430", width: 430, height: 932 }
] as const;

export type PreviewDevice = (typeof PREVIEW_DEVICES)[number];
export type PreviewDeviceId = PreviewDevice["id"];

/** localStorage key that remembers the last view and phone size between visits. */
export const PREVIEW_STORAGE_KEY = "msi360.preview";

/** Height of the sticky preview bar, in CSS pixels (matches `.preview-bar` in preview.css). */
export const PREVIEW_BAR_PX = 40;

/** Width of the dark phone bezel drawn around the iframe. */
export const PREVIEW_BEZEL_PX = 10;

/** Breathing room kept above and below the phone when it is scaled to fit. */
const PREVIEW_VERTICAL_GAP_PX = 32;

export type SavedPreview = {
  mobile: boolean;
  deviceId: PreviewDeviceId;
};

export function isPreviewDeviceId(value: unknown): value is PreviewDeviceId {
  return PREVIEW_DEVICES.some((device) => device.id === value);
}

export function getPreviewDevice(deviceId: PreviewDeviceId): PreviewDevice {
  return PREVIEW_DEVICES.find((device) => device.id === deviceId) ?? PREVIEW_DEVICES[0];
}

/**
 * Reads the saved preview choice. Anything missing, malformed or unknown falls
 * back to the desktop view on the default phone, so a bad stored value can
 * never break the page.
 */
export function parseSavedPreview(raw: string | null): SavedPreview {
  const fallback: SavedPreview = { mobile: false, deviceId: PREVIEW_DEVICES[0].id };
  if (!raw) return fallback;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const { mobile, device } = parsed as { mobile?: unknown; device?: unknown };
    return {
      mobile: mobile === true,
      deviceId: isPreviewDeviceId(device) ? device : fallback.deviceId
    };
  } catch {
    return fallback;
  }
}

/**
 * The phone frame's `src`: the current page's path and query, always as a
 * same-origin path. The catch-all rewrite in vercel.json serves the app for
 * any path, so a link like `https://app//evil.example/` would otherwise give a
 * path the browser reads as protocol-relative (`//evil.example/`) and load an
 * outside site inside the app's own preview frame. Leading slashes and
 * backslashes (which browsers treat as slashes) collapse to a single `/`.
 */
export function toFramePath(pathname: string, search: string): string {
  return `/${pathname.replace(/^[/\\]+/, "")}${search}`;
}

export function serializePreview(preview: SavedPreview): string {
  return JSON.stringify({ mobile: preview.mobile, device: preview.deviceId });
}

/**
 * Scale factor that fits the whole phone (bezel included) below the preview
 * bar. Never enlarges past 1:1, and never collapses below a usable size on a
 * very short window.
 */
export function fitPhoneScale(windowHeight: number, deviceHeight: number): number {
  const available = windowHeight - PREVIEW_BAR_PX - PREVIEW_VERTICAL_GAP_PX;
  const phoneHeight = deviceHeight + PREVIEW_BEZEL_PX * 2;
  return Math.min(1, Math.max(0.25, available / phoneHeight));
}

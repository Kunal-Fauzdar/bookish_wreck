export const TOAST_EVENT = "reading-room:toast";

/** Shows a brief parchment notice at the foot of the page. */
export function toast(message: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(TOAST_EVENT, { detail: message }));
}

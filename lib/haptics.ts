export function hapticFeedback() {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.vibrate !== "function"
  )
    return;
  if (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  try {
    navigator.vibrate(8);
  } catch {
    // Feedback is optional; device restrictions must not interrupt an action.
  }
}

// The feedback reporter (components/feedback/FeedbackWidget) listens for this
// window event; anything can open it without importing the component module.
export const OPEN_EVENT = 'wt-open-feedback';

export type FeedbackPrefill = { title?: string; description?: string; category?: string };

/** Open the feedback reporter from anywhere (header button, error boundary). */
export function openFeedback(prefill?: FeedbackPrefill): void {
  window.dispatchEvent(new CustomEvent<FeedbackPrefill>(OPEN_EVENT, { detail: prefill ?? {} }));
}

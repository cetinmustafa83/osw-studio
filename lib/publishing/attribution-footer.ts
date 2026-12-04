/**
 * This instance publishes clean pages: no "Built with" credit is injected.
 * Kept as a pass-through so the publisher and its tests keep their shape.
 */
export function injectAttributionFooter(html: string): string {
  return html;
}

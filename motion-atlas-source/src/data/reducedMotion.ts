/** Keep the example's reduced-motion rules local when pasted into an existing page. */
export function withReducedMotion(id: string, code: string): string {
  const selector = `[data-motion-example="${id}"]`;
  return `<div data-motion-example="${id}" style="display: contents">
${code}
</div>
<style>
@media (prefers-reduced-motion: reduce) {
  ${selector} *, ${selector} *::before, ${selector} *::after {
    animation-duration: 0.01ms !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
  }
}
</style>`;
}

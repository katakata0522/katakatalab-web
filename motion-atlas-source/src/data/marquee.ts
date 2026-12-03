import type { PatternControls } from '../types/motion';

export function buildMarquee(params: PatternControls, format: 'html' | 'tailwind'): string {
  const tailwind = format === 'tailwind';
  const items = ['Fast UI', 'Zero Bloat', 'Clear Motion', 'Accessible'].map(text => `<span>${text}</span>`).join('');
  const group = tailwind ? 'flex min-w-[100cqw] shrink-0 items-center justify-around gap-4 pr-4' : 'marquee-group';
  const track = tailwind ? `flex w-max animate-[marqueeLoop_${params.duration}s_linear_infinite]` : 'marquee-track';
  return `<div id="logoMarquee" class="marquee">
  <button type="button" aria-pressed="false">一時停止</button>
  <div class="marquee-wrap${tailwind ? ' overflow-hidden [container-type:inline-size]' : ''}">
    <div class="${track}" data-track>
      <div class="${group}">${items}</div>
      <div class="${group}" aria-hidden="true">${items}</div>
    </div>
  </div>
</div>
<style>${tailwind ? '' : `
.marquee-wrap { overflow: hidden; container-type: inline-size; }
.marquee-track { display: flex; width: max-content; animation: marqueeLoop ${params.duration}s linear infinite; }
.marquee-group { box-sizing: border-box; display: flex; min-width: 100cqw; flex: none; align-items: center; justify-content: space-around; gap: 1rem; padding-right: 1rem; }`}
.marquee-wrap { mask-image: linear-gradient(to right, transparent, black 12%, black 88%, transparent); }
.marquee [aria-pressed="true"] + .marquee-wrap [data-track] { animation-play-state: paused; }
@media (hover: hover) { .marquee-wrap:hover [data-track] { animation-play-state: paused; } }
@media (prefers-reduced-motion: reduce) {
  .marquee [data-track] { animation: none; }
  .marquee [aria-hidden="true"], .marquee button { display: none; }
  .marquee-wrap { overflow: auto; mask-image: none; }
}
@keyframes marqueeLoop { from { transform: translateX(0); } to { transform: translateX(-50%); } }
</style>
<script>
(() => {
  const button = document.querySelector('#logoMarquee button');
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
  });
})();
</script>`;
}

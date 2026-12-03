import type { PatternControls } from '../types/motion';
import { twTransition } from './tailwindHelpers';

export function buildFileDropzone(params: PatternControls, format: 'html' | 'tailwind'): string {
  const tailwind = format === 'tailwind';
  const zoneClass = tailwind
    ? `rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 p-4 text-center data-[over=true]:scale-[1.01] data-[over=true]:border-blue-600 data-[over=true]:bg-blue-50 ${twTransition(params)}`
    : 'drop-zone';
  const styles = tailwind ? '' : `
<style>
.drop-zone { border: 2px dashed #d4d4d8; border-radius: 12px; padding: 1rem; text-align: center; transition: transform ${params.duration}s, background-color ${params.duration}s, border-color ${params.duration}s; }
.attachment-info { overflow-wrap: anywhere; }
.drop-zone[data-over="true"] { border-color: #2563eb; background: #eff6ff; transform: scale(1.01); }
</style>`;
  return `<div id="dropZone" class="${zoneClass}">
  <label>ファイルをドロップ、または選択
    <input type="file" name="attachment">
  </label>
  <p role="status" class="${tailwind ? 'break-all text-sm' : 'attachment-info'}"></p>
  <button type="button" hidden>添付を取り消す</button>
</div>${styles}
<script>
(() => {
  const zone = document.getElementById('dropZone');
  const input = zone.querySelector('input');
  const status = zone.querySelector('[role="status"]');
  const remove = zone.querySelector('button');
  function showSelection() {
    const file = input.files[0];
    const name = file ? Array.from(file.name.replace(/[\\u0000-\\u001f\\u007f-\\u009f\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/g, '')).slice(0, 40).join('') : '';
    status.textContent = file ? name + '（' + Math.ceil(file.size / 1024) + ' KB）' : '';
    remove.hidden = !file;
  }
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.dataset.over = 'true';
  });
  zone.addEventListener('dragleave', (event) => {
    if (!zone.contains(event.relatedTarget)) delete zone.dataset.over;
  });
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    delete zone.dataset.over;
    const file = event.dataTransfer.files[0];
    if (!file) return;
    const selection = new DataTransfer();
    selection.items.add(file);
    input.files = selection.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  input.addEventListener('change', showSelection);
  remove.addEventListener('click', () => {
    input.value = '';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  });
  input.form?.addEventListener('reset', () => requestAnimationFrame(showSelection));
})();
</script>`;
}

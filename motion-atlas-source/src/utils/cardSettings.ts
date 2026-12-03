import type { MotionPattern, PatternControls } from '../types/motion';
import { MAX_TARGET_NOTE_LENGTH, sanitizeControls, sanitizePlainText } from './security';

export type PagerMode = 'pages' | 'more';
export interface CardSettings {
  controls: PatternControls;
  note: string;
  format: 'html' | 'tailwind';
  viewport: 'desktop' | 'mobile';
  slow: boolean;
  mode: PagerMode;
  reason: string;
}

export function readSettings(pattern: MotionPattern, raw: Partial<CardSettings> = {}): CardSettings {
  return {
    controls: sanitizeControls(pattern, raw.controls ?? {}),
    note: sanitizePlainText(raw.note, MAX_TARGET_NOTE_LENGTH),
    format: raw.format === 'tailwind' ? 'tailwind' : 'html',
    viewport: raw.viewport === 'mobile' ? 'mobile' : 'desktop',
    slow: raw.slow === true,
    mode: raw.mode === 'more' ? 'more' : 'pages',
    reason: sanitizePlainText(raw.reason, MAX_TARGET_NOTE_LENGTH)
  };
}

export function cardLink(pattern: MotionPattern, settings: CardSettings): string {
  const url = new URL(location.protocol === 'file:' ? 'https://katakatalab.com/motion-atlas/' : location.href);
  const params = new URLSearchParams();
  const {controls} = settings;
  if (pattern.hasPlayback !== false) params.set('duration', String(controls.duration));
  if (pattern.secondarySlider) params.set('distance', String(controls.distance));
  if (pattern.hasEasingControl) params.set('easing', controls.easing);
  params.set('format', settings.format);
  if (settings.viewport === 'mobile') params.set('viewport', 'mobile');
  if (settings.slow) params.set('slow', '1');
  if (settings.note) params.set('note', settings.note);
  if (pattern.id === 'guide-pagination-vs-more') {
    params.set('mode', settings.mode);
    if (settings.reason) params.set('reason', settings.reason);
  }
  url.hash = pattern.id + '?' + params;
  return url.href;
}

export function readCardLink(patterns: readonly MotionPattern[], hash: string) {
  const [id, query] = hash.slice(1).split('?', 2);
  const pattern = patterns.find(item => item.id === id);
  if (!pattern) return;
  if (!query) return { pattern };
  const p = new URLSearchParams(query);
  const number = (key: string) => p.get(key)?.trim() ? Number(p.get(key)) : NaN;
  const controls = sanitizeControls(pattern, {
    duration: number('duration'), distance: number('distance'),
    easing: p.get('easing') as PatternControls['easing']
  });
  const settings = readSettings(pattern, {
    controls, note: p.get('note') ?? '', reason: p.get('reason') ?? '',
    viewport: p.get('viewport') === 'mobile' ? 'mobile' : 'desktop',
    format: p.get('format') === 'tailwind' ? 'tailwind' : 'html',
    mode: p.get('mode') === 'more' ? 'more' : 'pages', slow: p.get('slow') === '1'
  });
  return { pattern, settings };
}

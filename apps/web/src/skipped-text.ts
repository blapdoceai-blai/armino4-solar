import type { SkippedSurface, Surface } from '@armino4/solar-engine';

/**
 * Why a surface is left out of an option, in plain words (Billy 2026-11-30: a wall that can't be
 * strung was dropped without a word on screen).
 */
export function skippedText(sk: SkippedSurface, surfaces: Surface[], options: string[]): string {
  const s = surfaces.find((x) => x.id === sk.surfaceId);
  const name = s ? `${s.name} (${s.type}${s.direction && s.direction !== 'unknown' ? ` ${s.direction}` : ''}, up to ${s.maxPanels} panels)` : sk.surfaceId;
  const why: string[] = [];
  const fix: string[] = [];
  if (sk.reasons.includes('too-short')) {
    why.push(
      `${s?.maxPanels ?? 'its'} panels in series give about ${sk.hotVmpV} V on a hot day, below the inverter's ${sk.mpptMinV} V MPPT minimum (it needs at least ${sk.minSeries} in series)`,
    );
    fix.push(`allow ${sk.minSeries} or more panels there`);
  }
  if (sk.reasons.includes('inputs-full')) {
    why.push('every MPPT input already holds panels facing another way');
    fix.push('free an MPPT for it (fewer strings on the other surfaces)');
  }
  if (why.length === 0) why.push('its panels cannot be grouped into valid strings on this inverter');
  fix.push('or pick an inverter with a lower MPPT minimum or more MPPTs');
  return `${name} is not used in ${options.join(' / ')} on the ${sk.inverterModel}: ${why.join(', and ')}. To use it, ${fix.join(', ')}.`;
}

/** One line per surface, naming every option that leaves it out. */
export function skippedLines(options: { label: string; skippedSurfaces: SkippedSurface[] }[], surfaces: Surface[]): string[] {
  const seen = new Map<string, { sk: SkippedSurface; labels: string[] }>();
  for (const o of options)
    for (const sk of o.skippedSurfaces ?? []) {
      const key = JSON.stringify(sk);
      const e = seen.get(key);
      if (e) e.labels.push(o.label);
      else seen.set(key, { sk, labels: [o.label] });
    }
  return [...seen.values()].map((e) => skippedText(e.sk, surfaces, e.labels));
}

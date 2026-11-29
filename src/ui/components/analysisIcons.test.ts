import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ANALYSIS_ENTRIES } from '../../model/project/analysis';
import { ANALYSIS_ICONS, GROUP_TEST_ICONS } from './icons';

describe('the icons of the analyses', () => {
  it('has an icon for every entry of the Analyze menu and of the New analysis window, and for nothing else', () => {
    expect(Object.keys(ANALYSIS_ICONS).sort()).toEqual(ANALYSIS_ENTRIES.map((e) => e.id).sort());
  });

  it('has an icon for each of the three tests of groups (one, two and three bars)', () => {
    expect(Object.keys(GROUP_TEST_ICONS)).toEqual(['onesample', 'twogroup', 'multigroup']);
  });

  it('draws each as a 16 px line icon that is hidden from assistive technology, all different', () => {
    const drawn = [...ANALYSIS_ENTRIES.map((e) => ANALYSIS_ICONS[e.id]), ...Object.values(GROUP_TEST_ICONS)].map((icon) => renderToStaticMarkup(createElement(() => icon())));
    for (const svg of drawn) {
      expect(svg).toContain('width="16"');
      expect(svg).toContain('aria-hidden="true"');
    }
    expect(new Set(drawn).size).toBe(drawn.length);
  });
});

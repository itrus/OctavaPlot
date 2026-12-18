import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ANALYSIS_ENTRIES } from '../../model/project/analysis';
import { ANALYSIS_ICONS, KIND_ICONS } from './icons';

describe('the icons of the analyses', () => {
  it('has an icon for every entry of the Analyze menu and of the New analysis window, and for nothing else', () => {
    expect(Object.keys(ANALYSIS_ICONS).sort()).toEqual(ANALYSIS_ENTRIES.map((e) => e.id).sort());
  });

  it('has an icon for each analysis chosen under a family (a submenu, a choice in the window), and for nothing else', () => {
    const members = ANALYSIS_ENTRIES.filter((e) => e.kinds.length > 1).flatMap((e) => e.kinds);
    expect(Object.keys(KIND_ICONS).sort()).toEqual([...members].sort());
  });

  it('draws each as a 16 px line icon (the menu and the window enlarge it) that is hidden from assistive technology, all different', () => {
    const drawn = [...Object.values(ANALYSIS_ICONS), ...Object.values(KIND_ICONS)].map((icon) => renderToStaticMarkup(createElement(() => icon())));
    for (const svg of drawn) {
      expect(svg).toContain('width="16"');
      expect(svg).toContain('aria-hidden="true"');
    }
    expect(new Set(drawn).size).toBe(drawn.length);
  });
});

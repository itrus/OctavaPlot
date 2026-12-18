import { describe, expect, it } from 'vitest';
import type { LayerSpec } from '../../../model/graph/layers';
import type { SceneElement } from '../scene/sceneElement';
import { drawLayerPasses } from './layerPasses';

describe('drawLayerPasses', () => {
  it('draws two adjacent layers of 70 000 marks each, in order (no argument limit of a spread)', () => {
    const layers = [{ id: 'a', kind: 'points' }, { id: 'b', kind: 'points' }] as unknown as LayerSpec[];
    const marks = (layer: LayerSpec) => Array.from({ length: 70000 }, (_, i) => ({ tag: layer.id + i }) as unknown as SceneElement);
    const out = drawLayerPasses(layers, { points: 'points' } as never, new Set(), {} as never, marks);
    expect(out).toHaveLength(140000);
    expect((out[0] as unknown as { tag: string }).tag).toBe('a0');
    expect((out[70000] as unknown as { tag: string }).tag).toBe('b0');
    expect((out[139999] as unknown as { tag: string }).tag).toBe('b69999');
  });
});

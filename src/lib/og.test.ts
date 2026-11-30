import { describe, expect, it } from 'vitest';
import {
  SITE_CARD_PATH,
  cardPath,
  compareCardAlt,
  compareCardName,
  compareCardPath,
  subgenreCardAlt,
  subgenreCardName,
  subgenreCardPath,
} from './og';

describe('card names', () => {
  it('names cards as the task card specifies', () => {
    expect(subgenreCardName('deep-house')).toBe('og/subgenre-deep-house');
    expect(compareCardName('deep-house-vs-tech-house')).toBe('og/compare-deep-house-vs-tech-house');
  });

  it('turns a name into the absolute-path form pages pass as `image`', () => {
    expect(cardPath('og/site')).toBe('/og/site.png');
    expect(SITE_CARD_PATH).toBe('/og/site.png');
    expect(subgenreCardPath('afro-house')).toBe('/og/subgenre-afro-house.png');
    expect(compareCardPath('a-vs-b')).toBe('/og/compare-a-vs-b.png');
  });

  it('writes descriptive alt text that names the subjects', () => {
    expect(subgenreCardAlt('Deep House')).toContain('Deep House');
    expect(compareCardAlt('Deep House', 'Tech House')).toMatch(/Deep House versus Tech House/);
  });
});

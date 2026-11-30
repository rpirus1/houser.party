import { describe, expect, it } from 'vitest';
import { keyCommand, sideKey, type TargetLike } from './keys';

const el = (tagName: string, role?: string): TargetLike => ({
  tagName,
  getAttribute: (n) => (n === 'role' ? (role ?? null) : null),
});

describe('keyCommand', () => {
  it('Space toggles from the page body', () => {
    expect(keyCommand({ key: ' ', target: el('BODY') })).toEqual({ type: 'toggle' });
    expect(keyCommand({ key: ' ', target: null })).toEqual({ type: 'toggle' });
  });

  it('leaves Space to buttons, links, inputs and ARIA buttons', () => {
    for (const t of ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY']) {
      expect(keyCommand({ key: ' ', target: el(t) })).toBeNull();
    }
    expect(keyCommand({ key: ' ', target: el('DIV', 'button') })).toBeNull();
    expect(keyCommand({ key: ' ', target: { isContentEditable: true } })).toBeNull();
  });

  it('← / → seek by 5 s, also while a button has focus', () => {
    expect(keyCommand({ key: 'ArrowLeft', target: el('BODY') })).toEqual({ type: 'seek', by: -5 });
    expect(keyCommand({ key: 'ArrowRight', target: el('BUTTON') })).toEqual({
      type: 'seek',
      by: 5,
    });
  });

  it('leaves the arrows to sliders, text fields and menus', () => {
    expect(keyCommand({ key: 'ArrowRight', target: el('INPUT') })).toBeNull();
    expect(keyCommand({ key: 'ArrowLeft', target: el('DIV', 'slider') })).toBeNull();
    expect(keyCommand({ key: 'ArrowLeft', target: el('SELECT') })).toBeNull();
    expect(keyCommand({ key: 'ArrowLeft', target: { isContentEditable: true } })).toBeNull();
  });

  it('ignores modified keys, handled events and other keys', () => {
    expect(keyCommand({ key: 'ArrowRight', ctrlKey: true })).toBeNull();
    expect(keyCommand({ key: 'ArrowRight', altKey: true })).toBeNull(); // browser history
    expect(keyCommand({ key: ' ', metaKey: true })).toBeNull();
    expect(keyCommand({ key: ' ', defaultPrevented: true })).toBeNull();
    expect(keyCommand({ key: 'a' })).toBeNull();
    expect(keyCommand({ key: 'ArrowUp' })).toBeNull();
  });
});

describe('sideKey', () => {
  it('maps a and b, either case, from the page or from a button', () => {
    expect(sideKey({ key: 'a', target: el('BODY') })).toBe('a');
    expect(sideKey({ key: 'B', target: el('BUTTON') })).toBe('b');
    expect(sideKey({ key: 'a', target: null })).toBe('a');
  });

  it('leaves letters to text fields and editable content', () => {
    for (const t of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(sideKey({ key: 'a', target: el(t) })).toBeNull();
    }
    expect(sideKey({ key: 'b', target: el('DIV', 'textbox') })).toBeNull();
    expect(sideKey({ key: 'b', target: { isContentEditable: true } })).toBeNull();
  });

  it('still works on a range input (the scrubber)', () => {
    const range: TargetLike = {
      tagName: 'INPUT',
      getAttribute: (n) => (n === 'type' ? 'range' : null),
    };
    expect(sideKey({ key: 'b', target: range })).toBe('b');
  });

  it('ignores other keys, modified keys and handled events', () => {
    expect(sideKey({ key: 'c' })).toBeNull();
    expect(sideKey({ key: ' ' })).toBeNull();
    expect(sideKey({ key: 'a', ctrlKey: true })).toBeNull();
    expect(sideKey({ key: 'a', metaKey: true })).toBeNull();
    expect(sideKey({ key: 'a', altKey: true })).toBeNull();
    expect(sideKey({ key: 'a', defaultPrevented: true })).toBeNull();
  });
});

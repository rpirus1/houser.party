import { SEEK_STEP_S } from './config';

export type KeyCommand = { type: 'toggle' } | { type: 'seek'; by: number };

export interface TargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}

export interface KeyLike {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  defaultPrevented?: boolean;
  target?: TargetLike | null;
}

// Controls that use Space themselves (activate, toggle, open) or type text.
const SPACE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY']);
const SPACE_ROLES = new Set(['button', 'checkbox', 'switch', 'radio', 'tab', 'menuitem', 'option']);
// Controls that use the arrow keys themselves.
const ARROW_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const ARROW_ROLES = new Set([
  'slider',
  'spinbutton',
  'tab',
  'tablist',
  'menu',
  'menuitem',
  'listbox',
  'option',
  'radio',
  'radiogroup',
  'textbox',
  'combobox',
  'tree',
  'treeitem',
  'grid',
]);

function matches(t: TargetLike | null | undefined, tags: Set<string>, roles: Set<string>) {
  if (!t) return false;
  if (t.isContentEditable) return true;
  if (t.tagName && tags.has(t.tagName.toUpperCase())) return true;
  const role = t.getAttribute?.('role');
  return !!role && roles.has(role);
}

/**
 * Map a keydown to a player command, or `null` to leave the key alone. Pure so it can be tested
 * without a DOM. Space is left to focused buttons and inputs (they act on it natively); the arrows
 * are left to sliders, text fields and menus. Buttons do not use the arrows, so ←/→ seek while a
 * PlayButton has focus.
 */
export function keyCommand(e: KeyLike): KeyCommand | null {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return null;
  switch (e.key) {
    case ' ':
    case 'Spacebar':
      return matches(e.target, SPACE_TAGS, SPACE_ROLES) ? null : { type: 'toggle' };
    case 'ArrowLeft':
      return matches(e.target, ARROW_TAGS, ARROW_ROLES) ? null : { type: 'seek', by: -SEEK_STEP_S };
    case 'ArrowRight':
      return matches(e.target, ARROW_TAGS, ARROW_ROLES) ? null : { type: 'seek', by: SEEK_STEP_S };
    default:
      return null;
  }
}

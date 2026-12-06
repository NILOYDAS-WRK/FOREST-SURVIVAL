/**
 * The ONE keymap for the whole game (design doc §4: "All key bindings live in one keymap file").
 * Interaction prompts, the key-hint panel, the controls screen and rebinding all read from here,
 * so they can never disagree.
 */

/** Every player action that can be bound to a key or mouse button. */
export type Action =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'use'
  | 'secondary'
  | 'interact'
  | 'inventory'
  | 'build'
  | 'reloadRotate'
  | 'drop'
  | 'emote'
  | 'chat'
  | 'pause'
  | 'controls'
  | 'mute';

/** One binding: one or more `KeyboardEvent.code` values or mouse buttons, and a player-facing label. */
export interface Binding {
  /** `KeyboardEvent.code` values ("KeyW") or mouse buttons ("Mouse0" left, "Mouse2" right). */
  codes: string[];
  /** What the player reads on screen, e.g. "[E] Drink". */
  label: string;
  /** Short description for the controls screen. */
  description: string;
}

/** Default bindings, matching the controls table in the design doc. */
export const DEFAULT_KEYMAP: Readonly<Record<Action, Binding>> = {
  moveForward: { codes: ['KeyW'], label: 'W', description: 'Move forward' },
  moveBack: { codes: ['KeyS'], label: 'S', description: 'Move back' },
  moveLeft: { codes: ['KeyA'], label: 'A', description: 'Move left' },
  moveRight: { codes: ['KeyD'], label: 'D', description: 'Move right' },
  jump: { codes: ['Space'], label: 'Space', description: 'Jump' },
  sprint: { codes: ['ShiftLeft', 'ShiftRight'], label: 'Shift', description: 'Sprint (hold)' },
  crouch: { codes: ['ControlLeft', 'KeyC'], label: 'C', description: 'Crouch' },
  use: { codes: ['Mouse0'], label: 'Left-click', description: 'Use selected item' },
  secondary: { codes: ['Mouse2'], label: 'Right-click', description: 'Eat / aim / cancel' },
  interact: { codes: ['KeyE'], label: 'E', description: 'Interact' },
  inventory: { codes: ['Tab'], label: 'Tab', description: 'Inventory and crafting' },
  build: { codes: ['KeyB'], label: 'B', description: 'Build menu' },
  reloadRotate: { codes: ['KeyR'], label: 'R', description: 'Reload / rotate piece' },
  drop: { codes: ['KeyQ'], label: 'Q', description: 'Drop selected item' },
  emote: { codes: ['KeyX'], label: 'X', description: 'Emote wheel' },
  chat: { codes: ['Enter'], label: 'Enter', description: 'Chat' },
  pause: { codes: ['Escape'], label: 'Esc', description: 'Pause menu' },
  controls: { codes: ['KeyH', 'F1'], label: 'H', description: 'Controls screen' },
  mute: { codes: ['KeyM'], label: 'M', description: 'Sound on/off' },
};

/**
 * Finds the action bound to a key/mouse code, or `undefined` if the code is unbound.
 * @param code A `KeyboardEvent.code` or "Mouse0".."Mouse4".
 * @param keymap The active keymap (defaults to {@link DEFAULT_KEYMAP}).
 */
export function actionForCode(
  code: string,
  keymap: Readonly<Record<Action, Binding>> = DEFAULT_KEYMAP,
): Action | undefined {
  for (const action of Object.keys(keymap) as Action[]) {
    if (keymap[action].codes.includes(code)) return action;
  }
  return undefined;
}

/**
 * Builds the on-screen prompt for an action, e.g. `prompt('interact', 'Drink')` → "[E] Drink".
 * @param action The action whose key is shown.
 * @param verb What happens when the key is pressed.
 * @param keymap The active keymap (defaults to {@link DEFAULT_KEYMAP}).
 */
export function prompt(
  action: Action,
  verb: string,
  keymap: Readonly<Record<Action, Binding>> = DEFAULT_KEYMAP,
): string {
  return `[${keymap[action].label}] ${verb}`;
}

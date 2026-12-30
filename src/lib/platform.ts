/** The command modifier as tooltips write it, in front of a key. */
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const mod = mac ? '⌘' : 'Ctrl+';
/** Alt+Shift, in front of a key. */
export const altShift = mac ? '⌥⇧' : 'Alt+Shift+';

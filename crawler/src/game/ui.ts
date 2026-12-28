/** Small helpers for the HTML panels. */
export const root = document.getElementById('ui')!;

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export type Actions = Record<string, (arg: string) => void>;

/** Replaces everything on screen. Buttons run the action named in data-do, with data-arg. */
export function show(html: string, actions: Actions): void {
  root.innerHTML = html;
  root.onclick = (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (!button || (button as HTMLButtonElement).disabled || button.ariaDisabled === 'true') return;
    // Otherwise Space would press the button again instead of pausing.
    button.blur();
    actions[button.dataset.do!]?.(button.dataset.arg ?? '');
  };
}

export function el(id: string): HTMLElement {
  return document.getElementById(id)!;
}

export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

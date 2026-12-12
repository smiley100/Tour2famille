export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
  action?: { label: string; run: () => void };
}

type L = (t: Toast[]) => void;
let toasts: Toast[] = [];
const ls = new Set<L>();
let n = 0;

export function toast(text: string, tone: Toast['tone'] = 'success', action?: Toast['action'], ms = 3500) {
  const t: Toast = { id: ++n, text, tone, action };
  toasts = [...toasts, t];
  ls.forEach((l) => l(toasts));
  setTimeout(() => dismiss(t.id), tone === 'error' ? Math.max(ms, 6000) : ms);
}

export function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  ls.forEach((l) => l(toasts));
}

export function onToasts(l: L) {
  ls.add(l);
  return () => {
    ls.delete(l);
  };
}

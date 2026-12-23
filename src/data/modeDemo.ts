/** La démo (données fictives, sur l'appareil) reste accessible même quand le vrai classeur est branché : …/?demo */
const DEMO_KEY = 'tdf-mode-demo';
export function demoDemandee() {
  const u = new URL(location.href);
  if (u.searchParams.has('famille')) {
    localStorage.removeItem(DEMO_KEY); // le vrai lien de la famille l'emporte toujours
    return false;
  }
  if (u.searchParams.has('demo')) {
    localStorage.setItem(DEMO_KEY, '1');
    u.searchParams.delete('demo');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  return localStorage.getItem(DEMO_KEY) === '1';
}
export function ouvrirDemo() {
  localStorage.setItem(DEMO_KEY, '1');
  location.hash = '';
  location.reload();
}
export function quitterDemo() {
  localStorage.removeItem(DEMO_KEY);
  location.hash = '';
  location.reload();
}

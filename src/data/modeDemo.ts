/**
 * La démo (données fictives, sur l'appareil) reste accessible même quand le vrai classeur est branché : …/?demo
 * Elle ne dure que le temps de l'onglet (sessionStorage) : en rouvrant le lien de la famille, on est toujours
 * dans la vraie appli, jamais coincée dans des données fictives.
 */
const DEMO_KEY = 'tdf-mode-demo';
const memoire = () => sessionStorage;
export function demoDemandee() {
  const u = new URL(location.href);
  if (u.searchParams.has('famille')) {
    memoire().removeItem(DEMO_KEY); // le vrai lien de la famille l'emporte toujours
    return false;
  }
  if (u.searchParams.has('demo')) {
    memoire().setItem(DEMO_KEY, '1');
    u.searchParams.delete('demo');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  localStorage.removeItem(DEMO_KEY); // ancienne version : la démo restait pour toujours
  return memoire().getItem(DEMO_KEY) === '1';
}
export function ouvrirDemo() {
  memoire().setItem(DEMO_KEY, '1');
  location.hash = '';
  location.reload();
}
export function quitterDemo() {
  memoire().removeItem(DEMO_KEY);
  location.hash = '';
  location.reload();
}

/**
 * Le « ta-dum » de l'ouverture, fabriqué par le téléphone (aucun fichier son) :
 * un shékéré qui accélère pendant que la famille arrive, un coup de djembé quand la fleur s'ouvre,
 * puis quelques notes de kora.
 */
type Ctx = BaseAudioContext;

function bruit(ctx: Ctx, duree: number) {
  const n = Math.floor(ctx.sampleRate * duree);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

function shekere(ctx: Ctx, sortie: AudioNode, t: number, force: number) {
  const s = bruit(ctx, 0.08);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 6500;
  f.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12 * force, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  s.connect(f).connect(g).connect(sortie);
  s.start(t);
  s.stop(t + 0.08);
}

function djembe(ctx: Ctx, sortie: AudioNode, t: number) {
  // « ta » : la claque
  const s = bruit(ctx, 0.1);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1900;
  f.Q.value = 0.9;
  const gs = ctx.createGain();
  gs.gain.setValueAtTime(0.0001, t);
  gs.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
  gs.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  s.connect(f).connect(gs).connect(sortie);
  s.start(t);
  s.stop(t + 0.1);
  // « doum » : la basse, juste après
  const tb = t + 0.13;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(120, tb);
  o.frequency.exponentialRampToValueAtTime(48, tb + 0.35);
  const gb = ctx.createGain();
  gb.gain.setValueAtTime(0.0001, tb);
  gb.gain.exponentialRampToValueAtTime(0.95, tb + 0.01);
  gb.gain.exponentialRampToValueAtTime(0.0001, tb + 0.7);
  o.connect(gb).connect(sortie);
  o.start(tb);
  o.stop(tb + 0.75);
}

function kora(ctx: Ctx, sortie: AudioNode, t: number, freq: number, volume = 0.22, duree = 1.4) {
  for (const [mult, type, v] of [
    [1, 'triangle', 1],
    [2, 'sine', 0.35],
    [3, 'sine', 0.12],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq * mult;
    o.detune.value = (Math.random() - 0.5) * 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume * v, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duree / mult);
    o.connect(g).connect(sortie);
    o.start(t);
    o.stop(t + duree);
  }
}

/** Place tous les sons de l'ouverture à partir de l'instant t0 (en secondes). */
export function programmerOuverture(ctx: Ctx, t0: number) {
  const comp = ctx.createDynamicsCompressor();
  const maitre = ctx.createGain();
  maitre.gain.value = 0.55;
  comp.connect(maitre).connect(ctx.destination);
  // la famille arrive : le shékéré accélère (mêmes instants que les points de l'animation)
  for (let i = 0; i < 10; i++) shekere(ctx, comp, t0 + 0.1 + i * 0.095, 0.4 + i * 0.06);
  djembe(ctx, comp, t0 + 1.32);
  const notes = [523.25, 659.25, 783.99, 880, 1046.5];
  notes.forEach((f, i) => kora(ctx, comp, t0 + 1.78 + i * 0.1, f));
  kora(ctx, comp, t0 + 2.35, 523.25, 0.16, 2);
  kora(ctx, comp, t0 + 2.35, 783.99, 0.12, 2);
}

/** Joue la musique d'ouverture. Les téléphones peuvent bloquer le son tant qu'on n'a pas touché l'écran : dans ce cas, rien ne se passe. */
export function jouerOuverture(): () => void {
  let ctx: AudioContext;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
  } catch {
    return () => {};
  }
  const lancer = () => {
    if (ctx.state === 'running') programmerOuverture(ctx, ctx.currentTime + 0.05);
  };
  ctx.resume().then(lancer, () => {});
  return () => {
    setTimeout(() => void ctx.close().catch(() => {}), 3500);
  };
}

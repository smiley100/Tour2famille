import { useEffect, useRef, useState } from 'react';
import { Champ, Panneau, confettis } from '../components/ui';
import { useApp } from '../data/hooks';
import { mutate } from '../data/store';
import { aller } from '../lib/nav';
import { ajouterJours, aujourdhui, prenom, uuid } from '../lib/format';
import { infoCycle, tirerBinome, toursActifs, trierTours } from '../lib/rules';
import type { Membre } from '../lib/types';

const PREMIER_TOUR = '2027-01-10'; // premier dimanche de tour, janvier 2027

/** Date proposée par défaut : 4 semaines après le dernier tour, ou janvier 2027 pour le tout premier. */
function dateParDefaut(dates: string[]): string {
  const today = aujourdhui();
  if (dates.length === 0) return today < PREMIER_TOUR ? PREMIER_TOUR : ajouterJours(today, 14);
  const d = ajouterJours(dates[dates.length - 1], 28);
  return d < today ? ajouterJours(today, 14) : d;
}

export function TirageSheet({ ouvert, onFermer }: { ouvert: boolean; onFermer: () => void }) {
  const { data } = useApp();
  const info = infoCycle(data);
  const [binome, setBinome] = useState<[Membre, Membre] | null>(null);
  const [roule, setRoule] = useState(false);
  const [affiche, setAffiche] = useState<[string, string]>(['?', '?']);
  const [manuel, setManuel] = useState(false);
  const [date, setDate] = useState('');
  const [heureDebut, setHeureDebut] = useState(data.reglages.heure_debut);
  const [lieu, setLieu] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (ouvert) {
      setBinome(null);
      setAffiche(['?', '?']);
      setManuel(false);
      setDate(dateParDefaut(toursActifs(data).map((t) => t.date)));
      setHeureDebut(data.reglages.heure_debut);
      setLieu('');
    }
    return () => timers.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert]);

  const lancer = () => {
    const res = tirerBinome(info);
    if (!res) return;
    setRoule(true);
    setBinome(null);
    setManuel(false);
    const noms = (info.eligibles.length >= 2 ? info.eligibles : info.actives).map((m) => prenom(m.nom));
    let delai = 50;
    const tick = () => {
      setAffiche([noms[Math.floor(Math.random() * noms.length)], noms[Math.floor(Math.random() * noms.length)]]);
      delai *= 1.12;
      if (delai < 380) {
        timers.current.push(setTimeout(tick, delai));
      } else {
        setAffiche([res[0].nom, res[1].nom]);
        setBinome(res);
        setRoule(false);
        if (!lieu) setLieu(`Chez ${prenom(res[0].nom)}`);
        confettis();
        navigator.vibrate?.([40, 60, 40]);
      }
    };
    tick();
  };

  const valider = () => {
    if (!binome) return;
    const numero = Math.max(0, ...data.tours.map((t) => t.numero)) + 1;
    const id = uuid();
    const ok = mutate(
      {
        kind: 'insert',
        table: 'tours',
        row: {
          id,
          numero,
          date,
          heure_debut: heureDebut,
          lieu: lieu.trim() || null,
          hote_1: binome[0].id,
          hote_2: binome[1].id,
          statut: 'a_venir',
          created_at: new Date().toISOString(),
        },
      },
      { message: `Tour n°${numero} programmé chez ${prenom(binome[0].nom)} & ${prenom(binome[1].nom)} 🎉` },
    );
    if (ok) {
      onFermer();
      aller(`tours/${id}`);
    }
  };

  const choisir = (i: 0 | 1, id: string) => {
    const m = info.actives.find((x) => x.id === id);
    if (!m) return;
    const b: [Membre, Membre] = binome ? [...binome] : [m, m];
    b[i] = m;
    setBinome(b);
    setAffiche([b[0].nom, b[1].nom]);
  };

  const dernier = trierTours(data.tours.filter((t) => t.statut === 'termine')).pop();

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="🎲 Tirage du prochain binôme">
      <p className="texte-doux">
        Cycle n°{info.cycle} : <b>{info.eligibles.length}</b> cousine{info.eligibles.length > 1 ? 's' : ''} sur {info.actives.length} n'
        {info.eligibles.length > 1 ? 'ont' : 'a'} pas encore reçu.
        {info.eligibles.length < 2 && info.actives.length >= 2 && ' Un nouveau cycle commence avec ce tirage.'}
      </p>
      {info.actives.length < 2 ? (
        <p className="bloc-vide">Il faut au moins 2 membres actives dans la liste de la famille pour faire un tirage.</p>
      ) : (
        <>
          <div className="tirage">
            {[0, 1].map((i) => (
              <div key={i} className={`carte-tirage ${binome || roule ? 'retournee' : ''}`}>
                <div className="face dos wax">?</div>
                <div className={`face devant ${roule ? 'defile' : ''}`}>
                  <span style={{ fontSize: '2rem' }}>{binome ? '🏠' : '✨'}</span>
                  <span>{affiche[i]}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="rangee">
            <button className="btn btn-primaire" onClick={lancer} disabled={roule}>
              {binome ? '🔄 Refaire le tirage' : '🎲 Lancer le tirage'}
            </button>
            {!roule && (
              <button className="btn btn-secondaire" onClick={() => setManuel(!manuel)}>
                ✏️ Corriger à la main
              </button>
            )}
          </div>

          {manuel && (
            <div className="carte douce liste">
              <p className="petit texte-doux">Par exemple si une cousine est en voyage. Choisissez les deux hôtes :</p>
              {[0, 1].map((i) => (
                <Champ key={i} label={`Hôte ${i + 1}`}>
                  <select className="input" value={binome?.[i]?.id ?? ''} onChange={(e) => choisir(i as 0 | 1, e.target.value)}>
                    <option value="">Choisir…</option>
                    {info.actives.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nom}
                        {info.eligibles.some((e) => e.id === m.id) ? '' : ' (a déjà reçu)'}
                      </option>
                    ))}
                  </select>
                </Champ>
              ))}
            </div>
          )}

          {binome && !roule && (
            <div className="liste">
              {binome[0].id === binome[1].id && <p className="bloc-vide">Choisissez deux personnes différentes.</p>}
              <Champ label="Date du tour" aide={dernier ? undefined : 'Le premier tour a lieu en janvier 2027.'}>
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Champ>
              <Champ label="Heure d'arrivée">
                <input className="input" type="time" value={heureDebut} onChange={(e) => setHeureDebut(e.target.value)} />
              </Champ>
              <Champ label="Lieu">
                <input className="input" value={lieu} onChange={(e) => setLieu(e.target.value)} placeholder="Chez Awa, Sicap Liberté" />
              </Champ>
              <button className="btn btn-vert btn-large" disabled={!date || binome[0].id === binome[1].id} onClick={valider}>
                ✓ Valider le binôme
              </button>
              <p className="texte-doux petit centre">Une fois validé, le binôme est visible par toute la famille.</p>
            </div>
          )}
        </>
      )}
    </Panneau>
  );
}

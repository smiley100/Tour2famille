import { strToU8, zipSync } from 'fflate';
import { posteComplet, type Data, type JournalEntry } from './types';
import { nomMembre, totauxComptage } from './rules';

type Cell = string | number | boolean | null | undefined;
interface Sheet {
  name: string;
  rows: Cell[][];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function colName(i: number): string {
  let s = '';
  i++;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

function sheetXml(rows: Cell[][]): string {
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          const ref = `${colName(ci)}${ri + 1}`;
          if (v === null || v === undefined || v === '') return '';
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          if (typeof v === 'boolean') return `<c r="${ref}" t="inlineStr"><is><t>${v ? 'oui' : 'non'}</t></is></c>`;
          return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

/** Fabrique un vrai fichier Excel (.xlsx) sans dépendance lourde. */
const moyen = (m: string | null | undefined) => (m === 'mobile_money' ? 'Mobile money' : m === 'especes' ? 'Espèces' : '');

export function xlsx(sheets: Sheet[]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
        .map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    ),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s.rows))));
  return zipSync(files);
}

export function classeur(data: Data, journal: JournalEntry[]): Sheet[] {
  const nm = (id: string | null | undefined) => (id ? nomMembre(data, id) : '');
  const nt = (id: string | null | undefined) => {
    const t = data.tours.find((x) => x.id === id);
    return t ? `n°${t.numero} (${t.date})` : '';
  };
  return [
    {
      name: 'Membres',
      rows: [['Nom', 'Téléphone', 'Active', "Date d'entrée", 'Date de sortie', 'Identifiant'], ...data.membres.map((m) => [m.nom, m.telephone, m.active, m.date_entree, m.date_sortie, m.id])],
    },
    {
      name: 'Tours',
      rows: [
        ['Numéro', 'Date', 'Heure', 'Lieu', 'Hôte 1', 'Hôte 2', 'Statut', 'Cotisation appliquée', 'Programme', 'Compte rendu', 'Motif annulation', 'Identifiant'],
        ...data.tours.map((t) => [t.numero, t.date, t.heure_debut, t.lieu, nm(t.hote_1), nm(t.hote_2), t.statut, t.montant_cotisation_applique, t.programme_ambiance, t.compte_rendu, t.motif_annulation, t.id]),
      ],
    },
    {
      name: 'Présences',
      rows: [['Tour', 'Membre', 'Statut', "Heure d'arrivée"], ...data.presences.map((p) => [nt(p.tour_id), nm(p.membre_id), p.statut ?? 'non notée', p.heure_arrivee])],
    },
    {
      name: 'Cotisations',
      rows: [
        ['Tour', 'Membre', 'Montant', 'Payée', 'Date de paiement', 'Pour', 'Moyen'],
        ...data.cotisations.map((c) => [nt(c.tour_id), nm(c.membre_id), c.montant, c.payee, c.date_paiement, c.pour_hote ? `seulement ${nm(c.pour_hote)}` : 'les deux hôtes', moyen(c.moyen)]),
      ],
    },
    {
      name: 'Amendes',
      rows: [
        ['Date', 'Membre', 'Tour', 'Type', 'Montant', 'Motif', 'Payée', 'Date de paiement', 'Moyen', 'Annulée', "Motif d'annulation"],
        ...data.amendes.map((a) => [a.created_at, nm(a.membre_id), nt(a.tour_id), a.type, a.montant, a.motif, a.payee, a.date_paiement, a.payee ? moyen(a.moyen) : '', a.annulee, a.motif_annulation]),
      ],
    },
    {
      name: 'Demandes',
      rows: [
        ['Date', 'Membre', 'Type', 'Tours', 'Motif', 'Statut', 'Date de décision', 'Commentaire'],
        ...data.demandes.map((d) => [d.created_at, nm(d.membre_id), d.type, d.tours.map(nt).join(', '), d.motif, d.statut, d.date_decision, d.commentaire]),
      ],
    },
    {
      name: 'Comptages caisse',
      rows: [
        ['Date', 'Tour', 'Espèces attendues', 'Espèces comptées', 'Mobile money attendu', 'Mobile money reçu', 'Total attendu', 'Total compté', 'Écart', 'Commentaire'],
        ...(data.comptages ?? []).map((c) => {
          const t = totauxComptage(c);
          return [c.created_at, nt(c.tour_id), c.montant_especes_attendu, c.montant_especes_compte, c.montant_mobile_attendu, c.montant_mobile_compte, t.attendu, t.compte, t.compte - t.attendu, c.commentaire];
        }),
      ],
    },
    {
      name: 'Caisse de la famille',
      rows: [
        ['Date', 'Entrée / sortie', 'Montant', 'Motif', 'Membre', 'Appel', 'Moyen', 'Annulé', "Motif d'annulation"],
        ...(data.caisse ?? []).map((x) => [x.date_paiement, x.sens === 'entree' ? 'entrée' : 'sortie', x.montant, x.motif, nm(x.membre_id), (data.appels ?? []).find((a) => a.id === x.appel_id)?.motif ?? '', moyen(x.moyen), x.annulee, x.motif_annulation]),
      ],
    },
    {
      name: 'Appels à cotiser',
      rows: [['Date', 'Motif', 'Montant par personne', 'Dispensées', 'Annulé', "Motif d'annulation"], ...(data.appels ?? []).map((a) => [a.date, a.motif, a.montant, (a.dispensees ?? []).map(nm).join(', '), a.annulee, a.motif_annulation])],
    },
    { name: 'Annonces', rows: [['Date', 'Auteur', 'Texte', 'Retirée'], ...data.annonces.map((a) => [a.created_at, a.auteur, a.texte, a.archivee])] },
    {
      name: 'Comptes',
      rows: [['Nom', 'Téléphone', 'E-mail', 'Relié à', 'Poste demandé', 'Poste validé', 'Administratrice'], ...data.comptes.map((c) => [c.nom, c.telephone, c.email, nm(c.membre_id), c.poste_demande, c.poste_valide && c.poste ? posteComplet(c.poste, c.rang) : '', c.est_admin])],
    },
    {
      name: 'Réglages',
      rows: [
        ['Réglage', 'Valeur'],
        ['Heure de début', data.reglages.heure_debut],
        ['Heure limite', data.reglages.heure_limite],
        ['Amende retard 1', data.reglages.amende_retard_1],
        ['Amende retard 2', data.reglages.amende_retard_2],
        ['Cotisation', data.reglages.montant_cotisation ?? 'à fixer'],
        ['Amende 2 absences', data.reglages.amende_absences ?? 'à fixer'],
      ],
    },
    {
      name: 'Journal',
      rows: [['Date', 'Qui', 'Action', 'Table', 'Ligne', 'Avant', 'Après'], ...journal.map((j) => [j.created_at, j.auteur_nom, j.action, j.table_nom, j.ligne_id, j.ancienne ? JSON.stringify(j.ancienne) : '', j.nouvelle ? JSON.stringify(j.nouvelle) : ''])],
    },
  ];
}

export function telecharger(bytes: Uint8Array, nom: string) {
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

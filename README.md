# 🌺 Tour de famille

Application pour tenir les comptes de notre tour de famille (tontine entre cousines) : tours, présences,
cotisations, amendes, demandes de permission et annonces. Monnaie : FCFA. Pensée d'abord pour le téléphone.

- **4 onglets** : Accueil (le tableau d'affichage de la famille), Tours, Caisse, Famille.
- **Le bureau écrit, les membres lisent.** Chaque poste ne modifie que sa partie, et c'est vérifié **par le serveur**.
- **Rien ne disparaît** : aucune suppression (on archive), journal de toutes les modifications, export Excel, sauvegarde quotidienne.
- **Séance du jour** : on coche « Là ✓ » / « Absente » / « A cotisé 💰 ». L'heure et l'amende de retard sont enregistrées toutes seules. Les coches marchent hors connexion et partent dès que le réseau revient.
- **Application installable (PWA)** : on l'ouvre avec un lien puis « Ajouter à l'écran d'accueil ».

## Essayer tout de suite (mode démonstration)

```bash
npm install
npm run dev
```

Sans configuration Supabase, l'application démarre en **mode démonstration** avec des données fictives
(20 cousines, 4 tours passés). Le bandeau orange en haut permet de voir l'application comme une membre,
la présidence, le secrétariat, la trésorerie, etc. Les données de démo restent sur l'appareil.

## Mettre en service la vraie application

### 1. Créer la base (Supabase, gratuit)

1. Créer un projet sur [supabase.com](https://supabase.com) (région Europe, la plus proche de Dakar).
2. Dans **SQL Editor**, coller et exécuter le fichier [`supabase/migrations/001_schema.sql`](supabase/migrations/001_schema.sql).
   Il crée les tables, les droits (Row Level Security), le journal et les calculs automatiques. On peut le relancer sans risque.
3. **Authentication > Providers > Email** : laisser activé. Dans **Authentication > Email Templates > Magic Link**,
   ajouter le code dans le message, par exemple : `Ton code : {{ .Token }}` (la personne peut taper le code
   ou cliquer sur le lien).
4. **Authentication > URL Configuration** : mettre l'adresse du site (ex. `https://tour-de-famille.netlify.app`) dans *Site URL*.
5. *(Facultatif)* Connexion par SMS : configurer un fournisseur SMS dans **Providers > Phone** (payant), puis mettre `VITE_AUTH_PHONE=true`.

### 2. Configurer et publier le site

Copier `.env.example` en `.env` et remplir `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`
(Supabase > Project Settings > API). La clé « anon » peut être publique : ce sont les règles du serveur qui protègent les données.

```bash
npm run build   # le site est dans dist/
```

Publier `dist/` sur Netlify, Vercel ou Cloudflare Pages (glisser-déposer le dossier, ou relier le dépôt GitHub
avec la commande `npm run build`, le dossier `dist` et les deux variables d'environnement ci-dessus).

### 3. Premiers pas

1. **L'administratrice se connecte en premier** : le tout premier compte créé devient automatiquement administratrice.
2. Elle (ou le secrétariat) saisit **une seule fois** la liste de la famille dans l'onglet **Famille**.
3. Chaque cousine se connecte avec son e-mail, choisit son nom dans la liste et, si elle fait partie du bureau, son poste.
   Le poste reste « en attente » jusqu'à ce que l'administratrice le valide (onglet Famille).
4. La trésorerie fixe les montants dans **Caisse > Réglages** (cotisation, amende pour 2 absences).
5. La présidence tire au sort le premier binôme (**Tours > Tirer au sort**) : premier tour en janvier 2027.

### 4. Sauvegardes

- **Export Excel** : onglet Famille > « Exporter tout (Excel) » (administratrice). Toutes les tables, avec les noms en clair, plus le journal.
- **Sauvegarde automatique quotidienne** : le fichier [`.github/workflows/sauvegarde.yml`](.github/workflows/sauvegarde.yml)
  fait une copie complète de la base chaque nuit. Il suffit d'ajouter le secret `SUPABASE_DB_URL` dans
  GitHub > Settings > Secrets and variables > Actions (chaîne de connexion de Supabase > Project Settings > Database).
  Les copies sont gardées 90 jours dans l'onglet *Actions*.
- Le plan payant de Supabase ajoute en plus ses propres sauvegardes quotidiennes.

## Règles de gestion appliquées

| Règle | Où c'est calculé |
|---|---|
| Retard : 0 jusqu'à 13h00, 250 FCFA jusqu'à 13h30, 500 FCFA après (modifiable dans les réglages) | Déclencheur SQL `calc_amende_retard` à chaque coche ; corriger l'heure met l'amende à jour (une amende déjà payée n'est plus touchée) |
| 2 absences consécutives sans permission acceptée → amende (montant « à fixer » tant qu'il est vide) | Détectée automatiquement et proposée à la trésorerie, qui confirme en un geste ; le compteur repart ensuite de zéro. Une absence avec permission acceptée ne compte pas et interrompt la série. Les hôtes sont présentes. |
| Cotisation partagée entre les deux hôtes | Le montant en vigueur est figé sur le tour à sa clôture |
| Tirage au sort parmi celles qui n'ont pas encore reçu dans le cycle | Nouveau cycle quand toutes les membres actives ont reçu |
| Clôture de séance | Les personnes non cochées sont notées absentes, les hôtes présentes |

## Droits (vérifiés par le serveur)

| Donnée | Qui peut écrire |
|---|---|
| Tours (date, lieu, binôme, statut) | Présidence, administratrice |
| Présences, compte rendu, membres | Secrétariat, administratrice |
| Cotisations, amendes, demandes, réglages | Trésorerie, administratrice |
| Programme d'ambiance | Ambiance, administratrice |
| Annonces | Communication, administratrice |
| Postes du bureau | Administratrice seulement |

Commencer / terminer une séance : présidence, secrétariat ou trésorerie. Personne ne peut supprimer quoi que ce soit.
Les personnes non connectées ne voient rien.

## Développement

```bash
npm run dev     # serveur de développement
npm test        # tests des règles de gestion (retards, absences, cotisations, tirage, droits)
npm run build   # vérification des types + construction de la PWA
```

Tester la base sur un PostgreSQL local :

```bash
psql -f supabase/tests/00_simulation_supabase.sql
psql -d tdf -f supabase/migrations/001_schema.sql
psql -d tdf -f supabase/tests/01_droits.sql
```

Structure : `src/lib/rules.ts` (règles de gestion), `src/lib/perms.ts` (droits), `src/data/store.ts`
(données, file d'attente hors ligne, temps réel), `src/data/supabase.ts` / `src/data/demo.ts` (serveur réel / démo),
`src/screens/` (les écrans), `supabase/migrations/` (base de données).

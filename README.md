# 🌺 Tour de famille

**A mobile-first PWA that runs a family savings circle (*tontine*) in Senegal.** Each month, two members picked at random host the gathering and receive the pooled contributions.

**▶ [Try the live demo](https://smiley100.github.io/Tour2famille/?demo)**: fictional data, stored only in your browser. Use the orange banner to switch roles (president, secretary, treasurer…).

<p align="center">
  <img src="docs/accueil.png" width="200" alt="Home screen" />
  <img src="docs/seance.png" width="200" alt="Attendance during a gathering" />
  <img src="docs/caisse.png" width="200" alt="Treasury" />
  <img src="docs/tour.png" width="200" alt="Tour details" />
</p>

## Why it's interesting

- **Real users, real constraints.** It is built for about 20 relatives, mostly older women on Android phones with patchy mobile data. The budget is zero, and SMS and email logins are impossible. So members open the app's link, type the family code once, and tap their name. The code is never put in the link. The phone keeps and sends only a SHA-256 fingerprint of it, never the code itself. Only the committee uses a 4-digit PIN, like the local mobile-money apps.
- **Zero-cost backend: Google Sheets as the database.** A Google Apps Script web app guards the spreadsheet. It enforces the permission matrix, runs the business rules, writes an audit log and takes a nightly backup to Drive. The family can still open the sheet and read their data.
- **Offline-first.** Every tap is applied instantly (optimistic UI) and stored in a persistent outbox. The outbox is sent in batches when the network returns. Rejected writes are rolled back with a message.
- **One rule engine, two runtimes.** The same TypeScript code computes late fines, the "two absences in a row" rule, the random pairing of hosts and the balances. It runs in the browser and inside Apps Script, bundled with esbuild into a single `Code.gs`.
- **Nothing is ever deleted.** There are no deletes, only archiving or cancelling. Every change is journaled with who, when, and the values before and after. Data can be exported to Excel at any time.
- **Built for the treasurer.** A "count the cash" screen compares the cash in hand and the mobile-money transfers (Wave, Orange Money) with what was ticked as paid, explains a gap ("someone may have been ticked without paying"), tells how much to hand to each host, and keeps every count in a tamper-proof log.
- **The family's own rules, encoded.** Nothing can be ticked or collected before the day of the tour. Each contribution is split equally between the two hosts. Skipping a host without a reason is a debt to that host. Only two reasons are accepted, and the app computes both and shows why. The first is *offsetting*: if a debt is still unpaid when the debtor hosts, the host she skipped does not contribute for her, and the two debts cancel. The second is *joining mid-cycle*: members who hosted before a newcomer arrived do not contribute for her. A debt paid later is recorded as a separate top-up, so the original day's cash count never changes and the top-up is counted on the day it is paid.
- **A little delight.** It opens with an animation: the members gather on a turning circle and an hibiscus blooms. The sound is a djembe "ta-dum" and kora notes, synthesised live with the Web Audio API, with no audio files.
- **Data invariants, enforced on both sides.** `src/lib/coherence.ts` lists the rules that must always hold (no host paying or marked absent, no paid fine cancelled or re-priced, no finished tour reopened, no duplicate fine, no unknown member or tour, always one admin…). The server refuses any write that would break one, and the app runs the same check before sending, so offline phones get the same answer.
- **Property-based test.** `invariants.test.ts` replays 7,500 random writes, good and bad, from every bureau role, and checks after each one that every invariant still holds, nothing was deleted, nobody wrote outside their rights, the app and the server gave the same verdict, and the change was logged. A full season (draw, late arrivals, contributions, closing, absences, leave, cash count, cancelled tour) is replayed to the franc in `saison.test.ts`.
- **No silent failure.** A write refused by the server after the fact (sent offline) stays on screen until read; unsent changes are never dropped, even when the phone's storage is unreadable; a crashing screen shows a recovery page instead of a blank one.
- **Who is on this phone, tested exhaustively.** A phone remembers two things: the name tapped in the list (no rights) and the committee account signed in (number + PIN). One pure function decides who you are: signed in, you are that account and only that account. A test grid covers every combination of tapped name × account × name tapped next (48 cases), checks the name shown, the rights, what the app does and that the server agrees. Ten browser tests replay the same paths against the real backend, and putting back the bug a user found makes them fail.
- **Money and fines, tested exhaustively.** Every franc received (contribution, late top-up, fine) belongs to exactly one cash count: the next séance on or after the day it was paid. 300 random ledgers check that nothing is counted twice or lost, and that each part goes to the right host. Hand-written expectations cover every way to pay two hosts over three tours (all, one, none, settled before or after the next tour): 40 cases of debts and offsetting. They also cover the late fine at every minute that matters under four settings (816 cases) and all 256 attendance sequences for the two-absences rule. Once a séance is counted, its payments can only be changed by the admin. Putting back any of eleven deliberate bugs makes the tests fail.
- **Two committee members, one action, at the same time.** Each post has a holder and a deputy, and the admin can do everything, so two phones often act on the same thing during a gathering. Every change carries what the phone was showing. The server writes it only if nothing changed in between. If someone already did exactly the same thing, nothing happens. If someone did something else, the change is refused with what is recorded and by whom ("Kas Gaby's contribution is already recorded: 2 500 FCFA in cash, by Kas Ela"), so nothing is silently overwritten. Two people creating the same fine, expense, call for funds, request or tour are stopped too. 36 two-phone scenarios run against the real server code (arrivals, contributions, fines, the absence fine, cash counts, calls for funds, requests, tours, settings), and 11 deliberate bugs are all caught. This work also found two silent losses that are now fixed: a late fine paid right after it appeared was never saved, and a just-sent change could briefly vanish from the screen.
- **A family fund everyone can see.** Contributions belong to the two hosts. Fines, calls for funds ("1 000 FCFA each for a wedding gift") and donations belong to the family fund, and every member sees its balance (cash vs mobile money) and history. Only the treasurer records entries and expenses. An expense larger than the balance is refused, and so is cancelling money that was already spent. A record is never edited: it is cancelled with a reason and stays in the log. Nobody records an expense for herself, cancels her own payment or excuses herself from a call. 108 combinations of a person and a call (joined before or after, left, excused, paid, cancelled) are checked against hand-written expectations, and 17 deliberate bugs are all caught.
- **Tested where it matters.** 564 unit tests cover the business rules, the permission checks and the security of the backend: PIN hashing, lockout after 5 failures (and 6 hours after 15), signed sessions, input sanitising, amounts that must be positive whole FCFA, and a "no one judges their own case" rule (a treasurer cannot cancel her own fine or approve her own leave request). Another test runs **the generated `Code.gs` inside a fake Google runtime**. That fake reproduces Sheets quirks such as numbers and dates being converted automatically and formula injection. 37 Playwright tests run real phone flows on every push, against the local backend (the family code never in a link, sent or stored in clear, the bureau on two phones, the "it's not me" account bug, logging in to the bureau after tapping someone else's name, an offline write refused by the server, every demo role and tab, the séance, debts and offsetting, a newcomer, paying a debt later, cash vs mobile money, nothing opens before the day, a call for funds with an expense capped by the balance, two treasurers recording the same contribution at once).

## Architecture

```mermaid
flowchart LR
  A["📱 PWA (React)<br/>optimistic UI + offline outbox"] -- "POST text/plain<br/>(no CORS preflight)" --> B["🛡️ Apps Script web app<br/>family code · PIN · permissions · rules"]
  B --> C[("📊 Google Sheets<br/>one sheet per table + journal")]
  B -. nightly .-> D["🗂️ Drive backups"]
```

The backend core (`src/server/core.ts`) only depends on a small `Stockage` interface, which has three implementations:
- Google Sheets, in production;
- in-memory, for tests;
- a local Node server, for development.

## Stack

React 19 · TypeScript · Vite · vite-plugin-pwa (Workbox) · Google Apps Script · esbuild · Vitest · Playwright · fflate (xlsx export)

```bash
npm install
npm run dev      # demo mode
npm test         # 564 unit tests
npm run e2e      # 37 browser tests (Playwright)
npm run serveur  # local backend (family code WAXX-2027); then: VITE_API_URL=http://localhost:8787 npm run dev
```

## How it was built

I designed this app for my own family and built it in pair-programming with [Claude Code](https://claude.com/claude-code), Anthropic's AI coding agent. The commits are authored by the agent; the product is mine.

**My part**
- Wrote the specification (in French): the tontine rules, the fines, the five committee roles, the four screens, the offline "gathering" mode.
- Made the product and architecture decisions: members log in with the app's link, the family code typed once, and a tap on their name (no SMS, no e-mail; the code never goes in a link); a free stack end to end, with Google Sheets as the database so the family can read their own data; two-factor authentication for the admin at *every* login; member photos visible only after the admin approves them; amounts editable from the app.
- Deployed the backend (Apps Script) and the site (GitHub Pages), and asked for a security and business-logic audit before real money goes through it.

**The agent's part:** the code and the tests, written to that specification, and the end-to-end checks.

I am open about this so that it is clear what this repository shows: turning a real need into requirements, making the trade-offs, and reviewing the result. I am happy to walk through any part of the code.

## License

[MIT](LICENSE)

---

*La suite est en français : c'est le guide d'installation pour la famille.*

## 🇫🇷 Présentation

Application de la tontine familiale : tours, binômes d'hôtes tirés au sort, présences, cotisations, amendes, permissions.
Elle s'installe sur le téléphone comme une application (PWA), fonctionne même sans réseau pendant la séance, et ne perd jamais rien.

## Comment ça marche (sans SMS, sans e-mail, sans base de données payante)

| | |
|---|---|
| **Les données** | Un classeur **Google Sheets** sur le Drive de l'administratrice (une feuille par sujet : membres, tours, présences…). Gratuit. |
| **Le gardien** | Un petit **script Google** (Apps Script) attaché au classeur. C'est lui qui écrit dans le classeur et qui vérifie les droits de chacune. Personne n'écrit directement dans le classeur depuis l'application. |
| **Les membres** | Ouvrent **le lien de l'application**, tapent **une seule fois** le code de la famille, puis touchent leur nom. Pas de compte. Elles voient tout, ne modifient rien. |
| **Le bureau** | Chaque responsable crée une fois un **code secret à 4 chiffres** (comme Wave / Orange Money) avec son numéro. L'administratrice valide son poste. Code oublié → l'administratrice en donne un nouveau. |
| **La caisse de la famille** | Les cotisations d'un tour sont aux deux hôtes. Les amendes, les **appels à cotiser** (« 1 000 FCFA chacune pour un cadeau ») et les dons restent dans la caisse : tout le monde voit **combien il y a** (espèces / mobile money) et l'historique. Seule la trésorerie note les entrées et les dépenses ; une dépense plus grande que la caisse est refusée. Un mouvement ne se modifie pas : il s'annule avec un motif. |
| **Sécurité** | Sans le code de la famille, on ne voit rien. Le code n'est **jamais dans le lien** : le téléphone n'en garde et n'en envoie qu'une empreinte chiffrée (SHA-256), jamais le code lui-même. Les droits (qui peut modifier quoi) sont vérifiés par le gardien, pas par le téléphone. Les codes secrets ne sont jamais enregistrés en clair. |
| **Jamais de perte** | Rien ne se supprime (on archive, on annule). Chaque modification est notée au **journal** (qui, quand, avant/après). Une **copie complète** du classeur est faite chaque nuit dans le Drive (dossier « Tour de famille - sauvegardes », 60 jours + une copie par mois gardée pour toujours). Export Excel à tout moment depuis l'onglet Famille. |

## Mise en place (une seule fois, environ 15 minutes, sur un ordinateur)

### 1. Le classeur et son gardien

1. Sur [sheets.google.com](https://sheets.google.com), crée un classeur vide nommé **Tour de famille**.
2. Menu **Extensions > Apps Script**. Une page de code s'ouvre.
3. Efface le contenu de `Code.gs`, puis colle **tout** le contenu du fichier [`apps-script/Code.gs`](apps-script/Code.gs) de ce dépôt (bouton « Copy raw file »). Clique sur 💾 Enregistrer.
4. Dans la liste des fonctions en haut, choisis **installer** puis clique sur **▶ Exécuter**. Google demande l'autorisation : choisis ton compte, *Paramètres avancés*, *Accéder au projet (non sécurisé)*, *Autoriser*. (C'est ton propre script, il n'agit que sur ton classeur et ton Drive.)
5. Reviens sur le classeur : les feuilles sont créées, et la feuille **Lisez-moi** affiche le **code de la famille** (ex. `KM7P-R2XA`).

### 2. Ouvrir le gardien à l'application

1. Dans Apps Script : **Déployer > Nouveau déploiement**, type **Application Web**.
2. *Exécuter en tant que* : **Moi**. *Qui a accès* : **Tout le monde**. (Rassure-toi : sans le code de la famille, le gardien ne répond rien.)
3. **Déployer**, puis copie l'**URL de l'application Web** (elle finit par `/exec`).

> Après une mise à jour de `Code.gs` : **Déployer > Gérer les déploiements > ✏️ > Version : Nouvelle version > Déployer**. L'URL ne change pas.

### 3. Mettre l'application en ligne

**Option A — GitHub Pages** (gratuit si le dépôt est public ; le code ne contient aucune donnée ni aucun secret) :
1. Dépôt GitHub > **Settings > Secrets and variables > Actions > Variables** > *New repository variable* : nom `VITE_API_URL`, valeur = l'URL copiée à l'étape 2.
2. **Settings > Pages** > *Source* : **GitHub Actions**.
3. Onglet **Actions** > « Publier le site » > *Run workflow*. L'adresse du site s'affiche à la fin (ex. `https://smiley100.github.io/Tour2famille/`).

**Option B — Netlify** (gratuit, fonctionne avec un dépôt privé) : [app.netlify.com](https://app.netlify.com) > *Add new site > Import from GitHub* > ce dépôt. Commande `npm run build`, dossier `dist`, et dans *Environment variables* : `VITE_API_URL` = l'URL de l'étape 2.

### 4. Partager

Envoie sur le groupe WhatsApp **le lien de l'application, sans le code** :

```
https://smiley100.github.io/Tour2famille/
```

Donne **le code de la famille à part** : de vive voix, ou en message à chaque personne. Chacune le tape une seule fois sur son téléphone. Ne mets jamais le code dans un lien.

- La **première personne** qui touche « 👑 Je fais partie du bureau » (onglet Famille) devient **administratrice** : fais-le toi-même en premier.
- Les autres responsables font pareil, choisissent leur poste, puis l'administratrice valide (onglet Famille).
- Pour l'installer comme une appli : dans Chrome, menu ⋮ > *Ajouter à l'écran d'accueil*.

**Si le code circule trop** : menu **🌺 Tour de famille > Changer le code de la famille** dans le classeur, puis donne le nouveau code à chacune. Les téléphones devront taper le nouveau code.

## Le classeur

- Tu peux le regarder à tout moment : c'est la vérité. **Évite de le modifier à la main** (passe par l'application, qui vérifie les droits et note au journal). En cas de besoin, une correction à la main est possible : l'application la verra au prochain chargement.
- La feuille `codes` (cachée) contient les codes secrets **chiffrés** : ne la partage pas, ne la modifie pas.
- Menu **🌺 Tour de famille** : voir le code de la famille, en changer, lancer une sauvegarde maintenant.
- Limites de Google (compte gratuit) : largement suffisantes pour une famille (des milliers de modifications par jour). Un changement fait par une personne apparaît chez les autres en 20 secondes environ.

## Pour les développeuses

La démo reste accessible à tout moment avec `…/?demo` (ou le bouton « Voir la démo » de l'écran d'accueil) ; elle ne touche jamais au vrai classeur.


```bash
npm install
npm run dev            # mode démonstration (données fictives, changement de rôle en haut)
npm test               # règles (amendes, absences, tirage…), gardien, et Code.gs dans une imitation de Google
npm run serveur        # gardien local sur http://localhost:8787 (code famille WAXX-2027)
VITE_API_URL=http://localhost:8787 npm run dev   # l'application branchée sur ce gardien local
npm run build:script   # régénère apps-script/Code.gs après une modification de src/server
npm run build          # site prêt dans dist/
```

- `src/lib/` : règles du cahier des charges (amendes de retard, 2 absences consécutives, tirage des binômes, caisse) et matrice des droits — partagées entre l'application et le gardien.
- `src/server/` : le gardien. `core.ts` (vérifications, droits, journal) ne dépend de rien ; `appsscript.ts` le branche sur Google Sheets ; `memoire.ts` / `local.ts` pour les tests et le développement.
- `src/data/` : la file d'attente hors ligne (les coches de la séance sont gardées sur le téléphone et envoyées dès que le réseau revient), l'accès au gardien, et les données de démonstration.

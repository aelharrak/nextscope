# Nextscope

<div align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-logo.png" alt="Logo Nextscope" width="160" />
</div>

**Un plugin et skill d'audit portable et en lecture seule pour les applications Next.js en production.**

Nextscope analyse une URL déployée, un dépôt, ou les deux, puis produit des constats fondés sur des preuves, une sévérité, des scores et des recommandations applicables. Il est distribué comme **plugin natif** pour Claude Code, OpenAI Codex et Gemini CLI, adossé à un Agent Skill partagé et à un seul scanner Node.js.

Il est volontairement prudent : il détecte et explique les problèmes, mais ne modifie, ne déploie et n'attaque jamais la cible sans approbation explicite.

## Pourquoi

La plupart des prompts « audit » produisent des conseils génériques. Nextscope est conçu pour :

- Combiner les preuves externes (en-têtes, cookies, HTML, temps de réponse) et internes (source, configuration, dépendances, Docker, CI).
- Distinguer les constats confirmés des heuristiques à vérifier.
- Ne noter que les domaines réellement évalués.
- Produire un rapport JSON exploitable en CI, un résumé Markdown et un tableau de bord HTML autonome.
- Rester utilisable hors ligne : le scanner de base n'utilise que la bibliothèque standard Node.js.

## Ce qui est vérifié

| Domaine | Exemples |
| --- | --- |
| Sécurité | Secrets, en-têtes, CSP, cookies, autorisation des Server Actions, HTML non sûr, CVE |
| Performance | Frontières client, images, polices, dépendances lourdes, cache, rendu dynamique |
| Architecture | App/Pages Router, Server Components, APIs asynchrones, routes, middleware/proxy |
| Qualité de code | Mode strict TypeScript, lint, `any`, suppressions, fichiers volumineux, scripts CI |
| SEO | Métadonnées, `metadataBase`, canonique, sitemap, robots, titres |
| Accessibilité | `alt`, labels, clavier, focus, zoom |
| Infrastructure | Docker, CI, lockfiles, source maps, exposition d'environnement |

Voir `skills/nextscope/references/` pour les checklists détaillées et les correctifs.

## Aperçu du tableau de bord

Exemple de tableau de bord HTML généré à partir de `tests/fixtures/vulnerable-app` :

![Score, grade, compteurs de sévérité et répartition par domaine](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-1.png)

![Actions prioritaires et début de la liste des constats](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-2.png)

![Suite des constats et couverture &amp; limitations](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-3.png)

## Comment ça marche

<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-how-it-works.svg" alt="Les preuves du dépôt et de l'URL alimentent les scanners statique et passif, puis la fusion et la notation, pour produire des rapports JSON, Markdown et HTML" width="100%">
</p>

Utilisez une source ou les deux : le dépôt apporte la profondeur au niveau du code, l'URL déployée apporte les preuves d'exécution. Nextscope fusionne les deux, déduplique les constats et signale ce qu'il n'a pas pu évaluer.

## Démarrage rapide

```bash
# Sans installation (SSH tant que le dépôt est privé)
npx --yes 'git+ssh://git@github.com/aelharrak/nextscope.git' repo /chemin/vers/app-nextjs --out audit/nextscope

# Ou depuis un clone du dépôt
cd nextscope

# Auditer un dépôt
node skills/nextscope/scripts/nextscope.js repo /chemin/vers/app-nextjs --out audit/nextscope

# Auditer une URL déployée en mode passif
node skills/nextscope/scripts/nextscope.js url https://example.com --out audit/nextscope-url

# Fusionner les deux jeux de preuves
node skills/nextscope/scripts/nextscope.js merge \
  audit/nextscope.json audit/nextscope-url.json \
  --out audit/nextscope-combined
```

Sorties :

```text
audit/nextscope.json   # source de vérité : scores, contrôles, constats
audit/nextscope.md     # résumé lisible
audit/nextscope.html   # tableau de bord autonome (aucune ressource externe)
```

Ouvrez le rapport HTML dans un navigateur. Utilisez `--format json,md` si vous n'avez pas besoin du HTML.

## Installation

### npm

Le paquet est publié sur le registre npm sous le nom `nextscope` :

```bash
npx nextscope --version
npx nextscope repo . --out audit/nextscope
npx nextscope url https://example.com --out audit/nextscope-url
```

Ou installez-le une fois par projet :

```bash
npm install --save-dev nextscope
npx nextscope --version
```

Le scanner est du Node.js pur (>= 18), sans aucune dépendance npm — pas de
Python, pas d'étape de build.

Tant que le dépôt est privé, vous pouvez aussi le lancer directement depuis Git
en SSH :

```bash
npx --yes 'git+ssh://git@github.com/aelharrak/nextscope.git' --version
```

### Plugins natifs

Ce dépôt est un plugin multi-hôte : le même skill partagé est exposé par le
manifeste natif de chaque outil.

| Hôte | Manifeste natif |
| --- | --- |
| Claude Code | `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` |
| OpenAI Codex | `.codex-plugin/plugin.json` + `.agents/plugins/marketplace.json` |
| Gemini CLI | `gemini-extension.json` + `GEMINI.md` |

Le skill lui-même vit dans `skills/nextscope/` et n'est jamais dupliqué.

### Claude Code

Depuis le marketplace :

```text
/plugin install nextscope --marketplace aelharrak/nextscope
```

Ou avec la CLI :

```bash
claude plugin marketplace add aelharrak/nextscope
claude plugin install nextscope@nextscope
```

Pour un checkout local :

```bash
claude plugin marketplace add /chemin/absolu/vers/nextscope
claude plugin install nextscope@nextscope
```

Cela expose le skill `nextscope` et la commande `/nextjs-audit`.

### OpenAI Codex

```bash
codex plugin marketplace add git@github.com:aelharrak/nextscope.git
codex plugin add nextscope@nextscope
```

Si le dépôt est public, `codex plugin marketplace add aelharrak/nextscope`
fonctionne aussi. Utilisez l'URL SSH tant que le dépôt est privé.

Pour un checkout local :

```bash
codex plugin marketplace add /chemin/absolu/vers/nextscope
codex plugin add nextscope@nextscope
```

`agents/openai.yaml` fournit les métadonnées d'interface du plugin Codex ;
`skills/nextscope/agents/openai.yaml` fournit la politique d'invocation du skill.

### Gemini CLI

```bash
gemini extensions install git@github.com:aelharrak/nextscope.git --consent
```

Si le dépôt est public, `gemini extensions install
https://github.com/aelharrak/nextscope --consent` fonctionne aussi.
Utilisez l'URL SSH tant que le dépôt est privé.

Pour un checkout local :

```bash
gemini extensions install /chemin/absolu/vers/nextscope --consent
```

Gemini CLI installe l'extension dans `~/.gemini/extensions/nextscope` et
découvre le skill embarqué dans son dossier `skills/`. `GEMINI.md` fournit le
contexte de routage toujours actif.

### Skill autonome (tout hôte Agent Skills)

Si un hôte prend en charge `SKILL.md` mais pas les plugins, copiez uniquement le
dossier du skill :

```bash
mkdir -p ~/.claude/skills
cp -R skills/nextscope ~/.claude/skills/
```

Les scripts et références sont résolus relativement à `skills/nextscope/`,
donc le dossier copié est autonome.

### Paquets séparés

Générez des archives par hôte lorsqu'un marketplace ou un registre exige un
paquet plutôt qu'un dépôt Git :

```bash
node scripts/package_plugins.js --out dist
```

Cela produit `nextscope-claude.zip`, `nextscope-codex.zip` et
`nextscope-gemini.zip`. Chaque archive ne contient que les fichiers utiles
à l'hôte, plus le skill partagé.

## Prérequis

- Node.js **18+** pour le scanner (zéro dépendance npm).
- Optionnel : Chrome/Chromium pour Lighthouse.
- Optionnel : `git` pour les vérifications de fichiers suivis.

Le scanner n'installe rien par défaut.

## Commandes

Avec le paquet installé, remplacez `node skills/nextscope/scripts/nextscope.js`
par `npx nextscope` :

```bash
npx nextscope repo <chemin> --out <base>
npx nextscope url <url> --out <base>
```

Depuis un checkout :

```bash
node skills/nextscope/scripts/nextscope.js repo <chemin> \
  --out <base> \
  [--audit] [--max-files 12000] \
  [--format json,md,html,sarif] [--fail-on high] [--baseline ancien.json]

node skills/nextscope/scripts/nextscope.js url <url> \
  --out <base> \
  [--timeout 20] [--probe] [--lighthouse] [--no-meta] \
  [--format json,md,html,sarif] [--fail-on high] [--baseline ancien.json]

node skills/nextscope/scripts/nextscope.js merge <repo.json> <url.json> \
  --out <base> [--format json,md,html]

node skills/nextscope/scripts/nextscope.js render <report.json> \
  --out <base> [--format json,md,html]

node skills/nextscope/scripts/nextscope.js diff <ancien.json> <nouveau.json> \
  [--json] [--fail-on high]
```

### Options

| Option | Signification |
| --- | --- |
| `--audit` | Lance `npm audit --omit=dev` si `package-lock.json` existe. |
| `--probe` | Requête `/.env`, `/.git/config`, `/package.json`. Cibles autorisées uniquement. |
| `--lighthouse` | Lance Lighthouse et importe scores/métriques. Lent ; nécessite Chrome. |
| `--no-meta` | Ignore `robots.txt` et `sitemap.xml`. |
| `--fail-on NIVEAU` | Code de sortie 1 si un constat de ce niveau ou supérieur existe. |
| `--baseline FICHIER` | Compare à un rapport JSON précédent : les constats sont marqués `new` ou `existing`, et `--fail-on` ne compte que les nouveaux. |
| `--format sarif` | Écrit aussi un fichier SARIF 2.1.0 pour le code scanning GitHub (`github/codeql-action/upload-sarif`). |
| `--max-files N` | Limite le nombre de fichiers lus. |
| `--template CHEMIN` | Utilise un template HTML personnalisé. |

## Format du rapport

Le JSON est stable et pensé pour la CI :

```json
{
  "tool": "nextscope",
  "version": "1.0.1",
  "target": { "mode": "repo", "repo": "/app" },
  "summary": {
    "score": 82,
    "grade": "B",
    "counts": { "critical": 1, "high": 4, "medium": 8, "low": 6, "info": 2 },
    "domains": {
      "security": { "score": 85, "assessed": true, "findings": 3 }
    }
  },
  "findings": [
    {
      "id": "SEC-001",
      "domain": "security",
      "severity": "high",
      "title": "Server Action mutates data without a visible authorization check",
      "rule_id": "SEC-server-action-mutates-data-without-a-visible-authorization-check",
      "fingerprint": "3f9c0a1b2c4d5e6f",
      "location": "app/actions/delete-user.ts:12",
      "confidence": "needs-review",
      "recommendation": "..."
    }
  ],
  "limitations": ["..."]
}
```

`id` (par exemple `SEC-001`) est un compteur d'affichage : il change quand des constats sont ajoutés ou fusionnés. Utilisez `rule_id` pour nommer une vérification et `fingerprint` pour suivre une occurrence d'un scan à l'autre : il ignore les numéros de ligne, donc une modification au-dessus du constat ne le change pas. La baseline, `diff` et SARIF reposent sur `fingerprint`.

Le contrat JSON est publié dans [`schema/report.schema.json`](schema/report.schema.json) (JSON Schema draft 2020-12) et inclus dans le paquet npm et les archives de plugin.

## Notation

<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-scoring.svg" alt="Notation pondérée : Sécurité 25 %, Performance 20 %, Architecture 15 %, Qualité de code 15 %, Accessibilité 10 %, SEO 10 %, Infrastructure 5 %" width="100%">
</p>

Poids : Sécurité 25 %, Performance 20 %, Architecture 15 %, Qualité de code 15 %, Accessibilité 10 %, SEO 10 %, Infrastructure 5 %.

Chaque domaine évalué part de 100 et perd 30/15/7/3/0 points pour les constats critique/élevé/moyen/faible/info. Les domaines non évalués sont exclus et les poids restants sont normalisés. Notes : A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F < 60.

Un score élevé n'annule pas un constat critique. La sévérité prime toujours.

## Modèle de sécurité

- Lecture seule par défaut.
- Aucune charge destructive, fuzzing, bourrage d'identifiants ou tentative d'exploitation.
- `--probe` est opt-in et limité à trois chemins connus.
- Les secrets sont masqués dans les rapports.
- Les correctifs sont des propositions ; leur application exige une approbation explicite.
- Les scans d'URL font un petit nombre de requêtes GET polies. Respectez les limites de débit et l'autorisation.
- Réseau : `.claude-plugin/plugin.json` déclare `registry.npmjs.org` (utilisé par `--audit`) dans `network.hosts`. Les scans d'URL ne contactent que le site indiqué par l'utilisateur, qu'aucun manifest ne peut lister à l'avance. Les scans de dépôt ne font aucune requête réseau sans `--audit`.

## Extensions du plugin (Claude Code)

| Composant | Rôle |
| --- | --- |
| Skill `nextjs-fix`, `/nextjs-fix` | Corrige les constats approuvés un par un, lance les vérifications du projet, re-scanne avec `--baseline` et affiche le `diff`. Seule partie du plugin qui modifie le code, et seulement après accord. |
| Skill `nextjs-upgrade` | Planifie et mène une montée de version majeure de Next.js (13 → 16) étape par étape, avec un scan avant/après. |
| Skill `nextjs-fingerprint-hardening` | Réduit les signatures Next.js visibles publiquement derrière Nginx ou un autre proxy, sans casser le routage, les RSC ni les images, et mesure le résultat avec le scan d'URL. Ne promet jamais l'invisibilité. |
| `/nextjs-diff` | Compare deux rapports : nouveaux constats, constats corrigés, écart de score. |
| Agent `nextscope-validator` | Confirme, rétrograde ou rejette les constats d'après le code source. N'a ni Edit ni Write. |
| Serveur MCP (`.mcp.json`) | Outils `scan_repo`, `scan_url`, `diff_reports`. Aussi déclaré pour Gemini CLI. |
| Hook après modification | Désactivé par défaut. Définissez `NEXTSCOPE_AUTOSCAN=1` pour re-scanner après une modification de `next.config.*`, `middleware.*`, `proxy.*`, `Dockerfile` ou `.env*`, et obtenir les constats de ce fichier. |


## Développement

```bash
node --test tests/nextscope.test.js

# Test de fumée sur le fixture volontairement vulnérable
node skills/nextscope/scripts/nextscope.js repo tests/fixtures/vulnerable-app \
  --out /tmp/nextscope-fixture

# Construire les archives par hôte
node scripts/package_plugins.js --out dist
```

Le fixture ne contient que de faux identifiants. Il sert à exercer le scanner, pas à être déployé.

## Limites

Nextscope produit des preuves, pas une certification. La couverture dépend de ce que vous fournissez et de ce qui peut être observé sans authentification ni exploitation. Un rapport vierge ne prouve pas l'absence de vulnérabilités.

| Domaine | Ce que Nextscope ne peut pas confirmer | Comment compenser |
| --- | --- | --- |
| Reachabilité runtime | Les motifs statiques peuvent être inatteignables, derrière des feature flags, du code mort, ou conditionnés par l'authentification et les règles métier. | Combinez les scans dépôt + URL, tracez le chemin de code et confirmez le comportement en staging. |
| Flux authentifiés et avec état | Les scans d'URL sont des GET passifs et non authentifiés sur le document racine et d'éventuels fichiers well-known. Ils ne crawcient pas, ne se connectent pas, ne soumettent pas de formulaires et n'invoquent pas les Server Actions. | Utilisez un scan de dépôt pour la logique d'autorisation, puis testez les flux authentifiés avec vos propres outils autorisés. |
| Comportement rendu côté client | Les scans d'URL passifs n'exécutent pas le JavaScript du navigateur ; le contenu rendu côté client ou différé peut être manqué. | Auditez le source, ou lancez `--lighthouse` avec une autorisation explicite pour une vue de laboratoire rendue. |
| Topologie de production | CDN, WAF, reverse proxies, middleware edge et en-têtes injectés par la plateforme peuvent différer du comportement à l'origine ou au build. | Inspectez la configuration de déploiement/de la plateforme et vérifiez les en-têtes réels à l'edge et à l'origine. |
| Réalité des performances | Les signaux statiques de bundle sont des proxys ; Lighthouse est une mesure de laboratoire ; une requête unique n'est pas une performance terrain. | Utilisez RUM/CrUX ou la télémétrie terrain, et comparez les mesures avant/après. |
| Dépendances et chaîne d'approvisionnement | `--audit` est opt-in et n'exécute `npm audit` que si `package-lock.json` est présent. Il ne prouve pas l'exploitabilité, ne couvre pas les lockfiles pnpm/yarn/bun et ne remplace ni SBOM ni SCA. | Lancez-le avec un lockfile npm à jour en CI, examinez les avis et utilisez des outils SCA/SBOM dédiés pour une couverture plus large. |
| Qualité accessibilité et SEO | Les contrôles automatisés couvrent une partie seulement ; l'UX réelle avec technologies d'assistance, les parcours clavier, la qualité du contenu et l'indexation exigent une revue humaine. | Complétez par des tests WCAG manuels, des vérifications navigateur/AT et Search Console. |
| Preuve de sécurité | Les constats sont des heuristiques étayées, avec des niveaux de confiance, pas des preuves d'exploitabilité ni d'absence. | Triagez par sévérité/confiance, reproduisez dans un environnement contrôlé et utilisez un pentest pour une assurance. |
| Portée et fraîcheur | Les scans sont des instantanés. Les scans de dépôt sont bornés par `--max-files` ; les monorepos sont audités application par application ; les rapports ne reflètent que les domaines évalués. | Relancez après chaque changement, auditez chaque app/package, et traitez `summary.domains[*].assessed` plus `limitations` comme le contrat de couverture. |

**Périmètre :** Nextscope n'est pas un test d'intrusion, une certification de conformité, ni un remplacement de la revue de code. Il est en lecture seule par défaut : il ne modifie jamais le code, ne déploie pas, ne fuzze pas, ne bourre pas d'identifiants et ne tente aucune exploitation. `--probe` et `--lighthouse` sont opt-in et exigent une autorisation explicite.

**Gestion des rapports :** Les rapports peuvent contenir des détails d'architecture sensibles même après masquage des secrets. Traitez les sorties JSON/Markdown/HTML/SARIF comme des artefacts internes et partagez-les en conséquence.

## Licence

MIT. Voir `LICENSE`.

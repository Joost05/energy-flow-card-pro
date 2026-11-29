# Energy Flow Card Pro: projectstatus en changelog

> Laatst bijgewerkt: 2026-11-29 (v1.1.0 uitgebracht). Dit document is de overdrachtsbron voor volgende chats en agents. Het beschrijft wat aantoonbaar in GitHub staat. Het is **geen bewijs** dat een versie gebouwd, getest of via HACS uitgebracht is. `CHANGELOG.md` blijft de publieke release-changelog. Dit bestand houdt de werkstatus bij.

## 1. Werkafspraken

- **Lees dit bestand eerst** voordat je iets in deze repository wijzigt. Lees daarna de actuele code en de recente commits.
- **Werk dit bestand bij iedere wijziging bij**, bij voorkeur in dezelfde commit of PR. Dat geldt ook als de wijziging nog niet af is. Vermeld datum, branch, commit, versie, gewijzigde bestanden, het doel, de tests met hun resultaat en de vervolgstap.
- **Nooit iets verwijderen, resetten of overschrijven zonder voorafgaande expliciete toestemming van de gebruiker.** Dat geldt voor bestanden, features, configuratieopties, workflows, branches en historie. Bestaande YAML-configuraties van gebruikers moeten blijven werken.
- Noem niets "geslaagd" of "uitgebracht" zonder feitelijk bewijs, zoals een run-ID, tag of release.
- Dit is een **publieke** repository. Zet er geen tokens of persoonsgegevens in.
- Eerdere changelogregels blijven staan. Nieuwe regels komen bovenaan.

## 2. Basis

| Onderdeel | Waarde (gecontroleerd 2026-11-23) |
| --- | --- |
| Repository | `Joost05/energy-flow-card-pro` (publiek), default branch `main` |
| Soort | Custom Home Assistant Lovelace-kaart (TypeScript), via HACS |
| Versie in `package.json` | `1.1.0` op `main` (sinds merge PR #14, `11d19d0`) |
| Laatste GitHub-release | `v1.1.0` (2026-11-29, asset `energy-flow-card-pro.js` 168.741 bytes), gecontroleerd 2026-11-29 |
| Laatste `CHANGELOG.md`-vermelding | `[1.1.0] - 2026-11-29` (1.0.1–1.0.4 aangevuld) |
| Workflows | `validate.yaml` (HACS + typecheck/tests/build), `release.yml`, `ha-compatibility-watch.yml` (uitgeschakeld op GitHub sinds 2026-11-29; bestand staat er nog) |
| Branches naast `main` | `fix-mobile-price-overlap`, `improve-diagnostics-history-option`, `feature/stats-gas-energy-dashboard` |
| Laatste commit `main` | 2026-10-25: merge van PR #9 (`improve-diagnostics-history-option`) |

## 3. Open punten

| ID | Onderwerp | Status |
| --- | --- | --- |
| EFC-01 | Branch `fix-mobile-price-overlap`: is die al in `main` opgenomen? | Afgerond: via PR #8 (merge `d5935a2`) in `main` |
| EFC-02 | Is de versie na PR #9 al uitgebracht (tag/release)? | Afgerond: release `v1.0.4` wijst naar `dd829ac` (merge PR #9), asset aanwezig |
| EFC-03 | `package.json`, banner en changelog stonden op 1.0.0 terwijl v1.0.1–v1.0.4 zijn uitgebracht | Opgelost op feature-branch (1.1.0 + changelog aangevuld) |
| EFC-04 | 1.1.0 testen in een echte Home Assistant (telefoon-app) | Open: op verzoek van de gebruiker uitgebracht vóór een test in HA; bij problemen een 1.1.1 |
| EFC-06 | Release `v1.1.0` publiceren | Afgerond: door de gebruiker gepubliceerd 2026-11-29 16:16 UTC op `11d19d0`; Release-run 46283040842 geslaagd, asset aanwezig |
| EFC-05 | Energie-dashboard-import: controleren met de echte `energy/get_prefs` van de gebruiker (vooral nieuwere `power`/`stat_rate`-velden) | Open |

## 4. Changelog (nieuwe vermeldingen bovenaan)

### 2026-11-29: compatibility-issues gesloten, workflow uitgeschakeld

- **Branch:** `docs/status-v1.1.0-released` (PR #16). **Versie:** 1.1.0.
- **Gewijzigde bestanden:** `PROJECT_STATUS.md`. Geen code of workflowbestanden gewijzigd of verwijderd.
- **Op GitHub (op verzoek van de gebruiker):** issues #7, #10, #11, #12 en #13 ("Compatibility check: Home Assistant …", aangemaakt door github-actions) gesloten als "not planned". Workflow "Home Assistant compatibility watch" (id 362599221) uitgeschakeld via de API; status `disabled_manually`. Het bestand `.github/workflows/ha-compatibility-watch.yml` blijft staan; weer aanzetten kan via Actions → de workflow → "Enable workflow".
- **Tests/build:** niet nodig.
- **Vervolgstap:** geen; EFC-04/EFC-05 blijven open.

### 2026-11-29: v1.1.0 uitgebracht

- **Branch:** `docs/status-v1.1.0-released` (vanaf `main` `3245319`). **Versie:** 1.1.0.
- **Gewijzigde bestanden:** `PROJECT_STATUS.md`.
- **Feiten:** release `v1.1.0` door de gebruiker op GitHub gepubliceerd (2026-11-29 16:16 UTC), tag wijst naar `11d19d0`. Release-workflow run 46283040842 geslaagd; Validate-run 46283040875 op de tag geslaagd. Asset `energy-flow-card-pro.js` (168.741 bytes) hangt aan de release. Release notes staan in de release. PR #15 (statusbestand) gemerged als `3245319`.
- **Tests/build:** geen codewijziging.
- **Vervolgstap:** 1.1.0 testen in Home Assistant op de telefoon (EFC-04), vooral de energiedashboard-import en de week/maand-statistieken (EFC-05). Problemen → 1.1.1.

### 2026-11-29: release 1.1.0 voorbereid

- **Branch:** `feature/stats-gas-energy-dashboard` → `main` via PR #14. **Versie:** 1.1.0.
- **Gewijzigde bestanden:** `CHANGELOG.md` (`[1.1.0] - Unreleased` → `[1.1.0] - 2026-11-29`), `PROJECT_STATUS.md`.
- **Doel:** op verzoek van de gebruiker mergen, `v1.1.0` taggen en de GitHub-release publiceren met handgeschreven release notes voor HACS. Nog niet getest in een echte Home Assistant (zie EFC-04/EFC-05).
- **Tests/build:** geen codewijziging; CI op `dce7bc8` geslaagd (runs 46282401110, 46282407733).
- **Resultaat:** PR #14 gemerged in `main` als `11d19d0`. Tag `v1.1.0` en de GitHub-release zijn **niet** aangemaakt: `git push` van de tag werd afgebroken en de release-API gaf "Creating, editing, or deleting releases is not permitted for this session type" (HTTP 403). Er is dus nog geen 1.1.0 via HACS beschikbaar.
- **Vervolgstap:** gebruiker maakt op GitHub release `v1.1.0` aan op `main` (`11d19d0`), titel "Energy Flow Card Pro v1.1.0", met de release notes uit de chat (EFC-06). Daarna controleren dat de release-workflow slaagt en het asset `energy-flow-card-pro.js` aan de release hangt.

### 2026-11-29: 1.1.0 – statistieken, gas, energiedashboard-import, prijsgrafiek

- **Branch:** `feature/stats-gas-energy-dashboard` (vanaf `main` `b4c5458`), commit `f643033`, PR #14. **Versie:** 1.1.0 (nog niet uitgebracht).
- **Doel:** basis op orde (versies, CI, vaste dependencies), correcte week/maand-cijfers, gas zichtbaar maken, energiedashboard overnemen, prijsgrafiek, CO₂, batterijtijd en vermogenswaarschuwingen. Op verzoek van de gebruiker géén `tap_action`/more-info (de kaart heeft een eigen popup).
- **Nieuwe bestanden:** `src/helpers/statisticsHelper.ts`, `src/helpers/energyPrefsHelper.ts`, `src/helpers/priceForecastHelper.ts`, `tests/statistics.test.ts`, `tests/gas.test.ts`, `tests/energyPrefs.test.ts`, `package-lock.json`.
- **Gewijzigde bestanden:** `src/card/EnergyFlowCard.ts`, `src/card/styles.ts`, `src/config/CardConfig.ts`, `src/demo/DemoEngine.ts`, `src/editor/EnergyFlowCardEditor.ts`, `src/helpers/{diagnosticsHelper,energyStatsHelper,flowHelper,historyHelper,i18n,pricingHelper,stateHelper}.ts`, `src/index.ts`, `src/models/Node.ts`, `src/renderer/{NodeRenderer,PopupRenderer}.ts`, `src/types/{NodeType,hass}.ts`, `.github/workflows/{validate.yaml,release.yml}`, `package.json`, `CHANGELOG.md`, `README.md`, `docs/configuration.md`, `dist/energy-flow-card-pro.js` (opnieuw gebouwd met `npm run build`).
- **Inhoud:**
  - Statistieken vandaag/week/maand en kosten via `recorder/statistics_during_period` (5 min / uur), dynamische prijzen per uur; terugval op ruwe historie per teller. T1/T2 via `energy_import_entities` / `energy_export_entities`. "Opbrengst vandaag" in het Net-venster gebruikt dezelfde bron.
  - Node-type `gas` (rol bron, buiten de elektrische balans), debiet in m³/h, verbruik vandaag zonder debietsensor, gasprijs (`gas_price` / `gas_price_entity`), gas in de Woning-statistieken, kleur `colors.gas`, vlam-icoon, demo-node.
  - Editor: knop "Overnemen uit Energie-dashboard" (alleen toevoegen/aanvullen, nooit verwijderen), velden voor capaciteit/min/max SOC, `warning_power`, `home_warning_power`, gasprijs, prijsvoorspelling-sensor, CO₂-sensor.
  - Prijsgrafiek vandaag/morgen + goedkoopste 3 uur; batterij tijd tot vol/leeg; vermogenswaarschuwingen; `co2_entity`.
  - Basis: devDependencies vastgezet (`~`), lockfile, `npm ci` in release, testjob in `validate.yaml`, Node 22.
- **Behoudscontrole:** niets verwijderd. Alle nieuwe opties zijn optioneel; bestaande YAML werkt ongewijzigd (alle 169 bestaande tests slagen ongewijzigd). `dist/` en het HACS-releaseproces zijn behouden. Let op: `dist/` is nu de esbuild-uitvoer van `npm run build` (de vorige `dist` in de repo had een ander bundelformaat; de release-workflow bouwt het asset zelf).
- **Tests/build (lokaal, 2026-11-29):** `npm run check` geslaagd: typecheck zonder fouten, 186 tests geslaagd / 0 mislukt (17 nieuw), build 164,8 kB. Visueel gecontroleerd in demomodus met Playwright (desktop 960 px en telefoon 390 px): gas-node, gas-popup, prijsgrafiek, Woning-statistieken met gas, editor-import; geen consolefouten. **Niet** getest in een echte Home Assistant.
- **CI:** eerste runs op PR #14 (run 46281884848, 46281908714, 46281918898, 46281924541) mislukten in de nieuwe testjob: twee nieuwe statistiektests gingen uit van tijdzone +01:00, GitHub draait in UTC. Tests aangepast naar lokale tijd en lokaal gecontroleerd in UTC, America/New_York, Europe/Amsterdam en Pacific/Auckland (telkens 186/186). De kaartcode zelf is niet gewijzigd. Daarna CI geslaagd op commit `de9b37a` (Validate-runs 46282074501 en 46282079473: HACS-validatie en typecheck/tests/build).
- **Vervolgstap:** PR reviewen, testen in Home Assistant (EFC-04/EFC-05), daarna mergen en `v1.1.0` taggen met release notes.

### 2026-11-23: statusbestand aangemaakt

- **Gewijzigde bestanden:** `PROJECT_STATUS.md` (nieuw) en `AGENTS.md` (nieuw, met de werkafspraken).
- **Behoudscontrole:** alleen documentatie toegevoegd. Code, `dist/`, workflows en branches zijn ongewijzigd en er is niets verwijderd.
- **Tests/build:** niet nodig, want het gaat alleen om documentatie.

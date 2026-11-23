# Energy Flow Card Pro: projectstatus en changelog

> Laatst bijgewerkt: 2026-11-23 (statusbestand aangemaakt). Dit document is de overdrachtsbron voor volgende chats en agents. Het beschrijft wat aantoonbaar in GitHub staat. Het is **geen bewijs** dat een versie gebouwd, getest of via HACS uitgebracht is. `CHANGELOG.md` blijft de publieke release-changelog. Dit bestand houdt de werkstatus bij.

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
| Versie in `package.json` | `1.0.0` |
| Laatste `CHANGELOG.md`-vermelding | `[1.0.0] - 2026-09-20` |
| Workflows | `validate.yaml`, `release.yml`, `ha-compatibility-watch.yml` |
| Branches naast `main` | `fix-mobile-price-overlap`, `improve-diagnostics-history-option` |
| Laatste commit `main` | 2026-10-25: merge van PR #9 (`improve-diagnostics-history-option`) |

## 3. Open punten

| ID | Onderwerp | Status |
| --- | --- | --- |
| EFC-01 | Branch `fix-mobile-price-overlap`: is die al in `main` opgenomen? | Niet gecontroleerd |
| EFC-02 | Is de versie na PR #9 al uitgebracht (tag/release)? | Niet gecontroleerd |

## 4. Changelog (nieuwe vermeldingen bovenaan)

### 2026-11-23: statusbestand aangemaakt

- **Gewijzigde bestanden:** `PROJECT_STATUS.md` (nieuw) en `AGENTS.md` (nieuw, met de werkafspraken).
- **Behoudscontrole:** alleen documentatie toegevoegd. Code, `dist/`, workflows en branches zijn ongewijzigd en er is niets verwijderd.
- **Tests/build:** niet nodig, want het gaat alleen om documentatie.

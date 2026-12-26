# Feature-Catalog

> **[ARCTOS-FULL-2026-08-31 / WP12 · S14-23] Korrekturlauf 2026-09-01.**
> Dieses Dokument stand in mehreren Punkten im direkten Widerspruch zu
> `AGENTS.md` und zu `docs/STATUS.md` — 31 gegen 46 Frameworks, 401 gegen ~960
> Mappings, 160 gegen 99 gegen 111 TypeScript-Fehler —, und es führte ein
> vorhandenes Feature als fehlend (`docs/openapi.yaml` existiert seit Monaten).
> Ein Häkchen in der Sprint-Tabelle heißt ab jetzt: der Code ist da **und** tut,
> was der Name sagt. Wo das nicht zutrifft, steht es hier.

_Übersicht aller Module + Status. Stand: 2026-04-18 nach ADR-014 Phase 1+2._

## 10 Management-System-Gruppen (Sidebar)

| #   | Key               | Label                      | Module                                                                                                                                                                                                      | Stand |
| --- | ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | `erm`             | Enterprise Risk Management | risks, kris, groups, appetite, fair, rcsa, predictive, heatmap, budget                                                                                                                                      | ✅    |
| 2   | `isms`            | Information Security       | isms, assets, protection-needs, threats, vulns, incidents, assessments, maturity, soa, cap, reviews, posture, certs, cve, playbooks, nis2, dora, ai-act                                                     | ✅    |
| 3   | `icsAudit`        | Controls & Audit           | controls, test-campaigns, control-findings, rcm, evidence, audit-universe, audit-plans, audit-executions, audit-findings (redirect), catalogs                                                               | ✅    |
| 4   | `bcms`            | Business Continuity        | bcms, bia, bcp, crisis, strategies, exercises, resilience                                                                                                                                                   | ✅    |
| 5   | `dpms`            | Data Protection            | privacy, ropa, dpia, dsr, breaches, tia, consent, retention                                                                                                                                                 | ✅    |
| 6   | `tprmContracts`   | Third Parties & Contracts  | tprm, vendors, lksg, scorecards, concentration, contracts, obligations, sla                                                                                                                                 | ✅    |
| 7   | `bpmArchitecture` | Processes & Architecture   | processes, governance, mining, kpis, maturity, eam, diagrams, capabilities, apps, tech-radar, data-flows, ea-governance, documents                                                                          | ✅    |
| 8   | `esg`             | ESG & Sustainability       | esg, materiality, datapoints, metrics, emissions, targets, report, tax-cms                                                                                                                                  | ✅    |
| 9   | `whistleblowing`  | Whistleblowing             | cases, statistics — **isolated, role-locked**                                                                                                                                                               | ✅    |
| 10  | `platform`        | Platform                   | dashboard, calendar, reports, copilot, marketplace, extensions, academy, import, executive, graph, search, regulatory, compliance-culture, assurance, settings, orgs, users, modules, audit-log, access-log | ✅    |

## Core Sprint Modules (1-9)

| Sprint | Modul                      | Status | Kernentitäten                                                            |
| ------ | -------------------------- | ------ | ------------------------------------------------------------------------ |
| 1      | Foundation                 | ✅     | organization, user, user_organization_role, audit_log, notification      |
| 1.2    | Task/Workflow + Email      | ✅     | task, task_comment                                                       |
| 1.3    | Module System              | ✅     | module_definition, module_config                                         |
| 1.4    | Assets + Work Items        | ✅     | asset, work_item, work_item_type, work_item_link                         |
| 2      | ERM (Risk Register + KRI)  | ✅     | risk, risk_assessment, risk_treatment, kri, risk_asset                   |
| 3      | BPMN Process Modeling      | ✅     | process, process_version, process_step, process_control                  |
| 4      | ICS + DMS                  | ✅     | control, control_test, finding, evidence, document                       |
| 4b     | Catalog & Framework        | ✅     | catalog, catalog_entry, org_active_catalog, org_risk_methodology         |
| 5a     | ISMS Assets + Incidents    | ✅     | protection_requirement, threat, vulnerability, incident                  |
| 5b     | ISMS Assessment + Maturity | ✅     | assessment_run, control_maturity, soa_entry, management_review           |
| 6      | BCMS                       | ✅     | bia_assessment, bcp, crisis_scenario, bc_exercise, continuity_strategy   |
| 7      | DPMS                       | ✅     | ropa_entry, dpia, dpia_risk, dpia_measure, dsr, data_breach, tia         |
| 8      | Audit Management           | ✅     | audit_universe_entry, audit_plan, audit, audit_checklist, audit_evidence |
| 9      | TPRM + Contracts           | ✅     | vendor, contract, contract_sla, vendor_due_diligence, lksg_assessment    |

## Extended Platform (Sprints 10-86)

| Range | Features                                                                                | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10–15 | Module-System, Assets, Work-Items                                                       | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 16–19 | Incident-Playbooks, Compliance-Calendar, Dashboards, Bulk-Import/Export                 | ✅ Playbooks, Kalender, Dashboards, CSV-Import (zehn Objektarten) und Export laufen; seit OP-404 legt `import-job-processor.ts` aus einem Vorlagenpaket je Anforderung seines Rahmenwerkskatalogs eine Kontrolle an.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 20–23 | SSO/SCIM, Multi-Language-CMS, Where-Used, Risk-Appetite                                 | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 24–27 | NIS2-Tracker, FAIR, ISMS-Intelligence, Compliance-Culture                               | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 28–30 | Workflow-Automation, Knowledge-Graph, Report-Engine                                     | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 31–33 | Regulatory-Simulator, Risk-Propagation, Audit-Analytics                                 | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 34–37 | ABAC, GRC-Agents (MCP), EAM Foundation + Advanced                                       | ⚠️ **GRC-Agents (MCP) fehlen.** ABAC und EAM sind da. `grep -rn MCP apps packages --include='*.ts'` findet genau einen Treffer, und der ist ein Kommentar in `packages/db/src/schema/agents.ts:1` (S05-17, S14-23/B8).                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 38–42 | Platform/ERM/ICS/BCMS/DPMS Advanced                                                     | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 43–47 | Audit/TPRM/ESG/Whistleblowing/BPM Advanced                                              | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 48–53 | EAM Dashboards, Visualizations, Data Architecture, AI, Catalog, Governance              | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 54–56 | ERM Evaluation UX, GRC UX Enhancements, BPM Derived Views                               | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 57–61 | API Platform, Plugin Architecture, Onboarding, Mobile, SaaS Metering                    | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 62–66 | Evidence Connectors, Cloud/Identity/DevOps Connectors, Cross-Framework Mapping          | ⚠️ **Teilweise.** Schema, UI und API vorhanden; die Test-, Sync- und Health-Läufe erfanden bis 2026-09-01 ihre Ergebnisse und persistierten sie als Evidenz (S14-02). WP9 hat die Erfindung entfernt, **nicht die Funktion gebaut**: drei Endpunkte antworten heute 501, `connector-schedule-runner` meldet Fehlschlag (Inventar unten). Seit OP-417 prüfen `connectors/[id]/health` und `connector-health-monitor` die Erreichbarkeit der Basis-URL (ohne Zugangsdaten). Ein Provider-Client existiert nicht. Die Framework-Coverage-Heatmap zeigte Zufallszahlen (S14-01, behoben).                                                               |
| 67–71 | GRC Copilot, AI Evidence Review, Regulatory Change, Control Testing, Predictive Risk    | ⚠️ **Eingeschränkt.** Copilot ist seit WP6 echt, Regulatory Change läuft. **AI Evidence Review** prüft seit OP-416 regelbasiert, ohne KI (`rules-v1`). **Control Testing** (`connector-schedule-runner.ts`, `connectors/[id]/test-run`) meldet „nicht implementiert“, ebenso Teile von **Predictive Risk** (Inventar unten); bei Predictive Risk gilt das seit OP-409 nur noch für das Training eines eigenen Eskalationsmodells (`erm/predictions/train`) und alle Algorithmen außer der KRI-Trendprognose (`linear_trend`), die trainiert und prognostiziert; die wöchentliche Eskalationsprognose je Risiko leitet sich seit OP-415 daraus ab.   |
| 72–76 | DORA, EU AI Act, Tax CMS, Horizon Scanner, Cert Wizard                                  | ✅ Code; DB seit ADR-014 Phase 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 77–81 | BI Report Builder, Benchmarking, Risk Quantification, Data Sovereignty, Role Dashboards | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 82–86 | Marketplace, Stakeholder Portals, GRC Academy, Simulation Engine, Community Edition     | ⚠️ **Der Marketplace-Scan prüft Integrität und Malware, keinen Code; die Simulation rechnet nur Monte Carlo.** Portale, Academy und Community Edition sind da. `simulation-runner.ts` rechnet seit OP-405 Szenarien vom Typ `monte_carlo` (Jahresverlust, VaR), andere Typen werden beim Start abgewiesen. `marketplace-security-scanner.ts` lädt seit OP-427 das Paket über den SSRF-Schutz, vergleicht Größe und SHA-256 mit den Angaben und prüft es mit ClamAV; statische Analyse und Dependency-Scan fehlen, weil der Marketplace kein Paketformat definiert. Veröffentlichen verlangt einen nicht fehlgeschlagenen Scan der neuesten Version. |

## Was sich ehrlich als „nicht implementiert“ meldet

> **[Welle 5b · OP-104 / OP-103] Korrekturlauf 2026-09-05, HEAD `2f716205`.**
> WP9 hat vierzehn Codepfade, die Prüfergebnisse erfanden, auf eine ehrliche
> Antwort umgestellt — und die Statustabellen darüber blieben stehen. Das ist
> der Kern von OP-104: **die Doku führte fertig, was der Code als fehlend
> meldet.** Dieser Abschnitt ist ab jetzt die einzige Stelle, an der die Liste
> gepflegt wird; `AGENTS.md` und `docs/STATUS.md` verweisen hierher.
>
> **Die Zahl stimmte nicht.** `WP9.md` §5.3 und der Kopfkommentar von
> `apps/worker/tests/no-fabricated-evidence.test.ts` sprechen von „vierzehn
> Pfaden“; der Kommentar zählt selbst dreizehn auf. Am 2026-09-05 gegen den
> Code nachgezählt sind es **19 adressierbare Pfade in 12 Dateien**: 4
> HTTP-Endpunkte, 7 Cron-Jobs und 8 Modul-Hintergrundprozesse.
> `apps/worker/tests/docs-vs-honest-refusals.test.ts` leitet die Liste aus dem
> Quellcode ab und lässt diesen Abschnitt nicht mehr davondriften.

> **[Welle 6a · N-2] Nachtrag 2026-09-07: drei Pfade dazu, 19 → 22.**
> Das Einschalten von `noUnusedLocals` hat drei weitere Stellen freigelegt, die
> Erfolg meldeten, ohne etwas gemessen zu haben — erkennbar daran, dass sie
> ihre gesamte Fachlogik importierten und nicht benutzten. Sie verweigern
> jetzt nach demselben Muster wie die elf darüber. Belege und Messungen:
> `docs/UMSETZUNG-WELLE-6A.md` §5. Diese Datei wird hier nur deshalb
> angefasst, weil `apps/worker/tests/docs-vs-honest-refusals.test.ts` sie als
> Tor-Eingabe führt: eine neue Verweigerung im Code ohne Zeile hier lässt das
> Tor fallen — genau wie vorgesehen.

<!-- OP-104:refusal-paths=8 -->

| Pfad                                                                  | Antwort              | Was es nicht gibt                                                                                                                                             |
| --------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/app/api/v1/cloud-connectors/executions/route.ts`        | HTTP 501             | Kein Provider-Client; eine Cloud-Test-Suite kann nicht ausgeführt werden                                                                                      |
| `apps/web/src/app/api/v1/connectors/[id]/test-run/route.ts`           | HTTP 501             | Kein Connector-Testlauf; früher ein `pass` je Testdefinition                                                                                                  |
| `apps/web/src/app/api/v1/identity-connectors/sync/route.ts`           | HTTP 501             | Kein Identity-Sync; früher vier Konstanten (`complianceRate: "95.00"`)                                                                                        |
| `apps/web/src/app/api/v1/devops-connectors/scan/route.ts`             | HTTP 501             | Kein DevOps-Scan; früher ein `pass` mit `complianceRate: "100.00"` je Kategorie und Repository                                                                |
| `apps/web/src/app/api/v1/erm/predictions/train/route.ts`              | HTTP 501             | Kein Training des Eskalationsmodells; früher eine Modellzeile mit erfundenen Kennzahlen (`r2: 0.73`, `sampleSize: 0`) (OP-409)                                |
| `apps/web/src/app/api/v1/admin/performance/cache-invalidate/route.ts` | HTTP 501             | Kein Dashboard-Cache in diesem Build; früher „Cache invalidation completed“ mit `keysRemoved: 0` (OP-414)                                                     |
| `apps/worker/src/crons/connector-schedule-runner.ts`                  | Zeitplan → `failure` | Kein Testlauf; `next_run_at` wird korrekt fortgeschrieben                                                                                                     |
| `apps/worker/src/crons/predictive-risk-trainer.ts`                    | Modell → `degraded`  | Kein Modelltraining außer dem KRI-Trendmodell (`linear_trend`, seit OP-409); bei allen anderen Algorithmen wird `lastTrainedAt` bewusst nicht fortgeschrieben |

**Nicht mehr in dieser Liste:** `continuous-audit-runner.ts` führt seit OP-426 Regeln vom Typ `api_check` aus (ein HTTPS-Aufruf über den SSRF-Schutz, Vergleich mit Status, Antwortzeit und Text; ohne gespeicherte Zugangsdaten); `marketplace-security-scanner.ts` prüft seit OP-427 Integrität und Malware des Pakets; `connectors/[id]/health` und `connector-health-monitor.ts` prüfen seit OP-417 die Erreichbarkeit der Basis-URL eines Konnektors (eine Anfrage über `safeFetch`, Statuscode und Antwortzeit, `checkType: "reachability"`; Zugangsdaten werden nicht geprüft); `evidence-review-processor.ts` prüft seit OP-416 regelbasiert (Vollständigkeit, Aktualität gegen den Kontrollzyklus, Beschreibung) und meldet fehlende oder veraltete Nachweise als Lücken — ohne KI, als `rules-v1` gekennzeichnet; `risk-prediction-weekly.ts` sagt seit OP-415 die Eskalation je Risiko aus den KRI-Trends voraus (höchste Wahrscheinlichkeit, dass ein KRI des Risikos binnen 90 Tagen die rote Schwelle erreicht) und meldet über 70 %; `simulation-runner.ts` rechnet seit OP-405
Monte-Carlo-Szenarien; `import-job-processor.ts` importiert seit OP-404
Vorlagenpakete als Kontrollen; `tech-radar-migration-alerts.ts` legt seit
OP-402 je Anwendung auf einer HOLD-Technologie eine Migrationsaufgabe an;
`GET /api/v1/isms/soa/diff` mit `fromRunId`/`toRunId` vergleicht seit OP-396
die Kontrollbewertungen zweier Bewertungslaeufe, statt mit 501 zu antworten.

**Was das für einen Betreiber heißt:** ein Scheduler, der gegen
`POST /crons/modules/consent-expiry-check` lief, bekam seit WP9 eine 500 und
eine `job_run`-Zeile mit `status='failed'`; vorher kam
`{"success":true,"processed":0}`, und ablaufende Einwilligungen wurden nie
geprüft. **Seit OP-368 (2026-10-21)** tun alle acht Modul-Hintergrundprozesse,
was ihr Name sagt (`apps/worker/src/crons/module-background-processes.ts`),
und die Liste oben ist um diese acht Pfade kürzer: 22 → 14.

## Cross-Cutting (post-Sprint 86)

| Feature                                                                                 | Status                            |
| --------------------------------------------------------------------------------------- | --------------------------------- |
| Accordion-Sidebar + Horizontal Tab-Nav (118→35 items)                                   | ✅                                |
| EU AI Act Full Compliance (13 DB tables, 14 pages)                                      | ✅                                |
| ISMS IS-Risikoszenarien (ISO 27005)                                                     | ✅                                |
| ISMS CAP-Modul (ISO 27001 Kap. 10)                                                      | ✅                                |
| Risk Acceptance (ISO 27005 Kap. 10)                                                     | ✅                                |
| ISO 27005 Kataloge (31 Bedrohungen + 23 Schwachstellen)                                 | ✅                                |
| SoA mit 93 Annex A Kontrollen                                                           | ✅                                |
| Hierarchical Budget Model + Cost Fields                                                 | ✅                                |
| 46 Catalog Frameworks (`ls packages/db/sql/seed_catalog_*.sql`, 2026-09-01)             | ✅                                |
| Cross-Framework Mappings (Zahl nur in der DB belastbar, s. u.)                          | ✅                                |
| Normenbasierte Testpläne (ISO 27001/31000, COSO/IIA, ISO 22301, DSGVO, ISO 27036, CSRD) | ✅                                |
| **Audit-ERM Feedback-Loop**                                                             | ✅ Iter 1-3 (2026-04-18)          |
| **Schema-Drift-Health-Check**                                                           | ✅ F-18 (2026-04-17)              |
| **Audit-Trail Hash-Chain Integrity**                                                    | ✅ 2026-04-18                     |
| **RLS + Audit-Trigger Coverage-Audit-Tool**                                             | ✅ 2026-04-18                     |
| **Off-Site-Backup (B2)**                                                                | ⏸ Proposed ADR-015, Setup manuell |

## Outstanding / Known Gaps

| Gap                                             | Severity | Owner / ADR                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ~~132 Tables ohne RLS-Policy~~                  | —        | **Widersprach `docs/STATUS.md`** (dort seit 2026-07-20: 0 RLS_MISSING). Maßgeblich ist der RLS-Coverage-Report; diese Zeile war eine veraltete statische Analyse.                                                                                                                                                   |
| ~~52 Tables ohne audit_trigger~~                | —        | dito — `docs/STATUS.md`: AUDIT_MISSING 0, 4 dokumentierte Ausnahmen.                                                                                                                                                                                                                                                |
| 83 extra DB-Tabellen ohne Drizzle-Schema-Export | P2       | ADR-014 Phase 3 (Schema-Export nachziehen)                                                                                                                                                                                                                                                                          |
| ~~Copilot nicht vernetzt~~                      | —        | **Seit WP6 vernetzt**: echter, richtliniengebundener Aufruf mit RAG-Kontext statt eines Echos der Nutzereingabe. Diese Zeile stand im direkten Widerspruch zum Häkchen für Sprint 67–71 in `AGENTS.md`, das seinerseits nicht stimmte (S14-23/B12).                                                                 |
| ~~160 pre-existing TypeScript errors~~          | —        | **0 in allen 12 Workspaces** (2026-09-01). Für dieselbe Größe waren drei Zahlen im Umlauf: 160 hier, 99 in `docs/STATUS.md`, 111 in `docs/perf/ts-errors-report.md` (S14-23/A21–A23). CI prüft jetzt jedes Paket; die bewusst abgeschalteten Strengeflags sind in `packages/*/tsconfig.json` mit Zahl dokumentiert. |
| ~~OpenAPI 3.1 Spec nicht generiert~~            | —        | **Falsch — sie existiert.** `docs/openapi.yaml`, erzeugt von `scripts/generate-openapi.mjs`, 1,4 MB, über 1.300 Pfade. Seit 2026-09-01 zusätzlich `docs/API_REFERENCE.md`, ebenfalls generiert. (S14-23/B11 — inverse Drift: ein vorhandenes Feature als fehlend geführt.)                                          |

## Integration-Status nach Framework

| Framework                 | Katalog         | Audit-Checklist | KRI | Dashboard   |
| ------------------------- | --------------- | --------------- | --- | ----------- |
| ISO 27001:2022 Annex A    | ✅ 97 Einträge  | ✅ generierbar  | ✅  | ✅          |
| ISO 27002:2022            | ✅ 97 Einträge  | ✅              | ✅  | ✅          |
| CIS Controls v8           | ✅ 35 Einträge  | ✅              | ✅  | ✅          |
| NIST CSF 2.0              | ✅ 131 Einträge | ✅              | ✅  | ✅          |
| BSI IT-Grundschutz        | ✅ 154 Einträge | ✅              | ✅  | ✅          |
| TISAX / VDA ISA 6.0       | ✅ 110 Einträge | ✅              | ✅  | ✅          |
| EU DORA (2022/2554)       | ✅ 53 Einträge  | ✅              | ✅  | ✅          |
| EU NIS2 (2022/2555)       | ✅ 50 Einträge  | ✅              | ✅  | ✅          |
| EU AI Act (2024/1689)     | ✅ 63 Einträge  | ✅              | ✅  | ✅ 14 Pages |
| EU GDPR (2016/679)        | ✅ 106 Einträge | ✅              | ✅  | ✅          |
| EU CSRD / ESRS            | ✅ 96 Einträge  | ✅              | ✅  | ✅          |
| ISO 22301:2019 BCMS       | ✅ 32 Einträge  | ✅              | ✅  | ✅          |
| COSO ERM 2017             | ✅ 25 Einträge  | ✅              | ✅  | ✅          |
| COBIT 2019                | ✅ 45 Einträge  | ✅              | ✅  | ✅          |
| IDW PS 980–983, PH 1/2016 | ✅ 31 Einträge  | ✅              | ✅  | ✅          |
| IIA Standards 2024        | ✅ 34 Einträge  | ✅              | ✅  | ✅          |
| ISAE 3402 / SOC 2         | ✅ 51 Einträge  | ✅              | ✅  | ✅          |
| OWASP ASVS 4.0.3          | ✅ 106 Einträge | ✅              | ✅  | ✅          |

Cross-framework mappings: siehe `packages/db/sql/seed_cross_framework_mappings*.sql`.

> **[WP12 · S14-23/A15]** Hier stand 401, in `AGENTS.md` rund 960 — für dieselbe
> Größe, Faktor 2,4 auseinander, und keine der beiden Zahlen war aus dem
> Repository reproduzierbar. Eine dritte Schätzung wäre keine Verbesserung. Wer
> die Zahl braucht, zählt sie — aber nicht mit dem Befehl, der bis 2026-09-05
> hier stand: `SELECT count(*) FROM cross_framework_mapping;` läuft in
> `ERROR: relation "cross_framework_mapping" does not exist`. **Eine Tabelle
> dieses Namens gibt es nicht.** Die Korrektur der Doku-Drift hatte selbst
> gedriftet.
>
> ```
> # in den Seeds (unabhängig vom Datenbankstand), 2026-09-05: 943
> grep -ho 'SELECT insert_mapping(' packages/db/sql/seed_cross_framework_mappings*.sql | wc -l
>
> # in der Datenbank, nach `seed-all` — die Tabelle heisst framework_mapping
> # (Migration 0107); catalog_entry_mapping ist der UUID-Vorgänger, den
> # Migration 0106 hinüberbrückt
> SELECT count(*) FROM framework_mapping;
> ```

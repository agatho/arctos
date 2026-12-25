// Programme Cockpit — template seeds
//
// Seeds the management-system introduction templates:
//   - ISO/IEC 27001:2022 (ISMS)
//   - ISO 22301:2019 (BCMS)
//   - GDPR / EU 2016/679 (DPMS)
//   - ISO/IEC 42001:2023 (AIMS)
//   - CIS Controls v8, IG1-IG3 (cis-controls-templates.ts)
//
// Reference: docs/isms-bcms/03-roadmap-year-1.md
//
// [OP-533] Every displayed text is bilingual: English in `name` / `title` /
// `description`, German in `nameDe` / `titleDe` / `descriptionDe`. The seed
// is corrective: an installation that already holds a template gets its texts
// brought up to the seed (see `seedProgrammeTemplates` below).

import { createHash } from "node:crypto";
import { db } from "../index";
import {
  programmeTemplate,
  programmeTemplatePhase,
  programmeTemplateStep,
  programmeTemplateSubtask,
} from "../schema/programme";
import { eq } from "drizzle-orm";
import { CIS_TEMPLATES } from "./cis-controls-templates";
import { requireRow } from "../sql-result";
import type {
  SeedPhase,
  SeedStep,
  SeedSubtask,
  SeedTemplate,
} from "./programme-template-types";

// ──────────────────────────────────────────────────────────────
// ISO 27001:2022 — granular steps with subtasks
// ──────────────────────────────────────────────────────────────

const ISO_27001_STEPS: SeedStep[] = [
  // ── Setup ──
  {
    code: "S00-CHARTER",
    phaseCode: "setup",
    sequence: 0,
    name: "Management commitment & programme mandate",
    nameDe: "Verpflichtung der Leitung & Programmauftrag",
    description:
      "Before any ISMS work begins, top management must formally commission the programme, release the budget and appoint a steering committee. The output is a signed charter document including the sponsor role, escalation path and initial budget. Without these steps, all ISMS work lacks a mandate and fails at the latest at the first resource conflict.",
    descriptionDe:
      "Bevor irgendeine ISMS-Arbeit beginnt, muss die Geschäftsleitung das Programm formal beauftragen, Budget freigeben und einen Lenkungsausschuss benennen. Output ist ein unterzeichnetes Charter-Dokument inkl. Sponsorenrolle, Eskalationspfad und Erstbudget. Ohne diese Schritte bleibt jede ISMS-Arbeit ohne Mandat und scheitert spätestens beim ersten Ressourcenkonflikt.",
    isoClause: "5.1",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    requiredEvidenceCount: 1,
    isMilestone: true,
    targetModuleLink: { module: "documents", route: "/documents" },
    subtasks: [
      {
        title: "Prepare initial briefing for top management",
        titleDe: "Initial-Briefing für GL vorbereiten",
        description:
          "Slide deck covering drivers (NIS2 obligation, customer requirements, competitive situation), benefits, effort and time horizon. Around 12 slides; schedule a 30-minute meeting.",
        descriptionDe:
          "Foliendeck mit Treibern (NIS2-Pflicht, Kunden-Anforderungen, Wettbewerbslage), Nutzen, Aufwand und Zeithorizont. ~12 Folien, 30-Minuten-Termin einplanen.",
        defaultOwnerRole: "risk_manager",
        defaultDurationDays: 3,
        deliverableType: "presentation",
      },
      {
        title: "Write the charter draft",
        titleDe: "Charter-Entwurf schreiben",
        description:
          "Contents: objective, scope (high level), sponsors, steering committee members, year-1 budget, reporting cadence, escalation path. Store the template in /policies.",
        descriptionDe:
          "Inhalte: Ziel, Geltungsbereich (Hochlevel), Sponsoren, Steering-Committee-Mitglieder, Budget Y1, Reporting-Kadenz, Eskalationspfad. Vorlage in /policies hinterlegen.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Appoint the steering committee and schedule meetings",
        titleDe: "Lenkungsausschuss benennen + Termine setzen",
        description:
          "Members: CEO/managing director, CFO, CIO/CISO, and if applicable a CISO representative from the subsidiary. Block quarterly meetings for the whole year in the calendar.",
        descriptionDe:
          "Mitglieder: CEO/Geschäftsführer, CFO, CIO/CISO, ggf. CISO-Vertreter der Tochtergesellschaft. Quartalstermine über das Jahr im Kalender blocken.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 2,
      },
      {
        title: "Have the charter signed by top management",
        titleDe: "Charter durch GL unterzeichnen lassen",
        description:
          "Original signature plus signed PDF. Link the document to the step as evidence.",
        descriptionDe:
          "Originalunterschrift + signiertes PDF. Dokument als Evidence am Schritt verlinken.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 4,
        deliverableType: "evidence",
      },
    ],
  },

  // ── Plan ──
  {
    code: "Y1-M1-01",
    phaseCode: "plan",
    sequence: 1,
    name: "Interested parties and their requirements",
    nameDe: "Interessierte Parteien und ihre Anforderungen",
    description:
      "ISO 27001 §4.2 explicitly requires that interested parties are identified and their relevant requirements are recorded. Result: a stakeholder register with expectations, a power/interest assessment and an engagement strategy for each group. This register is the basis for determining the scope and the content of the policy.",
    descriptionDe:
      "ISO 27001 §4.2 verlangt explizit, dass interessierte Parteien identifiziert und ihre relevanten Anforderungen festgehalten sind. Ergebnis: Stakeholder-Register mit Erwartungen, Power/Interest-Bewertung und Engagement-Strategie pro Gruppe. Dieses Register ist Grundlage für Scope-Bestimmung und Politikinhalte.",
    isoClause: "4.2",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["S00-CHARTER"],
    targetModuleLink: { module: "platform", route: "/programmes" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Run a stakeholder workshop (2 h)",
        titleDe: "Stakeholder-Workshop (2 h) durchführen",
        description:
          "Participants: sponsors, risk manager, DPO, head of IT. Brainstorm all relevant parties (internal, external, regulatory, customers, suppliers).",
        descriptionDe:
          "Teilnehmer: Sponsoren, Risk Manager, DPO, IT-Leitung. Brainstorming aller relevanten Parteien (intern, extern, regulatorisch, Kunden, Lieferanten).",
        defaultDurationDays: 2,
      },
      {
        title: "Document expectations and requirements for each stakeholder",
        titleDe: "Erwartungen und Anforderungen je Stakeholder dokumentieren",
        description:
          "For each stakeholder: what do they expect from the ISMS? Which compliance requirements apply to us because of them (e.g. customer contracts, supervisory authorities)?",
        descriptionDe:
          "Pro Stakeholder: Was erwarten sie vom ISMS? Welche Compliance-Anforderungen treffen uns durch sie (z. B. Kundenverträge, Aufsichtsbehörden)?",
        defaultDurationDays: 5,
      },
      {
        title: "Create a power/interest matrix",
        titleDe: "Power/Interest-Matrix erstellen",
        description:
          "Classification into 4 quadrants: Manage Closely / Keep Satisfied / Keep Informed / Monitor. Drives the engagement strategy.",
        descriptionDe:
          "Klassifikation in 4 Quadranten: Manage Closely / Keep Satisfied / Keep Informed / Monitor. Treiber für Engagement-Strategie.",
        defaultDurationDays: 2,
      },
      {
        title: "Define an engagement strategy for each key stakeholder",
        titleDe: "Engagement-Strategie pro Schlüssel-Stakeholder festlegen",
        description:
          "Communication cadence, format (steering committee, newsletter, bilateral) and responsible spokesperson.",
        descriptionDe:
          "Kommunikationskadenz, Format (Steering, Newsletter, Bilateral) und verantwortlicher Sprecher.",
        defaultDurationDays: 3,
      },
      {
        title: "Store the stakeholder register in the Platform module",
        titleDe: "Stakeholder-Register im Modul Platform hinterlegen",
        description:
          "Register as a versioned document (CSV/XLSX) in the Documents module; update cadence quarterly.",
        descriptionDe:
          "Register als versioniertes Dokument (CSV/XLSX) im Documents-Modul; Update-Kadenz quartalsweise.",
        deliverableType: "register",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M1-02",
    phaseCode: "plan",
    sequence: 2,
    name: "External and internal context",
    nameDe: "Externer und interner Kontext",
    description:
      "ISO 27001 §4.1 requires a documented context analysis. External factors: market, regulation (NIS2, DORA, GDPR, BSI IT-Grundschutz), supply chain risks, geopolitical situation. Internal factors: strategy, values, governance, IT maturity, staff availability, architecture, culture.",
    descriptionDe:
      "ISO 27001 §4.1 fordert eine dokumentierte Kontextanalyse. Externe Faktoren: Markt, Regulatorik (NIS2, DORA, GDPR, BSI-Grundschutz), Lieferketten-Risiken, geopolitische Lage. Interne Faktoren: Strategie, Werte, Governance, Reife der IT, Personalverfügbarkeit, Architektur, Kultur.",
    isoClause: "4.1",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["S00-CHARTER"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Perform a PESTEL analysis of the external context",
        titleDe: "PESTEL-Analyse für externen Kontext durchführen",
        description:
          "Political / Economic / Social / Technological / Environmental / Legal: drivers and information security implications for each dimension.",
        descriptionDe:
          "Politisch / Wirtschaftlich / Sozial / Technologisch / Ökologisch / Rechtlich — pro Dimension Treiber + IS-Implikationen.",
        defaultDurationDays: 3,
      },
      {
        title: "Complete the regulatory applicability check",
        titleDe: "Regulatorischen Anwendbarkeits-Check abschließen",
        description:
          "Which regulations apply to us? NIS2 (essential/important?), DORA (financial services provider?), AI Act (AI applications?), GDPR specifics, industry-specific rules.",
        descriptionDe:
          "Welche Regularien treffen uns? NIS2 (essential/important?), DORA (Finanzdienstleister?), AI Act (KI-Anwendungen?), GDPR-Spezifika, branchenspezifisch.",
        defaultDurationDays: 4,
      },
      {
        title:
          "Perform an internal SWOT analysis focused on information security",
        titleDe: "Interne SWOT mit Fokus IS durchführen",
        description:
          "Strengths/weaknesses in IT and information security maturity, opportunities/threats arising from strategy and market.",
        descriptionDe:
          "Stärken/Schwächen IT- und IS-Reife, Chancen/Risiken aus Strategie und Markt.",
        defaultDurationDays: 3,
      },
      {
        title: "Approve the context document",
        titleDe: "Kontext-Dokument verabschieden",
        description:
          "Have the consolidated document approved by the sponsor and version it in the Documents module.",
        descriptionDe:
          "Konsolidiertes Dokument vom Sponsor abnehmen lassen, im Documents-Modul versionieren.",
        deliverableType: "policy",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "Y1-M1-04",
    phaseCode: "plan",
    sequence: 3,
    name: "Define the scope (workshop and decision)",
    nameDe: "Geltungsbereich festlegen (Workshop und Festlegung)",
    description:
      "The scope is the most important strategic decision in the programme: which sites, business processes, IT systems, employees, subsidiaries and cloud services are included? A scope that is too narrow frustrates auditors and customers; a scope that is too broad breaks the budget. Gates §4.3.",
    descriptionDe:
      "Der Scope ist die wichtigste strategische Entscheidung im Programm: Welche Standorte, Geschäftsprozesse, IT-Systeme, Mitarbeiter, Tochtergesellschaften und Cloud-Dienste sind eingeschlossen? Ein zu enger Scope frustriert Auditoren und Kunden, ein zu weiter Scope sprengt das Budget. Gates §4.3.",
    isoClause: "4.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 7,
    prerequisiteStepCodes: ["Y1-M1-01", "Y1-M1-02"],
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Work out scope options (3 variants)",
        titleDe: "Scope-Optionen ausarbeiten (3 Varianten)",
        description:
          "Variant A (minimal scope), B (realistic), C (maximal). For each variant: included entities, estimated effort, audit costs.",
        descriptionDe:
          "Variante A (Minimal-Scope), B (Realistisch), C (Maximal). Pro Variante: einbezogene Entitäten, geschätzte Aufwände, Audit-Kosten.",
        defaultDurationDays: 3,
      },
      {
        title: "Run the scope workshop with top management (decision)",
        titleDe: "Scope-Workshop mit GL durchführen (Entscheidung)",
        description:
          "Top management selects a variant. Document the rationale. Output: a one-page scope statement listing all included entities, sites and systems.",
        descriptionDe:
          "GL wählt Variante. Begründung dokumentieren. Output: einseitiges Scope-Statement mit Aufzählung aller einbezogenen Entitäten/Standorte/Systeme.",
        defaultDurationDays: 1,
      },
      {
        title: "Store the scope statement as groundwork for the SoA",
        titleDe: "Scope-Statement im SoA-Vorlauf hinterlegen",
        description:
          "Link it to the later SoA. Explicitly name the exclusions (what is deliberately out of scope).",
        descriptionDe:
          "Verknüpfung zu späterem SoA herstellen. Excludes (was bewusst nicht im Scope ist) explizit benennen.",
        deliverableType: "policy",
        defaultDurationDays: 2,
      },
      {
        title: "Obtain top management approval of the scope",
        titleDe: "GL-Freigabe Scope einholen",
        description:
          "Attach the written approval (email or steering committee minutes) as evidence.",
        descriptionDe:
          "Schriftliche Freigabe (Mail oder Steering-Protokoll) als Evidence anhängen.",
        deliverableType: "evidence",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "Y1-M1-05",
    phaseCode: "plan",
    sequence: 4,
    name: "NIS2 / DORA applicability assessment",
    nameDe: "NIS2 / DORA-Anwendbarkeitsprüfung",
    description:
      "Formally assesses whether the company falls under the NIS2 Directive (essential/important entity) and/or DORA (specific to the financial sector). The result shapes obligations for incident reporting (24h/72h), supply chain audits and sanction risks.",
    descriptionDe:
      "Prüft formal, ob das Unternehmen unter die NIS2-Richtlinie (essential/important entity) und/oder DORA (finanzsektorspezifisch) fällt. Ergebnis prägt Pflichten beim Incident Reporting (24h/72h), bei Lieferketten-Audits, bei Sanktionsrisiken.",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 7,
    prerequisiteStepCodes: ["Y1-M1-04"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Check the NIS2 sector classification (Annex I/II)",
        titleDe: "NIS2-Sektor-Klassifikation prüfen (Anhang I/II)",
        description:
          "Annex I = essential entities (higher thresholds), Annex II = important. Classify based on industry, headcount and revenue.",
        descriptionDe:
          "Anhang I = essential entities (höhere Schwellen), Anhang II = important. Anhand Branche + Mitarbeiterzahl + Umsatz einordnen.",
        defaultDurationDays: 2,
      },
      {
        title: "Assess DORA applicability",
        titleDe: "DORA-Anwendbarkeit bewerten",
        description:
          "Does DORA apply (banks, insurers, financial services providers, ICT third-party providers)? If so: additional obligations regarding TLPT, the ICT risk management framework and third parties.",
        descriptionDe:
          "Trifft DORA zu (Banken, Versicherer, Finanzdienstleister, ICT-Drittparteien)? Wenn ja: zusätzliche Pflichten bei TLPT, ICT-Risk-Framework, Drittparteien.",
        defaultDurationDays: 1,
      },
      {
        title: "Create an obligations mapping",
        titleDe: "Pflichten-Mapping erstellen",
        description:
          "Consolidated list of the compliance obligations arising from NIS2/DORA with deadlines and responsible persons.",
        descriptionDe:
          "Konsolidierte Liste der Compliance-Pflichten aus NIS2/DORA mit Fristen und Verantwortlichen.",
        deliverableType: "register",
        defaultDurationDays: 3,
      },
      {
        title: "Check registration with the competent authority",
        titleDe: "Eintragung bei zuständiger Behörde prüfen",
        description:
          "If NIS2 applies: check the BSI registration as critical infrastructure (KRITIS) or as an NIS2 essential/important entity and submit it if required.",
        descriptionDe:
          "Wenn NIS2 anwendbar: BSI-Meldung als KRITIS oder NIS2 essential/important entity prüfen und ggf. einreichen.",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "Y1-M2-01",
    phaseCode: "plan",
    sequence: 5,
    name: "Information security policy (Clause 5.2)",
    nameDe: "Informationssicherheitsleitlinie (Kapitel 5.2)",
    description:
      "The information security policy is the top-level document required by the standard. At most 2-3 pages, signed by the CEO and communicated to all employees. Contents: objectives (confidentiality/integrity/availability), commitment to continual improvement, binding nature, sanctions for violations.",
    descriptionDe:
      "Die IS-Politik ist das normgeprägte Top-Level-Dokument. Maximal 2-3 Seiten, vom CEO unterzeichnet, an alle Mitarbeiter kommuniziert. Inhalte: Ziele (Vertraulichkeit/Integrität/Verfügbarkeit), Verpflichtung zur kontinuierlichen Verbesserung, Verbindlichkeit, Sanktionen bei Verstoß.",
    isoClause: "5.2",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M1-04"],
    targetModuleLink: { module: "documents", route: "/policies" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Write policy draft v0.9",
        titleDe: "Politik-Entwurf v0.9 schreiben",
        description:
          "Content mandated by the standard: commitment to satisfy applicable requirements, continual improvement, definition of overarching objectives. Clear and understandable, no technical jargon.",
        descriptionDe:
          "Norm-Pflichtinhalte: Verpflichtung zur Erfüllung, kontinuierlicher Verbesserung, Festlegung übergeordneter Ziele. Klar verständlich, kein technischer Jargon.",
        defaultDurationDays: 4,
      },
      {
        title: "Review by sponsors and Legal",
        titleDe: "Review durch Sponsoren + Legal",
        description:
          "Check consistency with the charter and the compliance requirements.",
        descriptionDe:
          "Konsistenz mit Charter und Compliance-Anforderungen prüfen.",
        defaultDurationDays: 3,
      },
      {
        title: "Approval and CEO signature",
        titleDe: "Freigabe + Unterschrift CEO",
        description: "Produce a signed PDF and set the version date.",
        descriptionDe:
          "PDF mit Unterschrift erzeugen, Versionsdatum festlegen.",
        deliverableType: "policy",
        defaultDurationDays: 2,
      },
      {
        title: "Communicate to all employees",
        titleDe: "Kommunikation an alle Mitarbeiter",
        description:
          "Email from the CEO, intranet publication and an updated onboarding process. Keep a log as evidence.",
        descriptionDe:
          "Mail vom CEO + Intranet-Veröffentlichung + Onboarding-Prozess aktualisieren. Log nachweisen.",
        defaultDurationDays: 3,
      },
      {
        title: "Embed the acknowledgement requirement in the HR process",
        titleDe: "Bestätigungspflicht in HR-Prozess verankern",
        description:
          "All employees confirm that they have read the policy via the awareness tool. Maintain the progress bar in the programme cockpit.",
        descriptionDe:
          "Alle Mitarbeiter bestätigen Kenntnisnahme über Awareness-Tool. Fortschrittsbalken im Programme Cockpit pflegen.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M2-03",
    phaseCode: "plan",
    sequence: 6,
    name: "Roles and responsibilities (RACI)",
    nameDe: "Rollen und Verantwortlichkeiten (RACI)",
    description:
      "ISO 27001 §5.3 requires clear responsibilities. Every Annex A control area needs an owner (R/A) and defined contributors (C/I). At the same time, this is the most important bridge to the Three Lines of Defense model.",
    descriptionDe:
      "ISO 27001 §5.3 verlangt klare Verantwortlichkeiten. Jeder Annex-A-Kontroll-Bereich braucht einen Owner (R/A) und definierte Mitwirkende (C/I). Gleichzeitig wichtigste Brücke zum Three-Lines-of-Defense-Modell.",
    isoClause: "5.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M1-04"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create a role inventory",
        titleDe: "Rollen-Inventar erstellen",
        description:
          "All ISMS-relevant roles with a short description of duties: CISO, ISMS manager, risk manager, control owner, DPO, auditor, asset owner.",
        descriptionDe:
          "Alle ISMS-relevanten Rollen mit kurzer Aufgabenbeschreibung — CISO, ISMS-Manager, Risk Manager, Control Owner, DPO, Auditor, Asset Owner.",
        defaultDurationDays: 3,
      },
      {
        title: "Fill in the RACI matrix for the Annex A areas",
        titleDe: "RACI-Matrix für Annex-A-Bereiche füllen",
        description:
          "Assign responsible persons for each Annex A area (5 organizational/people/physical/technological).",
        descriptionDe:
          "Pro Annex-A-Bereich (5 Org/Personen/Physisch/Technologisch) Verantwortliche zuordnen.",
        deliverableType: "register",
        defaultDurationDays: 5,
      },
      {
        title: "Check the Three Lines mapping",
        titleDe: "Three-Lines-Mapping prüfen",
        description:
          "Assign every role to a line of defense (1st/2nd/3rd). Conflict: one person holding both control and audit duties is not permitted.",
        descriptionDe:
          "Jede Rolle einer LoD zuordnen (1st/2nd/3rd). Konflikt: Kontrolle und Audit in Personalunion ist nicht zulässig.",
        defaultDurationDays: 2,
      },
      {
        title: "Formally nominate the roles",
        titleDe: "Rollen formal nominieren",
        description:
          "Written nomination for each key role by top management or line managers. Name deputies.",
        descriptionDe:
          "Schriftliche Nominierung pro Schlüsselrolle durch GL/Linienvorgesetzte. Stellvertreter benennen.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "Y1-M2-04",
    phaseCode: "plan",
    sequence: 7,
    name: "Risk assessment methodology according to ISO 27005",
    nameDe: "Methode zur Risikobeurteilung nach ISO 27005",
    description:
      "Defines how risks are identified, analyzed, evaluated and treated. Key questions: which scale (qualitative/quantitative/FAIR)? Which thresholds for High/Medium/Low? Which acceptance authority holds which threshold? The output is the ISMS risk methodology as a binding document.",
    descriptionDe:
      "Definition, wie Risiken identifiziert, analysiert, bewertet und behandelt werden. Kernfragen: Welche Skala (qualitativ/quantitativ/FAIR)? Welche Schwellen für High/Medium/Low? Welche Akzeptanz-Authority hat welche Schwelle? Output ist die ISMS-Risiko-Methodik als verbindliches Dokument.",
    isoClause: "6.1.2",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M2-01"],
    targetModuleLink: { module: "erm", route: "/risks" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the scales (likelihood, impact)",
        titleDe: "Skalen festlegen (Likelihood, Impact)",
        description:
          "At least 4-level scales with clearly defined anchor examples for each level (e.g. 'Impact 4 = threatens the existence of the company').",
        descriptionDe:
          "Mindestens 4-stufige Skalen mit klar definierten Anker-Beispielen für jede Stufe (z. B. 'Impact 4 = Existenzbedrohend').",
        defaultDurationDays: 3,
      },
      {
        title: "Calibrate the risk matrix",
        titleDe: "Risiko-Matrix kalibrieren",
        description:
          "Define the heatmap: which L×I combinations are High/Medium/Low. Align with the sponsor, as this directly affects resource allocation.",
        descriptionDe:
          "Heatmap definieren: welche L×I-Kombinationen sind High/Medium/Low. Mit Sponsor abstimmen — beeinflusst Ressourceneinsatz direkt.",
        defaultDurationDays: 2,
      },
      {
        title: "Define the acceptance authority matrix",
        titleDe: "Akzeptanz-Authority Matrix definieren",
        description:
          "Who may accept which risk? E.g. Low → risk manager, Medium → CISO, High → CEO + board.",
        descriptionDe:
          "Wer darf welches Risiko akzeptieren? Z. B. Low → Risk Manager, Medium → CISO, High → CEO + Board.",
        defaultDurationDays: 2,
      },
      {
        title: "Approve the methodology document",
        titleDe: "Methodik-Dokument verabschieden",
        description:
          "Have v1.0 approved by the sponsor. Store it under Catalogs/Methodologies.",
        descriptionDe:
          "v1.0 vom Sponsor freigeben lassen. In Catalogs/Methodologies hinterlegen.",
        deliverableType: "methodology",
        defaultDurationDays: 4,
      },
      {
        title: "Train the risk manager and CISO",
        titleDe: "Risk Manager + CISO trainieren",
        description:
          "Walkthrough of the methodology with worked examples. Risk workshops start only after this.",
        descriptionDe:
          "Walkthrough der Methodik mit Anwendungsbeispielen. Erst danach starten Risk-Workshops.",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "Y1-M3-01",
    phaseCode: "plan",
    sequence: 8,
    name: "Asset inventory, phase 1 (critical assets)",
    nameDe: "Inventar der Werte, Phase 1 (kritische Werte)",
    description:
      "Prerequisite for risk identification. Initially only business-critical assets (tier A/B) are recorded: core systems, crown jewels, customer data stores, authentication systems. The long tail follows later. For each asset: owner, protection requirements (CIA), location, vendor, dependencies.",
    descriptionDe:
      "Voraussetzung für Risiko-Identifikation. Erfasst werden zunächst nur die geschäftskritischen Assets (Tier A/B): Kernsysteme, Crown-Jewels, Kundendaten-Stores, Auth-Systeme. Der Long Tail kommt später. Pro Asset: Owner, Schutzbedarf (CIA), Standort, Vendor, Abhängigkeiten.",
    isoClause: "A.5.9",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["Y1-M1-04"],
    targetModuleLink: { module: "isms", route: "/assets" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Derive tier A/B candidates from business processes",
        titleDe: "Tier-A/B-Kandidaten aus Geschäftsprozessen ableiten",
        description:
          "Use the business process inventory, prioritize critical processes and identify the underlying assets.",
        descriptionDe:
          "Geschäftsprozess-Inventar nutzen, kritische Prozesse priorisieren, dahinter liegende Assets identifizieren.",
        defaultDurationDays: 5,
      },
      {
        title: "Asset capture workshops per area",
        titleDe: "Asset-Erfassungs-Workshops je Bereich",
        description:
          "IT infrastructure, application owners, HR, Finance, Operations: one workshop per area for the asset inventory.",
        descriptionDe:
          "IT-Infrastruktur, Application Owner, HR, Finance, Operations — Workshop pro Bereich für Asset-Inventarisierung.",
        defaultDurationDays: 8,
      },
      {
        title: "Assess protection requirements per asset (BSI methodology)",
        titleDe: "Schutzbedarf je Asset bewerten (BSI-Methodik)",
        description:
          "C-I-A each rated normal/high/very high. Justified by a damage scenario.",
        descriptionDe:
          "C-I-A jeweils Stufen normal/hoch/sehr hoch. Begründung durch Schadensszenario.",
        defaultDurationDays: 5,
      },
      {
        title: "Create the asset register in the ISMS module",
        titleDe: "Asset-Register im ISMS-Modul anlegen",
        description:
          "Tabular inventory with all mandatory fields. Schedule an annual review in the calendar.",
        descriptionDe:
          "Tabellarisches Inventar mit allen Pflichtfeldern. Jährliches Review im Kalender setzen.",
        deliverableType: "register",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "Y1-M3-02",
    phaseCode: "plan",
    sequence: 9,
    name: "Risk identification workshops",
    nameDe: "Workshops zur Risikoidentifikation",
    description:
      "One workshop per asset or asset group: which threats are relevant (BSI G0.x, ISO 27005 threats, MITRE ATT&CK)? Which vulnerabilities are known? Which combination leads to which damage? Output: a raw risk catalog before evaluation.",
    descriptionDe:
      "Pro Asset/Asset-Gruppe ein Workshop: Welche Bedrohungen sind relevant (BSI G0.x, ISO 27005 Threats, MITRE ATT&CK)? Welche Schwachstellen sind bekannt? Welche Kombination führt zu welchem Schaden? Output: roher Risikokatalog vor Bewertung.",
    isoClause: "6.1.2",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["Y1-M2-04", "Y1-M3-01"],
    targetModuleLink: { module: "isms", route: "/isms/risks" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Select the threat catalog",
        titleDe: "Bedrohungskatalog auswählen",
        description:
          "Recommendation: ISO 27005:2022 (31 threats) plus the BSI elementary threats (47). Mappings are available in the Catalogs module.",
        descriptionDe:
          "Empfehlung: ISO 27005:2022 (31 Bedrohungen) + BSI-Elementargefährdungen (47). Mappings sind im Catalogs-Modul vorhanden.",
        defaultDurationDays: 2,
      },
      {
        title: "Connect vulnerability sources",
        titleDe: "Schwachstellen-Quellen anbinden",
        description:
          "Evaluate vulnerability scans, CVE reports, penetration test findings and incident history.",
        descriptionDe:
          "Vuln-Scans auswerten, CVE-Reports, Pen-Test-Befunde, Incident-Historie.",
        defaultDurationDays: 4,
      },
      {
        title: "Workshop series per asset group (5–8 sessions)",
        titleDe: "Workshop-Reihe pro Asset-Gruppe (5–8 Termine)",
        description:
          "2 h each, with the asset owner and the risk manager. Threat × vulnerability × asset → risk scenario.",
        descriptionDe:
          "Je 2 h, mit Asset Owner + Risk Manager. Threat × Vulnerability × Asset → Risiko-Szenario.",
        defaultDurationDays: 12,
      },
      {
        title: "Create the raw risk inventory in the ISMS module",
        titleDe: "Roh-Risiko-Inventar im ISMS-Modul anlegen",
        description:
          "At least 30–80 risks expected. Remove duplicates and agree on granularity.",
        descriptionDe:
          "Mindestens 30–80 Risiken erwartet. Doppelzählungen entfernen, Granularität abstimmen.",
        deliverableType: "register",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "Y1-M3-03",
    phaseCode: "plan",
    sequence: 10,
    name: "Risk analysis and evaluation",
    nameDe: "Risikoanalyse und -bewertung",
    description:
      "Every risk receives likelihood and impact values according to the methodology. Gross vs. net assessment (before/after existing measures). Top risks are prioritized for the treatment plan. Output: a prioritized risk register.",
    descriptionDe:
      "Jedes Risiko bekommt Likelihood- und Impact-Werte gemäß Methodik. Brutto- vs. Netto-Bewertung (vor/nach existierenden Maßnahmen). Top-Risiken werden priorisiert für Treatment-Plan. Output: priorisiertes Risiko-Register.",
    isoClause: "6.1.2",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M3-02"],
    targetModuleLink: { module: "isms", route: "/isms/risks" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Gross assessment per risk (likelihood × impact)",
        titleDe: "Brutto-Bewertung je Risiko (Likelihood × Impact)",
        description:
          "According to the methodology. Document the rationale in the risk entry, as auditors will ask for it.",
        descriptionDe:
          "Nach Methodik. Begründung im Risiko-Eintrag dokumentieren — Auditoren werden danach fragen.",
        defaultDurationDays: 6,
      },
      {
        title: "Record existing controls per risk",
        titleDe: "Existierende Kontrollen pro Risiko erfassen",
        description:
          "Which measures already exist? Derive them from the asset inventory or an existing SoA.",
        descriptionDe:
          "Welche Maßnahmen existieren bereits? Aus Asset-Inventar oder bestehender SoA ableiten.",
        defaultDurationDays: 3,
      },
      {
        title: "Calculate the net assessment",
        titleDe: "Netto-Bewertung berechnen",
        description:
          "Gross value reduced by the effectiveness of existing controls. Update the heatmap.",
        descriptionDe:
          "Brutto reduziert um Wirksamkeit existierender Kontrollen. Heatmap aktualisieren.",
        defaultDurationDays: 3,
      },
      {
        title: "Prioritize the top 10 and review with the sponsor",
        titleDe: "Top-10 priorisieren + Sponsor-Review",
        description:
          "Sort by net risk. Discuss the top 10 with the sponsor; these are treated first in the risk treatment plan (RTP).",
        descriptionDe:
          "Sortierung nach Netto-Risiko. Top-10 mit Sponsor besprechen — diese werden im RTP zuerst behandelt.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M3-05",
    phaseCode: "plan",
    sequence: 11,
    name: "Draft Statement of Applicability (Annex A)",
    nameDe: "Entwurf der Erklärung zur Anwendbarkeit (Anhang A)",
    description:
      "Statement of Applicability (SoA): decide for each Annex A control (93 in total) whether it is applicable, not applicable or partially applicable, with a justification. Establish the link to the risks. The SoA is one of the most central audit documents.",
    descriptionDe:
      "Statement of Applicability: Pro Annex-A-Kontrolle (93 Stück) entscheiden — anwendbar/nicht anwendbar/teilweise + Begründung. Bezug zu Risiken herstellen. SoA ist eines der zentralsten Audit-Dokumente.",
    isoClause: "6.1.3 d",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M3-03"],
    targetModuleLink: { module: "isms", route: "/isms/soa" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Activate the initial list of 93 Annex A controls",
        titleDe: "Initial-Liste der 93 Annex-A-Kontrollen aktivieren",
        description:
          "Activate the ISO/IEC 27002:2022 catalog in the SoA module. Every control starts with the default 'tba'.",
        descriptionDe:
          "ISO/IEC 27002:2022 Katalog im SoA-Modul aktivieren. Jede Kontrolle mit Default 'tba'.",
        defaultDurationDays: 1,
      },
      {
        title: "Document applicability and justification for each control",
        titleDe: "Pro Kontrolle Anwendbarkeit + Begründung dokumentieren",
        description:
          "Applicable = measures planned/implemented; not applicable = justification (no relevant asset). Partially applicable is permitted if substantiated.",
        descriptionDe:
          "Anwendbar = Maßnahmen geplant/umgesetzt; Nicht anwendbar = Begründung (kein Asset relevant). Halb-anwendbar zulässig, wenn substantiiert.",
        defaultDurationDays: 8,
      },
      {
        title: "Establish the risk → control link",
        titleDe: "Risk → Control-Verknüpfung herstellen",
        description:
          "For each applicable control: which risks does it address? Bidirectional mapping. Mandatory as evidence for the auditor.",
        descriptionDe:
          "Pro anwendbarer Kontrolle: welche Risiken adressiert sie? Bidirektionales Mapping. Pflicht für Auditor-Nachweis.",
        defaultDurationDays: 3,
      },
      {
        title: "SoA v0.9 for sponsor review",
        titleDe: "SoA v0.9 für Sponsor-Review",
        description:
          "Sponsor and CISO review completeness and plausibility. v1.0 in the Do phase.",
        descriptionDe:
          "Sponsor + CISO begutachten Vollständigkeit + Plausibilität. v1.0 bei DO-Phase.",
        deliverableType: "policy",
        defaultDurationDays: 2,
      },
    ],
  },

  // ── Do ──
  {
    code: "Y1-M4-01",
    phaseCode: "do",
    sequence: 12,
    name: "Risk treatment plan",
    nameDe: "Risikobehandlungsplan",
    description:
      "For each top risk, choose a strategy (Mitigate/Transfer/Avoid/Accept) and record concrete measures with owner, deadline and budget. The risk treatment plan (RTP) is the bridge between risk and implementation work.",
    descriptionDe:
      "Pro Top-Risiko Strategie wählen (Mitigate/Transfer/Avoid/Accept) und konkrete Maßnahmen mit Owner + Frist + Budget hinterlegen. RTP ist die Brücke zwischen Risiko und Umsetzungsarbeit.",
    isoClause: "6.1.3",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M3-05"],
    targetModuleLink: { module: "erm", route: "/risks" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define the treatment strategy for each top risk",
        titleDe: "Treatment-Strategie pro Top-Risiko festlegen",
        description:
          "Mitigate (most common case) / Transfer (insurance, contract) / Avoid (discontinue the business activity) / Accept (formally accepted).",
        descriptionDe:
          "Mitigate (häufigster Fall) / Transfer (Versicherung, Vertrag) / Avoid (Geschäft einstellen) / Accept (formal akzeptiert).",
        defaultDurationDays: 3,
      },
      {
        title: "Plan the set of measures for each risk",
        titleDe: "Maßnahmen-Set je Risiko ausplanen",
        description:
          "Concrete measures with effort estimate, owner, deadline and budget item.",
        descriptionDe:
          "Konkrete Maßnahmen mit Aufwand-Schätzung, Owner, Frist, Budgetposition.",
        defaultDurationDays: 5,
      },
      {
        title: "Consolidate the RTP document",
        titleDe: "RTP-Dokument konsolidieren",
        description:
          "Tabular format: risk ID, strategy, measures, owner, deadline, expected residual risk rating.",
        descriptionDe:
          "Tabellarische Form: Risiko-ID, Strategie, Maßnahmen, Owner, Frist, erwartete Restrisiko-Bewertung.",
        deliverableType: "register",
        defaultDurationDays: 4,
      },
      {
        title: "Sponsor approval and budgeting",
        titleDe: "Sponsor-Freigabe + Budgetierung",
        description:
          "Present the RTP to the steering committee. Obtain budget approval for the measures.",
        descriptionDe:
          "RTP an Steering vorstellen. Budget für Maßnahmen freigeben lassen.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M4-03",
    phaseCode: "do",
    sequence: 13,
    name: "Acceptance of residual risks (top risks)",
    nameDe: "Akzeptanz der Restrisiken (Top-Risiken)",
    description:
      "Document an explicit acceptance decision for each top risk. Even while mitigations are under way, the residual risk must be accepted or escalated until the measures are effective.",
    descriptionDe:
      "Pro Top-Risiko explizite Akzeptanz-Entscheidung dokumentieren — auch dann, wenn Mitigations laufen, ist das Restrisiko bis zur Wirksamkeit zu akzeptieren oder zu eskalieren.",
    isoClause: "6.1.3 f",
    defaultOwnerRole: "admin",
    defaultDurationDays: 7,
    prerequisiteStepCodes: ["Y1-M4-01"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Apply the acceptance authority mapping",
        titleDe: "Akzeptanz-Authority-Mapping anwenden",
        description:
          "For each risk: which authority must accept it? The methodology defines the threshold.",
        descriptionDe:
          "Pro Risiko: Welche Authority muss akzeptieren? Methodik bestimmt Schwelle.",
        defaultDurationDays: 1,
      },
      {
        title: "Complete and sign the acceptance forms",
        titleDe: "Akzeptanzformulare ausfüllen + unterzeichnen",
        description:
          "One formal document per risk with justification, residual risk rating, acceptance date and review date.",
        descriptionDe:
          "Pro Risiko ein formales Dokument mit Begründung, Restrisiko-Bewertung, Akzeptanz-Datum, Wiedervorlage.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Link the acceptances in the risk register",
        titleDe: "Akzeptanzen im Risk-Register verlinken",
        description:
          "Populate the Risk Acceptance module — the auditor expects this link.",
        descriptionDe:
          "Modul Risk Acceptance befüllen — Auditor erwartet diese Verbindung.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M5-01",
    phaseCode: "do",
    sequence: 14,
    name: "Measures wave 1 (patches, MFA, backup, hardening)",
    nameDe: "Maßnahmen Welle 1 (Patches, MFA, Datensicherung, Härtung)",
    description:
      "Highest-priority technical quick wins: complete patch level, MFA for all privileged accounts and remote access, backup strategy with restore test, server hardening. These measures reduce top risks disproportionately.",
    descriptionDe:
      "Höchstpriorisierte technische Quick-Wins: vollständiger Patch-Stand, MFA für alle Privileged Accounts + remote, Backup-Strategie + Restore-Test, Server-Hardening. Diese Maßnahmen reduzieren Top-Risiken überproportional.",
    isoClause: "A.8",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["Y1-M4-01"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 2,
    subtasks: [
      {
        title: "Formalize patch management",
        titleDe: "Patch-Management formalisieren",
        description:
          "SLA for critical patches (≤ 7 days) and standard patches (≤ 30 days). Reporting dashboard.",
        descriptionDe:
          "SLA für kritische Patches (≤ 7 Tage), Standard-Patches (≤ 30 Tage). Reporting-Dashboard.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title: "MFA rollout for privileged accounts",
        titleDe: "MFA-Rollout für privilegierte Accounts",
        description:
          "Admin accounts, external access, cloud consoles. Mandatory for 100% — TOTP as an interim solution, FIDO2 in the long term.",
        descriptionDe:
          "Admin-Accounts, externe Zugriffe, Cloud-Konsolen. Pflicht für 100% — temporär TOTP, langfristig FIDO2.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "Backup and restore test in production",
        titleDe: "Backup + Restore-Test produktiv",
        description:
          "Successfully restore one critical system from backup at least once and record the result. Demonstrate the 3-2-1 strategy.",
        descriptionDe:
          "Restore eines kritischen Systems aus Backup einmalig erfolgreich durchführen + Protokoll. 3-2-1-Strategie nachweisen.",
        defaultDurationDays: 14,
        deliverableType: "evidence",
      },
      {
        title: "Apply hardening baselines for the top 3 OS classes",
        titleDe: "Hardening-Baselines für 3 Top-OS-Klassen anwenden",
        description:
          "CIS Benchmarks Level 1 for the operating systems and cloud platforms in use. Generate compliance reports.",
        descriptionDe:
          "CIS Benchmarks Level 1 für die eingesetzten Betriebssysteme und Cloud-Plattformen. Compliance-Reports erzeugen.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "Maintain measure status in the controls module",
        titleDe: "Maßnahmen-Status in Controls-Modul pflegen",
        description:
          "For each measure: status, test result, evidence. Weekly reporting to the steering committee.",
        descriptionDe:
          "Pro Maßnahme: Status, Test-Ergebnis, Evidenz. Wöchentliches Reporting an Steering.",
        defaultDurationDays: 7,
      },
    ],
  },
  {
    code: "Y1-M5-03",
    phaseCode: "do",
    sequence: 15,
    name: "Launch of the awareness program",
    nameDe: "Start des Sensibilisierungsprogramms",
    description:
      "ISO 27001 §7.3 requires documented awareness activities. At a minimum: onboarding module, annual refresher and phishing simulation. Output: training platform live, ≥ 80 % completion rate in wave 1.",
    descriptionDe:
      "ISO 27001 §7.3 fordert dokumentierte Awareness-Aktivitäten. Mindestens: Onboarding-Modul + Jahres-Refresher + Phishing-Simulation. Output: Schulungsplattform aktiv, ≥ 80 % Quote in Welle 1.",
    isoClause: "7.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["Y1-M2-01"],
    targetModuleLink: { module: "academy", route: "/academy" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define the awareness curriculum",
        titleDe: "Awareness-Curriculum festlegen",
        description:
          "Modules: information security policy, phishing, passwords, mobile devices, reporting suspicious activity. ~15-20 min per module.",
        descriptionDe:
          "Module: IS-Politik, Phishing, Passwort, Mobile, Reporting Suspicious. ~15-20 min pro Modul.",
        defaultDurationDays: 7,
      },
      {
        title: "Set up the platform and upload content",
        titleDe: "Plattform aufsetzen + Inhalte hochladen",
        description:
          "Use the Academy module. SCO packages or in-house content. Quiz with minimum score.",
        descriptionDe:
          "Academy-Modul nutzen. SCO-Pakete oder Eigenproduktion. Quiz mit Min-Score.",
        defaultDurationDays: 10,
      },
      {
        title: "Mandatory communication to all employees",
        titleDe: "Pflichtkommunikation an alle Mitarbeiter",
        description:
          "CEO email with a deadline (4 weeks). Automated reminders. Reporting of non-completers to line managers.",
        descriptionDe:
          "CEO-Mail mit Frist (4 Wochen). Erinnerungen automatisiert. Reporting an Linienvorgesetzte bei Säumigen.",
        defaultDurationDays: 3,
      },
      {
        title: "Phishing simulation wave 1",
        titleDe: "Phishing-Simulation Welle 1",
        description:
          "External provider or built-in tools. Measure the click rate, target < 15 %.",
        descriptionDe:
          "Externer Anbieter oder Bordmittel. Klick-Rate messen, Zielwert < 15 %.",
        defaultDurationDays: 5,
        deliverableType: "evidence",
      },
      {
        title: "Reach a completion rate of ≥ 80 %",
        titleDe: "Erfüllungsquote ≥ 80 % erreichen",
        description:
          "Report to the steering committee. Escalate non-completers.",
        descriptionDe: "Reporting an Steering. Säumige eskalieren.",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "Y1-M7-02",
    phaseCode: "do",
    sequence: 16,
    name: "Activate continuous control monitoring",
    nameDe: "Kontinuierliche Kontrollüberwachung aktivieren",
    description:
      "ISO 27001 §9.1 requires continuous effectiveness testing. Set up automated or regular tests for at least the 10 top controls. Output: dashboard with effectiveness scores.",
    descriptionDe:
      "ISO 27001 §9.1 fordert kontinuierliche Wirksamkeitsprüfung. Mindestens für 10 Top-Kontrollen automatische / regelmäßige Tests einrichten. Output: Dashboard mit Effectiveness-Scores.",
    isoClause: "9.1",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M5-01"],
    targetModuleLink: { module: "ics", route: "/control-testing" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Select the top 10 controls for CCM",
        titleDe: "Top-10-Kontrollen für CCM auswählen",
        description:
          "High-frequency, automatable controls with strong risk relevance.",
        descriptionDe:
          "Hochfrequente, automatisierbare Kontrollen mit hohem Risikobezug.",
        defaultDurationDays: 2,
      },
      {
        title: "Define test scripts and procedures",
        titleDe: "Test-Skripte / -Verfahren definieren",
        description:
          "For each control: test frequency, data sources, pass/fail thresholds.",
        descriptionDe:
          "Pro Kontrolle: Test-Frequenz, Datenquellen, Schwellwerte für Pass/Fail.",
        defaultDurationDays: 5,
      },
      {
        title: "Activate tests and run the first wave",
        titleDe: "Tests aktivieren + erste Welle laufen lassen",
        description:
          "Automated (scripts) or manual (checklists). Results in the control testing module.",
        descriptionDe:
          "Automatisiert (Skripte) oder manuell (Checklisten). Ergebnisse im Control-Testing-Modul.",
        defaultDurationDays: 5,
      },
      {
        title: "Dashboard for the CISO and sponsor",
        titleDe: "Dashboard für CISO + Sponsor",
        description:
          "Effectiveness trend per control, failed tests with escalation.",
        descriptionDe:
          "Effectiveness-Trend pro Kontrolle, Failed Tests mit Eskalation.",
        defaultDurationDays: 2,
      },
    ],
  },

  // ── Check ──
  {
    code: "Y1-M8-01",
    phaseCode: "check",
    sequence: 17,
    name: "External penetration test",
    nameDe: "Externer Penetrationstest",
    description:
      "External penetration test focused on the crown jewels. Findings feed into vulnerability management. A prerequisite for credible internal audits.",
    descriptionDe:
      "Externer Pen-Test mit Fokus auf Crown-Jewels. Findings fließen ins Vuln-Management. Voraussetzung für glaubwürdige interne Audits.",
    isoClause: "A.8.8",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M5-01"],
    targetModuleLink: { module: "isms", route: "/isms/vulnerabilities" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define scope and rules of engagement",
        titleDe: "Scope + Rules of Engagement festlegen",
        description:
          "Which systems, which methods (black/gray/white box), emergency contact, time windows.",
        descriptionDe:
          "Welche Systeme, welche Methoden (Black/Gray/White-Box), Notfallkontakt, Zeitfenster.",
        defaultDurationDays: 3,
      },
      {
        title: "Select and engage the vendor",
        titleDe: "Vendor auswählen + beauftragen",
        description:
          "A BSI-certified penetration tester is preferred. Contract including NDA and liability.",
        descriptionDe:
          "BSI-zertifizierter Pen-Tester bevorzugt. Vertrag inkl. NDA, Haftung.",
        defaultDurationDays: 5,
      },
      {
        title: "Penetration test execution",
        titleDe: "Pen-Test-Durchführung",
        description:
          "Active testing phase. Daily stand-ups in case of critical findings.",
        descriptionDe:
          "Aktive Testphase. Tägliche Stand-ups bei kritischen Findings.",
        defaultDurationDays: 5,
      },
      {
        title: "Import findings into the vulnerability module and treat them",
        titleDe: "Findings ins Vuln-Modul importieren + Treatment",
        description:
          "For each critical/high finding: owner, deadline, measure. Link to the risk register.",
        descriptionDe:
          "Pro Critical/High Finding: Owner, Frist, Maßnahme. Verknüpfung mit Risiko-Register.",
        deliverableType: "evidence",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "Y1-M9-03",
    phaseCode: "check",
    sequence: 18,
    name: "Internal audit wave 1 (50 % of the scope)",
    nameDe: "Internes Audit Welle 1 (50 % des Geltungsbereichs)",
    description:
      "ISO 27001 §9.2 requires internal audits. Wave 1 covers ~50 % of the scope — core processes and the top Annex A controls. Output: audit report with nonconformities (NCs), observations and opportunities for improvement (OFIs).",
    descriptionDe:
      "ISO 27001 §9.2 fordert interne Audits. Welle 1 deckt ~50 % des Scopes ab — Hauptprozesse + Top-Annex-A-Kontrollen. Output: Audit-Bericht mit NCs, Observations, OFI.",
    isoClause: "9.2",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["Y1-M5-01", "Y1-M5-03"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 2,
    subtasks: [
      {
        title: "Prepare the wave 1 audit plan",
        titleDe: "Audit-Plan Welle 1 erstellen",
        description:
          "Audit universe selection (50 % of scope), auditor allocation, dates, checklists.",
        descriptionDe:
          "Audit-Universum-Auswahl (50 % Scope), Auditor-Allokation, Termine, Checklisten.",
        defaultDurationDays: 3,
      },
      {
        title: "Brief the auditors and verify independence",
        titleDe: "Auditoren briefen + Unabhängigkeit prüfen",
        description:
          "Third line or external support. No auditor may also hold a role in the audited areas.",
        descriptionDe:
          "3rd Line oder externe Hilfe. Keine Personalunion mit auditierten Bereichen.",
        defaultDurationDays: 2,
      },
      {
        title: "Audit execution (interviews and sampling)",
        titleDe: "Audit-Durchführung (Interviews + Stichproben)",
        description:
          "For each audit subject: interview, documents, evidence sampling. Keep an audit log.",
        descriptionDe:
          "Pro Auditgegenstand: Interview, Dokumente, Beleg-Stichprobe. Audit-Logbuch führen.",
        defaultDurationDays: 10,
      },
      {
        title: "Prepare the audit report with NCs/OFIs",
        titleDe: "Audit-Bericht mit NCs/OFIs erstellen",
        description:
          "Classification into major/minor NCs, observations and opportunities. Distribution to the auditees.",
        descriptionDe:
          "Kategorisierung Major/Minor NC + Observations + Opportunities. Versendung an Auditees.",
        deliverableType: "evidence",
        defaultDurationDays: 5,
      },
      {
        title: "Agree on NC treatment deadlines",
        titleDe: "NC-Treatment-Termine vereinbaren",
        description:
          "One responsible person and deadline per NC. Populate the NC module.",
        descriptionDe:
          "Pro NC einen Verantwortlichen + Frist. NC-Modul befüllen.",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "Y1-M10-01",
    phaseCode: "check",
    sequence: 19,
    name: "Internal audit wave 2 (full scope)",
    nameDe: "Internes Audit Welle 2 (gesamter Geltungsbereich)",
    description:
      "Wave 2 covers the remaining 50 %. This means the entire scope has been internally audited once before Stage 1. A prerequisite for certification readiness.",
    descriptionDe:
      "Welle 2 deckt restliche 50 % ab. Damit ist der gesamte Scope vor Stage-1 einmal intern auditiert. Voraussetzung für Zertifizierungs-Reife.",
    isoClause: "9.2",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["Y1-M9-03"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 2,
    isMilestone: true,
    subtasks: [
      {
        title: "Prepare the wave 2 audit plan",
        titleDe: "Audit-Plan Welle 2 erstellen",
        description:
          "Remaining scope (50 %), incorporate lessons learned from wave 1.",
        descriptionDe:
          "Verbleibender Scope (50 %), Lessons Learned aus Welle 1 einarbeiten.",
        defaultDurationDays: 3,
      },
      {
        title: "Audit execution for the remaining scope",
        titleDe: "Audit-Durchführung restlicher Scope",
        description:
          "For findings from wave 1, check whether they are systemic.",
        descriptionDe: "Bei Findings aus Welle 1 prüfen, ob systemisch.",
        defaultDurationDays: 12,
      },
      {
        title: "Consolidated audit report Y1",
        titleDe: "Konsolidierter Audit-Bericht Y1",
        description:
          "Merge waves 1 and 2. Assessment: is the ISMS ready for Stage 1?",
        descriptionDe:
          "Welle 1 + 2 zusammenführen. Bewertung: ISMS reif für Stage-1?",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Report to the sponsor and steering committee",
        titleDe: "Bericht an Sponsor + Steering",
        description:
          "Steering committee meeting: decision to register for Stage 1 or to postpone.",
        descriptionDe:
          "Steering-Termin: Beschluss zur Stage-1-Anmeldung oder Verschiebung.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M10-03",
    phaseCode: "check",
    sequence: 20,
    name: "Remediation of wave 1 nonconformities (major nonconformities first)",
    nameDe: "Behebung der Abweichungen Welle 1 (Hauptabweichungen zuerst)",
    description:
      "Major NCs MUST be closed before Stage 1. Minor NCs may remain open with a plan. ISO 27001 §10.1 requires formal corrective actions with root cause analysis.",
    descriptionDe:
      "Major NCs MÜSSEN vor Stage-1 geschlossen sein. Minor NCs können mit Plan offen bleiben. ISO 27001 §10.1 fordert formale Korrekturmaßnahmen mit Root-Cause-Analyse.",
    isoClause: "10.1",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["Y1-M10-01"],
    targetModuleLink: {
      module: "isms",
      route: "/isms/cap",
    },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Perform root cause analysis for major NCs",
        titleDe: "Major NCs root-cause analysieren",
        description:
          "5 Whys or Ishikawa. Separate symptom from cause. Use the NC module.",
        descriptionDe:
          "5-Why oder Ishikawa. Symptom vs. Ursache trennen. NC-Modul nutzen.",
        defaultDurationDays: 5,
      },
      {
        title: "Implement corrective actions for each major NC",
        titleDe: "Korrekturmaßnahmen pro Major NC umsetzen",
        description:
          "For each NC: measure, owner, deadline. Demonstrate effectiveness (no recurrence).",
        descriptionDe:
          "Pro NC: Maßnahme, Owner, Frist. Wirksamkeit nachweisen (kein Re-Auftreten).",
        defaultDurationDays: 18,
        deliverableType: "control",
      },
      {
        title: "Nonconformity closure review",
        titleDe: "NC-Closure-Review",
        description:
          "The auditor (third line) confirms that the NC has been effectively closed and its effectiveness is evidenced.",
        descriptionDe:
          "Auditor (3rd Line) bestätigt: NC effektiv geschlossen, Wirksamkeit belegt.",
        defaultDurationDays: 5,
      },
      {
        title: "Update the NC status in the cockpit",
        titleDe: "NC-Status im Cockpit aktualisieren",
        description: "All major NCs closed, minor NCs documented with a plan.",
        descriptionDe:
          "Alle Major NCs geschlossen, Minor NCs mit Plan dokumentiert.",
        deliverableType: "evidence",
        defaultDurationDays: 2,
      },
    ],
  },

  // ── Act ──
  {
    code: "Y1-M11-02",
    phaseCode: "act",
    sequence: 21,
    name: "Management review",
    nameDe: "Managementbewertung",
    description:
      "ISO 27001 §9.3: mandatory formal meeting with top management. Required content: status of NCs, audit results, control effectiveness, risk situation, resource needs, improvements. The output is minutes with decisions.",
    descriptionDe:
      "ISO 27001 §9.3: Verpflichtendes formales Treffen mit Top-Management. Pflichtinhalte: Status NCs, Audit-Ergebnisse, Wirksamkeit Kontrollen, Risiko-Lage, Ressourcen-Bedarf, Verbesserungen. Output ist Protokoll mit Beschlüssen.",
    isoClause: "9.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M10-01"],
    targetModuleLink: { module: "isms", route: "/isms/reviews" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Prepare inputs (all 9.3 b inputs)",
        titleDe: "Inputs vorbereiten (alle 9.3 b-Inputs)",
        description:
          "Audit reports, NC status, effectiveness, risk situation, stakeholder feedback, opportunities for improvement.",
        descriptionDe:
          "Audit-Reports, NC-Status, Wirksamkeit, Risiko-Lage, Stakeholder-Feedback, Verbesserungschancen.",
        defaultDurationDays: 5,
      },
      {
        title: "Hold the management review meeting",
        titleDe: "Management-Review-Termin durchführen",
        description:
          "Top management, CISO and ISMS manager. ~2 hours. Agenda structured according to the 9.3 inputs/outputs.",
        descriptionDe:
          "GL + CISO + ISMS-Manager. ~2 Stunden. Vorlage strukturiert nach 9.3 Inputs/Outputs.",
        defaultDurationDays: 1,
      },
      {
        title: "Record decisions and outputs",
        titleDe: "Beschlüsse + Outputs protokollieren",
        description:
          "9.3 c) outputs: improvements, changes, resources, decisions. Owner and deadline for each decision.",
        descriptionDe:
          "9.3 c) Outputs: Verbesserungen, Änderungen, Ressourcen, Beschlüsse. Owner + Frist je Beschluss.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Create decisions as steps in the Programme Cockpit",
        titleDe: "Beschlüsse im Programme Cockpit als Steps anlegen",
        description:
          "If improvements follow: add new steps or update the Y2 roadmap.",
        descriptionDe:
          "Falls Verbesserungen folgen: neue Steps oder Y2-Roadmap aktualisieren.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "Y1-M11-03",
    phaseCode: "act",
    sequence: 22,
    name: "Stage 1 audit (external, documentation review)",
    nameDe: "Stage-1-Audit (extern, Dokumentenprüfung)",
    description:
      "Stage 1 reviews the documentation and audit readiness. The auditor examines: SoA, information security policy, risk methodology, risk register, RTP, internal audits, management review. Findings must be known and addressed before Stage 2.",
    descriptionDe:
      "Stage 1 prüft Dokumentenlage und Audit-Bereitschaft. Auditor sieht: SoA, IS-Politik, Risiko-Methodik, Risiko-Register, RTP, interne Audits, Management-Review. Findings = Handlungsbedarf vor Stage 2.",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["Y1-M11-02"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 3,
    isMilestone: true,
    subtasks: [
      {
        title: "Select an accredited certification body",
        titleDe: "Akkreditierte Zertifizierungsstelle auswählen",
        description:
          "DAkkS-accredited certification body. Obtain a quote, fix the Stage 1 date.",
        descriptionDe:
          "DAkkS-akkreditierte Zertifizierungsstelle. Angebot einholen, Stage-1-Termin fixieren.",
        defaultDurationDays: 5,
      },
      {
        title: "Provide the documentation package",
        titleDe: "Dokumenten-Paket bereitstellen",
        description:
          "All mandatory documents in an organized index. Preliminary review by the audit team.",
        descriptionDe:
          "Alle Pflichtdokumente in geordnetem Index. Vorab-Review durch Audit-Team.",
        defaultDurationDays: 4,
      },
      {
        title: "Undergo the Stage 1 audit",
        titleDe: "Stage-1-Audit durchführen lassen",
        description:
          "1-2 days on site or remote. Audit plan from the auditor, site walkthrough, interviews.",
        descriptionDe:
          "1-2 Tage onsite oder remote. Audit-Plan vom Auditor, Vor-Ort-Begehung, Interviews.",
        defaultDurationDays: 2,
      },
      {
        title: "Address Stage 1 findings",
        titleDe: "Stage-1-Findings adressieren",
        description:
          "Plan and deadline for each finding. They must be resolved before Stage 2.",
        descriptionDe:
          "Pro Finding Plan + Frist. Müssen vor Stage 2 abgearbeitet sein.",
        deliverableType: "evidence",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "Y1-M12-01",
    phaseCode: "act",
    sequence: 23,
    name: "Stage 2 audit and certificate issuance",
    nameDe: "Stage-2-Audit und Zertifikatserteilung",
    description:
      "Stage 2 is the effectiveness review — the auditor verifies on site that the ISMS is operated as documented. If successful → certificate (valid for 3 years, annual surveillance audits).",
    descriptionDe:
      "Stage 2 ist die Wirksamkeitsprüfung — Auditor verifiziert vor Ort, dass das ISMS wie dokumentiert gelebt wird. Erfolgreich → Zertifikat (3 Jahre Gültigkeit, jährliche Surveillance-Audits).",
    defaultOwnerRole: "admin",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["Y1-M11-03"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 3,
    isMilestone: true,
    subtasks: [
      {
        title: "Fix the Stage 2 date",
        titleDe: "Stage-2-Termin fixieren",
        description:
          "Ideally 4-6 weeks after Stage 1. Coordinate the auditor's plan.",
        descriptionDe:
          "Optimal 4-6 Wochen nach Stage 1. Auditor-Plan abstimmen.",
        defaultDurationDays: 2,
      },
      {
        title: "Prepare the auditees",
        titleDe: "Auditees vorbereiten",
        description:
          "All interviewed employees know their role and the expected answers. Dry run optional.",
        descriptionDe:
          "Alle interviewten Mitarbeiter wissen Rolle + erwartete Antworten. Probelauf optional.",
        defaultDurationDays: 5,
      },
      {
        title: "Conduct the Stage 2 audit",
        titleDe: "Stage-2-Audit durchführen",
        description:
          "3-5 days on site. The auditor reviews evidence and logs and interviews staff at all levels.",
        descriptionDe:
          "3-5 Tage onsite. Auditor sieht Belege, Logs, Interviews mit allen Levels.",
        defaultDurationDays: 5,
      },
      {
        title: "Address findings (major within 90 days)",
        titleDe: "Findings adressieren (Major innerhalb von 90 Tagen)",
        description:
          "Major NCs prevent certification → close them immediately. Minor NCs within 90 days.",
        descriptionDe:
          "Major NCs verhindern Zertifikat → unmittelbar schließen. Minor NCs binnen 90 Tagen.",
        defaultDurationDays: 6,
      },
      {
        title: "Receive the certificate and communicate publicly",
        titleDe: "Zertifikat erhalten + öffentliche Kommunikation",
        description:
          "Certificate PDF in the documents module. Website and LinkedIn post by marketing.",
        descriptionDe:
          "Zertifikat-PDF im Documents-Modul. Webseite + LinkedIn-Posting durch Marketing.",
        deliverableType: "evidence",
        defaultDurationDays: 3,
      },
    ],
  },
];

// ──────────────────────────────────────────────────────────────
// ISO 27001:2022 Template
// ──────────────────────────────────────────────────────────────

const ISO_27001_TEMPLATE: SeedTemplate = {
  code: "iso27001-2022",
  msType: "isms",
  name: "ISO/IEC 27001:2022 — ISMS implementation",
  nameDe: "ISO/IEC 27001:2022 — ISMS-Einführung",
  description:
    "Guided implementation process for an information security management system according to ISO/IEC 27001:2022, with a risk methodology according to ISO/IEC 27005:2022.",
  descriptionDe:
    "Geführter Einführungsprozess für ein Information Security Management System nach ISO/IEC 27001:2022 mit Risiko-Methodik nach ISO/IEC 27005:2022.",
  version: "1.1",
  frameworkCodes: ["ISO27001:2022", "ISO27005:2022"],
  estimatedDurationDays: 365,
  phases: [
    {
      code: "setup",
      sequence: 0,
      name: "Programme setup",
      nameDe: "Programm-Setup",
      pdcaPhase: "plan",
      defaultDurationDays: 14,
      description: "Top management resolution, charter, PMO, tooling setup.",
      descriptionDe: "GL-Beschluss, Charter, PMO, Tooling-Setup.",
    },
    {
      code: "plan",
      sequence: 1,
      name: "PLAN — Context, policy, risk methodology",
      nameDe: "PLAN — Kontext, Politik, Risiko-Methodik",
      pdcaPhase: "plan",
      defaultDurationDays: 90,
      isGate: true,
      gateCriteria: [
        {
          check: "scope_signed",
          description: "Scope approved by top management",
          descriptionDe: "Geltungsbereich GL-genehmigt",
        },
        {
          check: "policy_published",
          description: "Information security policy v1.0 published",
          descriptionDe: "IS-Politik v1.0 veröffentlicht",
        },
        {
          check: "soa_v0_9",
          description: "Draft SoA v0.9 available",
          descriptionDe: "SoA-Entwurf v0.9 vorliegend",
        },
      ],
    },
    {
      code: "do",
      sequence: 2,
      name: "DO — Implementation of measures",
      nameDe: "DO — Maßnahmen-Umsetzung",
      pdcaPhase: "do",
      defaultDurationDays: 90,
      isGate: true,
      gateCriteria: [
        {
          check: "rtp_60pct",
          description: "RTP ≥ 60 % implemented",
          descriptionDe: "RTP umgesetzt ≥ 60 %",
        },
        {
          check: "awareness_round_1",
          description: "First awareness round completed",
          descriptionDe: "Awareness-Erstrunde abgeschlossen",
        },
      ],
    },
    {
      code: "check",
      sequence: 3,
      name: "CHECK — Audits and effectiveness",
      nameDe: "CHECK — Audits + Wirksamkeit",
      pdcaPhase: "check",
      defaultDurationDays: 90,
      isGate: true,
      gateCriteria: [
        {
          check: "internal_audit_full_scope",
          description: "Internal audit covering the full scope",
          descriptionDe: "Internes Audit über vollständigen Scope",
        },
      ],
    },
    {
      code: "act",
      sequence: 4,
      name: "ACT — Management review and certification",
      nameDe: "ACT — Management-Review + Zertifizierung",
      pdcaPhase: "act",
      defaultDurationDays: 90,
      isGate: true,
      gateCriteria: [
        {
          check: "stage2_passed",
          description: "Stage 2 audit passed, certificate issued",
          descriptionDe: "Stage-2-Audit bestanden, Zertifikat ausgestellt",
        },
      ],
    },
  ],
  steps: ISO_27001_STEPS,
};

// ──────────────────────────────────────────────────────────────
// ISO 22301:2019 — granular steps with subtasks
// ──────────────────────────────────────────────────────────────

const ISO_22301_STEPS: SeedStep[] = [
  {
    code: "BCM-S00",
    phaseCode: "setup",
    sequence: 0,
    name: "Top management commitment + appointment of the BCM manager",
    nameDe: "GL-Commitment + BCM-Manager-Benennung",
    description:
      "A BCMS needs a clear mandate from top management: crisis costs and resilience investments are not intuitive. Without a sponsor, the BCMS fails at the first exercise approval or budget discussion at the latest. Output: charter, appointed BCM manager with a clear mandate, budget for year 1.",
    descriptionDe:
      "BCMS braucht ein deutliches GL-Mandat — Krisenkosten + Resilience-Investitionen sind nicht intuitiv. Ohne Sponsor scheitert das BCMS spätestens bei der ersten Übungsfreigabe oder Budget-Diskussion. Output: Charter, benannter BCM-Manager mit klarem Mandat, Budget Y1.",
    isoClause: "5.1",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    requiredEvidenceCount: 1,
    isMilestone: true,
    targetModuleLink: { module: "documents", route: "/documents" },
    subtasks: [
      {
        title: "Prepare the BCM business case and drivers for top management",
        titleDe: "BCM-Business-Case + Treiber für GL aufbereiten",
        description:
          "Quantify the NIS2 obligation (resilience), customer audit requirements, ICS or cyber insurance requirements, and incidents of the last 24 months. Visualize RTO gaps in critical processes.",
        descriptionDe:
          "NIS2-Pflicht (Resilience), Kunden-Audit-Anforderungen, ICS- bzw. Cyber-Versicherungs-Anforderungen, Vorfälle der letzten 24 Monate quantifizieren. Visualisiere RTO-Lücken bei kritischen Prozessen.",
        defaultOwnerRole: "risk_manager",
        defaultDurationDays: 5,
        deliverableType: "presentation",
      },
      {
        title: "Have the BCM charter signed",
        titleDe: "BCM-Charter unterzeichnen lassen",
        description:
          "Contents: rationale, high-level scope, appointment of the BCM manager, budget for year 1, escalation path to top management for activation decisions (BCP triggers).",
        descriptionDe:
          "Inhalte: Begründung, Scope-Hochlevel, BCM-Manager benennen, Budget Y1, Eskalationspfad zur GL bei Aktivierungs-Entscheidungen (BCP-Auslöser).",
        defaultOwnerRole: "admin",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Formally appoint the BCM manager and deputy",
        titleDe: "BCM-Manager + Stellvertreter formell ernennen",
        description:
          "Written nomination stating the role, reporting line and authority in a crisis (escalation, budget access, external communication).",
        descriptionDe:
          "Schriftliche Nominierung mit Rolle, Berichtsweg, Vollmacht für Krisenfall (Eskalation, Budget-Zugriff, externe Kommunikation).",
        defaultOwnerRole: "admin",
        defaultDurationDays: 4,
        deliverableType: "evidence",
      },
    ],
  },
  {
    code: "BCM-P01",
    phaseCode: "plan",
    sequence: 1,
    name: "BCMS scope + stakeholders",
    nameDe: "BCMS-Scope + Stakeholder",
    description:
      "ISO 22301 §4.2/4.3: Which sites, business units and subsidiaries are within the BCMS scope? Which internal and external parties must be considered in a crisis (authorities, customers, insurers)? Output: scope statement + stakeholder register.",
    descriptionDe:
      "ISO 22301 §4.2/4.3: Welche Standorte, Geschäftsbereiche, Tochtergesellschaften sind im BCMS-Scope? Welche internen + externen Parteien müssen im Krisenfall berücksichtigt werden (Behörden, Kunden, Versicherer)? Output: Scope-Statement + Stakeholder-Register.",
    isoClause: "4.2 / 4.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-S00"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Work out scope options + top management decision",
        titleDe: "Scope-Optionen ausarbeiten + GL-Entscheidung",
        description:
          "Option A (HQ + core IT) / B (HQ + plants + IT) / C (all entities). For each option: effort, audit costs, BC risk reduction.",
        descriptionDe:
          "Variante A (HQ + IT-Kerne) / B (HQ + Werke + IT) / C (alle Entitäten). Pro Variante: Aufwand, Audit-Kosten, BC-Risiko-Reduktion.",
        defaultDurationDays: 5,
      },
      {
        title: "Stakeholder workshop (BC perspective)",
        titleDe: "Stakeholder-Workshop (BC-Perspektive)",
        description:
          "Identify crisis stakeholders: customers with SLA obligations, authorities (BSI, KRITIS reporting obligations), insurers, external auditors, workforce. For each group: expectations + communication channel.",
        descriptionDe:
          "Identifiziere Krisen-Stakeholder: Kunden mit SLA-Pflichten, Behörden (BSI, KRITIS-Meldepflichten), Versicherer, Wirtschaftsprüfer, Belegschaft. Pro Gruppe Erwartungen + Kommunikations-Kanal.",
        defaultDurationDays: 3,
      },
      {
        title: "Write the scope statement + top management approval",
        titleDe: "Scope-Statement schreiben + GL freigeben",
        description:
          "One-page document: sites, business processes (by category), explicit exclusions with justification. Sponsor signature.",
        descriptionDe:
          "Einseitiges Dokument: Standorte, Geschäftsprozesse (kategorisch), explizite Excludes mit Begründung. Sponsor-Unterschrift.",
        deliverableType: "policy",
        defaultDurationDays: 4,
      },
      {
        title: "Record the stakeholder register in the BCMS",
        titleDe: "Stakeholder-Register im BCMS hinterlegen",
        description:
          "Versioned list with expectations, contacts, escalation path. Semi-annual review.",
        descriptionDe:
          "Versionierte Liste mit Erwartungen, Kontakten, Eskalationsweg. Halbjährliche Review.",
        deliverableType: "register",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "BCM-P02",
    phaseCode: "plan",
    sequence: 2,
    name: "BCMS policy",
    nameDe: "BCMS-Politik",
    description:
      "Top-level document signed by top management. Two pages at most. Mandatory contents (§5.2): commitment to resilience, commitment to continual improvement, link to the business strategy, definition of overarching objectives.",
    descriptionDe:
      "Top-Level-Dokument von der GL unterzeichnet. Maximal 2 Seiten. Pflichtinhalte (§5.2): Verpflichtung zur Resilienz, Verpflichtung zur kontinuierlichen Verbesserung, Bezug zur Geschäftsstrategie, Definition übergeordneter Ziele.",
    isoClause: "5.2",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-P01"],
    targetModuleLink: { module: "documents", route: "/policies" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Write policy draft v0.9",
        titleDe: "Politik-Entwurf v0.9 schreiben",
        description:
          "Mandatory contents: commitment to resilience, continual improvement, binding nature for all employees, reference to the crisis management team's authority.",
        descriptionDe:
          "Pflicht-Inhalte: Resilienz-Bekenntnis, kontinuierliche Verbesserung, Verbindlichkeit für alle Mitarbeiter, Verweis auf Krisenstab-Vollmacht.",
        defaultDurationDays: 4,
      },
      {
        title: "Sponsor + legal review",
        titleDe: "Sponsoren- + Legal-Review",
        description:
          "Consistency with the charter, other policies (IS, DPMS) and regulatory requirements (NIS2 resilience).",
        descriptionDe:
          "Konsistenz mit Charter, anderen Politiken (IS, DPMS), regulatorischen Anforderungen (NIS2-Resilienz).",
        defaultDurationDays: 3,
      },
      {
        title: "Top management signature + publication",
        titleDe: "GL-Unterschrift + Veröffentlichung",
        description:
          "Signed PDF in the Documents module, publication on the intranet, mandatory acknowledgment in the HR system.",
        descriptionDe:
          "Signiertes PDF im Documents-Modul, Intranet-Veröffentlichung, Pflicht-Bestätigung im HR-System.",
        deliverableType: "policy",
        defaultDurationDays: 5,
      },
      {
        title: "Communication to all employees",
        titleDe: "Kommunikation an alle Mitarbeiter",
        description:
          "CEO email with a link to the policy + key contents. Addition to the awareness module.",
        descriptionDe:
          "CEO-Mail mit Politik-Link + Kerninhalten. Awareness-Modul-Ergänzung.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "BCM-P03",
    phaseCode: "plan",
    sequence: 3,
    name: "Roles, responsibilities, crisis management team charter",
    nameDe: "Rollen, Verantwortungen, Krisenstab-Charter",
    description:
      "§5.3 requires clear roles + responsibilities. Specific to a BCMS: a crisis management team with authority for activation decisions. A deputy for every role, since crises often strike when key people cannot be reached.",
    descriptionDe:
      "§5.3 verlangt klare Rollen + Verantwortungen. Spezifikum BCMS: Krisenstab (Crisis Management Team) mit Vollmacht für Aktivierungs-Entscheidungen. Pro Rolle Stellvertreter — Krisen treffen oft die nicht erreichbaren Personen.",
    isoClause: "5.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-P02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create the BCMS role inventory",
        titleDe: "BCMS-Rollen-Inventar erstellen",
        description:
          "BCM manager, BCM coordinator per site, crisis management team chair + members, spokesperson (communications), logistics lead, IT recovery lead. Plus deputies.",
        descriptionDe:
          "BCM-Manager, BCM-Koordinator je Standort, Krisenstab-Vorsitz + Mitglieder, Sprecher (Comms), Logistik-Lead, IT-Recovery-Lead. Plus Stellvertreter.",
        defaultDurationDays: 3,
      },
      {
        title: "Write the crisis management team charter",
        titleDe: "Krisenstab-Charter schreiben",
        description:
          "Activation criteria (what counts as a crisis), decision-making powers, escalation to top management, quorum, backup location for crisis management team meetings.",
        descriptionDe:
          "Aktivierungs-Kriterien (was zählt als Krise), Entscheidungsbefugnisse, Eskalation zur GL, Quorum, Backup-Standort des Krisenstab-Treffens.",
        deliverableType: "policy",
        defaultDurationDays: 5,
      },
      {
        title: "RACI matrix for 22301 clauses + BCPs",
        titleDe: "RACI-Matrix für 22301-Klauseln + BCPs",
        description:
          "For each BCMS requirement: R/A/C/I. For each BCP: owner, activator, executing roles.",
        descriptionDe:
          "Pro BCMS-Anforderung: R/A/C/I. Pro BCP: Owner, Aktivierer, ausführende Rollen.",
        deliverableType: "register",
        defaultDurationDays: 4,
      },
      {
        title: "Obtain written nominations",
        titleDe: "Schriftliche Nominierungen einholen",
        description:
          "For each key role: written confirmation of availability + willingness to be reachable 24/7 in a crisis.",
        descriptionDe:
          "Pro Schlüsselrolle: schriftliche Bestätigung Verfügbarkeit + Bereitschaft zur 24/7-Erreichbarkeit im Krisenfall.",
        deliverableType: "evidence",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "BCM-B01",
    phaseCode: "bia",
    sequence: 4,
    name: "Process inventory (critical business processes)",
    nameDe: "Prozess-Inventar (kritische Geschäftsprozesse)",
    description:
      "Prerequisite for the BIA: a complete inventory of all significant business processes. For each process: owner, affected sites, interfaces, dependent IT systems, upstream and downstream suppliers.",
    descriptionDe:
      "Voraussetzung für BIA: vollständiges Inventar aller wesentlichen Geschäftsprozesse. Pro Prozess Owner, betreffende Standorte, Schnittstellen, abhängige IT-Systeme, vor- und nachgelagerte Lieferanten.",
    isoClause: "8.2.2",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["BCM-P02"],
    targetModuleLink: { module: "bpm", route: "/processes" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Consolidate the process map from the BPM module + workshops",
        titleDe: "Prozess-Landkarte aus BPM-Modul + Workshops konsolidieren",
        description:
          "Use existing BPMN process models and fill gaps through workshops. Goal: a complete set of significant business processes.",
        descriptionDe:
          "Vorhandene BPMN-Prozessmodelle nutzen, lückenhafte Bereiche per Workshop ergänzen. Ziel: vollständiges Set wesentlicher Geschäftsprozesse.",
        defaultDurationDays: 7,
      },
      {
        title: "Appoint an owner + deputy for each process",
        titleDe: "Pro Prozess Owner + Stellvertreter benennen",
        description:
          "Clear assignment: the process owner later becomes the main contact for the BIA workshop and BCP development.",
        descriptionDe:
          "Klare Zuteilung — Process Owner ist später Hauptansprechpartner für BIA-Workshop und BCP-Erstellung.",
        defaultDurationDays: 4,
      },
      {
        title: "Capture IT system dependencies",
        titleDe: "IT-System-Abhängigkeiten erfassen",
        description:
          "For each process: which applications, databases and interfaces are critical. Mapping to the asset inventory.",
        descriptionDe:
          "Pro Prozess: welche Apps, welche Datenbanken, welche Schnittstellen sind kritisch. Mapping zum Asset-Inventar.",
        defaultDurationDays: 7,
        deliverableType: "register",
      },
      {
        title: "Capture supplier dependencies",
        titleDe: "Lieferanten-Abhängigkeiten erfassen",
        description:
          "Which external service providers are required for the processes (cloud providers, logistics, outsourcing)? Link to the TPRM register.",
        descriptionDe:
          "Welche externen Dienstleister sind für die Prozesse erforderlich (Cloud-Anbieter, Logistik, Outsourcing)? Verbindung zum TPRM-Register.",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "BCM-B02",
    phaseCode: "bia",
    sequence: 5,
    name: "BIA workshops",
    nameDe: "BIA-Workshops",
    description:
      "Business impact analysis: determine for each process how the damage escalates over time. What financial, regulatory, reputational and operational damage occurs after an outage of 1h/4h/1d/3d/1w/4w? Output: BIA report with an impact heatmap per process.",
    descriptionDe:
      "Business Impact Analysis: pro Prozess Schadens-Eskalation über Zeit ermitteln. Welcher finanzielle, regulatorische, reputative, operative Schaden entsteht nach 1h/4h/1d/3d/1w/4w Ausfall? Output: BIA-Report mit Schaden-Heatmap je Prozess.",
    isoClause: "8.2.2",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["BCM-B01"],
    targetModuleLink: { module: "bcms", route: "/bcms/bia" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the BIA methodology",
        titleDe: "BIA-Methodik festlegen",
        description:
          "Impact scales per dimension (financial in €, regulatory, reputation, operations). Time axis (1h, 4h, 1d, 3d, 1w, 4w). Quantitative wherever possible.",
        descriptionDe:
          "Schadens-Skalen pro Dimension (Finanz €, Regulatorisch, Reputation, Operations). Zeit-Achse (1h, 4h, 1d, 3d, 1w, 4w). Quantitativ wo möglich.",
        defaultDurationDays: 5,
      },
      {
        title: "Train process owners + deputies",
        titleDe: "Process Owners + Stellvertreter trainieren",
        description:
          "1-2h briefing on the methodology. Sample workshop. Only then the actual BIA workshops.",
        descriptionDe:
          "1-2h Briefing zur Methodik. Beispiel-Workshop. Erst danach echte BIA-Workshops.",
        defaultDurationDays: 3,
      },
      {
        title: "BIA workshops per process (1-2h per process)",
        titleDe: "BIA-Workshops je Prozess (1-2h pro Prozess)",
        description:
          "Process owner, supported by representatives from finance, legal and IT. Quantify and document the damage escalation for each time step.",
        descriptionDe:
          "Process Owner + ergänzend: Finanz-Vertreter, Legal-Vertreter, IT. Schadens-Eskalation pro Zeit-Stufe quantifizieren + dokumentieren.",
        defaultDurationDays: 14,
      },
      {
        title: "BIA consolidation + sponsor review",
        titleDe: "BIA-Konsolidierung + Sponsor-Review",
        description:
          "Create a heatmap: processes × time × impact. Identify the most critical processes. Steering committee submission.",
        descriptionDe:
          "Heatmap erstellen: Prozesse × Zeit × Schaden. Top-kritische Prozesse identifizieren. Steering-Vorlage.",
        deliverableType: "evidence",
        defaultDurationDays: 7,
      },
    ],
  },
  {
    code: "BCM-B03",
    phaseCode: "bia",
    sequence: 6,
    name: "Definition of RTO/RPO/MBCO",
    nameDe: "RTO/RPO/MBCO-Festlegung",
    description:
      "Derive from the BIA: recovery time objective (maximum tolerable recovery time), recovery point objective (maximum tolerable data loss), minimum business continuity objective (which minimum level of operations must be maintained). These three values drive the entire strategy + budget.",
    descriptionDe:
      "Aus BIA ableiten: Recovery Time Objective (max. tolerierbare Wiederherstellungszeit), Recovery Point Objective (max. tolerierbarer Datenverlust), Minimum Business Continuity Objective (welcher Mindestbetrieb muss aufrechterhalten werden). Diese drei Werte treiben die gesamte Strategie + Budget.",
    isoClause: "8.2.2 c",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-B02"],
    targetModuleLink: { module: "bcms", route: "/bcms/bia" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "RTO workshop per process",
        titleDe: "RTO-Workshop pro Prozess",
        description:
          "Derive the RTO from the BIA heatmap. Reality check: can it be met at all with the current IT infrastructure?",
        descriptionDe:
          "Aus BIA-Heatmap RTO ableiten. Realismus-Check: kann das mit aktueller IT-Infrastruktur überhaupt gehalten werden?",
        defaultDurationDays: 4,
      },
      {
        title: "RPO workshop per process",
        titleDe: "RPO-Workshop pro Prozess",
        description:
          "How much data loss is tolerable? Drives backup frequency + replication strategy. Differs by data category.",
        descriptionDe:
          "Wie viel Datenverlust ist tolerierbar? Treibt Backup-Frequenz + Replikations-Strategie. Pro Datenkategorie unterschiedlich.",
        defaultDurationDays: 4,
      },
      {
        title: "Define the MBCO",
        titleDe: "MBCO definieren",
        description:
          "Which minimum service levels are critical? E.g. 'emergency hotline 24/7' even during a total IT outage.",
        descriptionDe:
          "Welche Mindest-Service-Level sind kritisch? Z.B. 'Notfall-Hotline 24/7' auch bei totalem IT-Ausfall.",
        defaultDurationDays: 3,
      },
      {
        title: "Top management approval of the RTO/RPO/MBCO values",
        titleDe: "GL-Genehmigung der RTO/RPO/MBCO-Werte",
        description:
          "These values drive the budget. The steering committee must confirm that the values are appropriate + affordable.",
        descriptionDe:
          "Diese Werte steuern Budget. Steering muss bestätigen, dass die Werte angemessen + leistbar sind.",
        deliverableType: "policy",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "BCM-B04",
    phaseCode: "bia",
    sequence: 7,
    name: "BC risk assessment",
    nameDe: "BC-Risikobeurteilung",
    description:
      "§8.2.3 Threat and vulnerability analysis for the critical processes: what can go wrong? Power failure, IT outage, cyberattack, pandemic, staff shortage, supplier failure, site unavailability. For each scenario: likelihood + expected impact.",
    descriptionDe:
      "§8.2.3 Bedrohungs- und Schwachstellen-Analyse für die kritischen Prozesse: was kann schiefgehen? Strom-Ausfall, IT-Outage, Cyber-Angriff, Pandemie, Personal-Engpass, Lieferanten-Ausfall, Standort-Unverfügbarkeit. Pro Szenario Wahrscheinlichkeit + erwarteter Impact.",
    isoClause: "8.2.3",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-B02"],
    targetModuleLink: { module: "erm", route: "/risks" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Select + extend the scenario catalog",
        titleDe: "Szenario-Katalog auswählen + ergänzen",
        description:
          "Standard scenarios (BSI emergency scenarios, industry-typical ones). Plus organization-specific ones (e.g. customs strike, OT compromise). At least 8-12 scenarios.",
        descriptionDe:
          "Standardszenarien (BSI-Notfallszenarien, branchentypische). Plus org-spezifische (z.B. Zoll-Streik, OT-Kompromittierung). Mind. 8-12 Szenarien.",
        defaultDurationDays: 4,
      },
      {
        title: "Assess likelihood + impact for each scenario",
        titleDe: "Pro Szenario Wahrscheinlichkeit + Impact bewerten",
        description:
          "Use the ERM/ISMS methodology where available. Consistency with the organization's risk methodology.",
        descriptionDe:
          "Methodik aus ERM/ISMS nutzen wo vorhanden. Konsistenz mit Risiko-Methodik der Org.",
        defaultDurationDays: 7,
      },
      {
        title: "Prioritize the top scenarios",
        titleDe: "Top-Szenarien priorisieren",
        description:
          "Sort by risk score. The top 5 are addressed in the strategy + exercise plan.",
        descriptionDe:
          "Nach Risk-Score sortieren. Top-5 werden in Strategie + Übungs-Plan adressiert.",
        defaultDurationDays: 2,
      },
      {
        title: "Synchronization with the ERM risk register",
        titleDe: "Synchronisation mit ERM-Risiko-Register",
        description:
          "Enter the top BC scenarios as ERM risks (cross-module linking).",
        descriptionDe:
          "Top-BC-Szenarien als ERM-Risiken eintragen (Cross-Modul-Verlinkung).",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "BCM-D01",
    phaseCode: "do",
    sequence: 8,
    name: "Resilience strategies for each critical process",
    nameDe: "Resilience-Strategien je kritischem Prozess",
    description:
      "§8.3 For each critical process: which strategy meets the RTO/RPO? Options: redundancy (geo-redundant, hot standby), outsourcing (backup provider), manual workaround (paper-based fallback), acceptance (accept the outage until recovery). The strategy determines investment + costs.",
    descriptionDe:
      "§8.3 Pro kritischem Prozess: welche Strategie hält RTO/RPO ein? Optionen: Redundanz (Geo-redundant, Hot-Standby), Outsourcing (Backup-Provider), manuelle Notlösung (Papier-Workaround), Verzicht (akzeptieren bis Recovery). Strategie definiert Investition + Kosten.",
    isoClause: "8.3",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["BCM-B03"],
    targetModuleLink: { module: "bcms", route: "/bcms/strategies" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Work out strategy options for each critical process",
        titleDe: "Strategie-Optionen je kritischem Prozess ausarbeiten",
        description:
          "For each top process, 2-3 strategy options with effort + residual risk. Sponsor decision.",
        descriptionDe:
          "Pro Top-Prozess 2-3 Strategie-Varianten mit Aufwand + Restrisiko. Sponsor-Entscheidung.",
        defaultDurationDays: 14,
      },
      {
        title: "Quantify resource requirements",
        titleDe: "Ressourcen-Anforderungen quantifizieren",
        description:
          "Staff, IT infrastructure, sites, third parties, for each strategy. Budget planning.",
        descriptionDe:
          "Personal, IT-Infrastruktur, Standorte, Drittparteien — pro Strategie. Budget-Einplanung.",
        defaultDurationDays: 7,
      },
      {
        title: "Document + approve the strategies",
        titleDe: "Strategien dokumentieren + freigeben",
        description:
          "For each process: selected strategy + rationale + top management approval. Record it in the Strategies module.",
        descriptionDe:
          "Pro Prozess: gewählte Strategie + Begründung + GL-Freigabe. In Strategies-Modul hinterlegen.",
        deliverableType: "register",
        defaultDurationDays: 5,
      },
      {
        title: "Procurement/implementation planning",
        titleDe: "Beschaffungs-/Implementierungs-Planung",
        description:
          "Where new tools/infrastructure are required: procurement plan, vendor selection, implementation timeline.",
        descriptionDe:
          "Wo neue Tools/Infrastruktur erforderlich: Beschaffungsplan, Vendor-Selection, Implementierungs-Timeline.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "BCM-D02",
    phaseCode: "do",
    sequence: 9,
    name: "Business Continuity Plans (BCPs)",
    nameDe: "Business-Continuity-Pläne (BCPs)",
    description:
      "§8.4 One concrete, executable BCP per strategy. Contents: trigger, activation thresholds, step-by-step instructions, required resources, escalation path, recovery steps. BCPs are the working instructions in a crisis and must be executable without a call to the CEO.",
    descriptionDe:
      "§8.4 Pro Strategie ein konkreter, ausführbarer BCP. Inhalt: Auslöser, Aktivierungs-Schwellen, Schritt-für-Schritt-Anweisungen, benötigte Ressourcen, Eskalations-Pfad, Wiederherstellungs-Schritte. BCPs sind die Arbeits-Anweisungen im Krisenfall — müssen ohne CEO-Anruf ausführbar sein.",
    isoClause: "8.4",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["BCM-D01"],
    targetModuleLink: { module: "bcms", route: "/bcms/plans" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Standardize the BCP template",
        titleDe: "BCP-Vorlage standardisieren",
        description:
          "Uniform template: header (trigger, owner, activation authority), activation steps, recovery steps, roles, contacts, appendix (tools/scripts).",
        descriptionDe:
          "Einheitliches Template: Header (Trigger, Owner, Aktivierungs-Authority), Aktivierungs-Schritte, Recovery-Schritte, Rollen, Kontakte, Anhang (Tools/Skripte).",
        defaultDurationDays: 7,
      },
      {
        title: "Write BCPs for each critical process",
        titleDe: "BCPs pro kritischem Prozess schreiben",
        description:
          "Process owner, supported by the BCM manager. Every step clear + executable. Stress-test how understandable it is.",
        descriptionDe:
          "Process Owner mit Unterstützung BCM-Manager. Jeder Schritt klar + ausführbar. Stress-Testing der Verständlichkeit.",
        defaultDurationDays: 30,
        deliverableType: "policy",
      },
      {
        title: "Cross-review of all BCPs",
        titleDe: "Cross-Review aller BCPs",
        description:
          "Identify inconsistencies, gaps and conflicts between BCPs (e.g. two BCPs requiring the same standby server).",
        descriptionDe:
          "Konsistenz, Gaps, Konflikte zwischen BCPs (z.B. zwei BCPs verlangen denselben Standby-Server) identifizieren.",
        defaultDurationDays: 10,
      },
      {
        title: "BCM manager + sponsor approval",
        titleDe: "BCM-Manager + Sponsor-Freigabe",
        description:
          "Formal approval. Version the BCPs + record them in the BCMS module.",
        descriptionDe:
          "Formelle Approval. BCPs versionieren + im BCMS-Modul hinterlegen.",
        deliverableType: "evidence",
        defaultDurationDays: 7,
      },
    ],
  },
  {
    code: "BCM-D03",
    phaseCode: "do",
    sequence: 10,
    name: "Crisis call trees + crisis team activation procedure",
    nameDe: "Krisen-Kontaktbäume + Krisenstab-Aktivierungs-Verfahren",
    description:
      "§8.4.2 Who calls whom, and when? In a crisis you lose hours if reachability has not been clarified in advance. Output: call tree with primary + backup numbers, activation procedure with escalation levels, out-of-band communication channels.",
    descriptionDe:
      "§8.4.2 Wer ruft wen wann an? Im Krisenfall verlierst du Stunden, wenn die Erreichbarkeit nicht vorgeklärt ist. Output: Kontaktbaum mit primären + Backup-Nummern, Aktivierungs-Verfahren mit Eskalationsstufen, Out-of-Band-Kommunikationskanäle.",
    isoClause: "8.4.2",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-D02"],
    targetModuleLink: { module: "bcms", route: "/bcms/crisis" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define the call tree hierarchy",
        titleDe: "Kontaktbaum-Hierarchie definieren",
        description:
          "Callers + people to be called for each level. Backup numbers (private). Out-of-band channels (Signal, phone — not corporate email).",
        descriptionDe:
          "Pro Stufe Anrufer + Anzurufende. Backup-Nummern (privat). Out-of-Band (Signal, Telefon — nicht Firmen-Mail).",
        defaultDurationDays: 4,
        deliverableType: "register",
      },
      {
        title: "Document the crisis team activation procedure",
        titleDe: "Krisenstab-Aktivierungs-Verfahren dokumentieren",
        description:
          "Which thresholds trigger which level (Yellow/Orange/Red Alert)? Who has activation authority? How quickly must the crisis team convene?",
        descriptionDe:
          "Welche Schwellen lösen welche Stufe aus (Yellow/Orange/Red Alert)? Wer hat Aktivierungs-Authority? Wie schnell muss der Krisenstab tagen?",
        defaultDurationDays: 4,
      },
      {
        title: "Procure emergency communication tools",
        titleDe: "Notfall-Kommunikations-Tools beschaffen",
        description:
          "Mass alerting tool (e.g. Everbridge, FACT24), out-of-band conferencing solution. Tests during onboarding.",
        descriptionDe:
          "Mass-Alerting-Tool (z.B. Everbridge, FACT24), Out-of-Band-Konferenz-Lösung. Tests beim Onboarding.",
        defaultDurationDays: 5,
      },
      {
        title: "Quarterly contact test",
        titleDe: "Quartalsweiser Kontakt-Test",
        description:
          "Test assignment + reachability. Keeping the data current is an ongoing task.",
        descriptionDe:
          "Zugehörigkeit + Erreichbarkeit testen. Datenpflege ist Dauer-Aufgabe.",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "BCM-D04",
    phaseCode: "do",
    sequence: 11,
    name: "BCP training for key roles",
    nameDe: "BCP-Schulung Schlüsselrollen",
    description:
      "§7.2 Key roles must not just read BCPs but internalize them. Training with practical exercises. In a crisis nobody reads 30-page PDFs — the knowledge must be at hand.",
    descriptionDe:
      "§7.2 Schlüsselrollen müssen BCPs nicht nur lesen, sondern verinnerlichen. Schulung mit praktischen Übungen. Im Krisenfall liest niemand 30-Seiten-PDFs — Wissen muss präsent sein.",
    isoClause: "7.2",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["BCM-D02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create the training curriculum",
        titleDe: "Schulungs-Curriculum erstellen",
        description:
          "For each role: what does the person need to know? BCM fundamentals + specific BCP steps. ~2-4h per training session.",
        descriptionDe:
          "Pro Rolle was muss der Mensch wissen? BCM-Grundlagen + spezifische BCP-Schritte. ~2-4h pro Schulung.",
        defaultDurationDays: 7,
      },
      {
        title: "Training for all crisis team members",
        titleDe: "Schulungen für alle Krisenstab-Mitglieder",
        description: "Including deputies. Document attendance. Q&A session.",
        descriptionDe:
          "Inkl. Stellvertreter. Teilnahme dokumentieren. Q&A-Phase.",
        deliverableType: "evidence",
        defaultDurationDays: 14,
      },
      {
        title: "Create quick reference cards for crisis situations",
        titleDe: "Quick-Reference-Cards für Krisensituationen erstellen",
        description:
          "One-page summary per BCP. Laminated + at fixed locations + on smartphones.",
        descriptionDe:
          "1-Seiten-Zusammenfassung pro BCP. Laminiert + an festen Plätzen + auf Smartphones.",
        defaultDurationDays: 5,
      },
      {
        title: "Awareness for the entire workforce",
        titleDe: "Awareness für gesamte Belegschaft",
        description:
          "What to do in case of fire, a cyber incident, an IT outage? Short modules in the awareness tool.",
        descriptionDe:
          "Was tun bei Brand, Cyber-Vorfall, IT-Ausfall? Kurze Module im Awareness-Tool.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "BCM-C01",
    phaseCode: "check",
    sequence: 12,
    name: "Tabletop exercise wave 1 (≥ 2 plans)",
    nameDe: "Tabletop-Übung Welle 1 (≥ 2 Pläne)",
    description:
      "§8.5 First validation of the BCPs around the table — no operational pressure, focus on conceptual weaknesses. Walk through at least 2 BCPs. Output: lessons learned + BCP corrections.",
    descriptionDe:
      "§8.5 Erste Validierung der BCPs am Tisch — kein operativer Druck, Fokus auf Konzept-Schwächen. Mindestens 2 BCPs durchspielen. Output: Lessons Learned + BCP-Korrekturen.",
    isoClause: "8.5",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-D02"],
    targetModuleLink: { module: "bcms", route: "/bcms/exercises" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Select scenarios for the tabletop",
        titleDe: "Szenarien für Tabletop auswählen",
        description:
          "Select top scenarios from the BC risk assessment. Realistic enough to spark discussion.",
        descriptionDe:
          "Aus BC-Risiko-Beurteilung Top-Szenarien auswählen. Realistisch genug, um Diskussion auszulösen.",
        defaultDurationDays: 3,
      },
      {
        title: "Conduct the tabletop exercise (3-4h)",
        titleDe: "Tabletop-Übung durchführen (3-4h)",
        description:
          "Crisis team + relevant process owners + observers. A facilitator guides through the escalation levels. Discussion at each level: what would we do?",
        descriptionDe:
          "Krisenstab + relevante Process Owner + Beobachter. Moderator führt durch Eskalations-Stufen. Pro Stufe Diskussion: was würden wir tun?",
        defaultDurationDays: 1,
      },
      {
        title: "Create the lessons learned report",
        titleDe: "Lessons-Learned-Bericht erstellen",
        description:
          "What worked well, what did not. Concrete improvement proposals with owner + deadline.",
        descriptionDe:
          "Was funktionierte gut, was nicht. Konkrete Verbesserungs-Vorschläge mit Owner + Frist.",
        deliverableType: "evidence",
        defaultDurationDays: 5,
      },
      {
        title: "BCP updates based on lessons learned",
        titleDe: "BCP-Updates basierend auf Lessons Learned",
        description:
          "Close the gaps identified in the BCPs. Document versioning.",
        descriptionDe:
          "Identifizierte Lücken in den BCPs schließen. Versionierung dokumentieren.",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "BCM-C02",
    phaseCode: "check",
    sequence: 13,
    name: "Functional exercise (at least 1 BCP, live)",
    nameDe: "Funktionsübung (mind. 1 BCP, real)",
    description:
      "§8.5 Live test: the BCP is actually executed. Failover of the IT system, activation of the emergency hotline, restore from backup. Output: robust evidence that the strategy works under real conditions.",
    descriptionDe:
      "§8.5 Realer Test: BCP wird tatsächlich ausgeführt. Failover des IT-Systems, Aktivierung der Notfall-Hotline, Restore aus Backup. Output: belastbarer Nachweis, dass die Strategie unter Realbedingungen funktioniert.",
    isoClause: "8.5",
    defaultOwnerRole: "process_owner",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["BCM-C01"],
    targetModuleLink: { module: "bcms", route: "/bcms/exercises" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the exercise scenario + scope",
        titleDe: "Übungs-Szenario + Scope definieren",
        description:
          "Which BCP will be tested live? Which components are in scope (e.g. IT failover only, not communications)? Minimize risks.",
        descriptionDe:
          "Welcher BCP wird real getestet? Welche Komponenten sind in scope (z.B. nur IT-Failover, nicht Comms)? Risiken minimieren.",
        defaultDurationDays: 5,
      },
      {
        title: "Preparation + safety setup",
        titleDe: "Vorbereitung + Sicherheits-Setup",
        description:
          "Rollback plan, off-hours slot where possible, inform stakeholders, define an emergency stop mechanism.",
        descriptionDe:
          "Rollback-Plan, Off-Hours-Termin wo möglich, Stakeholder informieren, Notfall-Stop-Mechanismus definieren.",
        defaultDurationDays: 7,
      },
      {
        title: "Conduct + document the functional exercise",
        titleDe: "Funktionsübung durchführen + dokumentieren",
        description:
          "Real test. Timestamp for each step. Observers record difficulties. Measure RTO + RPO.",
        descriptionDe:
          "Echter Test. Zeit-Stempel pro Schritt. Beobachter halten Schwierigkeiten fest. RTO + RPO messen.",
        deliverableType: "evidence",
        defaultDurationDays: 1,
      },
      {
        title: "Functional test report + corrections",
        titleDe: "Funktionstest-Bericht + Korrekturen",
        description:
          "Were RTO/RPO met? What had to be improvised? Corrections + deadline + owner.",
        descriptionDe:
          "Wurde RTO/RPO eingehalten? Was musste improvisiert werden? Korrekturen + Frist + Owner.",
        deliverableType: "evidence",
        defaultDurationDays: 7,
      },
    ],
  },
  {
    code: "BCM-C03",
    phaseCode: "check",
    sequence: 14,
    name: "BCMS internal audit",
    nameDe: "Internes Audit BCMS",
    description:
      "§9.2 Internal audit of BCMS conformity: policy in place + lived, BIA + strategies documented, BCPs current, exercises conducted. Prerequisite for the Stage 1/2 audit.",
    descriptionDe:
      "§9.2 Internes Audit der BCMS-Konformität: Politik vorhanden + gelebt, BIA + Strategien dokumentiert, BCPs aktuell, Übungen durchgeführt. Voraussetzung für Stage-1/2-Audit.",
    isoClause: "9.2",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["BCM-C02"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create the audit plan + checklists",
        titleDe: "Audit-Plan + Checklisten erstellen",
        description:
          "An audit question for each 22301 clause. Sampling logic for BCPs. Document inventory as preparation.",
        descriptionDe:
          "Pro 22301-Klausel Audit-Frage. Stichproben-Logik für BCPs. Dokumenten-Inventar als Vorbereitung.",
        defaultDurationDays: 4,
      },
      {
        title: "Brief auditors + verify independence",
        titleDe: "Auditoren briefen + Unabhängigkeit prüfen",
        description:
          "3rd line or external support — no dual role with the BCM manager.",
        descriptionDe:
          "3rd Line oder externe Hilfe — keine Personalunion mit BCM-Manager.",
        defaultDurationDays: 2,
      },
      {
        title: "Audit execution",
        titleDe: "Audit-Durchführung",
        description:
          "Interviews with the crisis team, process owners, sponsor. Evidence sampling (BCP currency, exercise reports, training records).",
        descriptionDe:
          "Interviews mit Krisenstab, Process Owners, Sponsor. Beleg-Stichproben (BCP-Aktualität, Übungs-Reports, Schulungs-Nachweise).",
        defaultDurationDays: 10,
      },
      {
        title: "Audit report + NC treatment plan",
        titleDe: "Audit-Bericht + NC-Treatment-Plan",
        description:
          "Categorize NCs (major/minor) + owner + deadline. Populate the NC module.",
        descriptionDe:
          "NCs kategorisieren (Major/Minor) + Owner + Frist. NC-Modul befüllen.",
        deliverableType: "evidence",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "BCM-A01",
    phaseCode: "act",
    sequence: 15,
    name: "BCMS management review",
    nameDe: "Management-Review BCMS",
    description:
      "§9.3 Mandatory management review based on the 22301 inputs: audit results, BIA updates, exercise findings, risk situation, resource needs, improvements. Output: decisions + resource allocation.",
    descriptionDe:
      "§9.3 Verpflichtendes Management-Review nach 22301-Inputs: Audit-Ergebnisse, BIA-Updates, Übungs-Erkenntnisse, Risiko-Lage, Ressourcen-Bedarf, Verbesserungen. Output: Beschlüsse + Ressourcen-Allokation.",
    isoClause: "9.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-C03"],
    targetModuleLink: { module: "isms", route: "/isms/reviews" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Compile the inputs",
        titleDe: "Inputs zusammenstellen",
        description:
          "Audit report, NC status, exercise reports, BIA updates, BC risk situation, stakeholder feedback. ~30 slides max.",
        descriptionDe:
          "Audit-Bericht, NC-Status, Übungs-Reports, BIA-Updates, BC-Risiko-Lage, Stakeholder-Feedback. ~30 Folien max.",
        defaultDurationDays: 5,
      },
      {
        title: "Management review meeting (2h)",
        titleDe: "Management-Review-Termin (2h)",
        description:
          "Top management + BCM manager + head of IT + sponsor. Structured by the 9.3 inputs/outputs.",
        descriptionDe:
          "GL + BCM-Manager + IT-Leitung + Sponsor. Strukturiert nach 9.3 Inputs/Outputs.",
        defaultDurationDays: 1,
      },
      {
        title: "Record decisions + outputs",
        titleDe: "Beschlüsse + Outputs protokollieren",
        description:
          "9.3 c) outputs: improvements, changes, resources, decisions. Owner + deadline for each decision.",
        descriptionDe:
          "9.3 c) Outputs: Verbesserungen, Änderungen, Ressourcen, Beschlüsse. Owner + Frist je Beschluss.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Decisions as new steps in the Programme Cockpit",
        titleDe: "Beschlüsse als neue Steps im Programme Cockpit",
        description: "Improvements become Y2 roadmap items. Ensure tracking.",
        descriptionDe:
          "Verbesserungen werden zu Y2-Roadmap-Items. Tracking sicherstellen.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "BCM-A02",
    phaseCode: "act",
    sequence: 16,
    name: "Stage 1 + Stage 2 audit (BCMS certification)",
    nameDe: "Stage-1 + Stage-2 Audit (BCMS-Zertifizierung)",
    description:
      "External certification audits. Stage 1: document review + audit readiness. Stage 2: on-site effectiveness review. Successful → ISO 22301 certificate (3 years, annual surveillance).",
    descriptionDe:
      "Externe Zertifizierungs-Audits. Stage 1: Dokumenten-Prüfung + Audit-Bereitschaft. Stage 2: Wirksamkeits-Prüfung vor Ort. Erfolgreich → ISO 22301-Zertifikat (3 Jahre, jährliche Surveillance).",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["BCM-A01"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 3,
    isMilestone: true,
    subtasks: [
      {
        title: "Select an accredited certification body",
        titleDe: "Akkreditierte Zertifizierungsstelle auswählen",
        description:
          "DAkkS-accredited certification body. Obtain a quote, fix the Stage 1 date.",
        descriptionDe:
          "DAkkS-akkreditierte Zertifizierungsstelle. Angebot, Stage-1-Termin fixieren.",
        defaultDurationDays: 7,
      },
      {
        title: "Document package + complete Stage 1",
        titleDe: "Dokumenten-Paket + Stage-1 durchlaufen",
        description:
          "Provide the mandatory documents (policy, scope, BIA, strategies, BCPs, exercise reports, audit reports, management review). Stage 1 on-site/remote.",
        descriptionDe:
          "Pflicht-Dokumente bereitstellen (Politik, Scope, BIA, Strategien, BCPs, Übungs-Reports, Audit-Reports, Management-Review). Stage 1 onsite/remote.",
        defaultDurationDays: 7,
      },
      {
        title: "Address Stage 1 findings",
        titleDe: "Stage-1-Findings adressieren",
        description:
          "Plan + deadline for each finding. Must be resolved before Stage 2.",
        descriptionDe:
          "Pro Finding Plan + Frist. Müssen vor Stage 2 abgearbeitet sein.",
        deliverableType: "evidence",
        defaultDurationDays: 7,
      },
      {
        title: "Undergo the Stage 2 audit",
        titleDe: "Stage-2-Audit durchführen lassen",
        description:
          "3-5 days on-site. The auditor assesses effectiveness on site, interviews across the organization.",
        descriptionDe:
          "3-5 Tage onsite. Auditor sieht Wirksamkeit vor Ort, Interviews quer durch Org.",
        defaultDurationDays: 5,
      },
      {
        title: "Receive the certificate + communication",
        titleDe: "Zertifikat erhalten + Kommunikation",
        description:
          "Certificate PDF in the Documents module. Customer communication, press release if applicable.",
        descriptionDe:
          "Zertifikat-PDF im Documents-Modul. Kunden-Kommunikation, ggf. Pressemitteilung.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "BCM-A03",
    phaseCode: "act",
    sequence: 17,
    name: "Lessons learned + Y2 exercise plan",
    nameDe: "Lessons Learned + Y2-Übungs-Plan",
    description:
      "§10.1 Continual improvement: evaluation of the first cycle, Y2 roadmap with exercise plan (at least 2 tabletops + 1 functional exercise + 1 emergency stress test per year recommended).",
    descriptionDe:
      "§10.1 Kontinuierliche Verbesserung: Auswertung des ersten Zyklus, Y2-Roadmap mit Übungs-Plan (mind. 2 Tabletops + 1 Funktion + 1 Notfall-Stresstest pro Jahr empfohlen).",
    isoClause: "10.1",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["BCM-A02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Lessons learned workshop with the crisis team",
        titleDe: "Lessons-Learned-Workshop mit Krisenstab",
        description:
          "What went well in the Y1 BCMS build-out, what went badly? Methodology + tooling + communication.",
        descriptionDe:
          "Was lief im Y1-BCMS-Aufbau gut, was schlecht? Methodik + Tooling + Kommunikation.",
        defaultDurationDays: 3,
      },
      {
        title: "Create the Y2 exercise plan",
        titleDe: "Y2-Übungs-Plan erstellen",
        description:
          "Dates, scenarios, scope. At least quarterly tabletops + an annual functional exercise.",
        descriptionDe:
          "Termine, Szenarien, Scope. Mind. quartalsweise Tabletops + jährliche Funktionsübung.",
        deliverableType: "policy",
        defaultDurationDays: 5,
      },
      {
        title: "Y2 roadmap with improvements",
        titleDe: "Y2-Roadmap mit Verbesserungen",
        description:
          "Strategy refinements, investments, BCP extensions, staff build-up.",
        descriptionDe:
          "Strategie-Verfeinerungen, Investitionen, BCP-Erweiterungen, Personal-Aufbau.",
        defaultDurationDays: 4,
      },
      {
        title: "Submit the Y2 budget to the sponsor",
        titleDe: "Y2-Budget bei Sponsor einreichen",
        description:
          "Quantified budget for the following year based on the Y2 roadmap.",
        descriptionDe:
          "Quantifiziertes Budget für Folge-Jahr basierend auf Y2-Roadmap.",
        defaultDurationDays: 2,
      },
    ],
  },
];

const ISO_22301_TEMPLATE: SeedTemplate = {
  code: "iso22301-2019",
  msType: "bcms",
  name: "ISO 22301:2019 — BCMS implementation",
  nameDe: "ISO 22301:2019 — BCMS-Einführung",
  description:
    "Guided implementation process for a business continuity management system according to ISO 22301:2019.",
  descriptionDe:
    "Geführter Einführungsprozess für ein Business Continuity Management System nach ISO 22301:2019.",
  version: "1.1",
  frameworkCodes: ["ISO22301:2019"],
  estimatedDurationDays: 300,
  phases: [
    {
      code: "setup",
      sequence: 0,
      name: "Programme setup",
      nameDe: "Programm-Setup",
      pdcaPhase: "plan",
      defaultDurationDays: 14,
    },
    {
      code: "plan",
      sequence: 1,
      name: "PLAN — Context + BCMS policy",
      nameDe: "PLAN — Kontext + BCMS-Politik",
      pdcaPhase: "plan",
      defaultDurationDays: 60,
    },
    {
      code: "bia",
      sequence: 2,
      name: "BIA + risk",
      nameDe: "BIA + Risiko",
      pdcaPhase: "plan",
      defaultDurationDays: 60,
    },
    {
      code: "do",
      sequence: 3,
      name: "DO — Strategies + plans",
      nameDe: "DO — Strategien + Pläne",
      pdcaPhase: "do",
      defaultDurationDays: 90,
    },
    {
      code: "check",
      sequence: 4,
      name: "CHECK — Exercises + audit",
      nameDe: "CHECK — Übungen + Audit",
      pdcaPhase: "check",
      defaultDurationDays: 60,
    },
    {
      code: "act",
      sequence: 5,
      name: "ACT — Review + certification",
      nameDe: "ACT — Review + Zertifizierung",
      pdcaPhase: "act",
      defaultDurationDays: 30,
    },
  ],
  steps: ISO_22301_STEPS,
};

// ──────────────────────────────────────────────────────────────
// GDPR (DPMS) — granular steps with subtasks
// ──────────────────────────────────────────────────────────────

const GDPR_STEPS: SeedStep[] = [
  {
    code: "DP-S00",
    phaseCode: "setup",
    sequence: 0,
    name: "Appoint DPO + charter",
    nameDe: "DPO benennen + Charter",
    description:
      "GDPR Art. 37: Appointing a DPO is mandatory if the core activities consist of regular and systematic monitoring or processing of special categories of data. Even without a legal obligation, a designated person responsible for data protection is essential. Output: written DPO appointment + charter covering mandate, independence and resource commitment.",
    descriptionDe:
      "GDPR Art. 37: Pflicht zur DPO-Benennung, wenn die Kerntätigkeit in regelmäßiger systematischer Beobachtung oder Verarbeitung sensibler Daten besteht. Auch ohne Pflicht ist ein benannter Datenschutz-Verantwortlicher essentiell. Output: schriftliche DPO-Benennung + Charter mit Mandat, Unabhängigkeit, Ressourcen-Zusage.",
    isoClause: "GDPR Art. 37",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    requiredEvidenceCount: 1,
    isMilestone: true,
    targetModuleLink: { module: "documents", route: "/documents" },
    subtasks: [
      {
        title: "Assess and document the DPO obligation",
        titleDe: "DPO-Pflicht prüfen + dokumentieren",
        description:
          "Check Art. 37(1): public authority, core monitoring activities, special categories of data. If mandatory: record the justification in the obligations register. If voluntary: document the decision.",
        descriptionDe:
          "Art. 37 Abs. 1 abklopfen: öffentliche Stelle, Kern-Beobachtung, sensible Daten. Bei Pflicht: Begründung im Pflichten-Register. Bei Freiwilligkeit: Beschluss dokumentieren.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 3,
      },
      {
        title: "Appoint the DPO (internal or external)",
        titleDe: "DPO ernennen (intern oder extern)",
        description:
          "Written appointment, deputy, guarantee of independence, direct reporting line to top management. Notify the supervisory authority of the contact details.",
        descriptionDe:
          "Schriftliche Benennung, Stellvertretung, Unabhängigkeits-Garantie, Direkt-Reporting an oberste Leitung. Kontaktdaten an Aufsichtsbehörde melden.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 7,
        deliverableType: "evidence",
      },
      {
        title: "Write the DPO charter",
        titleDe: "DPO-Charter schreiben",
        description:
          "Mandate, tasks (Art. 39), resource commitment (budget, tools, training time), escalation to top management in case of conflicts.",
        descriptionDe:
          "Mandat, Aufgaben (Art. 39), Ressourcen-Zusage (Budget, Werkzeuge, Schulungs-Zeit), Eskalation an GL bei Konflikten.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 4,
        deliverableType: "policy",
      },
    ],
  },
  {
    code: "DP-P01",
    phaseCode: "plan",
    sequence: 1,
    name: "Data protection policy + privacy notice",
    nameDe: "Datenschutz-Politik + Privacy-Notice",
    description:
      "Two central documents: (1) an internal data protection policy binding on all employees, (2) an external privacy notice (Art. 13/14) for data subjects. The privacy notice is linked prominently on the website and available at every point of data collection.",
    descriptionDe:
      "Zwei zentrale Dokumente: (1) interne Datenschutz-Politik mit Verbindlichkeit für alle Mitarbeiter, (2) externe Privacy-Notice (Art. 13/14) für betroffene Personen. Privacy-Notice ist auf der Website zentral verlinkt + bei jedem Datenerhebungs-Punkt verfügbar.",
    isoClause: "GDPR Art. 13/14",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["DP-S00"],
    targetModuleLink: { module: "documents", route: "/policies" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Write the internal data protection policy",
        titleDe: "Interne Datenschutz-Politik schreiben",
        description:
          "Scope, principles (Art. 5), responsibilities, sanctions for violations. Binding on all employees + processors.",
        descriptionDe:
          "Geltungsbereich, Grundsätze (Art. 5), Verantwortlichkeiten, Sanktionen bei Verstoß. Verbindlich für alle Mitarbeiter + Auftragsverarbeiter.",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Write the privacy notice (Art. 13) for web/apps",
        titleDe: "Privacy-Notice (Art. 13) für Web/Apps schreiben",
        description:
          "Mandatory content: controller, purposes, legal bases, recipients, retention period, data subject rights, right to lodge a complaint. Plain language.",
        descriptionDe:
          "Pflicht-Inhalte: Verantwortlicher, Zwecke, Rechtsgrundlagen, Empfänger, Speicherdauer, Betroffenenrechte, Beschwerderecht. Klare Sprache.",
        defaultDurationDays: 4,
        deliverableType: "policy",
      },
      {
        title:
          "Specific privacy notices (Art. 14) for data collected indirectly",
        titleDe:
          "Spezielle Privacy-Notices (Art. 14) für indirekt erhobene Daten",
        description:
          "e.g. applicant data from recruitment agencies, customer data from a distributor. A separate notice for each source.",
        descriptionDe:
          "z.B. Bewerber-Daten von Personalvermittlern, Kunden-Daten von Distributor. Pro Quelle eigene Notice.",
        defaultDurationDays: 3,
      },
      {
        title: "Publication + linking",
        titleDe: "Veröffentlichung + Verlinkung",
        description:
          "Link the privacy notice at every point of data collection (web, apps, contracts, HR forms). Document versioning.",
        descriptionDe:
          "Privacy-Notice an allen Datenerhebungs-Punkten verlinken (Web, Apps, Verträge, HR-Forms). Versionierung dokumentieren.",
        deliverableType: "evidence",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-P02",
    phaseCode: "plan",
    sequence: 2,
    name: "Responsibilities + RACI",
    nameDe: "Verantwortlichkeiten + RACI",
    description:
      "Data protection is not just the DPO. Each business unit needs data protection coordinators. Each processing activity needs a 'data protection process owner'. The RACI clarifies who decides, who executes and who is informed.",
    descriptionDe:
      "Datenschutz ist nicht nur DPO. Pro Geschäftsbereich braucht es Datenschutz-Koordinatoren. Pro Verarbeitungsvorgang einen 'Process Owner Datenschutz'. RACI klärt, wer entscheidet, wer ausführt, wer informiert.",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["DP-S00"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create a role inventory",
        titleDe: "Rollen-Inventar erstellen",
        description:
          "DPO, data protection coordinator per business unit, process owner per processing activity, IT data protection liaison, legal liaison.",
        descriptionDe:
          "DPO, Datenschutz-Koordinator je Bereich, Process Owner pro Verarbeitung, IT-Datenschutz-Liaison, Legal-Liaison.",
        defaultDurationDays: 3,
      },
      {
        title: "RACI matrix for GDPR obligations",
        titleDe: "RACI-Matrix für GDPR-Pflichten",
        description:
          "Assign roles for each GDPR requirement (Art. 30 RoPA, Art. 33 breach notification, Art. 35 DPIA, etc.).",
        descriptionDe:
          "Pro GDPR-Anforderung (Art. 30 RoPA, Art. 33 Breach-Notification, Art. 35 DPIA, etc.) Rollen-Zuteilung.",
        deliverableType: "register",
        defaultDurationDays: 5,
      },
      {
        title: "Nominate data protection coordinators per business unit",
        titleDe: "Datenschutz-Koordinatoren je Bereich nominieren",
        description:
          "Written confirmation. At least 1 person per business unit. Training + escalation to the DPO.",
        descriptionDe:
          "Schriftliche Bestätigung. Pro Geschäftsbereich min. 1 Person. Schulung + Eskalation an DPO.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Initial training of the coordinators",
        titleDe: "Initial-Schulung der Koordinatoren",
        description:
          "2-3h briefing: GDPR fundamentals, obligations, escalation processes, tooling.",
        descriptionDe:
          "2-3h Briefing: GDPR-Grundlagen, Pflichten, Eskalations-Prozesse, Tooling.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-D01",
    phaseCode: "do",
    sequence: 3,
    name: "Initial RoPA capture",
    nameDe: "RoPA Erst-Erfassung",
    description:
      "GDPR Art. 30: record of all processing activities. For each processing activity: purpose, data categories, data subjects, recipients, third-country transfers, retention period, technical and organizational measures (TOMs), legal basis. Output: a complete RoPA as the central GDPR anchor.",
    descriptionDe:
      "GDPR Art. 30: Verzeichnis aller Verarbeitungstätigkeiten. Pro Verarbeitung: Zweck, Datenkategorien, Betroffene, Empfänger, Drittland-Transfer, Speicherdauer, TOMs, Rechtsgrundlage. Output: vollständiges RoPA als zentraler GDPR-Anker.",
    isoClause: "GDPR Art. 30",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["DP-P01"],
    targetModuleLink: { module: "dpms", route: "/dpms/ropa" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the RoPA template + methodology",
        titleDe: "RoPA-Template + Methodik festlegen",
        description:
          "Mandatory fields per Art. 30 + additional internal fields (risk rating, owner). Tooling: GRC module or Excel template.",
        descriptionDe:
          "Pflicht-Felder pro Art. 30 + zusätzliche interne Felder (Risiko-Bewertung, Owner). Tooling: GRC-Modul oder Excel-Template.",
        defaultDurationDays: 7,
      },
      {
        title: "Capture workshops per business unit",
        titleDe: "Erfassungs-Workshops je Bereich",
        description:
          "HR, marketing, sales, IT, finance, R&D, customer service. One workshop per business unit with the data protection coordinator. Identification of all processing activities.",
        descriptionDe:
          "HR, Marketing, Vertrieb, IT, Finanzen, R&D, Customer Service. Pro Bereich Workshop mit Datenschutz-Koordinator. Identifikation aller Verarbeitungen.",
        defaultDurationDays: 30,
      },
      {
        title: "RoPA consolidation",
        titleDe: "RoPA-Konsolidierung",
        description:
          "Merge the business unit lists. Remove duplicates, harmonize granularity.",
        descriptionDe:
          "Zusammenführung der Bereichs-Listen. Doppelnennungen entfernen, Granularität harmonisieren.",
        deliverableType: "register",
        defaultDurationDays: 14,
      },
      {
        title: "DPO review + completeness check",
        titleDe: "DPO-Review + Vollständigkeits-Check",
        description:
          "Check the plausibility of each processing activity. Cross-check against the vendor list (TPRM), asset inventory and application list.",
        descriptionDe:
          "Pro Verarbeitung Plausibilität prüfen. Kreuz-Check mit Vendor-Liste (TPRM), Asset-Inventar, Anwendungs-Liste.",
        defaultDurationDays: 7,
      },
      {
        title: "Set a semi-annual review frequency",
        titleDe: "Halbjährliche Review-Frequenz festlegen",
        description:
          "The RoPA is a living document. Reminder cadence + process owner confirmation workflow.",
        descriptionDe:
          "RoPA ist Living Document. Reminder-Cadence + Process Owner-Bestätigungs-Workflow.",
        deliverableType: "policy",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-D02",
    phaseCode: "do",
    sequence: 4,
    name: "Legal basis assessment",
    nameDe: "Rechtsgrundlagen-Bewertung",
    description:
      "GDPR Art. 6: Each processing activity must rest on ONE of the 6 legal bases (consent, contract, legal obligation, vital interests, public task, legitimate interest). For legitimate interest + special categories of data, Art. 9 applies in addition. Output: legal basis mapping in the RoPA.",
    descriptionDe:
      "GDPR Art. 6: Pro Verarbeitungsvorgang muss EINE der 6 Rechtsgrundlagen vorliegen (Einwilligung, Vertrag, gesetzliche Pflicht, lebenswichtige Interessen, öffentliche Aufgabe, berechtigtes Interesse). Bei berechtigtem Interesse + sensiblen Daten zusätzlich Art. 9. Output: Rechtsgrundlagen-Mapping in RoPA.",
    isoClause: "GDPR Art. 6",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["DP-D01"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Assign an Art. 6 point to each RoPA entry",
        titleDe: "Pro RoPA-Eintrag Art. 6 Lit. zuordnen",
        description:
          "With justification. 'Legitimate interest' only with a documented balancing test.",
        descriptionDe:
          "Mit Begründung. 'Berechtigtes Interesse' nur mit dokumentierter Interessenabwägung.",
        defaultDurationDays: 7,
      },
      {
        title: "Assess special categories of data (Art. 9) separately",
        titleDe: "Sensible Daten (Art. 9) separat prüfen",
        description:
          "Health, trade union membership, religion, biometrics — stricter requirements. Assign the applicable point of Art. 9(2).",
        descriptionDe:
          "Gesundheit, Gewerkschaft, Religion, biometrisch — strengere Anforderungen. Art. 9 Abs. 2 Lit. zuordnen.",
        defaultDurationDays: 4,
      },
      {
        title: "Document balancing tests",
        titleDe: "Interessenabwägungen dokumentieren",
        description:
          "Where the legal basis is 'legitimate interest': a written balancing of the controller's interest against the data subject's interest + safeguards.",
        descriptionDe:
          "Wo Rechtsgrundlage 'berechtigtes Interesse': schriftliche Abwägung des Verantwortlichen-Interesses gegen Betroffenen-Interesse + Schutzmaßnahmen.",
        deliverableType: "evidence",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "DP-D03",
    phaseCode: "do",
    sequence: 5,
    name: "DPIA for high-risk processing",
    nameDe: "DPIA für Hochrisiko-Verarbeitungen",
    description:
      "GDPR Art. 35: Data protection impact assessment where processing is likely to result in a high risk to data subjects. The supervisory authorities' mandatory lists apply in addition. Output: a DPIA for each relevant processing activity with risk rating + technical and organizational measures (TOMs).",
    descriptionDe:
      "GDPR Art. 35: Datenschutz-Folgenabschätzung, wenn Verarbeitung wahrscheinlich hohes Risiko für Betroffene birgt. Pflicht-Liste der Aufsichtsbehörden zusätzlich. Output: DPIA pro relevanter Verarbeitung mit Risiko-Bewertung + TOMs.",
    isoClause: "GDPR Art. 35",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["DP-D01"],
    targetModuleLink: { module: "dpms", route: "/dpms/dpia" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Check DPIA triggers for each RoPA entry",
        titleDe: "DPIA-Pflicht-Trigger pro RoPA-Eintrag prüfen",
        description:
          "Art. 35(3) + national mandatory lists (e.g. the list of the German Data Protection Conference, DSK). Use the triage tool in the DPMS module.",
        descriptionDe:
          "Art. 35 Abs. 3 + nationaler Pflicht-Listen (z.B. DSK-Liste). Triage-Tool im DPMS-Modul nutzen.",
        defaultDurationDays: 7,
      },
      {
        title: "Write DPIAs for identified high-risk processing",
        titleDe: "DPIAs für identifizierte Hochrisiko-Verarbeitungen schreiben",
        description:
          "Mandatory content (Art. 35(7)): systematic description, assessment of necessity and proportionality, risks, planned measures.",
        descriptionDe:
          "Pflicht-Inhalte (Art. 35 Abs. 7): systematische Beschreibung, Notwendigkeits-/Verhältnismäßigkeits-Bewertung, Risiken, geplante Maßnahmen.",
        defaultDurationDays: 14,
        deliverableType: "evidence",
      },
      {
        title: "Consult the supervisory authority (if residual risk is high)",
        titleDe: "Konsultation Aufsichtsbehörde (wenn Restrisiko hoch)",
        description:
          "Art. 36: if a high risk remains, consult the supervisory authority in advance. Response period 8 weeks.",
        descriptionDe:
          "Art. 36: bei verbleibendem hohen Risiko vorab Aufsichtsbehörde konsultieren. Antwort-Frist 8 Wochen.",
        defaultDurationDays: 7,
      },
      {
        title: "Define the DPIA resubmission cadence",
        titleDe: "DPIA-Wiedervorlage-Cadence definieren",
        description:
          "Re-assessment when the processing changes or at least every 3 years. Record it in the calendar.",
        descriptionDe:
          "Bei Änderung der Verarbeitung oder mind. alle 3 Jahre Re-Assessment. Im Kalender hinterlegen.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-D04",
    phaseCode: "do",
    sequence: 6,
    name: "Technical and organizational measures (TOMs) (Art. 32)",
    nameDe: "TOMs (Art. 32)",
    description:
      "Technical and organizational measures for the security of processing. Appropriate to the risk — tailored to each processing activity. Classic categories: pseudonymization, encryption, availability, recovery, regular testing.",
    descriptionDe:
      "Technische und organisatorische Maßnahmen zur Sicherheit der Verarbeitung. Risikoangemessen — pro Verarbeitung individuell. Klassische Kategorien: Pseudonymisierung, Verschlüsselung, Verfügbarkeit, Wiederherstellung, regelmäßiges Testen.",
    isoClause: "GDPR Art. 32",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["DP-D03"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Derive a TOMs catalog from best practice",
        titleDe: "TOMs-Katalog aus Best-Practice ableiten",
        description:
          "The German Data Protection Conference (DSK) TOMs catalog, BSI IT-Grundschutz and ISO 27002 as sources. Minimum TOMs per risk level.",
        descriptionDe:
          "DSK-TOMs-Katalog, BSI-Grundschutz, ISO 27002 als Quelle. Pro Risiko-Stufe Mindest-TOMs.",
        defaultDurationDays: 7,
      },
      {
        title: "Assign TOMs to each RoPA entry",
        titleDe: "Pro RoPA-Eintrag TOMs zuordnen",
        description:
          "Risk-appropriate selection. For special categories of data, additional Art. 9-specific TOMs.",
        descriptionDe:
          "Risikoangemessene Auswahl. Bei sensiblen Daten zusätzlich Art. 9-spezifische TOMs.",
        defaultDurationDays: 14,
      },
      {
        title: "Map existing controls from the ICS module",
        titleDe: "Bestehende Controls aus ICS-Modul mappen",
        description:
          "TOMs are often already implemented as controls. Establish the cross-reference, identify gaps.",
        descriptionDe:
          "TOMs sind oft schon als Controls implementiert. Cross-Reference herstellen, Lücken identifizieren.",
        defaultDurationDays: 7,
      },
      {
        title: "Gap plan + implementation",
        titleDe: "Lücken-Plan + Implementierung",
        description:
          "For each identified gap: owner + deadline + budget. Tracking via the treatment plan.",
        descriptionDe:
          "Pro identifizierter Lücke: Owner + Frist + Budget. Tracking via Treatment-Plan.",
        deliverableType: "control",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-D05",
    phaseCode: "do",
    sequence: 7,
    name: "Data processing agreements (DPA)",
    nameDe: "Auftragsverarbeiter-Verträge (AVV)",
    description:
      "GDPR Art. 28: a written contract with mandatory content for each processor. Identify all processors (often underestimated — every SaaS, every cloud provider). Check third-country transfers separately (SCC, BCR, adequacy).",
    descriptionDe:
      "GDPR Art. 28: pro Auftragsverarbeiter ein schriftlicher Vertrag mit Pflicht-Inhalten. Identifikation aller Auftragsverarbeiter (häufig unterschätzt — jede SaaS, jeder Cloud-Anbieter). Drittland-Transfer extra prüfen (SCC, BCR, Adequacy).",
    isoClause: "GDPR Art. 28",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["DP-D01"],
    targetModuleLink: { module: "tprm", route: "/contracts" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Processor identification",
        titleDe: "Auftragsverarbeiter-Identifikation",
        description:
          "Derive from the RoPA + vendor list everyone who processes personal data. SaaS, cloud, outsourcing, freelancers.",
        descriptionDe:
          "Aus RoPA + Vendor-Liste alle ableiten, die personenbezogene Daten verarbeiten. SaaS, Cloud, Outsourcing, Freelancer.",
        defaultDurationDays: 7,
        deliverableType: "register",
      },
      {
        title: "Check DPA status per provider",
        titleDe: "AVV-Status pro Anbieter prüfen",
        description:
          "Is there a DPA? Is it current? Is the mandatory content (Art. 28(3)) covered? Status column in the vendor register.",
        descriptionDe:
          "Liegt AVV vor? Aktuell? Pflicht-Inhalte (Art. 28 Abs. 3) abgedeckt? Status-Spalte in Vendor-Register.",
        defaultDurationDays: 7,
      },
      {
        title: "Create + use a standard DPA template",
        titleDe: "AVV-Standard-Template erstellen + verwenden",
        description:
          "Own template or an adapted German Data Protection Conference (DSK) model. Attach automatically to new contracts.",
        descriptionDe:
          "Eigenes Template oder DSK-Muster anpassen. Bei neuen Verträgen automatisch beilegen.",
        defaultDurationDays: 5,
      },
      {
        title: "Third-country transfer assessment (Art. 44+)",
        titleDe: "Drittland-Transfer-Prüfung (Art. 44+)",
        description:
          "For each provider located outside the EEA: SCC, BCR, adequacy decision. Transfer impact assessment (TIA) for US providers. Schrems II compliance.",
        descriptionDe:
          "Pro Anbieter mit Standort außerhalb EWR: SCC, BCR, Angemessenheits-Beschluss. TIA bei US-Anbietern. Schrems-II-Compliance.",
        defaultDurationDays: 7,
      },
      {
        title: "Close gaps with providers",
        titleDe: "Lücken-Schließung mit Anbietern",
        description:
          "Where a DPA is missing or outdated: contact the provider, put the contract in place retroactively, switch providers if necessary.",
        descriptionDe:
          "Wo AVV fehlt oder veraltet: Anbieter kontaktieren, Vertrag nachholen, ggf. Wechsel.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "DP-D06",
    phaseCode: "do",
    sequence: 8,
    name: "DSR workflow (data subject rights)",
    nameDe: "DSR-Workflow (Betroffenenrechte)",
    description:
      "GDPR Art. 12-22: access, rectification, erasure, restriction, portability, objection. One-month deadline (Art. 12(3), extendable by 2 months for complex requests). An operational workflow + tooling are critical — manual handling does not scale.",
    descriptionDe:
      "GDPR Art. 12-22: Auskunft, Berichtigung, Löschung, Einschränkung, Übertragbarkeit, Widerspruch. 1-Monats-Frist (Art. 12 Abs. 3, verlängerbar um 2 Monate bei Komplexität). Operativer Workflow + Tooling sind kritisch — handgemachte Bearbeitung skaliert nicht.",
    isoClause: "GDPR Art. 12-22",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["DP-D01"],
    targetModuleLink: { module: "dpms", route: "/dpms/dsr" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define DSR intake channels",
        titleDe: "DSR-Eingangs-Kanäle definieren",
        description:
          "Email address, web form, telephone hotline. Displayed prominently in the privacy notice + on the website.",
        descriptionDe:
          "Mail-Adresse, Web-Formular, Telefon-Hotline. Auf Privacy-Notice + Website prominent.",
        defaultDurationDays: 4,
      },
      {
        title: "Set up the DSR workflow in the DPMS module",
        titleDe: "DSR-Workflow im DPMS-Modul aufsetzen",
        description:
          "One workflow per request type: verify identity, collect the data, draft the response, monitor the deadline.",
        descriptionDe:
          "Pro Anfrage-Typ ein Workflow: Identifikation prüfen, Daten zusammensuchen, Antwort verfassen, Frist überwachen.",
        defaultDurationDays: 7,
        deliverableType: "control",
      },
      {
        title: "Identity verification procedure",
        titleDe: "Identitäts-Prüfungs-Verfahren",
        description:
          "How is it ensured that the requester really is the data subject? Risk-based: for access requests possibly an ID document, stricter for erasure.",
        descriptionDe:
          "Wie wird sichergestellt, dass der Anfragende auch der Betroffene ist? Risiko-basiert: bei Auskunft ggf. ID-Vorlage, bei Löschung strenger.",
        defaultDurationDays: 4,
      },
      {
        title: "DSR handler training",
        titleDe: "DSR-Bearbeiter-Schulung",
        description:
          "Train the DPO + business unit coordinators on the workflow + common pitfalls. Practical examples.",
        descriptionDe:
          "DPO + Bereichs-Koordinatoren in Workflow + häufigen Fallen schulen. Praxis-Beispiele.",
        defaultDurationDays: 4,
      },
      {
        title: "Activate the 30-day SLA monitor",
        titleDe: "30-Tage-SLA-Monitor aktivieren",
        description:
          "Cron reminder at T-7 + T-2 + T+0. Escalation when exceeded. Risk of complaints to the authority.",
        descriptionDe:
          "Cron-Reminder bei T-7 + T-2 + T+0. Eskalation bei Überschreitung. Behörden-Beschwerde-Risiko.",
        deliverableType: "control",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "DP-D07",
    phaseCode: "do",
    sequence: 9,
    name: "Personal data breach workflow (72h notification)",
    nameDe: "Datenschutz-Vorfalls-Workflow (72h-Meldung)",
    description:
      "GDPR Art. 33: notification to the supervisory authority within 72 hours of becoming aware. Art. 34: notification of data subjects in case of high risk. The workflow must work within this extremely tight time window — preparation is everything.",
    descriptionDe:
      "GDPR Art. 33: Meldung an Aufsichtsbehörde innerhalb 72 Stunden nach Kenntnisnahme. Art. 34: Benachrichtigung Betroffener bei hohem Risiko. Workflow muss innerhalb dieses extrem engen Zeitfensters funktionieren — Vorbereitung ist alles.",
    isoClause: "GDPR Art. 33/34",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["DP-D01"],
    targetModuleLink: { module: "dpms", route: "/dpms/breaches" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the breach definition + detection paths",
        titleDe: "Breach-Definition + Erkennungs-Pfade definieren",
        description:
          "What is a 'data breach' within the meaning of Art. 4(12)? How do incidents reach the DPO? Interface with the incident response process.",
        descriptionDe:
          "Was ist ein 'data breach' i.S.v. Art. 4 Nr. 12? Wie kommen Vorfälle zur DPO? Schnittstelle zum Incident-Response-Prozess.",
        defaultDurationDays: 4,
        deliverableType: "policy",
      },
      {
        title: "72h triage workflow in the DPMS module",
        titleDe: "72h-Triage-Workflow im DPMS-Modul",
        description:
          "Immediate assessment of the risk to data subjects, data categories, number of data subjects affected. Decision: notify yes/no.",
        descriptionDe:
          "Sofort-Bewertung Risiko für Betroffene, Daten-Kategorien, Anzahl Betroffene. Entscheidung: melden ja/nein.",
        defaultDurationDays: 5,
        deliverableType: "control",
      },
      {
        title: "Authority notification templates",
        titleDe: "Behörden-Meldetemplates",
        description:
          "Prepared notification texts per supervisory authority (German state data protection authorities, the Federal Commissioner BfDI, Art. 56 lead supervisory authority). Saves precious hours in a crisis.",
        descriptionDe:
          "Vorgefertigte Meldetexte pro Aufsichtsbehörde (LDA, BfDI, Art. 56-Lead-DPA). Spart kostbare Stunden im Krisenfall.",
        defaultDurationDays: 4,
      },
      {
        title: "Data subject notification templates (Art. 34)",
        titleDe: "Betroffenen-Benachrichtigungs-Templates (Art. 34)",
        description:
          "In case of high risk: clear, understandable language, recommended actions for data subjects, contact point for questions.",
        descriptionDe:
          "Bei hohem Risiko: klare verständliche Sprache, Maßnahmen-Empfehlungen für Betroffene, Kontakt für Rückfragen.",
        defaultDurationDays: 4,
      },
      {
        title: "Tabletop exercise for the breach workflow",
        titleDe: "Tabletop-Übung Breach-Workflow",
        description:
          "Run through a realistic scenario: can the team really notify within 72h? Identify + close gaps.",
        descriptionDe:
          "Realistisches Szenario durchspielen: Kann das Team wirklich in 72h melden? Lücken identifizieren + schließen.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "DP-C01",
    phaseCode: "check",
    sequence: 10,
    name: "Internal data protection audit",
    nameDe: "Internes Audit Datenschutz",
    description:
      "Audit of DPMS conformity by an independent function (3rd line or external support). Sample audits of the RoPA, DPIAs, DPAs, DSR handling and breach readiness. Output: audit report with nonconformities (NCs).",
    descriptionDe:
      "Audit der DPMS-Konformität durch unabhängige Funktion (3rd Line oder externe Hilfe). Stichproben-Audits in RoPA, DPIA, AVVs, DSR-Bearbeitung, Breach-Bereitschaft. Output: Audit-Bericht mit NCs.",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["DP-D04", "DP-D06", "DP-D07"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create the audit plan + checklists",
        titleDe: "Audit-Plan + Checklisten erstellen",
        description:
          "An audit question per GDPR chapter. Sampling methodology (in-depth review of 5-10% of RoPA entries).",
        descriptionDe:
          "Pro GDPR-Kapitel Audit-Frage. Stichproben-Methodik (5-10% der RoPA-Einträge tiefe Prüfung).",
        defaultDurationDays: 4,
      },
      {
        title: "Auditor briefing + independence check",
        titleDe: "Auditor-Briefing + Unabhängigkeit prüfen",
        description:
          "No dual role with the DPO or the data protection coordinators.",
        descriptionDe:
          "Keine Personalunion mit DPO oder Datenschutz-Koordinatoren.",
        defaultDurationDays: 2,
      },
      {
        title: "Audit execution",
        titleDe: "Audit-Durchführung",
        description:
          "Interviews, document sampling, observation of DSR handling, test of breach escalation.",
        descriptionDe:
          "Interviews, Dokumenten-Stichproben, Beobachtung von DSR-Bearbeitung, Test der Breach-Eskalation.",
        defaultDurationDays: 10,
      },
      {
        title: "Audit report + NC treatment",
        titleDe: "Audit-Bericht + NC-Treatment",
        description:
          "Categorize findings. Populate the NC module, owner + deadline per NC.",
        descriptionDe:
          "Findings-Kategorisierung. NC-Modul befüllen, Owner + Frist je NC.",
        deliverableType: "evidence",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "DP-C02",
    phaseCode: "check",
    sequence: 11,
    name: "DSR response deadline test (one-month test)",
    nameDe: "DSR-Antwort-Frist-Test (1-Monats-Test)",
    description:
      "Practical test of the DSR workflow with a simulated request. Measures the end-to-end time from receipt to response. The one-month deadline (Art. 12(3)) must be met.",
    descriptionDe:
      "Praxis-Test des DSR-Workflows mit fingiertem Antrag. Misst die End-to-End-Zeit von Eingang bis Antwort. 1-Monats-Frist (Art. 12 Abs. 3) muss eingehalten werden.",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["DP-D06"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Simulate a test request",
        titleDe: "Test-Antrag fingieren",
        description:
          "An employee anonymously submits an access request. The workflow starts as normal.",
        descriptionDe:
          "Mitarbeiter stellt anonymisiert einen Auskunfts-Antrag. Workflow läuft normal an.",
        defaultDurationDays: 1,
      },
      {
        title: "Run through the workflow + measure time",
        titleDe: "Workflow durchlaufen + Zeit messen",
        description:
          "Timestamp for each step. Identity verification, data compilation, response.",
        descriptionDe:
          "Pro Schritt Zeit-Stempel. Identifikations-Prüfung, Daten-Zusammenstellung, Antwort.",
        defaultDurationDays: 28,
      },
      {
        title: "Test report + gap identification",
        titleDe: "Test-Bericht + Lücken-Identifikation",
        description:
          "If close to the SLA: identify bottlenecks. Optimize the workflow if necessary.",
        descriptionDe:
          "Wenn knapp an SLA: Engpässe identifizieren. Ggf. Workflow optimieren.",
        deliverableType: "evidence",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "DP-A01",
    phaseCode: "act",
    sequence: 12,
    name: "DPMS management review",
    nameDe: "Management-Review DPMS",
    description:
      "Annual management review of DPMS effectiveness. Inputs: audit results, DSR statistics, breach statistics, correspondence with supervisory authorities, improvement proposals. Output: decisions + resources for year 2.",
    descriptionDe:
      "Jährliches Management-Review zur DPMS-Wirksamkeit. Inputs: Audit-Ergebnisse, DSR-Statistik, Breach-Statistik, Aufsichtsbehörden-Korrespondenz, Verbesserungs-Vorschläge. Output: Beschlüsse + Ressourcen für Y2.",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["DP-C01"],
    targetModuleLink: { module: "isms", route: "/isms/reviews" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Compile inputs",
        titleDe: "Inputs zusammenstellen",
        description:
          "Audit report, DSR statistics (volume, lead time, SLA rate), breach statistics, new regulation (e.g. supervisory authority guidelines).",
        descriptionDe:
          "Audit-Bericht, DSR-Statistik (Anzahl, Durchlaufzeit, SLA-Quote), Breach-Statistik, neue Regulatorik (z.B. Aufsichtsbehörden-Leitlinien).",
        defaultDurationDays: 5,
      },
      {
        title: "Management review meeting (90 min)",
        titleDe: "Management-Review-Termin (90 min)",
        description:
          "Top management + DPO + data protection coordinators, chaired accordingly. Structured according to 9.3 or a DPO-specific template.",
        descriptionDe:
          "GL + DPO + Datenschutz-Koordinatoren-Vorsitz. Strukturiert nach 9.3 oder DPO-spezifischer Vorlage.",
        defaultDurationDays: 1,
      },
      {
        title: "Record + track decisions",
        titleDe: "Beschlüsse protokollieren + tracken",
        description:
          "Improvement decisions with owner + deadline. Tracking via Programme Cockpit steps.",
        descriptionDe:
          "Verbesserungs-Beschlüsse mit Owner + Frist. Tracking via Programme Cockpit Steps.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "DP-A02",
    phaseCode: "act",
    sequence: 13,
    name: "Privacy by design integration into BPMN processes",
    nameDe: "Privacy-by-Design-Integration in BPMN-Prozesse",
    description:
      "GDPR Art. 25: data protection by design + by default. Consider data protection aspects from the outset for every new business process or system. Tooling: privacy checkpoints in BPMN workflows + in the SDLC.",
    descriptionDe:
      "GDPR Art. 25: Datenschutz durch Technikgestaltung + datenschutzfreundliche Voreinstellungen. Bei jedem neuen Geschäftsprozess oder System Datenschutz-Aspekte von Anfang an mitdenken. Tooling: Privacy-Checkpoints in BPMN-Workflows + im SDLC.",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["DP-A01"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Create a privacy by design checklist",
        titleDe: "Privacy-by-Design-Checkliste erstellen",
        description:
          "Standard questions for every new process: Which data? Minimal? Can it be pseudonymized? Retention period? Legal basis? Etc.",
        descriptionDe:
          "Standard-Fragen für jeden neuen Prozess: Welche Daten? Minimal? Pseudonymisierbar? Speicherdauer? Rechtsgrundlage? Etc.",
        deliverableType: "policy",
        defaultDurationDays: 7,
      },
      {
        title: "Extend BPMN processes with privacy checkpoints",
        titleDe: "BPMN-Prozesse um Privacy-Checkpoints erweitern",
        description:
          "In the BPM module, a standard 'DPO review' activity whenever a processing activity is created. The same applies in the SDLC.",
        descriptionDe:
          "Im BPM-Modul Standard-Aktivität 'DPO-Review' bei jeder Verarbeitungs-Erstellung. Im SDLC analog.",
        defaultDurationDays: 14,
      },
      {
        title: "Privacy engineering training for developers/architects",
        titleDe: "Privacy-Engineering-Schulung für Entwickler/Architekten",
        description:
          "Concrete techniques: anonymization, pseudonymization, k-anonymity, differential privacy. Practical examples.",
        descriptionDe:
          "Konkrete Techniken: Anonymisierung, Pseudonymisierung, k-Anonymität, Differential Privacy. Praktische Beispiele.",
        defaultDurationDays: 7,
      },
      {
        title: "Create the DPMS year 2 roadmap",
        titleDe: "DPMS-Y2-Roadmap erstellen",
        description:
          "Based on management review decisions + new regulatory requirements (Data Act, AI Act, etc.).",
        descriptionDe:
          "Aus Management-Review-Beschlüssen + neuen Regulatorik-Anforderungen (Data Act, AI Act, etc.).",
        defaultDurationDays: 2,
      },
    ],
  },
];

const GDPR_TEMPLATE: SeedTemplate = {
  code: "gdpr-2016-679",
  msType: "dpms",
  name: "EU 2016/679 (GDPR) — DPMS implementation",
  nameDe: "EU 2016/679 (DSGVO) — DPMS-Einführung",
  description:
    "Guided implementation process for a data protection management system under the GDPR with RoPA, DPIA, DSR workflow and breach management.",
  descriptionDe:
    "Geführter Einführungsprozess für ein Datenschutz-Managementsystem nach DSGVO mit RoPA, DPIA, DSR-Workflow und Breach-Management.",
  version: "1.1",
  frameworkCodes: ["EU2016/679", "ISO27701:2019"],
  estimatedDurationDays: 240,
  phases: [
    {
      code: "setup",
      sequence: 0,
      name: "Programme setup",
      nameDe: "Programm-Setup",
      pdcaPhase: "plan",
      defaultDurationDays: 14,
    },
    {
      code: "plan",
      sequence: 1,
      name: "PLAN — DPO + policy",
      nameDe: "PLAN — DPO + Politik",
      pdcaPhase: "plan",
      defaultDurationDays: 30,
    },
    {
      code: "do",
      sequence: 2,
      name: "DO — RoPA, DPIA and workflows",
      nameDe: "DO — RoPA, DPIA und Workflows",
      pdcaPhase: "do",
      defaultDurationDays: 120,
    },
    {
      code: "check",
      sequence: 3,
      name: "CHECK — Audit + testing",
      nameDe: "CHECK — Audit + Tests",
      pdcaPhase: "check",
      defaultDurationDays: 60,
    },
    {
      code: "act",
      sequence: 4,
      name: "ACT — Review + continuous improvement",
      nameDe: "ACT — Review + kontinuierliche Verbesserung",
      pdcaPhase: "act",
      defaultDurationDays: 30,
    },
  ],
  steps: GDPR_STEPS,
};

// ──────────────────────────────────────────────────────────────
// ISO 42001:2023 (AIMS) — granular steps with subtasks
// ──────────────────────────────────────────────────────────────

const ISO_42001_STEPS: SeedStep[] = [
  {
    code: "AI-S00",
    phaseCode: "setup",
    sequence: 0,
    name: "Top management commitment + AI officer",
    nameDe: "GL-Commitment + AI-Beauftragter",
    description:
      "AI governance is a new role in most organizations. Without a clear mandate and a designated AI officer, responsibility gets diluted between IT, the DPO, Legal and the business units. Outputs: charter, AI officer with mandate, initial budget, top management sponsor commitment to the ethical use of AI.",
    descriptionDe:
      "AI-Governance ist neue Rolle in den meisten Orgs. Ohne klares Mandat + benannten AI-Beauftragten verwässert Verantwortung zwischen IT, DPO, Legal und Fachbereichen. Outputs: Charter, AI-Beauftragter mit Mandat, Initial-Budget, GL-Sponsor-Bekenntnis zu ethischer KI-Nutzung.",
    isoClause: "ISO 42001 §5.1",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    requiredEvidenceCount: 1,
    isMilestone: true,
    targetModuleLink: { module: "documents", route: "/documents" },
    subtasks: [
      {
        title: "Prepare the AI business case + drivers for top management",
        titleDe: "AI-Business-Case + Treiber für GL aufbereiten",
        description:
          "EU AI Act obligation (applicable 2026), competitive pressure (customer requirements, investor expectations), risk reduction (bias, compliance, IP infringement).",
        descriptionDe:
          "EU AI Act-Pflicht (anwendbar 2026), Wettbewerbsdruck (Customer-Anforderungen, Investor-Erwartungen), Risiko-Reduktion (Bias, Compliance, IP-Verletzung).",
        defaultOwnerRole: "risk_manager",
        defaultDurationDays: 5,
        deliverableType: "presentation",
      },
      {
        title: "Have the AI charter signed",
        titleDe: "AI-Charter unterzeichnen lassen",
        description:
          "Ethical principles, scope (in-house development + third-party AI), appointment of the AI officer, year-1 budget, escalation path for risk/ethics conflicts.",
        descriptionDe:
          "Ethische Grundsätze, Geltungsbereich (Eigenentwicklung + Drittanbieter-AI), AI-Beauftragter benennen, Budget Y1, Eskalationspfad bei Risiko-/Ethik-Konflikten.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Appoint the AI officer + AI committee",
        titleDe: "AI-Beauftragter + AI-Komitee benennen",
        description:
          "Officer with a clear mandate; committee made up of IT, Legal, DPO, business representatives and an ethics expert (internal/external). Quarterly meetings.",
        descriptionDe:
          "Beauftragter mit klarem Mandat, Komitee aus IT, Legal, DPO, Fachvertretung, Ethik-Experte (intern/extern). Quartalsweise Sitzungen.",
        defaultOwnerRole: "admin",
        defaultDurationDays: 4,
        deliverableType: "evidence",
      },
    ],
  },
  {
    code: "AI-P01",
    phaseCode: "plan",
    sequence: 1,
    name: "AI policy + ethical principles",
    nameDe: "AI-Politik + ethische Grundsätze",
    description:
      "ISO 42001 §5.2: AI policy linked to the business strategy and ethical values. Contents: prohibitions (which AI applications are off-limits, e.g. social scoring of employees), minimum requirements (e.g. human oversight for HR decisions), transparency commitment towards stakeholders.",
    descriptionDe:
      "ISO 42001 §5.2: AI-Politik mit Bezug zu Geschäftsstrategie + ethischen Werten. Inhalte: Verbote (welche AI-Anwendungen sind tabu — z.B. Social Scoring von Mitarbeitern), Mindest-Anforderungen (z.B. menschliche Aufsicht bei HR-Entscheidungen), Transparenz-Verpflichtung gegenüber Stakeholdern.",
    isoClause: "ISO 42001 §5.2",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["AI-S00"],
    targetModuleLink: { module: "documents", route: "/policies" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define ethical principles",
        titleDe: "Ethische Grundsätze definieren",
        description:
          "OECD AI Principles and the EU Ethics Guidelines for Trustworthy AI as the baseline. Supplement with organization-specific values (e.g. industry-specific values).",
        descriptionDe:
          "OECD AI Principles, EU Ethics Guidelines for Trustworthy AI als Basis. Org-spezifisch ergänzen (z.B. branchenspezifische Werte).",
        defaultDurationDays: 5,
      },
      {
        title: "Write the AI policy",
        titleDe: "AI-Politik schreiben",
        description:
          "Mandatory contents: scope, prohibitions (analogous to AI Act Art. 5), minimum requirements, transparency obligations, responsibilities, sanctions.",
        descriptionDe:
          "Pflicht-Inhalte: Geltungsbereich, Verbote (analog AI Act Art. 5), Mindest-Anforderungen, Transparenz-Pflichten, Verantwortlichkeiten, Sanktionen.",
        deliverableType: "policy",
        defaultDurationDays: 5,
      },
      {
        title: "Stakeholder consultation",
        titleDe: "Stakeholder-Konsultation",
        description:
          "Employee representatives (works council) for AI applications that affect staff. Customer representation for customer-facing AI systems.",
        descriptionDe:
          "Mitarbeiter-Vertretung (Betriebsrat) bei AI-Anwendungen, die Beschäftigte betreffen. Kunden-Repräsentation bei kundenwirksamen AI-Systemen.",
        defaultDurationDays: 3,
      },
      {
        title: "Top management signature + internal publication",
        titleDe: "GL-Unterschrift + interne Veröffentlichung",
        description:
          "Binding for all employees + contractors. Add to the awareness module.",
        descriptionDe:
          "Verbindlich für alle Mitarbeiter + Auftragnehmer. Awareness-Modul-Ergänzung.",
        deliverableType: "evidence",
        defaultDurationDays: 1,
      },
    ],
  },
  {
    code: "AI-P02",
    phaseCode: "plan",
    sequence: 2,
    name: "AI system inventory (initial capture)",
    nameDe: "AI-System-Inventar (Erst-Erfassung)",
    description:
      "EU AI Act Art. 49: obligation to register high-risk AI in the EU database, which requires a complete inventory. For each AI system: purpose, provider (internal/external), classification category, data categories, affected groups of persons, lifecycle status. Output: AI system inventory as the central AIMS anchor.",
    descriptionDe:
      "EU AI Act Art. 49: Pflicht zur Registrierung von Hochrisiko-AI in EU-Datenbank — setzt vollständiges Inventar voraus. Pro AI-System: Zweck, Anbieter (intern/extern), Klassifikations-Kategorie, Datenkategorien, betroffene Personengruppen, Lifecycle-Status. Output: AI-System-Inventar als zentraler AIMS-Anker.",
    isoClause: "EU AI Act Art. 49",
    defaultOwnerRole: "admin",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["AI-S00"],
    targetModuleLink: { module: "ai-act", route: "/ai-act/systems" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Define the AI definition + capture methodology",
        titleDe: "AI-Definition + Erfassungs-Methodik festlegen",
        description:
          "What counts as an 'AI system' within the meaning of AI Act Art. 3? Decision aids for business units (e.g. AutoML in a BI tool? Generative AI in marketing?).",
        descriptionDe:
          "Was zählt als 'AI-System' i.S.v. AI Act Art. 3? Entscheidungs-Hilfen für Fachbereiche (z.B. AutoML in BI-Tool? Generative AI im Marketing?).",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Capture campaign across all areas",
        titleDe: "Erfassungs-Kampagne in allen Bereichen",
        description:
          "Workshops with IT, marketing, sales, HR, R&D, customer service. In-house development + SaaS + AI features in standard software (e.g. assistant features in office suites and CRM).",
        descriptionDe:
          "Workshops mit IT, Marketing, Vertrieb, HR, R&D, Customer-Service. Eigenentwicklung + SaaS + AI-Funktionen in Standard-Software (z.B. Assistenzfunktionen in Bürosuite und CRM).",
        defaultDurationDays: 14,
      },
      {
        title: "AI system data sheets for each system",
        titleDe: "AI-System-Datenblätter pro System",
        description:
          "Mandatory fields: purpose, provider, AI type (LLM, classic ML, rule-based), data categories, output type (classification/generation/recommendation), stakeholders.",
        descriptionDe:
          "Pflicht-Felder: Zweck, Anbieter, AI-Typ (LLM, klassisches ML, Regelbasiert), Datenkategorien, Output-Typ (Klassifikation/Generation/Empfehlung), Stakeholder.",
        deliverableType: "register",
        defaultDurationDays: 7,
      },
      {
        title: "Consolidation + completeness check",
        titleDe: "Konsolidierung + Vollständigkeits-Check",
        description:
          "Cross-check against the vendor list, IT asset inventory and application list. Set a semi-annual review cadence.",
        descriptionDe:
          "Cross-Check mit Vendor-Liste, IT-Asset-Inventar, Anwendungs-Liste. Halbjährliche Review-Cadence festlegen.",
        defaultDurationDays: 3,
      },
    ],
  },
  {
    code: "AI-P03",
    phaseCode: "plan",
    sequence: 3,
    name: "Risk classification (prohibited / high / limited / minimal)",
    nameDe: "Risiko-Klassifikation (verboten / hoch / begrenzt / minimal)",
    description:
      "EU AI Act Art. 5-6: classification by risk category. Identify and stop prohibited practices (Art. 5) immediately. High-risk AI (Annex III) triggers extensive obligations. The classification shapes all subsequent requirements.",
    descriptionDe:
      "EU AI Act Art. 5-6: Klassifikation nach Risiko-Kategorien. Verbotene Praktiken (Art. 5) sofort identifizieren + abstellen. Hochrisiko-AI (Annex III) löst umfangreiche Pflichten aus. Klassifikation prägt alle nachfolgenden Anforderungen.",
    isoClause: "EU AI Act Art. 5-6",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["AI-P02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Check for prohibited practices (Art. 5)",
        titleDe: "Verbotene Praktiken (Art. 5) prüfen",
        description:
          "Social scoring, real-time biometrics in public spaces, manipulation, exploitation of vulnerabilities. If found: immediate termination + escalation.",
        descriptionDe:
          "Social Scoring, Echtzeit-Biometrie öffentlich, Manipulation, Schwachstellen-Ausnutzung. Bei Treffer: sofortige Beendigung + Eskalation.",
        defaultDurationDays: 5,
      },
      {
        title: "High-risk classification (Art. 6 + Annex III)",
        titleDe: "Hochrisiko-Klassifikation (Art. 6 + Annex III)",
        description:
          "Annex III application areas: education, employment, law enforcement, migration, justice, democracy. Plus Art. 6(1) (safety components of products under EU harmonization legislation).",
        descriptionDe:
          "Annex III-Anwendungsbereiche: Bildung, Beschäftigung, Strafverfolgung, Migration, Justiz, Demokratie. Plus Art. 6 Abs. 1 (Sicherheits-Komponenten von Produkten unter EU-Harmonisierung).",
        defaultDurationDays: 7,
      },
      {
        title: "Limited-risk classification (transparency obligations Art. 50)",
        titleDe:
          "Begrenztes-Risiko-Klassifikation (Transparenz-Pflichten Art. 50)",
        description:
          "Chatbots, emotion recognition systems, biometric categorization. Obligation: inform users that AI is involved.",
        descriptionDe:
          "Chatbots, Emotionserkennungs-Systeme, biometrische Kategorisierung. Pflicht: Nutzer informieren, dass AI im Spiel ist.",
        defaultDurationDays: 4,
      },
      {
        title: "Classification table + sponsor approval",
        titleDe: "Klassifikations-Tabelle + Sponsor-Freigabe",
        description:
          "For each AI system: classification + rationale + derived obligations. Top management approval.",
        descriptionDe:
          "Pro AI-System: Klassifikation + Begründung + abgeleitete Pflichten. GL-Freigabe.",
        deliverableType: "register",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "AI-D01",
    phaseCode: "do",
    sequence: 4,
    name: "Quality management system (Annex IX)",
    nameDe: "Qualitätsmanagementsystem (Annex IX)",
    description:
      "EU AI Act Art. 17: providers of high-risk AI must implement a QMS. Annex IX lists the mandatory contents: compliance strategy, design + validation procedures, data management, risk management system, post-market monitoring, incident reporting. Deployers also benefit from a QMS structure.",
    descriptionDe:
      "EU AI Act Art. 17: Anbieter von Hochrisiko-AI müssen QMS implementieren. Annex IX listet Pflicht-Inhalte: Compliance-Strategie, Design + Validierungs-Verfahren, Datenmanagement, Risikomanagement-System, Post-Market-Monitoring, Incident-Reporting. Auch Deployer profitieren von QMS-Struktur.",
    isoClause: "EU AI Act Art. 17",
    defaultOwnerRole: "admin",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["AI-P02"],
    targetModuleLink: { module: "ai-act", route: "/ai-act/qms" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define the QMS scope (provider vs. deployer)",
        titleDe: "QMS-Scope festlegen (Anbieter vs. Deployer)",
        description:
          "Providers need a complete QMS. Deployers can refer to the provider's QMS + a supplementary deployment QMS.",
        descriptionDe:
          "Anbieter müssen ein vollständiges QMS implementieren. Deployer können auf Anbieter-QMS verweisen + ergänzendes Deployment-QMS.",
        defaultDurationDays: 5,
      },
      {
        title: "Write QMS procedures for the 13 Annex IX areas",
        titleDe: "QMS-Verfahren für die 13 Annex-IX-Bereiche schreiben",
        description:
          "One documented procedure per area (compliance strategy, design, testing, data, risk, ...). Template: adapt ISO 9001.",
        descriptionDe:
          "Pro Bereich (Compliance-Strategie, Design, Test, Daten, Risiko, ...) ein dokumentiertes Verfahren. Vorlage: ISO 9001 anpassen.",
        defaultDurationDays: 30,
        deliverableType: "policy",
      },
      {
        title: "Integrate QMS tooling",
        titleDe: "QMS-Tooling integrieren",
        description:
          "Document control, version control, audit trail, reporting dashboard in the AI Act module.",
        descriptionDe:
          "Document Control, Version Control, Audit-Trail, Reporting-Dashboard im AI-Act-Modul.",
        defaultDurationDays: 14,
      },
      {
        title: "QMS training for key roles",
        titleDe: "QMS-Schulung für Schlüssel-Rollen",
        description:
          "AI officer, developers, testers, operations. Practical examples.",
        descriptionDe:
          "AI-Beauftragter, Entwickler, Tester, Operations. Praxis-Beispiele.",
        defaultDurationDays: 7,
      },
      {
        title: "Initial QMS audit",
        titleDe: "QMS-Initial-Audit",
        description:
          "Self-audit of the QMS for Annex IX completeness. Gap plan.",
        descriptionDe:
          "Selbst-Audit des QMS auf Annex-IX-Vollständigkeit. Lücken-Plan.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "AI-D02",
    phaseCode: "do",
    sequence: 5,
    name: "Risk management for high-risk AI (Annex IV)",
    nameDe: "Risiko-Management Hochrisiko-AI (Annex IV)",
    description:
      "EU AI Act Art. 9: risk management system for high-risk AI. Iterative process: identification of known + foreseeable risks, estimation of residual risk after mitigation, testing, trade-off assessment. One risk management plan per AI system.",
    descriptionDe:
      "EU AI Act Art. 9: Risiko-Management-System für Hochrisiko-AI. Iterativer Prozess: Identifizieren bekannter + vorhersehbarer Risiken, Schätzung Restrisiko nach Mitigationen, Test, Trade-off-Bewertung. Pro AI-System ein Risiko-Management-Plan.",
    isoClause: "EU AI Act Art. 9",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["AI-P03"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define risk identification categories",
        titleDe: "Risiko-Identifikations-Kategorien festlegen",
        description:
          "Bias/discrimination, data protection breaches, incorrect predictions, susceptibility to manipulation, cybersecurity, misuse, societal impact.",
        descriptionDe:
          "Bias/Diskriminierung, Datenschutz-Verletzung, falsche Vorhersagen, Manipulations-Anfälligkeit, Cybersecurity, Misuse, gesellschaftliche Auswirkungen.",
        defaultDurationDays: 5,
      },
      {
        title: "Risk workshop for each high-risk AI system",
        titleDe: "Pro Hochrisiko-AI Risiko-Workshop",
        description:
          "With developers, domain experts, ethics representatives and affected stakeholders. STRIDE-like methodology for AI risks.",
        descriptionDe:
          "Mit Entwicklern, Domain-Experten, Ethik-Vertretung, betroffenen Stakeholdern. STRIDE-ähnliche Methodik für AI-Risiken.",
        defaultDurationDays: 14,
      },
      {
        title: "Mitigation measures for each risk",
        titleDe: "Mitigations-Maßnahmen je Risiko",
        description:
          "E.g. bias mitigation through balanced training data, fallback logic, human-in-the-loop, output filters.",
        descriptionDe:
          "Z.B. Bias-Mitigation durch ausgewogene Trainingsdaten, Fallback-Logik, Human-in-the-Loop, Output-Filter.",
        deliverableType: "control",
        defaultDurationDays: 7,
      },
      {
        title: "Residual risk assessment + acceptance",
        titleDe: "Restrisiko-Bewertung + Akzeptanz",
        description:
          "If the residual risk after mitigation is too high: do not deploy the system or adjust its scope. Otherwise formal acceptance by top management.",
        descriptionDe:
          "Wenn Restrisiko nach Mitigationen zu hoch: System nicht deployen oder Scope anpassen. Sonst formale Akzeptanz durch GL.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "AI-D03",
    phaseCode: "do",
    sequence: 6,
    name: "Data governance + training data documentation",
    nameDe: "Daten-Governance + Trainingsdaten-Doku",
    description:
      "EU AI Act Art. 10: training, validation and test data sets must be relevant, representative, free of errors and complete. Where there is a risk of bias, additional diversity requirements apply. Mandatory: document data provenance, annotation procedures and processing steps.",
    descriptionDe:
      "EU AI Act Art. 10: Trainings-/Validierungs-/Test-Datensätze müssen relevant, repräsentativ, fehlerfrei, vollständig sein. Bei Bias-Risiko zusätzlich Diversity-Anforderungen. Pflicht: Datenherkunft, Annotierungs-Verfahren, Verarbeitungsschritte dokumentieren.",
    isoClause: "EU AI Act Art. 10",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["AI-D02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define data governance standards for AI",
        titleDe: "Daten-Governance-Standards für AI festlegen",
        description:
          "For each data set type: quality requirements, annotation standards, bias checks, versioning requirements.",
        descriptionDe:
          "Pro Datensatz-Typ: Qualitäts-Anforderungen, Annotierungs-Standards, Bias-Checks, Versionierungs-Anforderungen.",
        defaultDurationDays: 7,
        deliverableType: "policy",
      },
      {
        title: "Datasheet for each high-risk AI system",
        titleDe: "Pro Hochrisiko-AI Datenkarte (Datasheet)",
        description:
          "Mandatory fields: source, size, annotation, bias assessment, limitations, lifecycle. Standardized template (e.g. Datasheets for Datasets).",
        descriptionDe:
          "Pflicht-Felder: Quelle, Größe, Annotation, Bias-Bewertung, Limitationen, Lifecycle. Standardisiertes Template (z.B. Datasheets for Datasets).",
        deliverableType: "register",
        defaultDurationDays: 14,
      },
      {
        title: "Personal training data compliant with the DPMS",
        titleDe: "Personenbezogene Trainingsdaten DPMS-konform",
        description:
          "If personal data is used in training: GDPR legal basis, pseudonymization where possible, DPIA if high risk.",
        descriptionDe:
          "Wenn Personendaten in Training: GDPR-Rechtsgrundlage, Pseudonymisierung wenn möglich, DPIA wenn Hochrisiko.",
        defaultDurationDays: 7,
      },
      {
        title: "Implement bias testing",
        titleDe: "Bias-Testing implementieren",
        description:
          "Bias tests against protected attributes for each high-risk AI system, using established open-source fairness libraries. Version the reports.",
        descriptionDe:
          "Pro Hochrisiko-AI Bias-Tests gegen geschützte Attribute. Mit etablierten Open-Source-Fairness-Bibliotheken. Reports versionieren.",
        deliverableType: "evidence",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "AI-D04",
    phaseCode: "do",
    sequence: 7,
    name: "Technical documentation (Annex IV)",
    nameDe: "Technische Dokumentation (Annex IV)",
    description:
      "EU AI Act Art. 11 + Annex IV: technical documentation for each high-risk AI system. Mandatory contents: system description, design + development, data management, risk management, performance metrics, verification procedures, logging. Submitted to authorities + the notified body.",
    descriptionDe:
      "EU AI Act Art. 11 + Annex IV: technische Dokumentation pro Hochrisiko-AI. Pflicht-Inhalte: System-Beschreibung, Design + Entwicklung, Datenmanagement, Risiko-Management, Performance-Metriken, Verifikations-Verfahren, Logging. Vorlage für Behörden + Notified Body.",
    isoClause: "EU AI Act Art. 11",
    defaultOwnerRole: "admin",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["AI-D02"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Set up the technical documentation template",
        titleDe: "Vorlage für die technische Dokumentation aufsetzen",
        description:
          "Annex IV structure as a template. Version control. A separate instance for each system.",
        descriptionDe:
          "Annex-IV-Struktur als Template. Versions-Kontrolle. Pro System eigene Instanz.",
        defaultDurationDays: 5,
        deliverableType: "policy",
      },
      {
        title: "Write the technical documentation for each high-risk AI system",
        titleDe: "Pro Hochrisiko-AI technische Dokumentation schreiben",
        description:
          "Cross-functional effort: developers, architects, risk managers, data protection. Living document, versioned together with the system.",
        descriptionDe:
          "Multi-Function-Effort: Entwickler, Architekten, Risiko-Manager, Datenschutz. Living Document — wird mit System mitversioniert.",
        defaultDurationDays: 14,
        deliverableType: "evidence",
      },
      {
        title: "Review + approval",
        titleDe: "Review + Freigabe",
        description:
          "AI officer + sponsor review completeness + clarity (authorities must be able to follow it).",
        descriptionDe:
          "AI-Beauftragter + Sponsor reviewen Vollständigkeit + Verständlichkeit (Behörden müssen es nachvollziehen können).",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "AI-D05",
    phaseCode: "do",
    sequence: 8,
    name: "Human oversight design + logging",
    nameDe: "Konzept menschlicher Aufsicht (Human Oversight) + Logging",
    description:
      "EU AI Act Art. 12-14: high-risk AI must enable human oversight. Mandatory: logging of all significant events, clear information for the persons exercising oversight, ability to intervene (override, stop). Document an oversight concept for each system.",
    descriptionDe:
      "EU AI Act Art. 12-14: Hochrisiko-AI muss menschliche Aufsicht ermöglichen. Pflicht: Logging aller signifikanten Events, klare Information an Aufsichtspersonen, Eingriffs-Möglichkeit (Override, Stop). Pro System Oversight-Konzept dokumentieren.",
    isoClause: "EU AI Act Art. 12-14",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["AI-D02"],
    targetModuleLink: { module: "ai-act", route: "/ai-act/oversight-logs" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define logging requirements for each system",
        titleDe: "Logging-Anforderungen pro System festlegen",
        description:
          "Art. 12: what, when, who, result. Minimum retention (typically ≥ 6 months). Tamper protection.",
        descriptionDe:
          "Art. 12: was, wann, wer, Resultat. Mindest-Aufbewahrung (typisch ≥ 6 Monate). Manipulationsschutz.",
        defaultDurationDays: 7,
      },
      {
        title: "Implement logging",
        titleDe: "Logging implementieren",
        description:
          "For each system: audit trail in immutable storage. Integration into central logging (SIEM).",
        descriptionDe:
          "Pro System: Audit-Trail in unveränderbarem Speicher. Integration in zentrales Logging (SIEM).",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title: "Oversight concept for each system",
        titleDe: "Oversight-Konzept pro System",
        description:
          "Who oversees? When? How do they intervene? Which indicators signal a need to intervene? Training of the oversight personnel.",
        descriptionDe:
          "Wer überwacht? Wann? Wie greift er ein? Welche Indikatoren signalisieren Eingriffsbedarf? Schulung der Oversight-Personen.",
        defaultDurationDays: 7,
        deliverableType: "policy",
      },
      {
        title: "Train oversight personnel",
        titleDe: "Oversight-Personen schulen",
        description:
          "Conceptual foundations, system-specific operation, escalation paths. Refresher at least annually.",
        descriptionDe:
          "Konzeptuelle Grundlagen, System-spezifische Bedienung, Eskalations-Wege. Mindestens jährliche Auffrischung.",
        defaultDurationDays: 2,
      },
    ],
  },
  {
    code: "AI-D06",
    phaseCode: "do",
    sequence: 9,
    name: "Conformity assessment + CE marking",
    nameDe: "Konformitätsbewertung + CE-Kennzeichnung",
    description:
      "EU AI Act Art. 43: conformity assessment procedure depending on the AI system type. Certain high-risk AI: internal control (Annex VI) or notified body involvement (Annex VII). Output: EU declaration of conformity + CE marking. Prerequisite for placing on the EU market.",
    descriptionDe:
      "EU AI Act Art. 43: Conformity-Assessment-Verfahren je nach AI-System-Typ. Bestimmte Hochrisiko-AI: interne Kontrolle (Annex VI) oder Notified-Body-Beteiligung (Annex VII). Output: EU-Konformitätserklärung + CE-Kennzeichnung. Voraussetzung für Inverkehrbringen in EU.",
    isoClause: "EU AI Act Art. 43",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["AI-D04", "AI-D05"],
    targetModuleLink: {
      module: "ai-act",
      route: "/ai-act/conformity-assessments",
    },
    requiredEvidenceCount: 2,
    isMilestone: true,
    subtasks: [
      {
        title: "Choose the conformity route for each system",
        titleDe: "Conformity-Pfad pro System wählen",
        description:
          "Annex VI (internal control, for Annex III systems other than biometrics) or Annex VII (notified body). Document the rationale.",
        descriptionDe:
          "Annex VI (interne Kontrolle, für Annex-III-Systeme außer Biometrie) oder Annex VII (Notified Body). Begründung dokumentieren.",
        defaultDurationDays: 4,
      },
      {
        title: "Pre-market completeness check",
        titleDe: "Pre-Market-Vollständigkeits-Check",
        description:
          "Are all mandatory artifacts in place? Technical documentation, risk management, QMS, test reports, bias reports, logging evidence.",
        descriptionDe:
          "Alle Pflicht-Artefakte vorhanden? Technical Doc, Risiko-Mgmt, QMS, Test-Reports, Bias-Reports, Logging-Nachweise.",
        defaultDurationDays: 7,
      },
      {
        title: "Engage a notified body (if applicable)",
        titleDe: "Notified-Body-Beauftragung (wenn anwendbar)",
        description:
          "Selection + engagement + audit date. Mandatory for biometric systems.",
        descriptionDe:
          "Auswahl + Beauftragung + Audit-Termin. Bei biometrischen Systemen Pflicht.",
        defaultDurationDays: 7,
      },
      {
        title: "Draw up + sign the EU declaration of conformity",
        titleDe: "EU-Konformitätserklärung erstellen + signieren",
        description:
          "Annex V format. Signed by the responsible person. Retention for 10 years.",
        descriptionDe:
          "Annex V-Format. Verantwortlicher unterzeichnet. Aufbewahrung 10 Jahre.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "EU database registration (Art. 49)",
        titleDe: "EU-Datenbank-Registrierung (Art. 49)",
        description:
          "Mandatory for Annex III systems. Entry in the EU AI database (once operational).",
        descriptionDe:
          "Pflicht für Annex-III-Systeme. EU-AI-Database (sobald operativ) Eintrag.",
        defaultDurationDays: 4,
      },
      {
        title: "Affix the CE marking",
        titleDe: "CE-Kennzeichnung anbringen",
        description:
          "On the product + documentation. Where applicable: add the notified body number.",
        descriptionDe:
          "Auf Produkt + Dokumentation. Wenn anwendbar: Notified-Body-Nummer beifügen.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "AI-C01",
    phaseCode: "check",
    sequence: 10,
    name: "FRIA for high-risk deployments",
    nameDe: "FRIA für Hochrisiko-Deployments",
    description:
      "EU AI Act Art. 27: fundamental rights impact assessment for deployers of high-risk AI in specific contexts (public bodies, private entities affecting essential services). The FRIA assesses the impact on fundamental rights before deployment.",
    descriptionDe:
      "EU AI Act Art. 27: Fundamental Rights Impact Assessment für Deployer von Hochrisiko-AI in spezifischen Kontexten (öffentliche Einrichtungen, private mit Auswirkung auf wesentliche Dienstleistungen). FRIA bewertet Auswirkung auf Grundrechte vor Deployment.",
    isoClause: "EU AI Act Art. 27",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["AI-D06"],
    targetModuleLink: { module: "ai-act", route: "/ai-act/frias" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Check the FRIA obligation triggers",
        titleDe: "FRIA-Pflicht-Trigger prüfen",
        description:
          "Art. 27(1): public body, or private entity assessing creditworthiness or life/health insurance risks. Check each system individually.",
        descriptionDe:
          "Art. 27 Abs. 1: öffentliche Einrichtung oder private mit Bewertung von Bonität, Lebens-/Krankenversicherungs-Risiken. Pro System einzeln prüfen.",
        defaultDurationDays: 5,
      },
      {
        title: "Write a FRIA for each system",
        titleDe: "FRIA pro System schreiben",
        description:
          "Mandatory contents (Art. 27(1)): intended purpose, categories of persons, risks of harm, human oversight, risk mitigation measures.",
        descriptionDe:
          "Pflicht-Inhalte (Art. 27 Abs. 1): Verwendungszweck, Personenkategorien, Schadens-Risiken, menschliche Aufsicht, Maßnahmen zur Risiko-Mitigation.",
        deliverableType: "evidence",
        defaultDurationDays: 14,
      },
      {
        title: "Supervisory authority notification (if mandatory)",
        titleDe: "Aufsichtsbehörden-Notification (wenn Pflicht)",
        description:
          "Art. 27(3): in addition to the FRIA, notification to the market surveillance authority.",
        descriptionDe:
          "Art. 27 Abs. 3: zusätzlich zur FRIA Notification an Markt-Überwachungs-Behörde.",
        defaultDurationDays: 7,
      },
      {
        title: "FRIA resubmission cadence",
        titleDe: "FRIA-Wiedervorlage-Cadence",
        description:
          "Re-assessment upon significant change or periodically (e.g. annually).",
        descriptionDe:
          "Bei wesentlicher Änderung oder regelmäßig (z.B. jährlich) Re-Assessment.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "AI-C02",
    phaseCode: "check",
    sequence: 11,
    name: "AIMS internal audit",
    nameDe: "Internes Audit AIMS",
    description:
      "Audit of AIMS conformity. Samples from the AI system inventory, risk classification, technical documentation, risk management, logging, oversight. Output: audit report with nonconformities (NCs) for year-2 improvement.",
    descriptionDe:
      "Audit der AIMS-Konformität. Stichproben in AI-System-Inventar, Risiko-Klassifikation, Technical Documentation, Risiko-Management, Logging, Oversight. Output: Audit-Bericht mit NCs für Y2-Verbesserung.",
    defaultOwnerRole: "auditor",
    defaultDurationDays: 21,
    prerequisiteStepCodes: ["AI-D06"],
    targetModuleLink: { module: "audit", route: "/audit" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Audit plan + checklists",
        titleDe: "Audit-Plan + Checklisten",
        description:
          "An audit question for each ISO 42001 clause + EU AI Act article. Sampling logic (in-depth review of 5-10% of AI systems).",
        descriptionDe:
          "Pro ISO-42001-Klausel + EU AI Act-Artikel Audit-Frage. Stichproben-Logik (5-10% AI-Systeme tiefe Prüfung).",
        defaultDurationDays: 4,
      },
      {
        title: "Auditor briefing + independence",
        titleDe: "Auditor-Briefing + Unabhängigkeit",
        description:
          "3rd line or external support. No dual role with the AI officer.",
        descriptionDe:
          "3rd Line oder externe Hilfe. Keine Personalunion mit AI-Beauftragtem.",
        defaultDurationDays: 2,
      },
      {
        title: "Audit execution",
        titleDe: "Audit-Durchführung",
        description:
          "Interviews, document sampling, testing of logging completeness, validation of the classification, observation of oversight actions.",
        descriptionDe:
          "Interviews, Dokumenten-Stichproben, Test der Logging-Vollständigkeit, Validierung der Klassifikation, Beobachtung von Oversight-Aktionen.",
        defaultDurationDays: 10,
      },
      {
        title: "Audit report + NC treatment",
        titleDe: "Audit-Bericht + NC-Treatment",
        description:
          "Categorize findings + record them in the NC module. Owner + deadline for each NC.",
        descriptionDe:
          "Findings-Kategorisierung + NC-Modul-Eintrag. Owner + Frist je NC.",
        deliverableType: "evidence",
        defaultDurationDays: 5,
      },
    ],
  },
  {
    code: "AI-C03",
    phaseCode: "check",
    sequence: 12,
    name: "Penetration test of ML models (adversarial robustness)",
    nameDe: "Penetrations-Test ML-Modelle (Adversarial Robustness)",
    description:
      "Specific AI security tests: adversarial examples (manipulated inputs), model inversion, membership inference, model stealing, prompt injection (LLM). Using established open-source tools for adversarial robustness and LLM testing.",
    descriptionDe:
      "Spezifische AI-Sicherheits-Tests: Adversarial Examples (manipulierte Inputs), Model-Inversion, Membership-Inference, Model-Stealing, Prompt-Injection (LLM). Mit etablierten Open-Source-Werkzeugen für Adversarial-Robustness- und LLM-Tests.",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["AI-D06"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define test scope + methodology",
        titleDe: "Test-Scope + Methodik festlegen",
        description:
          "Which models (high-risk first), which attacks (typically adversarial examples + prompt injection for LLMs).",
        descriptionDe:
          "Welche Modelle (Hochrisiko first), welche Angriffe (typisch: Adversarial Examples + Prompt Injection bei LLMs).",
        defaultDurationDays: 3,
      },
      {
        title: "Perform the penetration test",
        titleDe: "Pen-Test durchführen",
        description:
          "With a specialized tester (internal or external). Steps: reconnaissance, attack, evaluation, report.",
        descriptionDe:
          "Mit spezialisiertem Tester (intern oder extern). Schritte: Recon, Angriff, Auswertung, Report.",
        defaultDurationDays: 7,
      },
      {
        title: "Findings into the vulnerability module + treatment",
        titleDe: "Findings ins Vuln-Modul + Treatment",
        description:
          "Owner + deadline for each finding. Mitigations: adversarial training, input sanitization, rate limiting, output filters.",
        descriptionDe:
          "Pro Finding Owner + Frist. Mitigations: Adversarial Training, Input-Sanitization, Rate-Limiting, Output-Filter.",
        defaultDurationDays: 4,
        deliverableType: "evidence",
      },
    ],
  },
  {
    code: "AI-A01",
    phaseCode: "act",
    sequence: 13,
    name: "AIMS management review",
    nameDe: "Management-Review AIMS",
    description:
      "Annual management review of AIMS effectiveness. Inputs: audit results, AI inventory updates, incidents, penetration test reports, new regulation (AI Act implementing details, codes of conduct). Output: year-2 decisions + resources.",
    descriptionDe:
      "Jährliches Management-Review der AIMS-Wirksamkeit. Inputs: Audit-Ergebnisse, AI-Inventar-Updates, Incidents, Pen-Test-Reports, neue Regulatorik (AI Act-Konkretisierungen, Verhaltenskodizes). Output: Y2-Beschlüsse + Ressourcen.",
    isoClause: "ISO 42001 §9.3",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["AI-C02"],
    targetModuleLink: { module: "isms", route: "/isms/reviews" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    subtasks: [
      {
        title: "Compile the inputs",
        titleDe: "Inputs zusammenstellen",
        description:
          "Audit report, NC status, AI inventory changes, risk situation, stakeholder feedback, incidents, new regulation.",
        descriptionDe:
          "Audit-Bericht, NC-Status, AI-Inventar-Veränderungen, Risiko-Lage, Stakeholder-Feedback, Incidents, neue Regulatorik.",
        defaultDurationDays: 5,
      },
      {
        title: "Management review meeting (90 min)",
        titleDe: "Management-Review-Termin (90 min)",
        description:
          "Top management + AI officer + AI committee + sponsor. Structured according to 9.3 inputs/outputs.",
        descriptionDe:
          "GL + AI-Beauftragter + AI-Komitee + Sponsor. Strukturiert nach 9.3 Inputs/Outputs.",
        defaultDurationDays: 1,
      },
      {
        title: "Record + track decisions",
        titleDe: "Beschlüsse protokollieren + tracken",
        description:
          "Improvements, investments, staffing, policy adjustments. Owner + deadline for each decision.",
        descriptionDe:
          "Verbesserungen, Investitionen, Personal-Aufbau, Anpassungen Politik. Owner + Frist je Beschluss.",
        deliverableType: "evidence",
        defaultDurationDays: 4,
      },
      {
        title: "Derive the year-2 roadmap from the decisions",
        titleDe: "Y2-Roadmap aus Beschlüssen ableiten",
        description:
          "Create follow-up steps in the Programme Cockpit. Quantify the budget requirement.",
        descriptionDe:
          "Folge-Steps im Programme Cockpit anlegen. Budget-Bedarf quantifizieren.",
        defaultDurationDays: 4,
      },
    ],
  },
  {
    code: "AI-A02",
    phaseCode: "act",
    sequence: 14,
    name: "Post-market monitoring plan",
    nameDe:
      "Plan zur Beobachtung nach dem Inverkehrbringen (Post-Market-Monitoring)",
    description:
      "EU AI Act Art. 72: providers must actively monitor high-risk AI after it has been placed on the market. Collection + analysis of performance data, incidents, user feedback. A PMM plan + actual monitoring for each system.",
    descriptionDe:
      "EU AI Act Art. 72: Anbieter müssen Hochrisiko-AI nach Inverkehrbringen aktiv überwachen. Sammlung + Analyse von Performance-Daten, Vorfällen, User-Feedback. Pro System ein PMM-Plan + tatsächliches Monitoring.",
    isoClause: "EU AI Act Art. 72",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["AI-A01"],
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "PMM methodology + template",
        titleDe: "PMM-Methodik + Template",
        description:
          "What is monitored and how? Performance drift, bias shift, user complaints, incident statistics. Reporting cadence.",
        descriptionDe:
          "Was wird wie überwacht? Performance-Drift, Bias-Verschiebung, User-Beschwerden, Incident-Statistik. Reporting-Cadence.",
        defaultDurationDays: 7,
        deliverableType: "policy",
      },
      {
        title: "PMM plan for each high-risk AI system",
        titleDe: "PMM-Plan pro Hochrisiko-AI",
        description:
          "Plan with metrics, thresholds, responsible persons, escalation paths.",
        descriptionDe:
          "Plan mit Metriken, Schwellen, Verantwortlichen, Eskalations-Wegen.",
        deliverableType: "policy",
        defaultDurationDays: 5,
      },
      {
        title: "PMM implementation + operationalization",
        titleDe: "PMM-Implementierung + Operationalisierung",
        description:
          "Set up monitoring tooling, configure alerts, reporting dashboard for the AI officer.",
        descriptionDe:
          "Monitoring-Tooling aufsetzen, Alerts konfigurieren, Reporting-Dashboard für AI-Beauftragten.",
        defaultDurationDays: 2,
        deliverableType: "control",
      },
    ],
  },
  {
    code: "AI-A03",
    phaseCode: "act",
    sequence: 15,
    name: "Incident reporting to the market surveillance authority",
    nameDe: "Incident-Reporting an Marktüberwachungsbehörde",
    description:
      "EU AI Act Art. 73: providers must report serious incidents to the market surveillance authority within 15 days (3 days in the event of death or serious disruption of critical infrastructure). Workflow + templates must be prepared in advance.",
    descriptionDe:
      "EU AI Act Art. 73: Anbieter müssen schwerwiegende Vorfälle binnen 15 Tagen (3 Tage bei Tod oder ernsthafter Schädigung wesentlicher Infrastruktur) an Marktüberwachungsbehörde melden. Workflow + Templates müssen vorbereitet sein.",
    isoClause: "EU AI Act Art. 73",
    defaultOwnerRole: "admin",
    defaultDurationDays: 14,
    prerequisiteStepCodes: ["AI-A02"],
    targetModuleLink: { module: "ai-act", route: "/ai-act/incidents" },
    requiredEvidenceCount: 1,
    subtasks: [
      {
        title: "Define AI incident definition + thresholds",
        titleDe: "AI-Incident-Definition + Schwellen festlegen",
        description:
          "Art. 3(49): 'serious incident'. In-house triage table: what is reportable, what is internal only.",
        descriptionDe:
          "Art. 3 Nr. 49: 'serious incident'. Eigene Triage-Tabelle: was ist meldepflichtig, was nur intern.",
        defaultDurationDays: 4,
        deliverableType: "policy",
      },
      {
        title: "Incident workflow in the AI Act module",
        titleDe: "Incident-Workflow im AI-Act-Modul",
        description:
          "Capture, triage, investigation, reporting, corrective actions, lessons learned. SLA monitor (3d/15d).",
        descriptionDe:
          "Erfassung, Triage, Investigation, Meldung, Korrekturmaßnahmen, Lessons Learned. SLA-Monitor (3d/15d).",
        defaultDurationDays: 7,
        deliverableType: "control",
      },
      {
        title: "Authority reporting templates",
        titleDe: "Behörden-Meldetemplates",
        description:
          "Prepared in advance for each authority. Saves precious hours during an incident.",
        descriptionDe:
          "Vorgefertigt pro Behörde. Spart kostbare Stunden bei Vorfall.",
        defaultDurationDays: 2,
      },
      {
        title: "Tabletop exercise of the incident workflow",
        titleDe: "Tabletop-Übung Incident-Workflow",
        description:
          "Run through a realistic scenario: can the team report within 15 days? Close the gaps.",
        descriptionDe:
          "Realistisches Szenario durchspielen: kann das Team in 15d melden? Lücken schließen.",
        deliverableType: "evidence",
        defaultDurationDays: 1,
      },
    ],
  },
];

const ISO_42001_TEMPLATE: SeedTemplate = {
  code: "iso42001-2023",
  msType: "aims",
  name: "ISO/IEC 42001:2023 — AIMS implementation",
  nameDe: "ISO/IEC 42001:2023 — AIMS-Einführung",
  description:
    "Guided implementation process for an AI management system according to ISO/IEC 42001:2023 with EU AI Act mapping.",
  descriptionDe:
    "Geführter Einführungsprozess für ein AI Management System nach ISO/IEC 42001:2023 mit EU-AI-Act-Mapping.",
  version: "1.1",
  frameworkCodes: ["ISO42001:2023", "EUAIAct"],
  estimatedDurationDays: 270,
  phases: [
    {
      code: "setup",
      sequence: 0,
      name: "Programme setup",
      nameDe: "Programm-Setup",
      pdcaPhase: "plan",
      defaultDurationDays: 14,
    },
    {
      code: "plan",
      sequence: 1,
      name: "PLAN — Policy + classification",
      nameDe: "PLAN — Politik + Klassifikation",
      pdcaPhase: "plan",
      defaultDurationDays: 60,
    },
    {
      code: "do",
      sequence: 2,
      name: "DO — Inventory + conformity",
      nameDe: "DO — Inventar + Konformität",
      pdcaPhase: "do",
      defaultDurationDays: 120,
    },
    {
      code: "check",
      sequence: 3,
      name: "CHECK — Oversight + audit",
      nameDe: "CHECK — Aufsicht + Audit",
      pdcaPhase: "check",
      defaultDurationDays: 60,
    },
    {
      code: "act",
      sequence: 4,
      name: "ACT — Review + post-market",
      nameDe: "ACT — Review + Marktbeobachtung",
      pdcaPhase: "act",
      defaultDurationDays: 30,
    },
  ],
  steps: ISO_42001_STEPS,
};

// ──────────────────────────────────────────────────────────────
// All templates
// ──────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────
// All templates
// ──────────────────────────────────────────────────────────────

export const PROGRAMME_TEMPLATE_SEEDS: SeedTemplate[] = [
  ISO_27001_TEMPLATE,
  ISO_22301_TEMPLATE,
  GDPR_TEMPLATE,
  ISO_42001_TEMPLATE,
  // CIS Controls v8 — IG1, IG2, IG3 (additive)
  ...CIS_TEMPLATES,
];

// ──────────────────────────────────────────────────────────────
// Seeding
// ──────────────────────────────────────────────────────────────

export interface ProgrammeSeedResult {
  templatesSeeded: number;
  phasesSeeded: number;
  stepsSeeded: number;
  subtasksSeeded: number;
  /** [OP-533] Existing templates whose texts were brought up to the seed. */
  templatesCorrected: number;
  /** [OP-533] Rows (template, phase, step, subtask) updated or added. */
  rowsCorrected: number;
}

/**
 * [OP-533] Fingerprint of one template's seed data. Stored in
 * `programme_template.metadata.seedHash`; a template whose fingerprint
 * matches is skipped without a single further query or write, so the seed can
 * run on every templates list request (GET /api/v1/programmes/templates) and
 * on every deploy at the cost of one SELECT.
 */
function seedHash(seed: SeedTemplate): string {
  return createHash("sha256").update(JSON.stringify(seed)).digest("hex");
}

/** Equal, treating `undefined` and `null` alike. */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function phaseValues(phase: SeedPhase) {
  return {
    code: phase.code,
    sequence: phase.sequence,
    name: phase.name,
    nameDe: phase.nameDe,
    description: phase.description ?? null,
    descriptionDe: phase.descriptionDe ?? null,
    pdcaPhase: phase.pdcaPhase,
    defaultDurationDays: phase.defaultDurationDays,
    isGate: phase.isGate ?? false,
    gateCriteria: phase.gateCriteria ?? [],
  };
}

function stepValues(step: SeedStep) {
  return {
    code: step.code,
    sequence: step.sequence,
    name: step.name,
    nameDe: step.nameDe,
    description: step.description ?? null,
    descriptionDe: step.descriptionDe ?? null,
    isoClause: step.isoClause ?? null,
    defaultOwnerRole: step.defaultOwnerRole ?? null,
    defaultDurationDays: step.defaultDurationDays,
    prerequisiteStepCodes: step.prerequisiteStepCodes ?? [],
    targetModuleLink: step.targetModuleLink ?? {},
    requiredEvidenceCount: step.requiredEvidenceCount ?? 0,
    isMandatory: step.isMandatory ?? true,
    isMilestone: step.isMilestone ?? false,
  };
}

function subtaskValues(sub: SeedSubtask, index: number) {
  return {
    sequence: index + 1,
    title: sub.title,
    titleDe: sub.titleDe,
    description: sub.description ?? null,
    descriptionDe: sub.descriptionDe ?? null,
    defaultOwnerRole: sub.defaultOwnerRole ?? null,
    defaultDurationDays: sub.defaultDurationDays ?? 1,
    deliverableType: sub.deliverableType ?? null,
    isMandatory: sub.isMandatory ?? true,
  };
}

async function insertSubtasks(
  templateStepId: string,
  subtasks: Array<{ sub: SeedSubtask; index: number }>,
): Promise<number> {
  if (subtasks.length === 0) return 0;
  await db.insert(programmeTemplateSubtask).values(
    subtasks.map(({ sub, index }) => ({
      templateStepId,
      ...subtaskValues(sub, index),
    })),
  );
  return subtasks.length;
}

async function insertTemplate(
  seed: SeedTemplate,
  hash: string,
  result: ProgrammeSeedResult,
): Promise<void> {
  const templateRows = await db
    .insert(programmeTemplate)
    .values({
      code: seed.code,
      msType: seed.msType,
      name: seed.name,
      nameDe: seed.nameDe,
      description: seed.description,
      descriptionDe: seed.descriptionDe,
      version: seed.version,
      frameworkCodes: seed.frameworkCodes,
      estimatedDurationDays: seed.estimatedDurationDays,
      publishedAt: new Date(),
      isActive: true,
      metadata: { seedHash: hash },
    })
    .returning();
  // [OP-065] `.returning()` yields exactly one row here; without it there is
  // no template for phases and steps to hang on. Aborting is the right
  // answer — the seed must not carry on with half trees and finally report
  // "templatesSeeded: 12".
  const templateRow = requireRow(templateRows, `create template ${seed.code}`);
  result.templatesSeeded++;

  const phaseCodeToId = new Map<string, string>();
  for (const phase of seed.phases) {
    const phaseRows = await db
      .insert(programmeTemplatePhase)
      .values({ templateId: templateRow.id, ...phaseValues(phase) })
      .returning();
    phaseCodeToId.set(
      phase.code,
      requireRow(phaseRows, `create phase ${phase.code} in ${seed.code}`).id,
    );
    result.phasesSeeded++;
  }

  for (const step of seed.steps) {
    const phaseId = phaseCodeToId.get(step.phaseCode);
    if (!phaseId) {
      throw new Error(
        `Seed consistency error: phase ${step.phaseCode} is not in template ${seed.code}`,
      );
    }
    const stepRows = await db
      .insert(programmeTemplateStep)
      .values({ templateId: templateRow.id, phaseId, ...stepValues(step) })
      .returning();
    const stepRow = requireRow(
      stepRows,
      `create step ${step.code} in ${seed.code}`,
    );
    result.stepsSeeded++;
    const subtaskCount = await insertSubtasks(
      stepRow.id,
      (step.subtasks ?? []).map((sub, index) => ({ sub, index })),
    );
    result.subtasksSeeded += subtaskCount;
  }
}

/**
 * [OP-533] Brings an existing template up to its seed: the bilingual texts
 * (and gate criteria) of the template, its phases, steps and subtasks, matched
 * by phase code, step code and subtask sequence; phases, steps and subtasks
 * the seed has and the installation lacks are added. Only rows whose values
 * differ are written, so the audit trail records real changes only. Rows the
 * seed no longer has are left alone: programmes created from the template
 * still reference them.
 */
async function correctTemplate(
  templateId: string,
  metadata: Record<string, unknown>,
  seed: SeedTemplate,
  hash: string,
  result: ProgrammeSeedResult,
): Promise<void> {
  let rows = 0;

  const [tpl] = await db
    .select()
    .from(programmeTemplate)
    .where(eq(programmeTemplate.id, templateId));
  if (
    tpl &&
    (!same(tpl.name, seed.name) ||
      !same(tpl.nameDe, seed.nameDe) ||
      !same(tpl.description, seed.description) ||
      !same(tpl.descriptionDe, seed.descriptionDe))
  ) {
    await db
      .update(programmeTemplate)
      .set({
        name: seed.name,
        nameDe: seed.nameDe,
        description: seed.description,
        descriptionDe: seed.descriptionDe,
        updatedAt: new Date(),
      })
      .where(eq(programmeTemplate.id, templateId));
    rows++;
  }

  const phases = await db
    .select()
    .from(programmeTemplatePhase)
    .where(eq(programmeTemplatePhase.templateId, templateId));
  const phaseByCode = new Map(phases.map((p) => [p.code, p]));
  const phaseIdByCode = new Map(phases.map((p) => [p.code, p.id]));
  for (const phase of seed.phases) {
    const want = phaseValues(phase);
    const have = phaseByCode.get(phase.code);
    if (!have) {
      const inserted = await db
        .insert(programmeTemplatePhase)
        .values({ templateId, ...want })
        .returning();
      phaseIdByCode.set(
        phase.code,
        requireRow(inserted, `add phase ${phase.code} to ${seed.code}`).id,
      );
      rows++;
      continue;
    }
    if (
      !same(have.name, want.name) ||
      !same(have.nameDe, want.nameDe) ||
      !same(have.description, want.description) ||
      !same(have.descriptionDe, want.descriptionDe) ||
      !same(have.gateCriteria, want.gateCriteria)
    ) {
      await db
        .update(programmeTemplatePhase)
        .set({
          name: want.name,
          nameDe: want.nameDe,
          description: want.description,
          descriptionDe: want.descriptionDe,
          gateCriteria: want.gateCriteria,
        })
        .where(eq(programmeTemplatePhase.id, have.id));
      rows++;
    }
  }

  const steps = await db
    .select()
    .from(programmeTemplateStep)
    .where(eq(programmeTemplateStep.templateId, templateId));
  const stepByCode = new Map(steps.map((s) => [s.code, s]));
  const subtasks = steps.length
    ? await db
        .select()
        .from(programmeTemplateSubtask)
        .innerJoin(
          programmeTemplateStep,
          eq(programmeTemplateStep.id, programmeTemplateSubtask.templateStepId),
        )
        .where(eq(programmeTemplateStep.templateId, templateId))
    : [];
  const subtaskKey = (stepId: string, sequence: number) =>
    `${stepId}#${sequence}`;
  const subtaskByKey = new Map(
    subtasks.map((r) => [
      subtaskKey(
        r.programme_template_subtask.templateStepId,
        r.programme_template_subtask.sequence,
      ),
      r.programme_template_subtask,
    ]),
  );

  for (const step of seed.steps) {
    const want = stepValues(step);
    let stepId = stepByCode.get(step.code)?.id;
    const have = stepByCode.get(step.code);
    if (!have) {
      const phaseId = phaseIdByCode.get(step.phaseCode);
      if (!phaseId) {
        throw new Error(
          `Seed consistency error: phase ${step.phaseCode} is not in template ${seed.code}`,
        );
      }
      const inserted = await db
        .insert(programmeTemplateStep)
        .values({ templateId, phaseId, ...want })
        .returning();
      stepId = requireRow(inserted, `add step ${step.code} to ${seed.code}`).id;
      rows++;
    } else if (
      !same(have.name, want.name) ||
      !same(have.nameDe, want.nameDe) ||
      !same(have.description, want.description) ||
      !same(have.descriptionDe, want.descriptionDe)
    ) {
      await db
        .update(programmeTemplateStep)
        .set({
          name: want.name,
          nameDe: want.nameDe,
          description: want.description,
          descriptionDe: want.descriptionDe,
        })
        .where(eq(programmeTemplateStep.id, have.id));
      rows++;
    }
    if (!stepId) continue;

    const missing: Array<{ sub: SeedSubtask; index: number }> = [];
    for (const [index, sub] of (step.subtasks ?? []).entries()) {
      const wantSub = subtaskValues(sub, index);
      const haveSub = subtaskByKey.get(subtaskKey(stepId, wantSub.sequence));
      if (!haveSub) {
        missing.push({ sub, index });
        continue;
      }
      if (
        !same(haveSub.title, wantSub.title) ||
        !same(haveSub.titleDe, wantSub.titleDe) ||
        !same(haveSub.description, wantSub.description) ||
        !same(haveSub.descriptionDe, wantSub.descriptionDe)
      ) {
        await db
          .update(programmeTemplateSubtask)
          .set({
            title: wantSub.title,
            titleDe: wantSub.titleDe,
            description: wantSub.description,
            descriptionDe: wantSub.descriptionDe,
          })
          .where(eq(programmeTemplateSubtask.id, haveSub.id));
        rows++;
      }
    }
    rows += await insertSubtasks(stepId, missing);
  }

  await db
    .update(programmeTemplate)
    .set({ metadata: { ...metadata, seedHash: hash } })
    .where(eq(programmeTemplate.id, templateId));

  result.templatesCorrected++;
  result.rowsCorrected += rows;
}

/**
 * Seeds the programme templates and corrects existing ones.
 *
 * - A template (code, version) the database lacks is created in full.
 * - [OP-533] A template the database has is brought up to the seed's texts
 *   (`correctTemplate`) unless its stored fingerprint already matches, so a
 *   second run neither writes nor produces audit rows.
 *
 * Run by `deploy/update-all.sh` (run-programme-templates.ts), `seed-all.ts`
 * and lazily by GET /api/v1/programmes/templates.
 */
export async function seedProgrammeTemplates(): Promise<ProgrammeSeedResult> {
  const result: ProgrammeSeedResult = {
    templatesSeeded: 0,
    phasesSeeded: 0,
    stepsSeeded: 0,
    subtasksSeeded: 0,
    templatesCorrected: 0,
    rowsCorrected: 0,
  };

  const existing = await db
    .select({
      id: programmeTemplate.id,
      code: programmeTemplate.code,
      version: programmeTemplate.version,
      metadata: programmeTemplate.metadata,
    })
    .from(programmeTemplate);

  for (const seed of PROGRAMME_TEMPLATE_SEEDS) {
    const hash = seedHash(seed);
    const row = existing.find(
      (t) => t.code === seed.code && t.version === seed.version,
    );
    if (!row) {
      await insertTemplate(seed, hash, result);
      continue;
    }
    const metadata =
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {};
    if (metadata.seedHash === hash) continue;
    await correctTemplate(row.id, metadata, seed, hash, result);
  }

  return result;
}

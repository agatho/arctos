// CIS Controls v8 — programme templates for implementation groups IG1, IG2, IG3
//
// CIS Critical Security Controls v8 is a prioritized catalog of measures
// (18 controls, 153 safeguards) published by the Center for Internet
// Security. The implementation groups bundle safeguards by maturity and
// resources:
//
//   IG1 (Implementation Group 1): "Essential Cyber Hygiene" — 56 safeguards.
//        The minimum target for every organization, focused on standard
//        defense against opportunistic attacks.
//   IG2 (Implementation Group 2): IG1 + 74 more = 130 safeguards.
//        Enterprise cybersecurity, protects against targeted attacks.
//   IG3 (Implementation Group 3): IG2 + 23 more = 153 safeguards.
//        Protection against APTs, insider threats and zero-day risks.
//
// Additivity: every higher IG contains ALL safeguards of the lower ones plus
// additional ones. The three templates mirror that — IG2 is a superset of
// IG1, IG3 a superset of IG2.
//
// [OP-533] Texts are bilingual: English in `name` / `title` /
// `description`, German in the `...De` fields.
//
// References:
//   - https://www.cisecurity.org/controls/v8
//   - CIS Controls v8.1.1 mappings (for cross-framework linking)

import type {
  SeedPhase,
  SeedStep,
  SeedSubtask,
  SeedTemplate,
} from "./programme-template-types";

// ──────────────────────────────────────────────────────────────
// Phases — shared by all 3 IG templates
// ──────────────────────────────────────────────────────────────

const CIS_PHASES: SeedPhase[] = [
  {
    code: "setup",
    sequence: 0,
    name: "Programme setup",
    nameDe: "Programm-Setup",
    pdcaPhase: "plan",
    defaultDurationDays: 14,
    description:
      "Programme charter, scope, ownership model, initial tooling configuration.",
    descriptionDe:
      "Programm-Charter, Scope, Owner-Modell, Tooling-Erstkonfiguration.",
  },
  {
    code: "foundation",
    sequence: 1,
    name: "Foundation — Inventories (Controls 1-3)",
    nameDe: "Foundation — Inventare (Controls 1-3)",
    pdcaPhase: "plan",
    defaultDurationDays: 90,
    isGate: true,
    gateCriteria: [
      {
        check: "asset_inventory_v1",
        description: "Asset inventory v1 (hardware + software) is available",
        descriptionDe: "Asset-Inventar v1 (Hardware + Software) liegt vor",
      },
      {
        check: "data_inventory_v1",
        description: "Data catalog v1 with classification exists",
        descriptionDe: "Datenkatalog v1 mit Klassifikation existiert",
      },
    ],
    description:
      "Every CIS implementation fails without up-to-date inventories — hardware, software, data.",
    descriptionDe:
      "Jede CIS-Implementierung scheitert ohne aktuelle Inventare — Hardware, Software, Daten.",
  },
  {
    code: "configuration",
    sequence: 2,
    name: "Configuration & Identity (Controls 4-6)",
    nameDe: "Konfiguration & Identität (Controls 4-6)",
    pdcaPhase: "do",
    defaultDurationDays: 120,
    isGate: true,
    gateCriteria: [
      {
        check: "mfa_admin_remote_external",
        description: "MFA active for admin, remote access and external apps",
        descriptionDe: "MFA für Admin, Remote-Access und externe Apps aktiv",
      },
      {
        check: "hardening_baselines_applied",
        description:
          "Hardening baselines applied to ≥ 90 % of enterprise assets",
        descriptionDe:
          "Hardening-Baselines auf ≥ 90 % der Enterprise-Assets angewendet",
      },
    ],
    description:
      "Secure configuration of all assets + identity and access management.",
    descriptionDe:
      "Sichere Konfiguration aller Assets + Identity- und Access-Management.",
  },
  {
    code: "detection",
    sequence: 3,
    name: "Detection & Defense (Controls 7-13)",
    nameDe: "Erkennung & Abwehr (Controls 7-13)",
    pdcaPhase: "do",
    defaultDurationDays: 120,
    isGate: true,
    gateCriteria: [
      {
        check: "vuln_management_running",
        description:
          "Vulnerability scanner delivers weekly reports, patch SLA documented",
        descriptionDe:
          "Vulnerability-Scanner liefert wöchentlich Reports, Patch-SLA dokumentiert",
      },
      {
        check: "centralized_logging",
        description: "Audit logs centralized (SIEM or equivalent)",
        descriptionDe: "Audit-Logs zentralisiert (SIEM oder gleichwertig)",
      },
      {
        check: "backup_restore_tested",
        description: "Restore test of a critical system successfully performed",
        descriptionDe:
          "Restore-Test eines kritischen Systems erfolgreich durchgeführt",
      },
    ],
    description:
      "Vulnerability management, logging, email/browser protection, anti-malware, recovery, network hardening.",
    descriptionDe:
      "Vulnerability-Management, Logging, E-Mail-/Browser-Schutz, Anti-Malware, Recovery, Network-Hardening.",
  },
  {
    code: "operate",
    sequence: 4,
    name: "Operate — Awareness, Vendors, AppSec, IR, PenTest (Controls 14-18)",
    nameDe:
      "Betrieb — Awareness, Dienstleister, AppSec, IR, PenTest (Controls 14-18)",
    pdcaPhase: "check",
    defaultDurationDays: 90,
    isGate: true,
    gateCriteria: [
      {
        check: "awareness_round_1",
        description: "First awareness round completed, ≥ 80 % completion rate",
        descriptionDe: "Awareness-Erstrunde abgeschlossen, ≥ 80 % Quote",
      },
      {
        check: "incident_response_plan",
        description:
          "Incident response plan documented + tabletop exercise conducted",
        descriptionDe: "Incident-Response-Plan dokumentiert + Tabletop geübt",
      },
    ],
    description:
      "Awareness, service provider management, application security, incident response, penetration testing.",
    descriptionDe:
      "Awareness, Service-Provider-Management, Application-Security, Incident-Response, Penetration-Testing.",
  },
  {
    code: "review",
    sequence: 5,
    name: "Review & Continuous Improvement",
    nameDe: "Review & kontinuierliche Verbesserung",
    pdcaPhase: "act",
    defaultDurationDays: 30,
    description: "Programme review, maturity assessment, year-2 roadmap.",
    descriptionDe: "Programm-Review, Maturity-Assessment, Y2-Roadmap.",
  },
];

// ──────────────────────────────────────────────────────────────
// Step definitions — one step per control, subtasks IG-specific.
// The `_buildSafeguards` helper returns the safeguards per IG level.
// ──────────────────────────────────────────────────────────────

interface ControlSpec {
  controlNum: number;
  code: string; // CIS-1, CIS-2, ...
  phaseCode: string;
  sequence: number; // unique per template
  name: string;
  nameDe: string;
  description: string;
  descriptionDe: string;
  defaultOwnerRole: string;
  defaultDurationDays: number;
  prerequisiteStepCodes?: string[];
  targetModuleLink?: { module?: string; route?: string };
  requiredEvidenceCount?: number;
  isMilestone?: boolean;
  /** Safeguards split by IG. Order = safeguard number. */
  safeguardsIg1: SeedSubtask[];
  safeguardsIg2Additional: SeedSubtask[];
  safeguardsIg3Additional: SeedSubtask[];
}

const CIS_CONTROL_SPECS: ControlSpec[] = [
  // ─── Control 1: Asset Inventory ───
  {
    controlNum: 1,
    code: "CIS-1",
    phaseCode: "foundation",
    sequence: 1,
    name: "Inventory and Control of Enterprise Assets",
    nameDe: "Inventarisierung und Kontrolle der Enterprise-Assets",
    description:
      "Actively manage (inventory, track and correct) all enterprise assets — end-user devices, servers, network devices, IoT, mobile devices. Prerequisite for every further measure: what is not inventoried cannot be protected.",
    descriptionDe:
      "Aktive Verwaltung (Inventarisieren, Tracken, Korrigieren) aller Enterprise-Assets — Endgeräte, Server, Netzwerk-Geräte, IoT, mobile Geräte. Voraussetzung für jede weitere Maßnahme: was nicht inventarisiert ist, kann nicht geschützt werden.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 30,
    targetModuleLink: { module: "isms", route: "/isms/assets" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title:
          "1.1 Establish and maintain a detailed enterprise asset inventory",
        titleDe:
          "1.1 Detailliertes Enterprise-Asset-Inventar etablieren + pflegen",
        description:
          "For each asset the inventory records: unique ID, hardware address, network address, machine name, owner, department and, where applicable, approval status. Reviews at least every six months.",
        descriptionDe:
          "Inventar enthält pro Asset: Eindeutige ID, Hardware-Adresse, Netzwerk-Adresse, Maschinenname, Eigentümer, Department, ggf. Approval-Status. Mindestens halbjährliche Reviews.",
        defaultDurationDays: 14,
        deliverableType: "register",
      },
      {
        title: "1.2 Address unauthorized assets",
        titleDe: "1.2 Unautorisierte Assets adressieren",
        description:
          "Detected unauthorized assets must be removed, quarantined or approved — checked weekly or more frequently. Document the outcome.",
        descriptionDe:
          "Erkannte unautorisierte Assets müssen entfernt, in Quarantäne gestellt oder zugelassen werden — wöchentliche oder häufigere Prüfung. Ergebnis dokumentieren.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "1.3 Utilize an active discovery tool",
        titleDe: "1.3 Active-Discovery-Tool einsetzen",
        description:
          "Active network scans (e.g. nmap-based) to identify all connected assets, at least daily. Results feed into the inventory.",
        descriptionDe:
          "Aktive Netzwerk-Scans (z.B. nmap-basiert) zur Identifikation aller verbundenen Assets, mindestens täglich. Ergebnisse fließen in das Inventar.",
        defaultDurationDays: 14,
      },
      {
        title: "1.4 Use DHCP logging to update the asset inventory",
        titleDe: "1.4 DHCP-Logging zur Inventar-Aktualisierung",
        description:
          "Centralize DHCP lease logs and reconcile them with the asset inventory. Detects new/unauthorized devices when they connect.",
        descriptionDe:
          "DHCP-Lease-Logs zentralisieren und mit dem Asset-Inventar abgleichen. Erkennt neue/unautorisierte Endgeräte beim Verbindungsaufbau.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "1.5 Use a passive asset discovery tool",
        titleDe: "1.5 Passive Asset-Discovery",
        description:
          "Passive sniffing tools (e.g. Zeek/Bro, Suricata in passive mode) identify assets without active scans — discovers scan-resistant / uncooperative devices (IoT, OT, printers).",
        descriptionDe:
          "Passive Sniffing-Tools (z.B. Zeek/Bro, Suricata-passiv) identifizieren Assets ohne aktive Scans — entdeckt scan-resistente / unkooperative Geräte (IoT, OT, Drucker).",
        defaultDurationDays: 14,
      },
    ],
  },

  // ─── Control 2: Software Inventory ───
  {
    controlNum: 2,
    code: "CIS-2",
    phaseCode: "foundation",
    sequence: 2,
    name: "Inventory and Control of Software Assets",
    nameDe: "Inventarisierung und Kontrolle der Software-Assets",
    description:
      "Actively manage software installed or executed on enterprise assets — inventory, prevention of unauthorized software, allowlisting. Without a software inventory there is no effective patch or vulnerability strategy.",
    descriptionDe:
      "Software, die auf Enterprise-Assets installiert oder ausgeführt wird, aktiv verwalten — Inventarisierung, Verhinderung unautorisierter Software, Allowlisting. Ohne Software-Inventar keine effektive Patch- oder Vulnerability-Strategie.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["CIS-1"],
    targetModuleLink: { module: "isms", route: "/isms/assets" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "2.1 Establish and maintain a software inventory",
        titleDe: "2.1 Software-Inventar etablieren + pflegen",
        description:
          "Per software entry: title, version, publisher, installation/license date, purpose. Update at least every six months.",
        descriptionDe:
          "Pro Software-Eintrag: Titel, Version, Publisher, Installations-/Lizenz-Datum, Zweck. Mindestens halbjährlich aktualisieren.",
        defaultDurationDays: 14,
        deliverableType: "register",
      },
      {
        title: "2.2 Ensure authorized software is currently supported",
        titleDe: "2.2 Sicherstellen, dass autorisierte Software supported ist",
        description:
          "Only use software that is still supported by the vendor (security updates available). Document end-of-life software + migration plan or formally accepted residual risk.",
        descriptionDe:
          "Nur Software einsetzen, die vom Hersteller noch supported wird (Security-Updates verfügbar). End-of-Life-Software dokumentieren + Migrationsplan oder formal akzeptiertes Restrisiko.",
        defaultDurationDays: 7,
      },
      {
        title: "2.3 Address unauthorized software",
        titleDe: "2.3 Unautorisierte Software adressieren",
        description:
          "Weekly check for unauthorized software — remove it, document it, or add it to the inventory.",
        descriptionDe:
          "Wöchentliche Prüfung auf nicht autorisierte Software — entfernen, dokumentieren, oder ins Inventar aufnehmen.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "2.4 Utilize automated software inventory tools",
        titleDe: "2.4 Automatisierte Software-Inventar-Tools nutzen",
        description:
          "EDR / configuration management tools (SCCM, Intune, JAMF, Ansible) for automatic discovery — no more manual maintenance.",
        descriptionDe:
          "EDR / Configuration Management Tools (SCCM, Intune, JAMF, Ansible) zur automatischen Erfassung — kein manuelles Pflegen mehr.",
        defaultDurationDays: 21,
      },
      {
        title: "2.5 Allowlist authorized software",
        titleDe: "2.5 Autorisierte Software allowlisten",
        description:
          "Application allowlisting (Windows AppLocker, macOS Gatekeeper, Linux fapolicyd) enforces execution of authorized software only.",
        descriptionDe:
          "Application-Whitelisting (Windows AppLocker, macOS Gatekeeper, Linux fapolicyd) erzwingt Ausführung nur autorisierter Software.",
        defaultDurationDays: 30,
        deliverableType: "control",
      },
      {
        title: "2.6 Allowlist authorized libraries",
        titleDe: "2.6 Autorisierte Bibliotheken allowlisten",
        description:
          "Restrict software libraries (DLLs, shared objects) to an allowlist as well — prevents DLL hijacking and similar attacks.",
        descriptionDe:
          "Auch Software-Bibliotheken (DLLs, Shared Objects) auf Whitelist beschränken — verhindert DLL-Hijacking und ähnliche Angriffe.",
        defaultDurationDays: 21,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "2.7 Allowlist authorized scripts",
        titleDe: "2.7 Autorisierte Skripte allowlisten",
        description:
          "Only run PowerShell, Python and Bash scripts if they are signed and allowlisted. Enable Constrained Language Mode for PowerShell.",
        descriptionDe:
          "PowerShell, Python, Bash-Skripte nur ausführen, wenn signiert und auf Whitelist. Constrained Language Mode für PowerShell aktivieren.",
        defaultDurationDays: 21,
      },
    ],
  },

  // ─── Control 3: Data Protection ───
  {
    controlNum: 3,
    code: "CIS-3",
    phaseCode: "foundation",
    sequence: 3,
    name: "Data Protection",
    nameDe: "Datenschutz",
    description:
      "Data management processes + technical controls to identify, classify, securely handle and retain data. Defines the organization's overall data strategy.",
    descriptionDe:
      "Datenmanagement-Prozesse + technische Kontrollen zur Identifikation, Klassifikation, sicheren Verarbeitung und Aufbewahrung von Daten. Bestimmt die Gesamt-Datenstrategie der Organisation.",
    defaultOwnerRole: "dpo",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["CIS-1", "CIS-2"],
    targetModuleLink: { module: "dpms", route: "/dpms" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "3.1 Establish and maintain a data management process",
        titleDe: "3.1 Datenmanagement-Prozess etablieren",
        description:
          "Written process covering data sensitivity, ownership, handling requirements, retention periods and disposal standards. Annual review.",
        descriptionDe:
          "Schriftlicher Prozess für Datensensibilität, Eigentümerschaft, Verarbeitungsanforderungen, Aufbewahrungsfristen, Entsorgungsstandards. Jährliche Review.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "3.2 Establish and maintain a data inventory",
        titleDe: "3.2 Daten-Inventar etablieren + pflegen",
        description:
          "Per data category: storage location, owner, classification, sensitivity. Update every six months.",
        descriptionDe:
          "Pro Datenkategorie: Speicherort, Eigentümer, Klassifikation, Sensibilität. Halbjährlich aktualisieren.",
        defaultDurationDays: 14,
        deliverableType: "register",
      },
      {
        title: "3.3 Configure data access control lists",
        titleDe: "3.3 Datenzugriffs-ACLs konfigurieren",
        description:
          "Restrict access on a need-to-know basis. Default deny, explicit permission per role/group.",
        descriptionDe:
          "Zugriff nach Need-to-Know-Prinzip beschränken. Default-Deny, explizite Berechtigung pro Rolle/Gruppe.",
        defaultDurationDays: 21,
      },
      {
        title: "3.4 Enforce data retention",
        titleDe: "3.4 Datenaufbewahrung durchsetzen",
        description:
          "Defined retention period per data category + automatic deletion. Evidence via deletion logs.",
        descriptionDe:
          "Pro Datenkategorie definierte Aufbewahrungsfrist + automatische Löschung. Nachweis über Lösch-Logs.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title: "3.5 Securely dispose of data",
        titleDe: "3.5 Daten sicher entsorgen",
        description:
          "Secure erasure (crypto-erase, NIST 800-88) for decommissioned storage media. Retain certificates.",
        descriptionDe:
          "Sichere Löschung (Crypto-Erase, NIST 800-88) für ausrangierte Datenträger. Zertifikate aufbewahren.",
        defaultDurationDays: 7,
        deliverableType: "evidence",
      },
      {
        title: "3.6 Encrypt data on end-user devices",
        titleDe: "3.6 Daten auf Endgeräten verschlüsseln",
        description:
          "Full-disk encryption (BitLocker, FileVault, LUKS) on all laptops + mobile devices. Recovery keys managed centrally.",
        descriptionDe:
          "Full-Disk-Encryption (BitLocker, FileVault, LUKS) auf allen Notebooks + mobilen Endgeräten. Recovery-Keys zentral verwaltet.",
        defaultDurationDays: 30,
        deliverableType: "control",
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "3.7 Establish and maintain a data classification scheme",
        titleDe: "3.7 Datenklassifikations-Schema etablieren",
        description:
          "Classes such as Public/Internal/Confidential/Restricted with clear handling instructions. Protection requirements per class.",
        descriptionDe:
          "Klassen z.B. Public/Internal/Confidential/Restricted mit klaren Behandlungsanweisungen. Pro Klasse Schutzanforderungen.",
        defaultDurationDays: 14,
      },
      {
        title: "3.8 Document data flows",
        titleDe: "3.8 Datenflüsse dokumentieren",
        description:
          "Per business process: where data comes from, where it goes, which controls apply along the way. Visualized as a data flow diagram.",
        descriptionDe:
          "Pro Geschäftsprozess: woher kommen Daten, wohin gehen sie, welche Kontrollen greifen unterwegs. Visualisierung als Datenfluss-Diagramm.",
        defaultDurationDays: 21,
        deliverableType: "documentation",
      },
      {
        title: "3.9 Encrypt data on removable media",
        titleDe: "3.9 Daten auf Wechseldatenträgern verschlüsseln",
        description:
          "USB sticks and external hard drives must be encrypted (e.g. BitLocker To Go) + usage policy.",
        descriptionDe:
          "USB-Sticks, externe Festplatten zwingend verschlüsselt (z.B. BitLocker To Go) + Policy zur Nutzung.",
        defaultDurationDays: 14,
      },
      {
        title: "3.10 Encrypt sensitive data in transit",
        titleDe: "3.10 Sensitive Daten in Transit verschlüsseln",
        description:
          "TLS 1.2+ for all data transfers outside the LAN. Prohibit unencrypted protocols (FTP, Telnet, HTTP for sensitive data).",
        descriptionDe:
          "TLS 1.2+ für alle Datenübertragungen außerhalb des LAN. Verbot unverschlüsselter Protokolle (FTP, Telnet, HTTP für sensible Daten).",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "3.11 Encrypt sensitive data at rest",
        titleDe: "3.11 Sensitive Daten at Rest verschlüsseln",
        description:
          "Database encryption (TDE), storage encryption, application-level encryption for particularly sensitive fields.",
        descriptionDe:
          "Datenbank-Verschlüsselung (TDE), Storage-Verschlüsselung, Application-Level-Encryption für besonders schützenswerte Felder.",
        defaultDurationDays: 30,
      },
      {
        title: "3.12 Segment data processing and storage based on sensitivity",
        titleDe: "3.12 Datenverarbeitung nach Sensibilität segmentieren",
        description:
          "Process highly sensitive data in dedicated network segments/VLANs. Strict egress controls.",
        descriptionDe:
          "Hochsensible Daten in eigenen Netzwerk-Segmenten/VLANs verarbeiten. Strenge Egress-Kontrollen.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "3.13 Deploy a data loss prevention (DLP) solution",
        titleDe: "3.13 Data Loss Prevention (DLP) deployen",
        description:
          "DLP solution detects + blocks exfiltration of sensitive data via email, web, cloud upload, USB. Policies per data class.",
        descriptionDe:
          "DLP-Lösung erkennt + blockiert Exfiltration sensitiver Daten via E-Mail, Web, Cloud-Upload, USB. Policies pro Datenklasse.",
        defaultDurationDays: 60,
        deliverableType: "control",
      },
      {
        title: "3.14 Log sensitive data access",
        titleDe: "3.14 Zugriff auf sensitive Daten loggen",
        description:
          "Record all access to particularly sensitive data in audit logs and run anomaly detection on them.",
        descriptionDe:
          "Alle Zugriffe auf besonders sensitive Daten in Audit-Logs erfassen, Anomalie-Detection darauf laufen lassen.",
        defaultDurationDays: 21,
      },
    ],
  },

  // ─── Control 4: Secure Configuration ───
  {
    controlNum: 4,
    code: "CIS-4",
    phaseCode: "configuration",
    sequence: 4,
    name: "Secure Configuration of Enterprise Assets and Software",
    nameDe: "Sichere Konfiguration von Enterprise-Assets und Software",
    description:
      "Establish and maintain secure configurations — default configurations are insecure (open ports, default passwords, unnecessary services). Apply and enforce documented hardening baselines per asset class.",
    descriptionDe:
      "Etablierung und Pflege sicherer Konfigurationen — Default-Konfigurationen sind unsicher (offene Ports, Default-Passwörter, unnötige Services). Pro Asset-Klasse dokumentierte Hardening-Baselines anwenden und durchsetzen.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["CIS-1", "CIS-2"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 2,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "4.1 Establish and maintain a secure configuration process",
        titleDe: "4.1 Sicheren Konfigurations-Prozess etablieren",
        description:
          "Hardening baseline per asset type (CIS Benchmarks, BSI SiSyPHuS, DISA STIG). Document + justify deviations.",
        descriptionDe:
          "Pro Asset-Typ Hardening-Baseline (CIS Benchmarks, BSI SiSyPHuS, DISA STIG). Abweichungen dokumentieren + begründen.",
        defaultDurationDays: 21,
        deliverableType: "policy",
      },
      {
        title:
          "4.2 Establish and maintain a secure configuration process for network infrastructure",
        titleDe:
          "4.2 Sicheren Konfigurations-Prozess für Netzwerk-Infrastruktur etablieren",
        description:
          "Configure switches, routers, firewalls and wireless APs according to the hardening baseline. Always change default credentials.",
        descriptionDe:
          "Switches, Router, Firewalls, Wireless-APs nach Hardening-Baseline konfigurieren. Default-Credentials immer ändern.",
        defaultDurationDays: 14,
      },
      {
        title: "4.3 Configure automatic session locking",
        titleDe: "4.3 Automatisches Session-Locking konfigurieren",
        description:
          "Screen lock after at most 15 min of inactivity (workstation), 2 min (mobile). Enforce via GPO/MDM.",
        descriptionDe:
          "Bildschirmsperre nach max. 15 min Inaktivität (Workstation), 2 min (Mobile). Per GPO/MDM erzwingen.",
        defaultDurationDays: 7,
      },
      {
        title: "4.4 Implement and manage a firewall on servers",
        titleDe: "4.4 Firewall auf Servern implementieren + verwalten",
        description:
          "Host-based firewalls (iptables, nftables, Windows Firewall) on all servers. Default deny inbound, explicit allow rules.",
        descriptionDe:
          "Host-basierte Firewalls (iptables, nftables, Windows Firewall) auf allen Servern. Default-Deny inbound, explizite Allow-Regeln.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title: "4.5 Implement and manage a firewall on end-user devices",
        titleDe: "4.5 Firewall auf Endgeräten implementieren + verwalten",
        description:
          "Host firewall active on all workstations + laptops, including mobile devices on public networks.",
        descriptionDe:
          "Host-Firewall auf allen Workstations + Notebooks aktiv, inkl. mobilen Geräten in Public-Networks.",
        defaultDurationDays: 14,
      },
      {
        title: "4.6 Securely manage enterprise assets and software",
        titleDe: "4.6 Enterprise-Assets sicher verwalten",
        description:
          "Out-of-band management networks, jump hosts, MFA for administrative access. No direct internet exposure of admin interfaces.",
        descriptionDe:
          "Out-of-Band-Management-Netze, Jump Hosts, MFA für administrative Zugriffe. Verbot direkter Internet-Exposition von Admin-Interfaces.",
        defaultDurationDays: 21,
      },
      {
        title: "4.7 Manage default accounts on enterprise assets and software",
        titleDe: "4.7 Default-Accounts auf Assets verwalten",
        description:
          "Disable default/built-in accounts or change their password immediately. Inventory of all default accounts.",
        descriptionDe:
          "Default-/Built-in-Accounts deaktivieren oder Passwort sofort ändern. Inventar aller Default-Accounts.",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "4.8 Uninstall or disable unnecessary services",
        titleDe: "4.8 Unnötige Services deaktivieren",
        description:
          "Maintain a list of required services per asset type. Disable or remove everything else.",
        descriptionDe:
          "Pro Asset-Typ Liste der notwendigen Services führen. Alles andere deaktivieren oder entfernen.",
        defaultDurationDays: 21,
      },
      {
        title: "4.9 Configure trusted DNS servers on enterprise assets",
        titleDe: "4.9 Vertrauenswürdige DNS-Server auf Assets konfigurieren",
        description:
          "Each asset uses only company-owned or trusted DNS resolvers — no 8.8.8.8 or unvetted ISP DNS. DNS over HTTPS for mobile devices.",
        descriptionDe:
          "Pro Asset nur firmeneigene oder vertrauenswürdige DNS-Resolver — kein 8.8.8.8 oder ungeprüfte ISP-DNS. DNS-over-HTTPS für mobile Geräte.",
        defaultDurationDays: 14,
      },
      {
        title:
          "4.10 Enforce automatic device lockout on portable end-user devices",
        titleDe: "4.10 Automatisches Device-Lockout auf mobilen Endgeräten",
        description:
          "Automatic lock / wipe after X failed attempts. Enforce via MDM.",
        descriptionDe:
          "Nach X Fehlversuchen automatisches Sperren / Wipe. Per MDM erzwingen.",
        defaultDurationDays: 7,
      },
      {
        title:
          "4.11 Enforce remote wipe capability on portable end-user devices",
        titleDe: "4.11 Remote-Wipe für mobile Endgeräte",
        description:
          "Lost/stolen devices can be wiped remotely. MDM console + documented process.",
        descriptionDe:
          "Verlorene/gestohlene Geräte fernlöschbar. MDM-Konsole + dokumentierter Prozess.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "4.12 Separate enterprise workspaces on mobile end-user devices",
        titleDe: "4.12 Enterprise-Workspaces auf mobilen Geräten trennen",
        description:
          "BYOD: separate container for company apps + data (Android Work Profile, iOS Managed Apps). The personal workspace remains untouched.",
        descriptionDe:
          "BYOD: separate Container für Firmen-Apps + Daten (Android Work Profile, iOS Managed Apps). Personal-Workspace bleibt unberührt.",
        defaultDurationDays: 30,
      },
    ],
  },

  // ─── Control 5: Account Management ───
  {
    controlNum: 5,
    code: "CIS-5",
    phaseCode: "configuration",
    sequence: 5,
    name: "Account Management",
    nameDe: "Account-Verwaltung",
    description:
      "Lifecycle management of all accounts (joiner-mover-leaver). Strictly separate privileged accounts from regular user accounts. Dormant accounts are a primary attack surface.",
    descriptionDe:
      "Lebenszyklus-Management aller Accounts (Joiner-Mover-Leaver). Privilegierte Accounts strikt von normalen User-Accounts trennen. Dormant Accounts sind primäres Angriffs-Surface.",
    defaultOwnerRole: "admin",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["CIS-1"],
    targetModuleLink: { module: "platform", route: "/users" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "5.1 Establish and maintain an inventory of accounts",
        titleDe: "5.1 Account-Inventar etablieren + pflegen",
        description:
          "Complete list of all accounts (employees, service, admin, third parties). Per account: owner, purpose, last use, permission level. Quarterly review.",
        descriptionDe:
          "Vollständige Liste aller Accounts (Mitarbeiter, Service, Admin, Drittparteien). Pro Account: Owner, Zweck, letzte Nutzung, Berechtigungs-Level. Quartalsweise Review.",
        defaultDurationDays: 14,
        deliverableType: "register",
      },
      {
        title: "5.2 Use unique passwords",
        titleDe: "5.2 Eindeutige Passwörter verwenden",
        description:
          "A unique password per account. Minimum length + complexity via policy. Recommend + roll out a password manager for end users.",
        descriptionDe:
          "Pro Account ein eindeutiges Passwort. Mindestlängen + Komplexität via Policy. Password-Manager für End-User empfehlen + ausrollen.",
        defaultDurationDays: 14,
      },
      {
        title: "5.3 Disable dormant accounts",
        titleDe: "5.3 Inaktive Accounts deaktivieren",
        description:
          "Automatically disable accounts unused for > 45 days. Manual reactivation with justification.",
        descriptionDe:
          "Accounts ohne Nutzung > 45 Tage automatisch deaktivieren. Manuelle Reaktivierung mit Begründung.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title:
          "5.4 Restrict administrator privileges to dedicated administrator accounts",
        titleDe:
          "5.4 Admin-Privilegien auf dedizierte Admin-Accounts beschränken",
        description:
          "Never perform daily work with an admin account. Separate accounts used only for administrative tasks. Personal user accounts without local admin rights.",
        descriptionDe:
          "Niemals tägliche Arbeit mit Admin-Account. Separate, nur für Admin-Tätigkeit genutzte Accounts. Persönliche User-Accounts ohne lokale Admin-Rechte.",
        defaultDurationDays: 21,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "5.5 Establish and maintain an inventory of service accounts",
        titleDe: "5.5 Service-Account-Inventar",
        description:
          "Per service account: owner (one person, not the team), purpose, permissions, credential rotation schedule.",
        descriptionDe:
          "Pro Service-Account: Eigentümer (eine Person, nicht das Team), Zweck, Berechtigungen, Rotation-Schedule für Credentials.",
        defaultDurationDays: 14,
      },
      {
        title: "5.6 Centralize account management",
        titleDe: "5.6 Account-Management zentralisieren",
        description:
          "AD/LDAP/identity provider as the single source of truth. Connect SaaS apps via SAML/OIDC. Local accounts only for emergencies.",
        descriptionDe:
          "AD/LDAP/Identity-Provider als Single Source of Truth. SaaS-Apps via SAML/OIDC anbinden. Lokale Accounts nur in Notfällen.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [],
  },

  // ─── Control 6: Access Control Management ───
  {
    controlNum: 6,
    code: "CIS-6",
    phaseCode: "configuration",
    sequence: 6,
    name: "Access Control Management",
    nameDe: "Verwaltung der Zugriffskontrolle",
    description:
      "Systematically manage the granting + revoking of access. MFA on all critical access points. RBAC or ABAC as the permission model.",
    descriptionDe:
      "Granting + Revoking von Zugriff systematisch managen. MFA an allen kritischen Zugängen. RBAC oder ABAC als Berechtigungsmodell.",
    defaultOwnerRole: "admin",
    defaultDurationDays: 45,
    prerequisiteStepCodes: ["CIS-5"],
    targetModuleLink: { module: "platform", route: "/users" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "6.1 Establish an access granting process",
        titleDe: "6.1 Access-Granting-Prozess etablieren",
        description:
          "Written process for new permissions: owner approval, demonstrated need, audit trail. SLA for processing.",
        descriptionDe:
          "Schriftlicher Prozess für neue Berechtigungen: Owner-Approval, Bedarf nachweisen, Audit-Trail. SLA für Bearbeitung.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "6.2 Establish an access revoking process",
        titleDe: "6.2 Access-Revoking-Prozess etablieren",
        description:
          "Joiner-mover-leaver: automatic permission adjustment on role change/departure. SLA for revocation (e.g. < 24h on departure).",
        descriptionDe:
          "Joiner-Mover-Leaver: bei Wechsel/Austritt automatische Berechtigungs-Anpassung. SLA für Revoke (z.B. < 24h bei Austritt).",
        defaultDurationDays: 14,
      },
      {
        title: "6.3 Require MFA for externally-exposed applications",
        titleDe: "6.3 MFA für externally-exposed Apps",
        description:
          "Every app reachable from the internet (webmail, VPN portals, cloud apps) must use MFA. TOTP at minimum, FIDO2 preferred.",
        descriptionDe:
          "Jede aus dem Internet erreichbare App (Webmail, VPN-Portale, Cloud-Apps) zwingend mit MFA. TOTP minimum, FIDO2 bevorzugt.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "6.4 Require MFA for remote network access",
        titleDe: "6.4 MFA für Remote-Network-Access",
        description: "VPN, RDP gateway and bastion hosts require MFA.",
        descriptionDe: "VPN, RDP-Gateway, Bastion-Hosts MFA-pflichtig.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
      {
        title: "6.5 Require MFA for administrative access",
        titleDe: "6.5 MFA für administrative Zugriffe",
        description:
          "Every administrative action (sudo, AD console, cloud console) protected by MFA. No 'shared admin password' without MFA.",
        descriptionDe:
          "Jede administrative Aktion (sudo, AD-Console, Cloud-Konsole) MFA-geschützt. Kein 'shared admin password' ohne MFA.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
    ],
    safeguardsIg2Additional: [
      {
        title:
          "6.6 Establish and maintain an inventory of authentication and authorization systems",
        titleDe: "6.6 Inventar aller Authentication- + Authorization-Systeme",
        description:
          "List of all IdPs, AD forests, OAuth providers and local authentication systems. Responsible persons, backup strategy, recovery plan.",
        descriptionDe:
          "Liste aller IdP, AD-Forests, OAuth-Provider, lokaler Auth-Systeme. Verantwortliche, Backup-Strategie, Recovery-Plan.",
        defaultDurationDays: 14,
      },
      {
        title: "6.7 Centralize access control",
        titleDe: "6.7 Access Control zentralisieren",
        description:
          "SSO via the identity provider for all apps. Reduces account sprawl + enables global revocation.",
        descriptionDe:
          "SSO über Identity-Provider für alle Apps. Reduziert Account-Sprawl + ermöglicht globalen Revoke.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "6.8 Define and maintain role-based access control (RBAC)",
        titleDe: "6.8 Role-Based Access Control (RBAC) definieren + pflegen",
        description:
          "Role model instead of individual permissions. Role matrix documented and reviewed annually. Permissions granted only via roles.",
        descriptionDe:
          "Rollen-Modell statt individueller Berechtigungen. Rollen-Matrix dokumentiert, jährlich reviewed. Berechtigungs-Vergabe nur über Rollen.",
        defaultDurationDays: 45,
      },
    ],
  },

  // ─── Control 7: Vulnerability Management ───
  {
    controlNum: 7,
    code: "CIS-7",
    phaseCode: "detection",
    sequence: 7,
    name: "Continuous Vulnerability Management",
    nameDe: "Kontinuierliches Schwachstellenmanagement",
    description:
      "Continuous detection + remediation of vulnerabilities. Patch management + vulnerability scanning + remediation workflow.",
    descriptionDe:
      "Kontinuierliche Erkennung + Behebung von Schwachstellen. Patch-Management + Vulnerability-Scanning + Remediation-Workflow.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 45,
    prerequisiteStepCodes: ["CIS-1", "CIS-2"],
    targetModuleLink: { module: "isms", route: "/isms/vulnerabilities" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "7.1 Establish and maintain a vulnerability management process",
        titleDe: "7.1 Vulnerability-Management-Prozess etablieren",
        description:
          "Written process: identification, assessment, prioritization, remediation. SLA per CVSS severity. Responsible persons.",
        descriptionDe:
          "Schriftlicher Prozess: Identifikation, Bewertung, Priorisierung, Behebung. SLA pro CVSS-Severity. Verantwortliche.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "7.2 Establish and maintain a remediation process",
        titleDe: "7.2 Remediation-Prozess etablieren",
        description:
          "Risk-based patching: critical < 7d, high < 30d, medium < 90d. Exception process for cases that cannot be patched.",
        descriptionDe:
          "Risikobasiertes Patching: Critical < 7d, High < 30d, Medium < 90d. Exception-Prozess für nicht-patchbare Fälle.",
        defaultDurationDays: 14,
      },
      {
        title: "7.3 Perform automated operating system patch management",
        titleDe: "7.3 Automatisches OS-Patch-Management",
        description:
          "Built-in operating system update services and central patch management — automatic installation of security-relevant patches.",
        descriptionDe:
          "Betriebssystem-eigene Update-Dienste und zentrale Patch-Verwaltung — automatisches Einspielen sicherheitsrelevanter Patches.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "7.4 Perform automated application patch management",
        titleDe: "7.4 Automatisches Application-Patch-Management",
        description:
          "Patch third-party apps (browser, office suite, PDF reader, Java) automatically. Tools: Chocolatey, Ninite, JAMF, SCCM.",
        descriptionDe:
          "Drittanbieter-Apps (Browser, Office, PDF-Reader, Java) automatisch patchen. Tools: Chocolatey, Ninite, JAMF, SCCM.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
    ],
    safeguardsIg2Additional: [
      {
        title:
          "7.5 Perform automated vulnerability scans of internal enterprise assets",
        titleDe: "7.5 Automatisierte Vuln-Scans interner Assets",
        description:
          "Weekly vulnerability scans (Nessus, OpenVAS, Qualys) of all internal enterprise assets. Reports sent automatically to the security team.",
        descriptionDe:
          "Wöchentliche Vulnerability-Scans (Nessus, OpenVAS, Qualys) aller internen Enterprise-Assets. Reports automatisch ans Security-Team.",
        defaultDurationDays: 14,
      },
      {
        title:
          "7.6 Perform automated vulnerability scans of externally-exposed enterprise assets",
        titleDe: "7.6 Automatisierte Vuln-Scans externally-exposed Assets",
        description:
          "Scan externally reachable systems at least monthly. External scanner perspective (e.g. attack surface management).",
        descriptionDe:
          "Mindestens monatlich extern-erreichbare Systeme scannen. Externe Scanner-Sicht (z.B. AttackSurfaceManagement).",
        defaultDurationDays: 14,
      },
      {
        title: "7.7 Remediate detected vulnerabilities",
        titleDe: "7.7 Erkannte Schwachstellen beheben",
        description:
          "Per identified vulnerability: owner, deadline, tracking through to closure. Re-scan for verification.",
        descriptionDe:
          "Pro identifizierter Schwachstelle: Owner, Frist, Tracking bis zum Closure. Re-Scan zur Verifikation.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [],
  },

  // ─── Control 8: Audit Log Management ───
  {
    controlNum: 8,
    code: "CIS-8",
    phaseCode: "detection",
    sequence: 8,
    name: "Audit Log Management",
    nameDe: "Verwaltung von Audit-Logs",
    description:
      "Collection, retention and analysis of audit logs for detection, forensics and compliance. SIEM or equivalent centralization.",
    descriptionDe:
      "Sammlung, Aufbewahrung und Auswertung von Audit-Logs für Detection, Forensik, Compliance. SIEM oder gleichwertige Zentralisierung.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 45,
    prerequisiteStepCodes: ["CIS-1"],
    targetModuleLink: { module: "isms", route: "/isms/incidents" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "8.1 Establish and maintain an audit log management process",
        titleDe: "8.1 Audit-Log-Management-Prozess etablieren",
        description:
          "Written process: what is logged, where it is stored, for how long, who reviews it. Update at least annually.",
        descriptionDe:
          "Schriftlicher Prozess: was wird geloggt, wo gespeichert, wie lange, wer reviewed. Mindestens jährlich aktualisieren.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "8.2 Collect audit logs",
        titleDe: "8.2 Audit-Logs sammeln",
        description:
          "At minimum: authentication, privilege use, system events, account changes, critical application logs.",
        descriptionDe:
          "Mindestens: Authentication, Privilege-Use, System-Events, Account-Changes, Critical Application Logs.",
        defaultDurationDays: 21,
      },
      {
        title: "8.3 Ensure adequate audit log storage",
        titleDe: "8.3 Adäquaten Audit-Log-Storage sicherstellen",
        description:
          "Sufficient storage for at least 90 days online + archiving. Protection against unauthorized deletion.",
        descriptionDe:
          "Genügend Speicher für mindestens 90 Tage online + Archivierung. Schutz vor unbefugtem Löschen.",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "8.4 Standardize time synchronization",
        titleDe: "8.4 Zeit-Synchronisation standardisieren",
        description:
          "All systems synchronized via NTP against at least 2 stratum-1 sources. Logs are forensically usable only with a correct timestamp.",
        descriptionDe:
          "Alle Systeme via NTP gegen mindestens 2 Stratum-1-Quellen. Logs nur mit korrektem Timestamp forensisch verwertbar.",
        defaultDurationDays: 7,
      },
      {
        title: "8.5 Collect detailed audit logs",
        titleDe: "8.5 Detaillierte Audit-Logs sammeln",
        description:
          "Logs with sufficient context: user, source IP, destination, timestamp, result. Mask sensitive fields (passwords).",
        descriptionDe:
          "Logs mit ausreichendem Kontext: User, Source-IP, Ziel, Zeitpunkt, Result. Sensible Felder (Passwörter) maskieren.",
        defaultDurationDays: 14,
      },
      {
        title: "8.6 Collect DNS query audit logs",
        titleDe: "8.6 DNS-Query-Audit-Logs sammeln",
        description:
          "Centralize DNS logs — critical for detecting C2 channels, DGA domains and data exfiltration via DNS tunneling.",
        descriptionDe:
          "DNS-Logs zentralisieren — kritisch für Detection von C2-Channels, DGA-Domains, Datenexfiltration via DNS-Tunneling.",
        defaultDurationDays: 14,
      },
      {
        title: "8.7 Collect URL request audit logs",
        titleDe: "8.7 URL-Request-Audit-Logs sammeln",
        description:
          "Web proxy / NGFW logs of all HTTP/HTTPS requests. Detects malware downloads, phishing clicks, data exfiltration.",
        descriptionDe:
          "Web-Proxy / NGFW-Logs aller HTTP/HTTPS-Requests. Erkennt Malware-Downloads, Phishing-Klicks, Data-Exfiltration.",
        defaultDurationDays: 14,
      },
      {
        title: "8.8 Collect command-line audit logs",
        titleDe: "8.8 Command-Line-Audit-Logs sammeln",
        description:
          "PowerShell ScriptBlock logging, bash history, Linux auditd execve. Detects living-off-the-land attacks.",
        descriptionDe:
          "PowerShell ScriptBlock Logging, bash-history, Linux auditd execve. Erkennt Living-off-the-Land-Angriffe.",
        defaultDurationDays: 14,
      },
      {
        title: "8.9 Centralize audit logs",
        titleDe: "8.9 Audit-Logs zentralisieren",
        description:
          "SIEM collects + correlates all log sources. Defined per asset which logs go where.",
        descriptionDe:
          "SIEM sammelt + korreliert alle Log-Quellen. Pro Asset definiert, was wohin geht.",
        defaultDurationDays: 30,
        deliverableType: "control",
      },
      {
        title: "8.10 Retain audit logs",
        titleDe: "8.10 Audit-Logs retainen",
        description:
          "At least 90 days online; compliance requirements may demand 1+ years. Protection against tampering (write-once, encrypted).",
        descriptionDe:
          "Mindestens 90 Tage online, Compliance-Anforderungen ggf. 1+ Jahre. Schutz vor Manipulation (write-once, verschlüsselt).",
        defaultDurationDays: 14,
      },
      {
        title: "8.11 Conduct audit log reviews",
        titleDe: "8.11 Audit-Log-Reviews durchführen",
        description:
          "Weekly or more frequent reviews by the security team. Use cases defined for automatic alerts. Manual review as a backup.",
        descriptionDe:
          "Wöchentliche oder häufigere Reviews durch Security-Team. Use-Cases definiert für Auto-Alerts. Manuelles Sichten als Backup.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "8.12 Collect service provider logs",
        titleDe: "8.12 Service-Provider-Logs sammeln",
        description:
          "Retrieve logs from SaaS and cloud providers (office suite, cloud platform, CRM) + feed them into the SIEM. Cross-domain detection.",
        descriptionDe:
          "Logs von SaaS- und Cloud-Anbietern (Bürosuite, Cloud-Plattform, CRM) abholen + ins SIEM. Cross-Domain-Detection.",
        defaultDurationDays: 30,
      },
    ],
  },

  // ─── Control 9: Email and Web Browser Protections ───
  {
    controlNum: 9,
    code: "CIS-9",
    phaseCode: "detection",
    sequence: 9,
    name: "Email and Web Browser Protections",
    nameDe: "Schutz von E-Mail und Webbrowser",
    description:
      "Reduce the attack surface of the two most common initial vectors: email and web browsers. Phishing and drive-by downloads are among the top three initial access methods.",
    descriptionDe:
      "Reduzierung der Angriffsfläche aus den zwei häufigsten Initial-Vektoren — E-Mail und Webbrowser. Phishing + Drive-by-Downloads gehören zu den Top-3-Initial-Access-Methoden.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 45,
    prerequisiteStepCodes: ["CIS-2"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title:
          "9.1 Ensure use of only fully supported browsers and email clients",
        titleDe: "9.1 Nur supported Browser + E-Mail-Clients verwenden",
        description:
          "Prohibit end-of-life browsers (old Internet Explorer versions, old Firefox ESR releases). Maintain a list of approved versions.",
        descriptionDe:
          "Verbot von End-of-Life-Browsern (alte IE-Versionen, alte Firefox ESR). Liste freigegebener Versionen pflegen.",
        defaultDurationDays: 14,
      },
      {
        title: "9.2 Use DNS filtering services",
        titleDe: "9.2 DNS-Filtering-Services nutzen",
        description:
          "A DNS resolver with threat intelligence (self-hosted or as a service) blocks connections to malicious domains.",
        descriptionDe:
          "DNS-Resolver mit Threat-Intelligence (selbst betrieben oder als Dienst) blockiert Verbindungen zu malicious Domains.",
        defaultDurationDays: 14,
        deliverableType: "control",
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "9.3 Maintain and enforce network-based URL filters",
        titleDe: "9.3 Network-basierte URL-Filter",
        description:
          "Web proxy or NGFW with categorization. Block at least malware, phishing, adult and crypto-mining categories.",
        descriptionDe:
          "Web-Proxy / NGFW mit Kategorisierung. Mindestens Malware/Phishing/Adult/Crypto-Mining blockieren.",
        defaultDurationDays: 21,
      },
      {
        title:
          "9.4 Restrict unnecessary or unauthorized browser and email client extensions",
        titleDe: "9.4 Browser- + E-Mail-Client-Extensions beschränken",
        description:
          "Allowlist of permitted extensions. Prohibit user-installed extensions without approval (Manifest V3).",
        descriptionDe:
          "Whitelist erlaubter Extensions. Verbot von User-installierten Extensions ohne Approval (Manifest-V3).",
        defaultDurationDays: 14,
      },
      {
        title: "9.5 Implement DMARC",
        titleDe: "9.5 DMARC implementieren",
        description:
          'DMARC policy "reject" plus SPF and DKIM for the organization\'s own domain. Prevents spoofing of the own domain.',
        descriptionDe:
          "DMARC-Policy reject + SPF + DKIM für eigene Domain. Verhindert Spoofing der eigenen Domain.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "9.6 Block unnecessary file types",
        titleDe: "9.6 Unnötige Dateitypen blockieren",
        description:
          "The email gateway blocks executable attachments (.exe, .scr, .vbs, .ps1, .iso). Quarantine macro-enabled Office files.",
        descriptionDe:
          "E-Mail-Gateway blockiert ausführbare Anhänge (.exe, .scr, .vbs, .ps1, .iso). Macro-Office-Files quarantänieren.",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "9.7 Deploy and maintain email server anti-malware protections",
        titleDe: "9.7 E-Mail-Server-Anti-Malware",
        description:
          "Sandboxing solution at the email gateway (e.g. FireEye, Proofpoint TAP) for unknown files. Detonation in the sandbox before delivery.",
        descriptionDe:
          "Sandboxing-Lösung am E-Mail-Gateway (z.B. FireEye, Proofpoint TAP) für unbekannte Dateien. Detonation in Sandbox vor Zustellung.",
        defaultDurationDays: 30,
      },
    ],
  },

  // ─── Control 10: Malware Defenses ───
  {
    controlNum: 10,
    code: "CIS-10",
    phaseCode: "detection",
    sequence: 10,
    name: "Malware Defenses",
    nameDe: "Malware-Abwehr",
    description:
      "Anti-malware tools (signature-based and behavior-based) on all endpoints. Central management, automatic updates, behavioral detection.",
    descriptionDe:
      "Anti-Malware-Tools (signatur- und verhaltensbasiert) auf allen Endpoints. Zentrale Verwaltung, automatische Updates, Behavioral Detection.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 30,
    prerequisiteStepCodes: ["CIS-1"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "10.1 Deploy and maintain anti-malware software",
        titleDe: "10.1 Anti-Malware-Software deployen + warten",
        description: "EPP/EDR on all endpoints (workstations, servers).",
        descriptionDe: "EPP/EDR auf allen Endpoints (Workstations, Server).",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "10.2 Configure automatic anti-malware signature updates",
        titleDe:
          "10.2 Automatische Anti-Malware-Signatur-Updates konfigurieren",
        description:
          "Automatic updates of signatures and engines at least daily. Monitoring for outdated signatures.",
        descriptionDe:
          "Mindestens täglich automatische Updates der Signaturen + Engines. Monitoring auf veraltete Signaturen.",
        defaultDurationDays: 7,
      },
      {
        title: "10.3 Disable autorun and autoplay for removable media",
        titleDe: "10.3 Autorun + Autoplay für Wechseldatenträger deaktivieren",
        description:
          "Disable autorun functions via GPO/MDM, which prevents USB drop attacks.",
        descriptionDe:
          "Per GPO/MDM Autorun-Funktionen deaktivieren — verhindert USB-Drop-Angriffe.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg2Additional: [
      {
        title:
          "10.4 Configure automatic anti-malware scanning of removable media",
        titleDe:
          "10.4 Automatisches Anti-Malware-Scanning für Wechseldatenträger",
        description:
          "When a USB stick is connected, it is scanned automatically before any content is executed.",
        descriptionDe:
          "Beim Anschluss eines USB-Sticks automatischer Scan vor Ausführung jeglicher Inhalte.",
        defaultDurationDays: 7,
      },
      {
        title: "10.5 Enable anti-exploitation features",
        titleDe: "10.5 Anti-Exploitation-Features aktivieren",
        description:
          "DEP, ASLR, CFG, ControlFlowGuard, Exploit Protection: enable the protective features of the operating system and the EDR solution.",
        descriptionDe:
          "DEP, ASLR, CFG, ControlFlowGuard, Exploit Protection — die Schutzfunktionen von Betriebssystem und EDR-Lösung aktivieren.",
        defaultDurationDays: 14,
      },
      {
        title: "10.6 Centrally manage anti-malware software",
        titleDe: "10.6 Anti-Malware-Software zentral verwalten",
        description:
          "Central console with an overview of all endpoints, automatic response to detections, compliance reports.",
        descriptionDe:
          "Zentrale Konsole mit Übersicht aller Endpoints, automatische Reaktion auf Detections, Compliance-Reports.",
        defaultDurationDays: 14,
      },
      {
        title: "10.7 Use behavior-based anti-malware software",
        titleDe: "10.7 Verhaltensbasierte Anti-Malware nutzen",
        description:
          "EDR with behavioral detection that recognizes fileless malware, ransomware and lateral movement. Cloud sandbox for unknown files.",
        descriptionDe:
          "EDR mit Behavioral Detection — erkennt fileless malware, ransomware, lateral movement. Cloud-Sandbox für unbekannte Files.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
    ],
    safeguardsIg3Additional: [],
  },

  // ─── Control 11: Data Recovery ───
  {
    controlNum: 11,
    code: "CIS-11",
    phaseCode: "detection",
    sequence: 11,
    name: "Data Recovery",
    nameDe: "Datenwiederherstellung",
    description:
      "Backup strategy plus tested recovery capability. 3-2-1 rule: 3 copies, 2 media, 1 off-site. Without tested restores, a backup is only hope.",
    descriptionDe:
      "Backup-Strategie + getestete Recovery-Fähigkeit. 3-2-1-Regel: 3 Kopien, 2 Medien, 1 Off-Site. Ohne getestete Restores ist Backup nur Hoffnung.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 45,
    prerequisiteStepCodes: ["CIS-3"],
    targetModuleLink: { module: "bcms", route: "/bcms" },
    requiredEvidenceCount: 2,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "11.1 Establish and maintain a data recovery process",
        titleDe: "11.1 Datenrecovery-Prozess etablieren",
        description:
          "Written process: what is backed up, how often, where it is stored, who has access, how it is recovered. RTO/RPO for each data class.",
        descriptionDe:
          "Schriftlicher Prozess: was wird gesichert, wie oft, wo gespeichert, wer hat Zugriff, wie wird recovered. Pro Datenklasse RTO/RPO.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "11.2 Perform automated backups",
        titleDe: "11.2 Automatisierte Backups durchführen",
        description:
          "Backup schedule for each asset class (databases daily, file servers weekly plus incremental, etc.). Backup tools with job monitoring.",
        descriptionDe:
          "Pro Asset-Klasse Backup-Schedule (Datenbanken täglich, File-Server wöchentlich+inkrementell, etc.). Backup-Tools mit Job-Monitoring.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
      {
        title: "11.3 Protect recovery data",
        titleDe: "11.3 Recovery-Daten schützen",
        description:
          "Backups encrypted, access strictly limited (separate backup account domain). Protection against ransomware encryption.",
        descriptionDe:
          "Backups verschlüsselt, Zugriff strikt limitiert (separate Backup-Account-Domain). Schutz vor Ransomware-Verschlüsselung.",
        defaultDurationDays: 14,
      },
      {
        title:
          "11.4 Establish and maintain an isolated instance of recovery data",
        titleDe: "11.4 Isolierte Instanz von Recovery-Daten etablieren",
        description:
          "At least one backup copy offline, immutable or air-gapped. WORM storage, tape or S3 Object Lock.",
        descriptionDe:
          "Mindestens eine Backup-Kopie offline / immutable / air-gapped. WORM-Storage oder Tape oder S3 Object Lock.",
        defaultDurationDays: 21,
        deliverableType: "control",
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "11.5 Test data recovery",
        titleDe: "11.5 Datenrecovery testen",
        description:
          "Full restore test of a critical system at least annually. Record of success or failure plus lessons learned.",
        descriptionDe:
          "Mindestens jährlich vollständiger Restore-Test eines kritischen Systems. Protokoll mit Erfolg/Fehler + Lessons Learned.",
        defaultDurationDays: 14,
        deliverableType: "evidence",
      },
    ],
    safeguardsIg3Additional: [],
  },

  // ─── Control 12: Network Infrastructure Management ───
  {
    controlNum: 12,
    code: "CIS-12",
    phaseCode: "detection",
    sequence: 12,
    name: "Network Infrastructure Management",
    nameDe: "Management der Netzwerkinfrastruktur",
    description:
      "Secure management of the network infrastructure. Up-to-date firmware, secure architecture, AAA for administrative access.",
    descriptionDe:
      "Sicheres Management der Netzwerk-Infrastruktur. Up-to-date Firmware, sichere Architektur, AAA für administrative Zugänge.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["CIS-4"],
    targetModuleLink: { module: "isms", route: "/isms/assets" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "12.1 Ensure network infrastructure is up to date",
        titleDe: "12.1 Netzwerk-Infrastruktur up-to-date halten",
        description:
          "Firmware of all switches, routers, firewalls and access points is current. Patch schedule plus a notification subscription with the vendor.",
        descriptionDe:
          "Firmware aller Switches, Router, Firewalls, APs aktuell. Patch-Schedule + Notification-Subscription beim Hersteller.",
        defaultDurationDays: 21,
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "12.2 Establish and maintain a secure network architecture",
        titleDe: "12.2 Sichere Netzwerk-Architektur etablieren + pflegen",
        description:
          "Segmentation into trust zones (DMZ, internal, OT, IoT, guest). Default-deny rules between zones.",
        descriptionDe:
          "Segmentierung in Vertrauenszonen (DMZ, internal, OT, IoT, Guest). Default-Deny-Regeln zwischen Zonen.",
        defaultDurationDays: 30,
        deliverableType: "policy",
      },
      {
        title: "12.3 Securely manage network infrastructure",
        titleDe: "12.3 Netzwerk-Infrastruktur sicher verwalten",
        description:
          "Out-of-band management network, MFA for administrative access, bastion hosts, configuration backup before changes.",
        descriptionDe:
          "Out-of-Band-Management-Netz, MFA für Admin-Zugriff, Bastion-Hosts, Konfig-Backup vor Änderungen.",
        defaultDurationDays: 21,
      },
      {
        title: "12.4 Establish and maintain architecture diagrams",
        titleDe: "12.4 Architektur-Diagramme etablieren + pflegen",
        description:
          "Current network diagrams (logical and physical), data flow diagrams. Update at least annually.",
        descriptionDe:
          "Aktuelle Netzwerk-Diagramme (Logical + Physical), Datenfluss-Diagramme. Mindestens jährlich aktualisieren.",
        defaultDurationDays: 14,
        deliverableType: "documentation",
      },
      {
        title:
          "12.5 Centralize network authentication, authorization and auditing (AAA)",
        titleDe: "12.5 Netzwerk-AAA zentralisieren",
        description:
          "RADIUS/TACACS+ for administrative access to network devices. Personal accounts, no shared admin password.",
        descriptionDe:
          "RADIUS/TACACS+ für administrative Zugriffe auf Netz-Geräte. Personal-Accounts, kein shared admin password.",
        defaultDurationDays: 21,
      },
      {
        title: "12.6 Use secure network management and communication protocols",
        titleDe: "12.6 Sichere Netzwerk-Management-Protokolle nutzen",
        description:
          "SSH instead of Telnet, HTTPS instead of HTTP, SNMPv3 instead of SNMPv2c, authenticated NTP. Prohibit unencrypted protocols.",
        descriptionDe:
          "SSH statt Telnet, HTTPS statt HTTP, SNMPv3 statt SNMPv2c, NTP authenticated. Verbot unverschlüsselter Protokolle.",
        defaultDurationDays: 14,
      },
      {
        title:
          "12.7 Ensure remote devices utilize a VPN and connect to AAA infrastructure",
        titleDe: "12.7 Remote-Devices via VPN + AAA",
        description:
          "All remote connections run over a VPN that is integrated with the enterprise AAA infrastructure. Configure split tunneling carefully.",
        descriptionDe:
          "Alle Remote-Verbindungen über VPN, das mit der Enterprise-AAA-Infrastruktur integriert ist. Split-Tunneling sorgfältig konfigurieren.",
        defaultDurationDays: 21,
      },
    ],
    safeguardsIg3Additional: [
      {
        title:
          "12.8 Establish and maintain dedicated computing resources for all administrative work",
        titleDe:
          "12.8 Dedizierte Computing-Resources für administrative Arbeit",
        description:
          "Privileged access workstations (PAWs): separate hardware or VMs used only for administrative tasks, isolated from user activity (email, web).",
        descriptionDe:
          "Privileged Access Workstations (PAWs) — separate Hardware/VMs nur für Admin-Tätigkeiten, isoliert von User-Aktivität (E-Mail, Web).",
        defaultDurationDays: 30,
      },
    ],
  },

  // ─── Control 13: Network Monitoring and Defense (IG2/IG3 only) ───
  {
    controlNum: 13,
    code: "CIS-13",
    phaseCode: "detection",
    sequence: 13,
    name: "Network Monitoring and Defense",
    nameDe: "Netzwerküberwachung und -abwehr",
    description:
      "Active detection of and defense against network threats. SIEM correlation, IDS/IPS, network flow analytics. Mandatory only from IG2 onward; IG1 lays the foundation.",
    descriptionDe:
      "Aktive Erkennung + Abwehr von Netzwerk-Bedrohungen. SIEM-Korrelation, IDS/IPS, Network-Flow-Analytics. Erst ab IG2 verpflichtend — IG1 setzt Foundation.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["CIS-8", "CIS-12"],
    targetModuleLink: { module: "isms", route: "/isms/incidents" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [],
    safeguardsIg2Additional: [
      {
        title: "13.1 Centralize security event alerting",
        titleDe: "13.1 Security-Event-Alerting zentralisieren",
        description:
          "The SIEM receives events from all sources and correlates them. Use cases mapped to MITRE ATT&CK techniques. SOC paging on critical alerts.",
        descriptionDe:
          "SIEM erhält Events aus allen Quellen + korreliert. Use-Cases pro MITRE ATT&CK Technique. SOC-Pager bei kritischen Alerts.",
        defaultDurationDays: 30,
        deliverableType: "control",
      },
      {
        title: "13.2 Deploy a host-based intrusion detection solution",
        titleDe: "13.2 Hostbasierte Intrusion-Detection deployen",
        description:
          "HIDS on critical servers (OSSEC, Wazuh, EDR with IDS functionality).",
        descriptionDe:
          "HIDS auf kritischen Servern (OSSEC, Wazuh, EDR mit IDS-Funktionalität).",
        defaultDurationDays: 21,
      },
      {
        title: "13.3 Deploy a network intrusion detection solution",
        titleDe: "13.3 Network-Intrusion-Detection deployen",
        description:
          "NIDS at network aggregation points (Suricata, Snort, Zeek). Signature-based and anomaly-based.",
        descriptionDe:
          "NIDS an Netzwerk-Aggregations-Punkten (Suricata, Snort, Zeek). Signatur + Anomalie-basiert.",
        defaultDurationDays: 30,
      },
      {
        title: "13.4 Perform traffic filtering between network segments",
        titleDe: "13.4 Traffic-Filterung zwischen Netz-Segmenten",
        description:
          "Inter-VLAN filtering via firewalls. Only explicitly permitted traffic between trust zones.",
        descriptionDe:
          "Inter-VLAN-Filtering via Firewalls. Nur explizit erlaubter Traffic zwischen Trust-Zonen.",
        defaultDurationDays: 21,
      },
      {
        title: "13.5 Manage access control for remote assets",
        titleDe: "13.5 Access Control für Remote-Assets",
        description:
          "Zero trust approach: remote devices are checked (compliance, posture) before being granted full access. Conditional access in the identity provider.",
        descriptionDe:
          "Zero-Trust-Ansatz: Remote-Geräte werden vor Vollzugriff geprüft (Compliance, Posture). Conditional Access im Identity Provider.",
        defaultDurationDays: 30,
      },
      {
        title: "13.6 Collect network traffic flow logs",
        titleDe: "13.6 Network-Traffic-Flow-Logs sammeln",
        description:
          "NetFlow/sFlow/IPFIX at all aggregation points. Provides visibility for anomaly detection.",
        descriptionDe:
          "NetFlow/sFlow/IPFIX an allen Aggregations-Punkten. Liefert Sichtbarkeit für Anomalie-Detection.",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "13.7 Deploy a host-based intrusion prevention solution",
        titleDe: "13.7 Hostbasierte Intrusion-Prevention deployen",
        description:
          "HIPS actively blocks threats on the host (rather than only detecting them). Caution: higher risk of false positives.",
        descriptionDe:
          "HIPS blockiert aktiv (nicht nur erkennt) Bedrohungen am Host. Vorsicht: höheres False-Positive-Risiko.",
        defaultDurationDays: 30,
      },
      {
        title: "13.8 Deploy a network intrusion prevention solution",
        titleDe: "13.8 Network-Intrusion-Prevention deployen",
        description:
          "NIPS inline at the network perimeter and between critical segments. Tuning required.",
        descriptionDe:
          "NIPS inline am Netzwerk-Perimeter + zwischen kritischen Segmenten. Tuning erforderlich.",
        defaultDurationDays: 30,
      },
      {
        title: "13.9 Deploy port-level access control",
        titleDe: "13.9 Zugriffskontrolle auf Port-Ebene",
        description:
          "802.1X on switch ports: no network access without authentication. Network access control (NAC) solution.",
        descriptionDe:
          "802.1X auf Switch-Ports — kein Netzwerk-Zugriff ohne Authentifizierung. NAC-Lösung (Network Access Control).",
        defaultDurationDays: 45,
      },
      {
        title: "13.10 Perform application layer filtering",
        titleDe: "13.10 Filterung auf Anwendungsebene",
        description:
          "Layer 7 firewalls (NGFW) inspect content. Application awareness, TLS inspection for critical connections.",
        descriptionDe:
          "L7-Firewalls (NGFW) inspizieren Inhalt. App-Awareness, TLS-Inspektion bei kritischen Verbindungen.",
        defaultDurationDays: 30,
      },
      {
        title: "13.11 Tune security event alerting thresholds",
        titleDe: "13.11 Security-Event-Alert-Thresholds tunen",
        description:
          "Continuous tuning of SIEM rules to reduce alert fatigue. Metrics for each use case (TP/FP/FN).",
        descriptionDe:
          "Kontinuierliches Tuning der SIEM-Regeln zur Reduktion von Alert-Fatigue. Pro Use-Case Metriken (TP/FP/FN).",
        defaultDurationDays: 30,
      },
    ],
  },

  // ─── Control 14: Security Awareness and Skills Training ───
  {
    controlNum: 14,
    code: "CIS-14",
    phaseCode: "operate",
    sequence: 14,
    name: "Security Awareness and Skills Training",
    nameDe: "Sicherheitsbewusstsein und Kompetenzschulung",
    description:
      "Awareness program for all employees plus specific skills training for key roles. People are the most adaptable line of defense, and the most common weakness.",
    descriptionDe:
      "Awareness-Programm für alle Mitarbeiter + spezifisches Skills-Training für Schlüsselrollen. Mensch ist die anpassungsfähigste Verteidigungslinie — und die häufigste Schwachstelle.",
    defaultOwnerRole: "admin",
    defaultDurationDays: 60,
    targetModuleLink: { module: "academy", route: "/academy" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "14.1 Establish and maintain a security awareness program",
        titleDe: "14.1 Security-Awareness-Programm etablieren + pflegen",
        description:
          "Annual curriculum, onboarding modules, refreshers. Platform with tracking and reporting.",
        descriptionDe:
          "Jährliches Curriculum, Onboarding-Module, Refresher. Plattform mit Tracking + Reporting.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title:
          "14.2 Train workforce members to recognize social engineering attacks",
        titleDe: "14.2 Workforce in Social Engineering trainieren",
        description:
          "Phishing recognition, vishing, smishing, pretexting. Including simulations with click-rate tracking.",
        descriptionDe:
          "Phishing-Erkennung, Vishing, Smishing, Pretexting. Inkl. Simulationen mit Klick-Rate-Tracking.",
        defaultDurationDays: 21,
      },
      {
        title: "14.3 Train workforce members on authentication best practices",
        titleDe: "14.3 Workforce in Authentication-Best-Practices trainieren",
        description:
          "Password strategies, use of MFA, risks of password reuse, operating a password manager.",
        descriptionDe:
          "Passwort-Strategien, MFA-Nutzung, Risiken bei Wiederverwendung, Password-Manager-Bedienung.",
        defaultDurationDays: 14,
      },
      {
        title: "14.4 Train workforce on data handling best practices",
        titleDe: "14.4 Workforce in Daten-Handling trainieren",
        description:
          "Classification scheme, encryption in transit and at rest, secure disposal, sharing with third parties.",
        descriptionDe:
          "Klassifikations-Schema, Verschlüsselung in Transit/At Rest, sichere Vernichtung, Drittparteien-Sharing.",
        defaultDurationDays: 14,
      },
      {
        title:
          "14.5 Train workforce members on causes of unintentional data exposure",
        titleDe:
          "14.5 Workforce in Ursachen unbeabsichtigter Daten-Exposure trainieren",
        description:
          "Wrong email recipients, forgotten attachments, unsecured printouts, lost USB sticks. Practical examples.",
        descriptionDe:
          "Falsche E-Mail-Empfänger, vergessene Anhänge, ungesicherte Drucke, USB-Verlust. Praxis-Beispiele.",
        defaultDurationDays: 14,
      },
      {
        title:
          "14.6 Train workforce members on recognizing and reporting security incidents",
        titleDe: "14.6 Workforce im Erkennen + Melden von Incidents trainieren",
        description:
          "What counts as an incident? How do I report it? What information do I need? Clear escalation. Anti-retaliation policy.",
        descriptionDe:
          "Was zählt als Incident? Wie melde ich? Welche Information benötige ich? Klare Eskalation. Anti-Retaliation-Policy.",
        defaultDurationDays: 14,
      },
      {
        title:
          "14.7 Train workforce on how to identify and report if their enterprise assets are missing security updates",
        titleDe: "14.7 Workforce zu fehlenden Security-Updates trainieren",
        description:
          "How do users recognize that their device is not up to date? How do they report it? Self-help guides.",
        descriptionDe:
          "Wie erkennt der User, dass sein Endgerät nicht aktuell ist? Wie meldet er das? Self-Help-Anleitungen.",
        defaultDurationDays: 7,
      },
      {
        title:
          "14.8 Train workforce on the dangers of connecting to and transmitting enterprise data over insecure networks",
        titleDe: "14.8 Workforce zu unsicheren Netzwerken trainieren",
        description:
          "Risks of public Wi-Fi, hotspots and coffee shop networks. VPN mandatory for company data while traveling.",
        descriptionDe:
          "Risiken in Public-WiFi, Hotspots, Coffee-Shop-Netzen. VPN-Pflicht für Firmen-Daten unterwegs.",
        defaultDurationDays: 7,
      },
    ],
    safeguardsIg2Additional: [
      {
        title:
          "14.9 Conduct role-specific security awareness and skills training",
        titleDe: "14.9 Rollenspezifisches Awareness- + Skills-Training",
        description:
          "Developers: secure coding. Administrators: hardening. HR: PII handling. Finance: BEC detection. A curriculum for each role.",
        descriptionDe:
          "Developer: Secure Coding. Admins: Hardening. HR: PII-Handling. Finance: BEC-Erkennung. Pro Rolle Curriculum.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [],
  },

  // ─── Control 15: Service Provider Management ───
  {
    controlNum: 15,
    code: "CIS-15",
    phaseCode: "operate",
    sequence: 15,
    name: "Service Provider Management",
    nameDe: "Management von Dienstleistern",
    description:
      "Manage third parties (cloud, SaaS, outsourcing) systematically. Inventory, risk assessment, contractual security requirements, continuous monitoring.",
    descriptionDe:
      "Drittparteien (Cloud, SaaS, Outsourcing) systematisch managen. Inventar, Risikobewertung, vertragliche Sicherheits-Anforderungen, kontinuierliches Monitoring.",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 45,
    targetModuleLink: { module: "tprm", route: "/tprm" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [
      {
        title: "15.1 Establish and maintain an inventory of service providers",
        titleDe: "15.1 Service-Provider-Inventar etablieren + pflegen",
        description:
          "For each provider: type, data processed, criticality, contract, contract end date, owner. Semi-annual review.",
        descriptionDe:
          "Pro Anbieter: Typ, verarbeitete Daten, Kritikalität, Vertrag, Vertrags-End-Datum, Eigentümer. Halbjährliche Review.",
        defaultDurationDays: 14,
        deliverableType: "register",
      },
    ],
    safeguardsIg2Additional: [
      {
        title:
          "15.2 Establish and maintain a service provider management policy",
        titleDe: "15.2 Service-Provider-Management-Policy etablieren",
        description:
          "Written policy: onboarding process, risk assessment, security requirements, monitoring, offboarding.",
        descriptionDe:
          "Schriftliche Policy: Onboarding-Prozess, Risikobewertung, Sicherheits-Anforderungen, Monitoring, Offboarding.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
      {
        title: "15.3 Classify service providers",
        titleDe: "15.3 Service-Provider klassifizieren",
        description:
          "For each provider: risk tier (critical/high/medium/low) based on the data processed and the criticality of the service.",
        descriptionDe:
          "Pro Anbieter: Risiko-Tier (Critical/High/Medium/Low) basierend auf verarbeiteten Daten + Service-Kritikalität.",
        defaultDurationDays: 14,
      },
      {
        title:
          "15.4 Ensure service provider contracts include security requirements",
        titleDe: "15.4 Sicherheits-Anforderungen in Verträgen",
        description:
          "Standard security annex in all contracts: encryption, MFA, right to audit, breach notification, subprocessor approval.",
        descriptionDe:
          "Standard-Sicherheits-Anhang in allen Verträgen: Verschlüsselung, MFA, Audit-Recht, Breach-Notification, Subprocessor-Approval.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "15.5 Assess service providers",
        titleDe: "15.5 Service-Provider assessen",
        description:
          "For each critical provider: vendor assessment (questionnaire, SOC 2 report, penetration test report). At least annually.",
        descriptionDe:
          "Pro kritischem Anbieter: Vendor-Assessment (Fragebogen, SOC-2-Report, Pen-Test-Report). Mindestens jährlich.",
        defaultDurationDays: 30,
      },
      {
        title: "15.6 Monitor service providers",
        titleDe: "15.6 Service-Provider monitoren",
        description:
          "Continuous monitoring (threat intelligence feeds on vendor breaches, BitSight, SecurityScorecard). Alerts on status changes.",
        descriptionDe:
          "Kontinuierliches Monitoring (Threat-Intel-Feeds zu Vendor-Breaches, BitSight, SecurityScorecard). Alerts bei Statusänderungen.",
        defaultDurationDays: 21,
      },
      {
        title: "15.7 Securely decommission service providers",
        titleDe: "15.7 Service-Provider sicher decommissionieren",
        description:
          "Offboarding checklist: data return, data destruction, access revocation, key rotation. Confirmation from the provider.",
        descriptionDe:
          "Offboarding-Checkliste: Datenrückführung, Daten-Vernichtung, Zugriff-Revoke, Schlüssel-Rotation. Bestätigung vom Anbieter.",
        defaultDurationDays: 14,
      },
    ],
  },

  // ─── Control 16: Application Software Security (IG2/IG3 only) ───
  {
    controlNum: 16,
    code: "CIS-16",
    phaseCode: "operate",
    sequence: 16,
    name: "Application Software Security",
    nameDe: "Sicherheit von Anwendungssoftware",
    description:
      "Secure software development: SDLC integration, vulnerability handling, component inventory, secure design. Only from IG2 onward; the foundation must be in place first.",
    descriptionDe:
      "Sichere Software-Entwicklung: SDLC-Integration, Vulnerability-Handling, Component-Inventar, Secure Design. Erst ab IG2 — Foundation muss stehen.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 90,
    prerequisiteStepCodes: ["CIS-2", "CIS-7"],
    targetModuleLink: { module: "ics", route: "/controls" },
    requiredEvidenceCount: 1,
    safeguardsIg1: [],
    safeguardsIg2Additional: [
      {
        title:
          "16.1 Establish and maintain a secure application development process",
        titleDe: "16.1 Secure-Application-Development-Prozess etablieren",
        description:
          "SSDLC with security checkpoints in every phase: requirements, design, code, test, deploy, operate.",
        descriptionDe:
          "SSDLC mit Security-Checkpoints in jeder Phase: Requirements, Design, Code, Test, Deploy, Operate.",
        defaultDurationDays: 30,
        deliverableType: "policy",
      },
      {
        title:
          "16.2 Establish and maintain a process to accept and address software vulnerabilities",
        titleDe: "16.2 Prozess für Software-Vulnerabilities etablieren",
        description:
          "Vulnerability disclosure program, triage process, SLA for each severity, coordinated disclosure.",
        descriptionDe:
          "Vulnerability-Disclosure-Programm, Triage-Prozess, SLA pro Severity, Coordinated Disclosure.",
        defaultDurationDays: 21,
      },
      {
        title: "16.3 Perform root cause analysis on security vulnerabilities",
        titleDe: "16.3 Root-Cause-Analyse für Vulnerabilities",
        description:
          "For each critical vulnerability, not just a fix but a root cause analysis: why did the gap arise, and how do we prevent recurrence.",
        descriptionDe:
          "Pro kritischer Vulnerability nicht nur Fix, sondern Root-Cause: warum entstand die Lücke, wie verhindern wir Wiederholung.",
        defaultDurationDays: 14,
      },
      {
        title:
          "16.4 Establish and manage an inventory of third-party software components",
        titleDe: "16.4 Inventar von Drittanbieter-Software-Components",
        description:
          "SBOM for every application. SCA tools (Snyk, Dependabot, Renovate, OWASP DC) integrated into CI.",
        descriptionDe:
          "SBOM für jede Anwendung. SCA-Tools (Snyk, Dependabot, Renovate, OWASP DC) im CI integriert.",
        defaultDurationDays: 21,
        deliverableType: "register",
      },
      {
        title:
          "16.5 Use up-to-date and trusted third-party software components",
        titleDe:
          "16.5 Aktuelle + vertrauenswürdige Drittanbieter-Components nutzen",
        description:
          "Pin to known-secure versions, automatic updates for non-breaking changes. Prohibit abandoned libraries.",
        descriptionDe:
          "Pinning auf bekannt-sichere Versionen, automatische Updates für non-breaking. Verbot abandoned Libraries.",
        defaultDurationDays: 21,
      },
      {
        title:
          "16.6 Establish and maintain a severity rating system and process for application vulnerabilities",
        titleDe: "16.6 Severity-Rating-System für Application-Vulnerabilities",
        description:
          "CVSS-based rating plus internal adjustment to the business context. A remediation SLA for each severity.",
        descriptionDe:
          "CVSS-basiertes Rating + interne Anpassung an Business-Kontext. Pro Severity Behandlungs-SLA.",
        defaultDurationDays: 14,
      },
      {
        title:
          "16.7 Use standard hardening configuration templates for application infrastructure",
        titleDe: "16.7 Standard-Hardening-Templates für App-Infrastruktur",
        description:
          "Hardened container images, Terraform/IaC with secure defaults, pre-approved reference architectures.",
        descriptionDe:
          "Hardened Container Images, Terraform/IaC mit Secure Defaults, Pre-approved Reference-Architectures.",
        defaultDurationDays: 30,
      },
      {
        title: "16.8 Separate production and non-production systems",
        titleDe: "16.8 Production + Non-Production trennen",
        description:
          "Separate networks, accounts, credentials. No production data in test environments without anonymization.",
        descriptionDe:
          "Separate Netzwerke, Accounts, Credentials. Keine Prod-Daten in Test ohne Anonymisierung.",
        defaultDurationDays: 21,
      },
      {
        title:
          "16.9 Train developers in application security concepts and secure coding",
        titleDe: "16.9 Developer in Application-Security trainieren",
        description:
          "OWASP Top 10, secure coding for each language, threat modeling fundamentals. Training at least annually.",
        descriptionDe:
          "OWASP Top 10, Secure Coding pro Sprache, Threat-Modeling-Grundlagen. Mindestens jährliches Training.",
        defaultDurationDays: 21,
      },
      {
        title:
          "16.10 Apply secure design principles in application architectures",
        titleDe: "16.10 Secure Design Principles in App-Architekturen",
        description:
          "Defense in depth, least privilege, secure defaults, fail securely. Architecture reviews with a security checklist.",
        descriptionDe:
          "Defense in Depth, Least Privilege, Secure Defaults, Fail Securely. Architektur-Reviews mit Security-Checkliste.",
        defaultDurationDays: 21,
      },
      {
        title:
          "16.11 Leverage vetted modules or services for application security components",
        titleDe: "16.11 Geprüfte Module für Security-Components",
        description:
          "Crypto libraries, authentication libraries: no in-house implementations, but proven libraries (libsodium, Auth0/Keycloak).",
        descriptionDe:
          "Crypto-Libraries, Auth-Libraries: keine eigenen Implementierungen, sondern bewährte Bibliotheken (libsodium, Auth0/Keycloak).",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "16.12 Implement code-level security checks",
        titleDe: "16.12 Code-Level Security Checks implementieren",
        description:
          "SAST in CI (SonarQube, Semgrep, CodeQL). Dependency scanning. Secret scanning. Pre-commit hooks.",
        descriptionDe:
          "SAST in CI (SonarQube, Semgrep, CodeQL). Dependency-Scanning. Secret-Scanning. Pre-commit Hooks.",
        defaultDurationDays: 30,
      },
      {
        title: "16.13 Conduct application penetration testing",
        titleDe: "16.13 Application Penetration-Testing durchführen",
        description:
          "At least annually and for major releases. External penetration testers. DAST in CI for routine tests.",
        descriptionDe:
          "Mindestens jährlich + bei major releases. Externe Pen-Tester. DAST in CI für Routine-Tests.",
        defaultDurationDays: 30,
      },
      {
        title: "16.14 Conduct threat modeling",
        titleDe: "16.14 Threat-Modeling durchführen",
        description:
          "For each new application or major change: STRIDE or a comparable methodology. Threat model as a versioned artifact.",
        descriptionDe:
          "Pro neuer App / major Change: STRIDE oder vergleichbare Methodik. Threat Model als versioniertes Artefakt.",
        defaultDurationDays: 21,
      },
    ],
  },

  // ─── Control 17: Incident Response Management ───
  {
    controlNum: 17,
    code: "CIS-17",
    phaseCode: "operate",
    sequence: 17,
    name: "Incident Response Management",
    nameDe: "Management der Reaktion auf Sicherheitsvorfälle",
    description:
      "Structured incident response program: personnel designated, plan documented, exercises rehearsed. When (not if) an incident occurs, preparation is the difference between contained damage and disaster.",
    descriptionDe:
      "Strukturiertes Incident-Response-Programm: Personal benannt, Plan dokumentiert, Übungen geprobt. Wenn (nicht falls) ein Incident eintritt, ist Vorbereitung der Unterschied zwischen kontrolliertem Schaden und Katastrophe.",
    defaultOwnerRole: "control_owner",
    defaultDurationDays: 60,
    targetModuleLink: { module: "isms", route: "/isms/incidents" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [
      {
        title: "17.1 Designate personnel to manage incident handling",
        titleDe: "17.1 Personal für Incident-Handling benennen",
        description:
          "At least one primary owner plus one backup. Clear escalation. 24/7 availability documented.",
        descriptionDe:
          "Mindestens 1 Hauptverantwortlicher + 1 Backup. Klare Eskalation. 24/7-Erreichbarkeit dokumentiert.",
        defaultDurationDays: 7,
      },
      {
        title:
          "17.2 Establish and maintain contact information for reporting security incidents",
        titleDe: "17.2 Kontaktinformationen für Incident-Reporting etablieren",
        description:
          "To whom do employees report incidents? To whom externally (law enforcement, BSI, authorities)? Maintain the contact list including deputies.",
        descriptionDe:
          "Wem melden Mitarbeiter Vorfälle? Wem extern (LKA, BSI, Behörden)? Pflege der Kontaktliste mit Stellvertretern.",
        defaultDurationDays: 7,
        deliverableType: "register",
      },
      {
        title:
          "17.3 Establish and maintain an enterprise process for reporting incidents",
        titleDe: "17.3 Enterprise-Prozess für Incident-Reporting etablieren",
        description:
          "Standard reporting channel (hotline, email, ticket system). Content requirements. Acknowledgment to the reporter.",
        descriptionDe:
          "Standard-Meldeweg (Hotline, Mail, Ticket-System). Inhaltliche Anforderungen. Bestätigung an Melder.",
        defaultDurationDays: 14,
        deliverableType: "policy",
      },
    ],
    safeguardsIg2Additional: [
      {
        title: "17.4 Establish and maintain an incident response process",
        titleDe: "17.4 Incident-Response-Prozess etablieren",
        description:
          "Written IR plan: phases (preparation/detection/containment/eradication/recovery/lessons learned), with checklists and tools for each phase.",
        descriptionDe:
          "Schriftlicher IR-Plan: Phasen (Preparation/Detection/Containment/Eradication/Recovery/Lessons), pro Phase Checklisten + Tools.",
        defaultDurationDays: 21,
        deliverableType: "policy",
      },
      {
        title: "17.5 Assign key roles and responsibilities",
        titleDe: "17.5 Schlüsselrollen + Verantwortlichkeiten zuweisen",
        description:
          "Incident commander, communications lead, technical lead, legal lead. RACI matrix.",
        descriptionDe:
          "Incident Commander, Communications Lead, Technical Lead, Legal Lead. RACI-Matrix.",
        defaultDurationDays: 14,
      },
      {
        title:
          "17.6 Define mechanisms for communicating during incident response",
        titleDe:
          "17.6 Kommunikations-Mechanismen für Incident-Response definieren",
        description:
          "Out-of-band channels (messenger outside the corporate IT, telephone) in case email or chat is compromised. Templates for internal and external communication.",
        descriptionDe:
          "Out-of-Band-Kanäle (Messenger außerhalb der Unternehmens-IT, Telefon) falls Mail oder Chat kompromittiert. Templates für interne + externe Kommunikation.",
        defaultDurationDays: 14,
      },
      {
        title: "17.7 Conduct routine incident response exercises",
        titleDe: "17.7 Routine-IR-Übungen durchführen",
        description:
          "Tabletop exercise with the IR team and top management representation at least twice a year. Scenarios drawn from current threat reports.",
        descriptionDe:
          "Mindestens 2x/Jahr Tabletop-Übung mit IR-Team + GL-Vertretung. Szenarien aus aktuellen Threat-Reports.",
        defaultDurationDays: 30,
        deliverableType: "evidence",
      },
      {
        title: "17.8 Conduct post-incident reviews",
        titleDe: "17.8 Post-Incident Reviews durchführen",
        description:
          "After every significant incident: blameless post-mortem. What went well, what did not, which improvements. Action items tracked.",
        descriptionDe:
          "Nach jedem signifikanten Incident: Blameless Post-Mortem. Was lief gut, was nicht, welche Verbesserungen. Action-Items getrackt.",
        defaultDurationDays: 14,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "17.9 Establish and maintain security incident thresholds",
        titleDe: "17.9 Security-Incident-Thresholds etablieren",
        description:
          "Clear escalation thresholds for each incident type (P1/P2/P3). Automatic alerts when they are exceeded.",
        descriptionDe:
          "Pro Incident-Typ klare Schwellen für Eskalation (P1/P2/P3). Automatische Alerts bei Überschreiten.",
        defaultDurationDays: 14,
      },
    ],
  },

  // ─── Control 18: Penetration Testing (IG2/IG3 only) ───
  {
    controlNum: 18,
    code: "CIS-18",
    phaseCode: "operate",
    sequence: 18,
    name: "Penetration Testing",
    nameDe: "Penetrationstests",
    description:
      "Periodic penetration testing to validate the security controls from an attacker's perspective. Mandatory only from IG2 onward. External testers for an unbiased view.",
    descriptionDe:
      "Periodisches Pen-Testing zur Validierung der Sicherheits-Controls aus Sicht eines Angreifers. Erst ab IG2 verpflichtend. Externe Tester für unbeeinflusste Sicht.",
    defaultOwnerRole: "risk_manager",
    defaultDurationDays: 60,
    prerequisiteStepCodes: ["CIS-7"],
    targetModuleLink: { module: "isms", route: "/isms/vulnerabilities" },
    requiredEvidenceCount: 1,
    isMilestone: true,
    safeguardsIg1: [],
    safeguardsIg2Additional: [
      {
        title: "18.1 Establish and maintain a penetration testing program",
        titleDe: "18.1 Penetration-Testing-Programm etablieren + pflegen",
        description:
          "Written program: frequency, scoping methodology, vendor selection, findings workflow.",
        descriptionDe:
          "Schriftliches Programm: Frequenz, Scope-Methodik, Vendor-Selection, Findings-Workflow.",
        defaultDurationDays: 21,
        deliverableType: "policy",
      },
      {
        title: "18.2 Perform periodic external penetration tests",
        titleDe: "18.2 Periodische externe Pen-Tests durchführen",
        description:
          "At least annually, externally reachable systems tested by a certified penetration tester (BSI/CREST/OSCP).",
        descriptionDe:
          "Mindestens jährlich extern erreichbare Systeme von zertifiziertem Pen-Tester (BSI/CREST/OSCP).",
        defaultDurationDays: 30,
        deliverableType: "evidence",
      },
      {
        title: "18.3 Remediate penetration test findings",
        titleDe: "18.3 Pen-Test-Findings beheben",
        description:
          "Per finding: owner, deadline and re-test. Critical < 30 days, high < 90 days. Acceptance process for findings that cannot be remediated.",
        descriptionDe:
          "Pro Finding Owner + Frist + Re-Test. Critical < 30 Tage, High < 90 Tage. Akzeptanzprozess für nicht behebbare Findings.",
        defaultDurationDays: 30,
      },
    ],
    safeguardsIg3Additional: [
      {
        title: "18.4 Validate security measures",
        titleDe: "18.4 Security-Maßnahmen validieren",
        description:
          "Do not only look for vulnerabilities; explicitly test the effectiveness of the detection controls (purple team, Atomic Red Team).",
        descriptionDe:
          "Nicht nur Schwachstellen suchen, sondern explizit die Wirksamkeit der Detektions-Controls testen (Purple Team, Atomic Red Team).",
        defaultDurationDays: 30,
      },
      {
        title: "18.5 Perform periodic internal penetration tests",
        titleDe: "18.5 Periodische interne Pen-Tests",
        description:
          "Lateral movement scenarios from an insider or post-compromise perspective. At least annually.",
        descriptionDe:
          "Lateral-Movement-Szenarien aus Innentäter- oder Post-Compromise-Perspektive. Mindestens jährlich.",
        defaultDurationDays: 30,
      },
    ],
  },
];

// ──────────────────────────────────────────────────────────────
// Setup step (shared by all three templates)
// ──────────────────────────────────────────────────────────────

const CIS_SETUP_STEP: SeedStep = {
  code: "CIS-S00",
  phaseCode: "setup",
  sequence: 0,
  name: "Programme setup: charter, scope, owner model",
  nameDe: "Programm-Setup: Charter, Scope, Owner-Modell",
  description:
    "A CIS implementation needs a clear owner for every control and a binding mandate from top management. Output: a charter with scope, an owner per control area (typically 6-8 area owners for the 18 controls) and the tooling provided.",
  descriptionDe:
    "CIS-Implementierung erfordert klare Owner-Zuteilung pro Control + verbindliches Mandat der GL. Output: Charter mit Scope, Owner pro Control-Bereich (typischerweise 6-8 Bereichs-Owner für die 18 Controls), Tooling-Bereitstellung.",
  isoClause: "5.1",
  defaultOwnerRole: "admin",
  defaultDurationDays: 14,
  requiredEvidenceCount: 1,
  isMilestone: true,
  targetModuleLink: { module: "documents", route: "/documents" },
  subtasks: [
    {
      title: "Prepare the CIS briefing for top management",
      titleDe: "CIS-Briefing für GL vorbereiten",
      description:
        "Slide deck with the drivers (cyber threat landscape, regulatory obligations, cyber insurance requirements), the chosen implementation group (IG1/IG2/IG3) and an effort estimate.",
      descriptionDe:
        "Foliendeck mit Treibern (Cyber-Bedrohungslage, regulatorische Pflichten, Cyber-Versicherungs-Anforderungen), gewähltem IG-Level (IG1/IG2/IG3) und Aufwandsschätzung.",
      defaultOwnerRole: "risk_manager",
      defaultDurationDays: 3,
      deliverableType: "presentation",
    },
    {
      title: "Write the charter with the IG choice and scope",
      titleDe: "Charter mit IG-Auswahl + Scope schreiben",
      description:
        "Contents: rationale for the chosen implementation group, scope (sites/entities), sponsors, steering committee, year-1 budget, reporting cadence.",
      descriptionDe:
        "Inhalte: Begründung des gewählten IG-Levels, Geltungsbereich (Standorte/Entitäten), Sponsoren, Steering-Committee, Y1-Budget, Reporting-Kadenz.",
      defaultOwnerRole: "admin",
      defaultDurationDays: 5,
      deliverableType: "policy",
    },
    {
      title: "Appoint an area owner per control",
      titleDe: "Bereichs-Owner pro Control benennen",
      description:
        "Typically 6-8 owners: IT infrastructure, endpoint, network, identity, data privacy, application security, awareness, incident response. Personal written nomination.",
      descriptionDe:
        "Typisch 6-8 Owner: IT-Infrastruktur, Endpoint, Network, Identity, Data Privacy, AppSec, Awareness, Incident Response. Persönliche schriftliche Nominierung.",
      defaultOwnerRole: "admin",
      defaultDurationDays: 4,
      deliverableType: "register",
    },
    {
      title: "Tooling inventory and gap analysis",
      titleDe: "Tooling-Inventar + Lücken-Analyse",
      description:
        "Which of the roughly 15 typical tool categories (EDR, SIEM, MDM, IAM, MFA, backup, penetration testing) are in place? What has to be procured? Budget items.",
      descriptionDe:
        "Welche der ~15 typischen Tool-Kategorien (EDR, SIEM, MDM, IAM, MFA, Backup, Pen-Test) sind vorhanden? Was muss beschafft werden? Budgetposten.",
      defaultOwnerRole: "control_owner",
      defaultDurationDays: 7,
      deliverableType: "register",
    },
  ],
};

// ──────────────────────────────────────────────────────────────
// Step builder per implementation group
// ──────────────────────────────────────────────────────────────

function buildStep(spec: ControlSpec, igLevel: 1 | 2 | 3): SeedStep {
  const subtasks: SeedSubtask[] = [];
  if (igLevel >= 1) subtasks.push(...spec.safeguardsIg1);
  if (igLevel >= 2) subtasks.push(...spec.safeguardsIg2Additional);
  if (igLevel >= 3) subtasks.push(...spec.safeguardsIg3Additional);

  return {
    code: spec.code,
    phaseCode: spec.phaseCode,
    sequence: spec.sequence,
    name: spec.name,
    nameDe: spec.nameDe,
    description: spec.description,
    descriptionDe: spec.descriptionDe,
    isoClause: undefined,
    defaultOwnerRole: spec.defaultOwnerRole,
    defaultDurationDays: spec.defaultDurationDays,
    prerequisiteStepCodes: spec.prerequisiteStepCodes,
    targetModuleLink: spec.targetModuleLink,
    requiredEvidenceCount: spec.requiredEvidenceCount,
    isMilestone: spec.isMilestone,
    subtasks,
  };
}

// Review step (shared)
const CIS_REVIEW_STEP_BASE: Omit<SeedStep, "code" | "sequence"> = {
  phaseCode: "review",
  name: "Programme review and year-2 roadmap",
  nameDe: "Programm-Review + Y2-Roadmap",
  description:
    "Assessment of the maturity level reached at the end of year 1. Recommended: the CIS Controls Self Assessment Tool (CIS CSAT) or an external maturity assessment. Output: a year-2 roadmap with the next implementation group or a deepening of weak areas.",
  descriptionDe:
    "Bewertung des Reifegrads nach Abschluss der Y1-Phase. Empfohlen: CIS Self-Assessment Tool (CIS-CSAT) oder externes Maturity-Assessment. Output: Y2-Roadmap mit nächstem IG-Sprung oder Vertiefung.",
  defaultOwnerRole: "admin",
  defaultDurationDays: 14,
  prerequisiteStepCodes: ["CIS-17"],
  targetModuleLink: { module: "isms", route: "/isms/maturity" },
  requiredEvidenceCount: 1,
  isMilestone: true,
  subtasks: [
    {
      title: "Perform the CIS CSAT assessment",
      titleDe: "CIS-CSAT-Assessment durchführen",
      description:
        "Maturity rating per safeguard (0-5). Visualized as a spider chart. Prioritize the gaps.",
      descriptionDe:
        "Pro Safeguard Reife-Bewertung (0-5). Visualisierung als Spider-Diagramm. Lücken priorisieren.",
      defaultDurationDays: 7,
    },
    {
      title: "Maturity report for the steering committee",
      titleDe: "Maturity-Bericht für Steering",
      description:
        "Level reached, remaining gaps, return on the investments, budget recommendation for year 2.",
      descriptionDe:
        "Erreichtes Level, verbleibende Lücken, ROI der Investitionen, Budget-Empfehlung Y2.",
      defaultDurationDays: 5,
      deliverableType: "evidence",
    },
    {
      title: "Create the year-2 roadmap",
      titleDe: "Y2-Roadmap erstellen",
      description:
        "Move up to the next implementation group, deepen weak areas, take new threats from current reports into account.",
      descriptionDe:
        "Aufstieg auf die nächste IG, Vertiefung schwacher Bereiche, neue Bedrohungen aus aktuellen Reports berücksichtigen.",
      defaultDurationDays: 7,
      deliverableType: "policy",
    },
  ],
};

// ──────────────────────────────────────────────────────────────
// Templates: IG1, IG2, IG3
// ──────────────────────────────────────────────────────────────

const CIS_TEMPLATE_DESCRIPTIONS: Record<
  1 | 2 | 3,
  { description: string; descriptionDe: string }
> = {
  1: {
    description:
      "Essential cyber hygiene according to CIS Controls v8: 56 safeguards in 15 controls (controls 13, 16 and 18 are not part of IG1). The minimum standard for every organization; protects against opportunistic attacks.",
    descriptionDe:
      "Essential Cyber Hygiene nach CIS Controls v8 — 56 Safeguards in 15 Controls (Controls 13, 16, 18 nicht in IG1). Mindeststandard für jede Organisation, schützt vor opportunistischen Angriffen.",
  },
  2: {
    description:
      "Enterprise cybersecurity according to CIS Controls v8: 130 safeguards (all 18 controls). Protects against targeted attacks. Requires IG1 to be completed.",
    descriptionDe:
      "Enterprise-Cybersecurity nach CIS Controls v8 — 130 Safeguards (alle 18 Controls). Schutz vor zielgerichteten Angriffen. Setzt IG1 als abgeschlossen voraus.",
  },
  3: {
    description:
      "Advanced cybersecurity according to CIS Controls v8: all 153 safeguards (all 18 controls). Protects against APTs, insider threats and zero-days. Requires IG2 to be completed.",
    descriptionDe:
      "Advanced Cybersecurity nach CIS Controls v8 — vollständige 153 Safeguards (alle 18 Controls). Schutz vor APT, Insider-Bedrohungen, Zero-Days. Setzt IG2 als abgeschlossen voraus.",
  },
};

function buildTemplate(
  igLevel: 1 | 2 | 3,
  estimatedDurationDays: number,
): SeedTemplate {
  // Controls 13, 16 and 18 have no IG1 safeguards, so a control without a
  // safeguard at the chosen level gets no step.
  const steps: SeedStep[] = [CIS_SETUP_STEP];

  for (const spec of CIS_CONTROL_SPECS) {
    const stepSubtasksCount =
      (igLevel >= 1 ? spec.safeguardsIg1.length : 0) +
      (igLevel >= 2 ? spec.safeguardsIg2Additional.length : 0) +
      (igLevel >= 3 ? spec.safeguardsIg3Additional.length : 0);
    if (stepSubtasksCount === 0) continue;
    steps.push(buildStep(spec, igLevel));
  }

  steps.push({
    ...CIS_REVIEW_STEP_BASE,
    code: "CIS-REVIEW",
    sequence: 99,
  });

  return {
    code: `cis-v8-ig${igLevel}`,
    msType: "isms",
    name: `CIS Controls v8 — Implementation Group ${igLevel}`,
    nameDe: `CIS Controls v8 — Implementierungsgruppe ${igLevel}`,
    ...CIS_TEMPLATE_DESCRIPTIONS[igLevel],
    version: "1.0",
    frameworkCodes: [`CIS-v8-IG${igLevel}`, "CIS-Controls-v8.1"],
    estimatedDurationDays,
    phases: CIS_PHASES,
    steps,
  };
}

const CIS_IG1_TEMPLATE: SeedTemplate = buildTemplate(1, 270);
const CIS_IG2_TEMPLATE: SeedTemplate = buildTemplate(2, 365);
const CIS_IG3_TEMPLATE: SeedTemplate = buildTemplate(3, 540);

export const CIS_TEMPLATES: SeedTemplate[] = [
  CIS_IG1_TEMPLATE,
  CIS_IG2_TEMPLATE,
  CIS_IG3_TEMPLATE,
];

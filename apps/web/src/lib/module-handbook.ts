/**
 * Inline handbook for the 15 core modules.
 *
 * Rendered on-demand via the help button in the header. Each entry is short
 * enough for a user to read without leaving their task.
 *
 * [OP-532] This file holds only the structure: module keys, which sections a
 * module has and in which order, the line of defense its role section
 * describes, and the framework badges. Every text lives in the `handbook`
 * namespace of the message catalogues (`messages/{en,de}/handbook.json`):
 *
 *   modules.<key>.title / .tagline         header of the sheet
 *   modules.<key>.sections.<sectionKey>    body of each section
 *   sectionHeadings.<sectionKey>           shared section headings
 *   lineOfDefense.<line>                   heading of the role section
 *   frameworks.<key>                       framework badges with a translated
 *                                          qualifier
 */

type HandbookSectionKey =
  | "purpose"
  | "coreArtefacts"
  | "typicalWorkflow"
  | "lineOfDefense"
  | "keySettings";

type LineOfDefense = "first" | "second" | "third";

/**
 * A framework badge: a plain string is a proper name rendered as is; `{ key }`
 * names a label under `handbook.frameworks.<key>` for badges whose qualifier
 * differs per language.
 */
type FrameworkBadge = string | { key: string };

export interface ModuleHandbook {
  /** Module key — matches module_definition.moduleKey and the catalogue node */
  key: string;
  /** The regulatory frameworks this module principally supports */
  frameworks: FrameworkBadge[];
  /** Sections in the order they should render */
  sections: HandbookSectionKey[];
  /** Heading of the `lineOfDefense` section, when the module has one */
  lineOfDefense?: LineOfDefense;
}

const MODULE_HANDBOOKS: Record<string, ModuleHandbook> = {
  erm: {
    key: "erm",
    frameworks: [
      "ISO 31000:2018",
      "COSO ERM 2017",
      "FAIR",
      "ISO 27005",
      "NIST 800-30",
    ],
    sections: [
      "purpose",
      "coreArtefacts",
      "typicalWorkflow",
      "lineOfDefense",
      "keySettings",
    ],
    lineOfDefense: "second",
  },
  isms: {
    key: "isms",
    frameworks: [
      "ISO 27001:2022",
      "ISO 27002:2022",
      "ISO 27005:2022",
      "BSI IT-Grundschutz",
      "NIS2",
      "DORA",
      "EU AI Act",
      "TISAX",
    ],
    sections: [
      "purpose",
      "coreArtefacts",
      "typicalWorkflow",
      "lineOfDefense",
      "keySettings",
    ],
    lineOfDefense: "second",
  },
  ics: {
    key: "ics",
    frameworks: [
      "COSO Internal Control 2013",
      "COBIT 2019",
      "IDW PS 980/981/982/983",
      "SOX",
      "ISAE 3402 / SOC 2",
    ],
    sections: ["purpose", "coreArtefacts", "typicalWorkflow", "lineOfDefense"],
    lineOfDefense: "first",
  },
  dpms: {
    key: "dpms",
    frameworks: [
      "GDPR (EU 2016/679)",
      "BDSG",
      "ISO 27701:2019 PIMS",
      "ISO 27018:2019",
      "TOMs (Art. 32 GDPR)",
    ],
    sections: [
      "purpose",
      "coreArtefacts",
      "typicalWorkflow",
      "lineOfDefense",
      "keySettings",
    ],
    lineOfDefense: "second",
  },
  bcms: {
    key: "bcms",
    frameworks: [
      "ISO 22301:2019",
      "NIS2 Art. 21(d)",
      { key: "doraChapter3" },
      "BSI 200-4",
    ],
    sections: ["purpose", "coreArtefacts", "typicalWorkflow"],
  },
  audit: {
    key: "audit",
    frameworks: [
      "IIA Standards 2024",
      "IIR DIIR-Standards",
      "ISA 315",
      "IDW PS 983",
    ],
    sections: ["purpose", "coreArtefacts", "lineOfDefense"],
    lineOfDefense: "third",
  },
  tprm: {
    key: "tprm",
    frameworks: [
      { key: "lksg" },
      "EU CSDDD",
      { key: "doraChapter5" },
      "ISO 27036",
    ],
    sections: ["purpose", "coreArtefacts"],
  },
  contract: {
    key: "contract",
    frameworks: [
      { key: "doraIctContracts" },
      { key: "gdprArt28" },
      "ISO 15489",
    ],
    sections: ["purpose", "coreArtefacts"],
  },
  bpm: {
    key: "bpm",
    frameworks: ["BPMN 2.0", "ISO 9001", "Six Sigma"],
    sections: ["purpose", "coreArtefacts"],
  },
  dms: {
    key: "dms",
    frameworks: ["ISO 27001 A.5", "ISO 9001", "ISO 15489"],
    sections: ["purpose"],
  },
  eam: {
    key: "eam",
    frameworks: ["TOGAF", "ArchiMate", "IT4IT"],
    sections: ["purpose"],
  },
  esg: {
    key: "esg",
    frameworks: [
      "CSRD / ESRS",
      "GRI Standards",
      "TCFD",
      "GHG Protocol",
      { key: "euTaxonomy" },
    ],
    sections: ["purpose"],
  },
  whistleblowing: {
    key: "whistleblowing",
    frameworks: [{ key: "euWhistleblowingDirective" }, "HinSchG (DE)"],
    sections: ["purpose"],
  },
  reporting: {
    key: "reporting",
    frameworks: [{ key: "xbrl" }, "ISAE 3402 Reports"],
    sections: ["purpose"],
  },
  academy: {
    key: "academy",
    frameworks: [
      "ISO 27001 A.6.3 (Awareness)",
      "NIS2 Art. 20 (Training)",
      "DORA Art. 13",
    ],
    sections: ["purpose"],
  },
};

// Resolve the module handbook for a URL path, e.g. /isms/threats → ISMS.
export function resolveHandbookForPath(
  pathname: string,
): ModuleHandbook | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const first = segments[0];

  // Direct module-key match
  if (MODULE_HANDBOOKS[first]) return MODULE_HANDBOOKS[first];

  // Path aliases — URL segments that aren't literal module keys
  const ALIASES: Record<string, string> = {
    risks: "erm",
    erm: "erm",
    rcsa: "erm",
    "predictive-risk": "erm",
    budget: "erm",
    controls: "ics",
    "control-testing": "ics",
    "ai-act": "isms",
    dora: "isms",
    documents: "dms",
    processes: "bpm",
    bpm: "bpm",
    contracts: "contract",
    tprm: "tprm",
    isms: "isms",
    audit: "audit",
    bcms: "bcms",
    dpms: "dpms",
    esg: "esg",
    "tax-cms": "esg",
    eam: "eam",
    whistleblowing: "whistleblowing",
    academy: "academy",
    reports: "reporting",
  };

  const resolved = ALIASES[first];
  return resolved ? (MODULE_HANDBOOKS[resolved] ?? null) : null;
}

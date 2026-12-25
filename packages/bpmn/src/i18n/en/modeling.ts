/**
 * [OP-546] English text of `src/modeling`. Keys start with `modeling.`; see
 * `../text.ts` for placeholders and counts.
 *
 * Only the errors that end an import are here: the web canvas shows the
 * message of a failed load to the user. Everything else in `src/modeling`
 * (invariant findings, import warnings, programming errors) is a developer
 * diagnostic and stays plain English in place.
 */
export const MODELING_TEXT = {
  "modeling.import.planeWithoutRoot":
    "The BPMNPlane has no bpmnElement, so there is no root.",
  "modeling.import.noPlane": "The document contains no BPMNPlane.",
  "modeling.import.nothingToEdit":
    "The document contains neither a BPMNPlane nor a process, so there is nothing to edit.",
} as const satisfies Record<`modeling.${string}`, string>;

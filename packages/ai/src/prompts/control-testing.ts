// [OP-382] Prompt builders for control-test checklists and scripts.
//
// The two generate routes stored a fixed list of five questions and a fixed
// three-step script for every control, marked as AI-generated with model
// "default" and a confidence of 85 %. They now ask the governed AI layer,
// with the control's own data in the nonce-bounded data envelope.

import { buildDataPrompt, safeText } from "../prompt-safety";

interface ControlFacts {
  title: string;
  description: string | null;
  controlType: string | null;
  context?: string | null;
  locale?: "de" | "en";
}

function data(args: ControlFacts) {
  return {
    controlTitle: safeText(args.title, 500),
    controlDescription: safeText(args.description, 4000),
    controlType: safeText(args.controlType, 60),
    additionalContext: safeText(args.context ?? null, 4000),
  };
}

const language = (locale: "de" | "en" | undefined) =>
  (locale ?? "de") === "de" ? "Antworte auf Deutsch." : "Reply in English.";

export function buildControlTestChecklistPrompt(args: ControlFacts) {
  return buildDataPrompt({
    system: `You write checklists for testing one internal control (design and operating effectiveness). Produce 5-15 questions a tester can answer with evidence.
Output ONLY a JSON object of this exact shape:
{
  "items": [
    {
      "question": "what to verify",
      "guidance": "how to verify it, what evidence to look at",
      "evidenceRequired": true
    }
  ]
}
Questions must be specific to the control described, not generic.
Language: ${language(args.locale)}`,
    instruction:
      "Generate the test checklist for the control described in the data envelope.",
    data: data(args),
    maxCharsPerField: 4000,
  });
}

export function buildControlTestScriptPrompt(
  args: ControlFacts & { testType: "automated" | "manual" | "hybrid" },
) {
  return buildDataPrompt({
    system: `You write test procedures for one internal control. The test type is ${args.testType}: automated steps are checks a system can run, manual steps are performed by a tester.
Output ONLY a JSON object of this exact shape:
{
  "name": "short name of the test",
  "description": "what the test establishes",
  "steps": [
    {
      "instruction": "what to do",
      "expectedResult": "what a passing result looks like",
      "isAutomated": false
    }
  ]
}
Produce 3-12 steps specific to the control described.
Language: ${language(args.locale)}`,
    instruction:
      "Generate the test procedure for the control described in the data envelope.",
    data: data(args),
    maxCharsPerField: 4000,
  });
}

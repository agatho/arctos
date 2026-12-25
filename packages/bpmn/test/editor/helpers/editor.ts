/// <reference lib="dom" />

/**
 * Test bench of the editor layer.
 *
 * The rule is the same as in `test/modeling/helpers/harness.ts` and for the
 * same reason: **after every user action and after every undo the
 * invariants run.** The brief demands this explicitly ("For every user
 * action a test that checks the invariants after the action and after
 * undo"), and the modelling layer has shown why: a defect in step 3 that
 * shows up in step 7 is the normal case here.
 *
 * {@link act} turns that into one call. The difference from the modelling
 * layer's `operate()` is the unit of measure: there it checks per *command*,
 * here per *user action*. A user action can cost several commands (creating
 * together with an edge costs three), which `undo()` however reverts
 * together. Counting is therefore done in Ctrl-Z — the number the user
 * experiences. An action that costs more than one step back is itself a
 * finding; {@link act} makes it visible instead of hiding it.
 */

import type CommandStack from "diagram-js/lib/command/CommandStack.js";

import { installSvgPolyfills } from "../../draw/helpers/jsdom-svg";
import { createEditorSession } from "../../../src/editor/index";
import type { EditorConfig } from "../../../src/editor/types";
import type { ModelingSession } from "../../../src/modeling/session";
import type { InvariantCode } from "../../../src/modeling/invariants";
import type { EditorAnnouncer } from "../../../src/editor/announce";

// `installSvgPolyfills` brings `CSS.escape` along — the same computation aid
// as for every other jsdom gap, in one place.
installSvgPolyfills();

export interface OpenEditorOptions {
  readonly editor?: EditorConfig;
  readonly width?: number;
  readonly height?: number;
  /** Invariant checks that do not apply in this session (with a reason!). */
  readonly ignoreInvariants?: readonly InvariantCode[];
}

export interface EditorHarness {
  readonly session: ModelingSession;
  readonly container: HTMLElement;
  readonly canvasContainer: HTMLElement;
  service<T>(name: string): T;
  announcer(): EditorAnnouncer;
  /** The most recently announced sentence. */
  said(): string;
  key(init: KeyboardEventInit, target?: EventTarget): void;
  destroy(): void;
}

/** Opens an editable session including the interaction layer in a DOM container. */
export async function openEditor(
  xml: string,
  options: OpenEditorOptions = {},
): Promise<EditorHarness> {
  const container = document.createElement("div");
  container.style.width = `${String(options.width ?? 1200)}px`;
  container.style.height = `${String(options.height ?? 800)}px`;
  document.body.appendChild(container);

  const session = await createEditorSession(xml, {
    container,
    ...(options.editor ? { editor: options.editor } : {}),
    ...(options.ignoreInvariants
      ? { ignoreInvariants: options.ignoreInvariants }
      : {}),
  });
  session.assertInvariants("after the import");

  const canvasContainer = session.canvas.getContainer();

  return {
    session,
    container,
    canvasContainer,
    service<T>(name: string): T {
      return session.get<T>(name);
    },
    announcer(): EditorAnnouncer {
      return session.get<EditorAnnouncer>("editorAnnouncer");
    },
    said(): string {
      return session.get<EditorAnnouncer>("editorAnnouncer").last();
    },
    key(init: KeyboardEventInit, target?: EventTarget): void {
      const node = target ?? canvasContainer;
      node.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    },
    destroy(): void {
      session.destroy();
      container.remove();
    },
  };
}

export interface ActOptions {
  /** Assertion after the action, before the undo. */
  readonly after?: () => void;
  /** Assertion after the action has been reverted. */
  readonly afterUndo?: () => void;
  /** Also check undo/redo. Default `true`; deviations must be justified. */
  readonly undo?: boolean;
  /** Expected number of Ctrl-Z. Default: no expectation. */
  readonly undoSteps?: number;
}

export interface ActResult<T> {
  readonly value: T;
  /** How many Ctrl-Z the action cost. */
  readonly undoSteps: number;
}

/**
 * Executes a user action and checks the invariants afterwards, after every
 * undo and after every redo.
 *
 * **Counting is in Ctrl-Z, not in commands.** `commandStack._stackIdx`
 * counts commands; a composite command (creating together with an edge)
 * consists of three, which `undo()` however reverts together — they share
 * an action identifier. The number that interests the user is that of the
 * key presses: "one user step, one Ctrl-Z". That is why reverting continues
 * until the stack pointer is back at its starting value, counting along the
 * way.
 */
export function act<T>(
  harness: EditorHarness,
  label: string,
  handling: () => T,
  options: ActOptions = {},
): ActResult<T> {
  const stack = harness.session.commandStack as unknown as CommandStack & {
    _stackIdx: number;
  };
  const before = stack._stackIdx;
  const value = handling();

  harness.session.assertInvariants(`${label} — after the action`);
  options.after?.();

  if (options.undo === false || stack._stackIdx <= before) {
    return { value, undoSteps: 0 };
  }

  let undoSteps = 0;
  while (stack._stackIdx > before && harness.session.commandStack.canUndo()) {
    harness.session.undo();
    undoSteps += 1;
    harness.session.assertInvariants(
      `${label} — after undo ${String(undoSteps)}`,
    );
  }
  options.afterUndo?.();

  if (options.undoSteps !== undefined && undoSteps !== options.undoSteps) {
    throw new Error(
      `${label}: ${String(undoSteps)} times Ctrl+Z instead of ${String(options.undoSteps)}. ` +
        "A user action that costs more than one undo step is a finding in itself.",
    );
  }

  for (let step = 0; step < undoSteps; step += 1) {
    harness.session.redo();
    harness.session.assertInvariants(
      `${label} — after redo ${String(step + 1)} of ${String(undoSteps)}`,
    );
  }
  return { value, undoSteps };
}

/**
 * Like {@link act}, but permanently reverts the action at the end — for
 * actions that would destroy the setup for the following checks.
 */
export function actAndUndo<T>(
  harness: EditorHarness,
  label: string,
  handling: () => T,
  options: ActOptions = {},
): ActResult<T> {
  const result = act(harness, label, handling, options);
  for (let step = 0; step < result.undoSteps; step += 1) {
    harness.session.undo();
  }
  harness.session.assertInvariants(`${label} — finally reverted`);
  return result;
}

/// <reference lib="dom" />

/**
 * Announces every user action to the live region.
 *
 * The brief here is narrow: **every action reports its result to the
 * viewer's live region.** That is exactly why this service does not create a
 * second region if one already exists: `GraphA11y` (`src/viewer/a11y.ts`)
 * creates `.arctos-bpmn-live` on the outer container, and two competing
 * `aria-live` areas in the same component are worse for a screen reader than
 * one — they interrupt each other and the order of announcements becomes
 * unpredictable.
 *
 * The service therefore searches upwards for an existing region and only
 * creates its own when the editor runs without the viewer layer (tests,
 * server-side use).
 *
 * `aria-live="polite"` and not `assertive`: a user action the user triggered
 * themselves need not interrupt anything. `assertive` is reserved for error
 * messages — that is what {@link EditorAnnouncer.reject} is for.
 */

const LIVE_CLASS = "arctos-bpmn-live";
const ALERT_CLASS = "arctos-bpmn-alert";

interface CanvasContainerLike {
  getContainer(): HTMLElement;
}

export class EditorAnnouncer {
  static $inject = ["canvas"];

  private readonly host: HTMLElement;
  private owned: HTMLElement | null = null;
  private alertRegion: HTMLElement | null = null;
  private lastMessage = "";

  constructor(canvas: CanvasContainerLike) {
    this.host = canvas.getContainer();
  }

  /**
   * Announce the result of a user action.
   *
   * If the text repeats, the region is briefly cleared — otherwise a screen
   * reader does not announce the second identical message, and "heard
   * nothing" cannot be told apart from "nothing happened".
   */
  announce(message: string): void {
    const region = this.region();
    if (!region) return;
    if (message === this.lastMessage) {
      region.textContent = "";
    }
    region.textContent = message;
    this.lastMessage = message;
  }

  /** An action the rules have refused. */
  reject(message: string): void {
    const region = this.alert();
    if (!region) return;
    region.textContent = "";
    region.textContent = message;
    this.lastMessage = message;
  }

  /** For tests and debugging only. */
  last(): string {
    return this.lastMessage;
  }

  private region(): HTMLElement | null {
    const existing = findUpwards(this.host, LIVE_CLASS);
    if (existing) return existing;
    if (!this.owned) {
      this.owned = createRegion(LIVE_CLASS, "status", "polite");
      (this.host.parentElement ?? this.host).appendChild(this.owned);
    }
    return this.owned;
  }

  private alert(): HTMLElement | null {
    const existing = findUpwards(this.host, ALERT_CLASS);
    if (existing) return existing;
    if (!this.alertRegion) {
      this.alertRegion = createRegion(ALERT_CLASS, "alert", "assertive");
      (this.host.parentElement ?? this.host).appendChild(this.alertRegion);
    }
    return this.alertRegion;
  }
}

export default EditorAnnouncer;

/**
 * Search upwards from the canvas container for an existing region.
 *
 * Deliberately upwards and not global: in an application with two diagrams on
 * one page, the announcement of one must not land in the region of the other.
 */
function findUpwards(
  start: HTMLElement,
  className: string,
): HTMLElement | null {
  let node: HTMLElement | null = start;
  while (node) {
    const found = node.querySelector<HTMLElement>(`.${className}`);
    if (found) return found;
    node = node.parentElement;
  }
  return null;
}

function createRegion(
  className: string,
  role: string,
  live: string,
): HTMLElement {
  const region = document.createElement("div");
  region.className = className;
  region.setAttribute("role", role);
  region.setAttribute("aria-live", live);
  region.setAttribute("aria-atomic", "true");
  // Present for screen readers, not visually — without relying on a stylesheet.
  region.style.position = "absolute";
  region.style.width = "1px";
  region.style.height = "1px";
  region.style.overflow = "hidden";
  region.style.clip = "rect(0 0 0 0)";
  region.style.whiteSpace = "nowrap";
  return region;
}

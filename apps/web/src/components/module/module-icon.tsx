/**
 * A module icon as a component — instead of a lookup at the call site.
 *
 * [Wave 7a · OP-080] Several places wrote
 *
 *   const Icon = getLucideIcon(mod.icon);
 *   …
 *   <Icon size={20} />
 *
 * and `react-hooks/static-components` reported "Cannot create components
 * during render" there. The rule only sees that the element type comes from
 * a CALL; it cannot look across the function boundary to check whether the
 * same component always comes out. It is right on the substance: a type
 * that changes at the same position unmounts and remounts the subtree.
 * Here it does always come from the same module-level map — but that is a
 * property nobody checks.
 *
 * Re-measured which form the rule accepts:
 *
 *   const Icon = MAP[name] ?? Box;  <Icon/>   → no report
 *   const Icon = f(name);           <Icon/>   → report
 *
 * That is why the lookup lives here, where it can be checked.
 * `getLucideIcon` remains for callers that need the type without JSX.
 */
import { Box, type LucideProps } from "lucide-react";
import { ICON_MAP } from "./icon-map";

export function ModuleIcon({
  name,
  ...props
}: LucideProps & { name: string | null | undefined }) {
  const Icon = (name ? ICON_MAP[name] : undefined) ?? Box;
  return <Icon {...props} />;
}

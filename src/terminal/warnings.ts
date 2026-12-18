/**
 * Deprecation warnings raised inside dependencies that users can do nothing about.
 * DEP0169: `url.parse()`, used by steam-user's HTTP code.
 */
const HIDDEN_WARNINGS = new Set(["DEP0169"]);

type EmitWarning = typeof process.emitWarning;

/** Drops the listed warnings; every other warning still prints. */
export function hideDependencyWarnings(target: { emitWarning: EmitWarning } = process): void {
  const original = target.emitWarning.bind(target) as (...args: unknown[]) => void;
  target.emitWarning = ((warning: unknown, ...rest: unknown[]) => {
    if (HIDDEN_WARNINGS.has(warningCode(warning, rest) ?? "")) return;
    original(warning, ...rest);
  }) as EmitWarning;
}

function warningCode(warning: unknown, rest: unknown[]): string | undefined {
  if (warning instanceof Error && "code" in warning) return String(warning.code);
  // emitWarning(message, type, code) or emitWarning(message, { code })
  const [typeOrOptions, code] = rest;
  if (typeof code === "string") return code;
  if (typeof typeOrOptions === "object" && typeOrOptions !== null && "code" in typeOrOptions) {
    return String((typeOrOptions as { code: unknown }).code);
  }
  return undefined;
}

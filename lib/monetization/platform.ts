/**
 * HP-056: platform-wide monthly ceilings for features that call a paid
 * provider. A plan limit bounds one user's use; this bounds the total bill.
 *
 * The defaults are deliberately small and safe for a closed beta. The owner
 * sets the real figure from the provider's price and the budget they approve
 * (docs/COSTS.md, OA-005), through the environment, without a deploy of code.
 * 0 switches the feature off for everyone until next month.
 */
export type CeilingFeature = 'ocr_jobs' | 'ai_queries';

export const DEFAULT_PLATFORM_CEILING: Record<CeilingFeature, number> = {
  ocr_jobs: 1000,
  ai_queries: 2000,
};

export const CEILING_ENV: Record<CeilingFeature, string> = {
  ocr_jobs: 'OCR_PLATFORM_MONTHLY_LIMIT',
  ai_queries: 'AI_PLATFORM_MONTHLY_LIMIT',
};

/** The ceiling in force. A malformed value falls back to the default, never to unlimited. */
export function platformCeiling(
  feature: CeilingFeature,
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env[CEILING_ENV[feature]]?.trim();
  if (raw && /^\d{1,9}$/.test(raw)) return Number(raw);
  return DEFAULT_PLATFORM_CEILING[feature];
}

export function isCeilingFeature(feature: string): feature is CeilingFeature {
  return feature === 'ocr_jobs' || feature === 'ai_queries';
}

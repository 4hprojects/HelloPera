import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import type { ProductMetrics } from '@/lib/analytics/product-metrics';

/** HP-055 — aggregates only. Callers must already have passed requireAdmin(). */
export async function getProductMetrics(): Promise<ProductMetrics | null> {
  const { data, error } = await createAdminClient().rpc('product_metrics');
  if (error) return null;
  return data as ProductMetrics;
}

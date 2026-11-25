import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

export async function readSharedSalesSummary(userId: string, workspaceId: string, from: Date, to: Date) {
  return withSharedWorkspace(centralDb, userId, workspaceId, ["owner"], async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ total: string; count: string; covers: string }>>`
      SELECT COALESCE(SUM(total), 0)::text AS total, COUNT(*)::text AS count, COALESCE(SUM(guests), 0)::text AS covers
      FROM shared_sales WHERE workspace_id = ${workspaceId} AND created_at >= ${from} AND created_at < ${to}`;
    return row;
  });
}

/** El rango usa el índice (workspace_id, created_at); los importes viajan como texto. */
export async function readSharedSalesReport(userId: string, workspaceId: string, from: Date, to: Date, timeZone: string) {
  return withSharedWorkspace(centralDb, userId, workspaceId, ["owner"], async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ report: unknown }>>`
      WITH selected AS MATERIALIZED (
        SELECT id, table_name, created_at, guests, subtotal, total, payment, items
        FROM shared_sales WHERE workspace_id = ${workspaceId} AND created_at >= ${from} AND created_at < ${to}
      ), lines AS MATERIALIZED (
        SELECT s.id, s.created_at, s.subtotal, s.total,
          line->>'productId' AS product_id, line->>'name' AS name, line->>'category' AS category,
          (line->>'quantity')::numeric AS quantity,
          (line->>'quantity')::numeric * ((line->>'unitPrice')::numeric - COALESCE((line->>'unitDiscount')::numeric, 0)) AS gross
        FROM selected s CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.items) = 'array' THEN s.items ELSE '[]'::jsonb END) line
      ), product_totals AS (
        SELECT product_id, (array_agg(name ORDER BY created_at DESC, id DESC))[1] AS name,
          (array_agg(category ORDER BY created_at DESC, id DESC))[1] AS category,
          SUM(quantity) AS quantity, SUM(CASE WHEN subtotal > 0 THEN gross * total / subtotal ELSE 0 END) AS revenue
        FROM lines GROUP BY product_id
      ), category_totals AS (
        SELECT category AS name, SUM(CASE WHEN subtotal > 0 THEN gross * total / subtotal ELSE 0 END) AS amount
        FROM lines GROUP BY category
      ), daily AS (
        SELECT to_char(created_at AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day, SUM(total) AS total, count(*) AS count
        FROM selected GROUP BY 1
      ), payments AS (SELECT payment AS name, SUM(total) AS amount FROM selected GROUP BY payment),
      unsold AS (
        SELECT p.id::text AS id, p.name, c.name AS category FROM shared_catalog_products p
        JOIN shared_catalog_categories c ON c.workspace_id = p.workspace_id AND c.id = p.category_id
        WHERE p.workspace_id = ${workspaceId} AND p.available = true
          AND NOT EXISTS (SELECT 1 FROM product_totals t WHERE t.product_id IN (p.id::text, p.legacy_id::text))
        ORDER BY p.position, p.id LIMIT 6
      ), recent AS (SELECT id, table_name, created_at, guests, payment, total FROM selected ORDER BY created_at DESC, id DESC LIMIT 6)
      SELECT jsonb_build_object(
        'total', COALESCE((SELECT SUM(total)::text FROM selected), '0'),
        'count', (SELECT count(*)::text FROM selected),
        'covers', COALESCE((SELECT SUM(guests)::text FROM selected), '0'),
        'units', COALESCE((SELECT SUM(quantity)::text FROM lines), '0'),
        'daily', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', day, 'total', total::text, 'count', count::text) ORDER BY day) FROM daily), '[]'::jsonb),
        'products', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'category', category, 'quantity', quantity::text, 'revenue', revenue::text) ORDER BY quantity DESC, name) FROM (SELECT * FROM product_totals ORDER BY quantity DESC, name LIMIT 5) p), '[]'::jsonb),
        'categories', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'amount', amount::text) ORDER BY amount DESC, name) FROM category_totals), '[]'::jsonb),
        'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'amount', amount::text) ORDER BY amount DESC, name) FROM payments), '[]'::jsonb),
        'unsold', COALESCE((SELECT jsonb_agg(to_jsonb(u)) FROM unsold u), '[]'::jsonb),
        'recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'tableName', table_name, 'closedAt', created_at, 'guests', guests, 'payment', payment, 'total', total::text) ORDER BY created_at DESC, id DESC) FROM recent), '[]'::jsonb)
      ) AS report`;
    return row.report;
  }, "RepeatableRead");
}

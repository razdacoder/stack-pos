-- Spec 0010, AC-18: shops set up before receipts get the two new permissions on the roles setup made, only where
-- missing. `touch_row` moves `row_version`, so tills pull the change. A fresh database has no roles yet.
WITH granted (role_key, permission) AS (
  VALUES ('owner', 'drawer.open'), ('owner', 'branches.manage'), ('manager', 'drawer.open')
), missing AS (
  SELECT r.id, array_agg(g.permission ORDER BY g.permission) AS permissions
  FROM roles r
  JOIN granted g ON g.role_key = r.key
  WHERE r.is_system AND r.archived_at IS NULL AND NOT (g.permission = ANY (r.permissions))
  GROUP BY r.id
)
UPDATE roles SET permissions = roles.permissions || missing.permissions FROM missing WHERE roles.id = missing.id;
--> statement-breakpoint
SELECT stackpos_apply_conventions();

-- Snapshot includes accessible empty groups. A missing group is not a deletion.
CREATE OR REPLACE FUNCTION api.v1_confirmed_expenses(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user uuid := private.api_authenticate(p_token_hash);
BEGIN
    RETURN (
        WITH mine AS (
            SELECT g.id, g.name, m.id AS me
            FROM public.groups g JOIN public.group_members m ON m.group_id = g.id
            WHERE m.user_id = v_user AND m.deleted_at IS NULL AND g.deleted_at IS NULL
        ), parts AS (
            SELECT e.id, e.group_id, e.kind, e.entry_date, m.me,
                   p.member_id, p.payer_member_id, p.owed_cents
            FROM mine m JOIN public.ledger_entries e ON e.group_id = m.id
            JOIN public.ledger_share_parts p ON p.entry_id = e.id
            WHERE private.entry_counts(e) AND e.deleted_at IS NULL
              AND (p.member_id = m.me OR p.payer_member_id = m.me)
              AND p.member_id <> p.payer_member_id
        ), credits AS (
            SELECT group_id, CASE WHEN member_id = me THEN payer_member_id ELSE member_id END AS other,
                   sum(CASE WHEN payer_member_id = me THEN owed_cents ELSE -owed_cents END) AS available
            FROM parts WHERE payer_member_id = me OR kind = 'payment'
            GROUP BY 1, 2
        ), obligations AS (
            SELECT id, group_id, payer_member_id,
                   sum(owed_cents) OVER (PARTITION BY group_id, payer_member_id ORDER BY entry_date, id) AS needed
            FROM parts WHERE member_id = me AND kind = 'expense'
        ), unpaid AS (
            SELECT o.id FROM obligations o LEFT JOIN credits c
              ON c.group_id = o.group_id AND c.other = o.payer_member_id
            WHERE o.needed > COALESCE(c.available, 0)
        )
        SELECT jsonb_build_object('userId', v_user, 'groups', COALESCE(jsonb_agg(
            jsonb_build_object('id', m.id, 'name', m.name,
            'pendingIds', (SELECT COALESCE(jsonb_agg(u.id ORDER BY u.id), '[]'::jsonb)
                FROM (SELECT DISTINCT id FROM unpaid) u
                JOIN public.ledger_shares s ON s.entry_id = u.id AND s.member_id = m.me
                WHERE s.paid_cents = 0 AND s.owed_cents > 0),
            'expenses', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'description', e.description,
                    'entryDate', e.entry_date, 'amountCents', s.owed_cents, 'category', e.category)
                    ORDER BY e.entry_date, e.id), '[]'::jsonb)
                FROM public.ledger_entries e JOIN public.ledger_shares s ON s.entry_id = e.id AND s.member_id = m.me
                WHERE e.group_id = m.id AND e.kind = 'expense' AND e.deleted_at IS NULL AND s.owed_cents > 0

            )) ORDER BY m.id), '[]'::jsonb)) FROM mine m
    );
END;
$$;
REVOKE ALL ON FUNCTION api.v1_confirmed_expenses(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.v1_confirmed_expenses(text) TO handshake_api;

CREATE OR REPLACE FUNCTION api.v1_expenses(p_token_hash text, p_group_id uuid, p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user uuid := private.api_authenticate(p_token_hash);
    first_day date := date_trunc('month', p_month::timestamp)::date;
BEGIN
    RETURN (
        SELECT (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'id', e.id, 'entryDate', e.entry_date, 'description', e.description,
                'amountCents', s.owed_cents, 'category', e.category
            ) ORDER BY e.entry_date, e.id), '[]'::jsonb)
            FROM public.ledger_entries e
            JOIN public.ledger_shares s ON s.entry_id = e.id AND s.member_id = gm.id
            WHERE e.group_id = g.id AND e.kind = 'expense' AND e.deleted_at IS NULL
              AND s.owed_cents > 0 AND e.entry_date >= first_day
              AND e.entry_date < first_day + interval '1 month'
        )
        FROM public.groups g
        JOIN public.group_members gm ON gm.group_id = g.id AND gm.user_id = v_user AND gm.deleted_at IS NULL
        WHERE g.id = p_group_id AND g.deleted_at IS NULL
    );
END;
$$;
REVOKE ALL ON FUNCTION api.v1_expenses(text, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.v1_expenses(text, uuid, date) TO handshake_api;

-- Reception may read financial report rows for the current Cairo calendar day only.
-- This is a restrictive policy, so it narrows existing permissive SELECT policies.
DROP POLICY IF EXISTS reception_daily_reports_only ON public.financial_transactions;

CREATE POLICY reception_daily_reports_only
ON public.financial_transactions
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.active IS TRUE
      AND (
        p.role::text <> 'reception'
        OR (
          paid_at >= ((now() AT TIME ZONE 'Africa/Cairo')::date::timestamp AT TIME ZONE 'Africa/Cairo')
          AND paid_at < (((now() AT TIME ZONE 'Africa/Cairo')::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo')
        )
      )
  )
);

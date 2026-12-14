-- Additive update: patient operation balances, operation booking status and staff advances.
-- Existing records and financial transactions are preserved.

alter table public.operations
  add column if not exists booking_status text not null default 'confirmed'
    check (booking_status in ('confirmed','scheduled','postponed','cancelled')),
  add column if not exists postponed_to timestamptz,
  add column if not exists previous_scheduled_at timestamptz;

alter table public.financial_transactions
  add column if not exists financial_category text not null default 'standard'
    check (financial_category in ('standard','employee_advance','advance_repayment'));

create table if not exists public.employee_advances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  paid_back_amount numeric(12,2) not null default 0 check (paid_back_amount >= 0 and paid_back_amount <= amount),
  advance_date timestamptz not null default now(),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.employee_advance_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  advance_id uuid not null references public.employee_advances(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_method public.payment_method not null default 'cash',
  paid_at timestamptz not null default now(),
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists employee_advances_branch_employee_date_idx
  on public.employee_advances(organization_id, branch_id, employee_id, advance_date desc);
create index if not exists employee_advance_payments_advance_date_idx
  on public.employee_advance_payments(advance_id, paid_at desc);

alter table public.employee_advances enable row level security;
alter table public.employee_advance_payments enable row level security;

drop policy if exists employee_advances_select on public.employee_advances;
create policy employee_advances_select on public.employee_advances for select to authenticated
using (private.can_access_branch(organization_id, branch_id) and
  (private.is_admin(organization_id) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('finance','reception'))));
drop policy if exists employee_advances_insert on public.employee_advances;
create policy employee_advances_insert on public.employee_advances for insert to authenticated
with check (private.can_access_branch(organization_id, branch_id) and
  (private.is_admin(organization_id) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('finance','reception'))));
drop policy if exists employee_advances_update on public.employee_advances;
create policy employee_advances_update on public.employee_advances for update to authenticated
using (private.can_access_branch(organization_id, branch_id) and
  (private.is_admin(organization_id) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('finance','reception'))))
with check (private.can_access_branch(organization_id, branch_id));
drop policy if exists employee_advances_delete on public.employee_advances;
create policy employee_advances_delete on public.employee_advances for delete to authenticated using (private.is_admin(organization_id));

drop policy if exists employee_advance_payments_access on public.employee_advance_payments;
create policy employee_advance_payments_access on public.employee_advance_payments for all to authenticated
using (private.can_access_branch(organization_id, branch_id) and
  (private.is_admin(organization_id) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('finance','reception'))))
with check (private.can_access_branch(organization_id, branch_id) and
  (private.is_admin(organization_id) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('finance','reception'))));

grant select, insert, update, delete on public.employee_advances, public.employee_advance_payments to authenticated;

-- Reception may continue its existing limited finance workflow for these new advance records.
notify pgrst, 'reload schema';

-- Atomic RPCs keep each balance update and its cash-ledger entry in one transaction.
create or replace function public.record_operation_payment(
  p_operation_id uuid, p_amount numeric, p_payment_method public.payment_method,
  p_paid_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = '' as $$
declare op public.operations%rowtype; tx_id uuid; actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where id=(select auth.uid()) and active;
  if actor.id is null or actor.role::text not in ('admin','reception') or not private.has_module_access(actor.organization_id,'operations') or not private.has_module_access(actor.organization_id,'finance') then raise exception 'غير مصرح بتسجيل دفعة عملية'; end if;
  select * into op from public.operations where id=p_operation_id for update;
  if op.id is null or op.organization_id<>actor.organization_id or not private.can_access_branch(op.organization_id,op.branch_id) then raise exception 'العملية غير متاحة لهذا المستخدم'; end if;
  if p_amount is null or p_amount<=0 or op.deposit_amount+p_amount>op.total_amount then raise exception 'قيمة الدفعة تتجاوز الرصيد المتبقي'; end if;
  update public.operations set deposit_amount=deposit_amount+p_amount where id=op.id;
  insert into public.financial_transactions(organization_id,branch_id,direction,description,amount,payment_method,paid_at,patient_id,operation_id,created_by,financial_category)
  values(op.organization_id,op.branch_id,'income','دفعة عملية زراعة - '||(select full_name from public.patients where id=op.patient_id),p_amount,p_payment_method,coalesce(p_paid_at,now()),op.patient_id,op.id,actor.id,'standard') returning id into tx_id;
  return tx_id;
end; $$;

create or replace function public.record_employee_advance(
  p_employee_id uuid, p_branch_id uuid, p_amount numeric, p_advance_date timestamptz default now(), p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare actor public.profiles%rowtype; employee public.profiles%rowtype; advance_id uuid;
begin
  select * into actor from public.profiles where id=(select auth.uid()) and active;
  if actor.id is null or actor.role::text not in ('admin','reception','finance') or not private.has_module_access(actor.organization_id,'finance') then raise exception 'غير مصرح بتسجيل سلفة'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'قيمة السلفة غير صحيحة'; end if;
  select * into employee from public.profiles where id=p_employee_id and organization_id=actor.organization_id and active;
  if employee.id is null then raise exception 'الموظف غير موجود'; end if;
  if not private.can_access_branch(actor.organization_id,p_branch_id) then raise exception 'الفرع غير متاح'; end if;
  insert into public.employee_advances(organization_id,branch_id,employee_id,amount,advance_date,notes,created_by)
  values(actor.organization_id,p_branch_id,employee.id,p_amount,coalesce(p_advance_date,now()),p_notes,actor.id) returning id into advance_id;
  insert into public.financial_transactions(organization_id,branch_id,direction,description,amount,payment_method,paid_at,created_by,financial_category)
  values(actor.organization_id,p_branch_id,'expense','سلفة موظف - '||employee.full_name,p_amount,'cash',coalesce(p_advance_date,now()),actor.id,'employee_advance');
  return advance_id;
end; $$;

create or replace function public.record_employee_advance_payment(
  p_advance_id uuid, p_amount numeric, p_payment_method public.payment_method,
  p_paid_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = '' as $$
declare actor public.profiles%rowtype; adv public.employee_advances%rowtype; payment_id uuid; employee_name text;
begin
  select * into actor from public.profiles where id=(select auth.uid()) and active;
  if actor.id is null or actor.role::text not in ('admin','reception','finance') or not private.has_module_access(actor.organization_id,'finance') then raise exception 'غير مصرح بتسجيل سداد سلفة'; end if;
  select * into adv from public.employee_advances where id=p_advance_id for update;
  if adv.id is null or adv.organization_id<>actor.organization_id or not private.can_access_branch(adv.organization_id,adv.branch_id) then raise exception 'السلفة غير متاحة لهذا المستخدم'; end if;
  if p_amount is null or p_amount<=0 or adv.paid_back_amount+p_amount>adv.amount then raise exception 'قيمة السداد تتجاوز المتبقي'; end if;
  select full_name into employee_name from public.profiles where id=adv.employee_id;
  insert into public.employee_advance_payments(organization_id,branch_id,advance_id,amount,payment_method,paid_at,created_by)
  values(adv.organization_id,adv.branch_id,adv.id,p_amount,p_payment_method,coalesce(p_paid_at,now()),actor.id) returning id into payment_id;
  update public.employee_advances set paid_back_amount=paid_back_amount+p_amount,updated_at=now() where id=adv.id;
  insert into public.financial_transactions(organization_id,branch_id,direction,description,amount,payment_method,paid_at,created_by,financial_category)
  values(adv.organization_id,adv.branch_id,'income','استرداد سلفة موظف - '||coalesce(employee_name,''),p_amount,p_payment_method,coalesce(p_paid_at,now()),actor.id,'advance_repayment');
  return payment_id;
end; $$;

revoke all on function public.record_operation_payment(uuid,numeric,public.payment_method,timestamptz) from public, anon;
revoke all on function public.record_employee_advance(uuid,uuid,numeric,timestamptz,text) from public, anon;
revoke all on function public.record_employee_advance_payment(uuid,numeric,public.payment_method,timestamptz) from public, anon;
grant execute on function public.record_operation_payment(uuid,numeric,public.payment_method,timestamptz) to authenticated;
grant execute on function public.record_employee_advance(uuid,uuid,numeric,timestamptz,text) to authenticated;
grant execute on function public.record_employee_advance_payment(uuid,numeric,public.payment_method,timestamptz) to authenticated;
notify pgrst, 'reload schema';

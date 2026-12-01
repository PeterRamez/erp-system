import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

export const BACKUP_BUCKET_TABLES = [
  'organizations', 'branches', 'profiles', 'user_branch_access', 'patients',
  'patient_private_details', 'appointments', 'appointment_private_details', 'visits',
  'operations', 'operation_private_details', 'operation_labs', 'operation_team_assignments',
  'staff_schedules', 'clinic_services', 'patient_images', 'financial_transactions',
  'finance_notifications', 'audit_events',
] as const;
export type BackupTable = typeof BACKUP_BUCKET_TABLES[number];

export async function requireBackupAdmin(request: NextRequest): Promise<
  | { ok: true; admin: SupabaseClient; user: { id: string; email?: string }; profile: { id: string; organization_id: string; role: string; active: boolean } }
  | { ok: false; response: NextResponse }
> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return { ok: false, response: NextResponse.json({ error: 'إعدادات Supabase غير مكتملة. راجع مفاتيح السيرفر.' }, { status: 503 }) };
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return { ok: false, response: NextResponse.json({ error: 'سجل الدخول مرة أخرى.' }, { status: 401 }) };
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return { ok: false, response: NextResponse.json({ error: 'جلسة الدخول غير صالحة.' }, { status: 401 }) };
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error } = await admin.from('profiles').select('id,organization_id,role,active').eq('id', auth.user.id).maybeSingle();
  if (error || !profile || profile.role !== 'admin' || profile.active !== true) {
    return { ok: false, response: NextResponse.json({ error: 'هذه العملية متاحة لحساب Admin نشط فقط.' }, { status: 403 }) };
  }
  return { ok: true, admin, user: { id: auth.user.id, email: auth.user.email || undefined }, profile };
}

export function remapUserIds(value: any, map: Record<string, string>): any {
  if (typeof value === 'string') return map[value] || value;
  if (Array.isArray(value)) return value.map((item) => remapUserIds(item, map));
  if (value && typeof value === 'object') {
    const output: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) output[key] = remapUserIds(item, map);
    return output;
  }
  return value;
}

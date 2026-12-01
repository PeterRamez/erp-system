import { NextRequest, NextResponse } from 'next/server';
import { BACKUP_BUCKET_TABLES, requireBackupAdmin, remapUserIds } from '@/lib/server/admin-backup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const PATIENT_IMAGES_BUCKET = 'clinic-patient-images';

function validStoragePath(path: string) {
  return Boolean(path) && !path.startsWith('/') && !path.includes('\\') &&
    !path.split('/').some((part) => !part || part === '.' || part === '..');
}

async function isOrganizationImageReference(admin: any, organizationId: string, path: string) {
  const { data, error } = await admin.from('patient_images').select('id')
    .eq('organization_id', organizationId).eq('storage_path', path).limit(1).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function POST(request: NextRequest) {
  const auth = await requireBackupAdmin(request);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    if (body.action === 'prepare-users') {
      if (!Array.isArray(body.users) || body.users.length > 1000) return NextResponse.json({ error: 'قائمة المستخدمين غير صالحة.' }, { status: 400 });
      const { data: currentUsers, error: listError } = await auth.admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) throw listError;
      const byEmail = new Map((currentUsers.users || []).filter((u: any) => u.email).map((u: any) => [String(u.email).toLowerCase(), u.id]));
      const userMap: Record<string, string> = {};
      const createdUsers: string[] = [];
      for (const source of body.users) {
        if (!source?.id || !source?.email) continue;
        const email = String(source.email).trim().toLowerCase();
        let targetId = byEmail.get(email);
        if (!targetId) {
          const randomPassword = `${crypto.randomUUID()}-${crypto.randomUUID()}-Aa9!`;
          const { data, error } = await auth.admin.auth.admin.createUser({ email, password: randomPassword, email_confirm: true, user_metadata: source.user_metadata || {} });
          if (error || !data.user) throw new Error(`تعذر إعادة إنشاء حساب ${email}: ${error?.message || 'خطأ غير معروف'}`);
          targetId = data.user.id;
          byEmail.set(email, targetId);
          createdUsers.push(email);
        }
        userMap[String(source.id)] = String(targetId);
      }
      const currentSourceId = String(body.backup_admin_id || '');
      const mappedAdmin = userMap[currentSourceId];
      if (!mappedAdmin || mappedAdmin !== auth.user.id) {
        return NextResponse.json({ error: 'لازم تسجل الدخول بنفس بريد حساب Admin الموجود في النسخة الاحتياطية قبل الاستعادة؛ لم يتم تعديل البيانات.' }, { status: 409 });
      }
      return NextResponse.json({ user_map: userMap, created_users: createdUsers });
    }
    if (body.action === 'upsert') {
      const table = String(body.table || '');
      if (!BACKUP_BUCKET_TABLES.includes(table as any) || !Array.isArray(body.rows) || body.rows.length > 20) return NextResponse.json({ error: 'بيانات الاستعادة غير صالحة.' }, { status: 400 });
      const userMap = body.user_map && typeof body.user_map === 'object' ? body.user_map : {};
      const rows = remapUserIds(body.rows, userMap);
      if (String(body.organization_id || '') !== auth.profile.organization_id) return NextResponse.json({ error: 'لازم تكون النسخة لنفس المؤسسة المرتبطة بحساب Admin الحالي.' }, { status: 403 });
      if (table === 'organizations' && rows.some((r: any) => r.id !== body.organization_id)) return NextResponse.json({ error: 'النسخة تحتوي على مؤسسة غير متوقعة.' }, { status: 400 });
      if (table !== 'organizations' && rows.some((r: any) => r.organization_id !== body.organization_id)) return NextResponse.json({ error: 'النسخة تحتوي على سجلات خارج المؤسسة المحددة.' }, { status: 403 });
      const { error } = await auth.admin.from(table).upsert(rows);
      if (error) throw error;
      return NextResponse.json({ ok: true, table, count: rows.length });
    }
    if (body.action === 'storage-url') {
      const bucket = String(body.bucket || '');
      const path = String(body.path || '');
      if (!bucket || !validStoragePath(path)) {
        return NextResponse.json({ error: 'مسار الملف غير صالح.' }, { status: 400 });
      }
      const organizationScoped = path.startsWith(`${auth.profile.organization_id}/`);
      const referencedImage = !organizationScoped && bucket === PATIENT_IMAGES_BUCKET
        ? await isOrganizationImageReference(auth.admin, auth.profile.organization_id, path)
        : false;
      if (!organizationScoped && !referencedImage) {
        return NextResponse.json({ error: 'الملف غير مرتبط بالمؤسسة الحالية.' }, { status: 403 });
      }
      const { data: buckets } = await auth.admin.storage.listBuckets();
      if (!(buckets || []).some((b: any) => b.id === bucket)) {
        const meta = body.bucket_meta || {};
        const { error: createError } = await auth.admin.storage.createBucket(bucket, { public: Boolean(meta.public), fileSizeLimit: meta.file_size_limit || undefined, allowedMimeTypes: Array.isArray(meta.allowed_mime_types) ? meta.allowed_mime_types : undefined });
        if (createError && !/already exists/i.test(createError.message)) throw createError;
      }
      const { data, error } = await auth.admin.storage.from(bucket).createSignedUploadUrl(path, { upsert: true });
      if (error || !data?.token) throw error || new Error('تعذر تجهيز رفع الملف.');
      return NextResponse.json({ path: data.path, token: data.token });
    }
    return NextResponse.json({ error: 'طلب استعادة غير معروف.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'تعذرت استعادة النسخة الاحتياطية.' }, { status: 500 });
  }
}

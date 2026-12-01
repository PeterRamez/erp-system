import { NextRequest, NextResponse } from 'next/server';
import { BACKUP_BUCKET_TABLES, requireBackupAdmin } from '@/lib/server/admin-backup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const PATIENT_IMAGES_BUCKET = 'clinic-patient-images';

function validStoragePath(path: string) {
  return Boolean(path) && !path.startsWith('/') && !path.includes('\\') &&
    !path.split('/').some((part) => !part || part === '.' || part === '..');
}

async function isOrganizationImageReference(admin: any, organizationId: string, path: string) {
  const { data, error } = await admin
    .from('patient_images')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('storage_path', path)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function GET(request: NextRequest) {
  const auth = await requireBackupAdmin(request);
  if (!auth.ok) return auth.response;
  const { admin, profile } = auth;
  const params = request.nextUrl.searchParams;
  const mode = params.get('mode') || 'info';

  try {
    if (mode === 'info') {
      const { data: buckets, error } = await admin.storage.listBuckets();
      if (error) throw error;
      return NextResponse.json({
        format: 'hair-clinic-os-full-backup',
        version: 3,
        organization_id: profile.organization_id,
        created_at: new Date().toISOString(),
        created_by: auth.user.id,
        created_by_email: auth.user.email || null,
        tables: BACKUP_BUCKET_TABLES,
        buckets: (buckets || []).map((bucket: any) => ({
          id: bucket.id,
          name: bucket.name,
          public: bucket.public,
          file_size_limit: bucket.file_size_limit,
          allowed_mime_types: bucket.allowed_mime_types,
        })),
      });
    }

    if (mode === 'table') {
      const table = params.get('table') || '';
      if (!BACKUP_BUCKET_TABLES.includes(table as any)) {
        return NextResponse.json({ error: 'اسم الجدول غير مسموح.' }, { status: 400 });
      }
      const offset = Math.max(0, Number(params.get('offset') || 0));
      const limit = Math.min(100, Math.max(1, Number(params.get('limit') || 20)));
      let query = admin.from(table).select('*').range(offset, offset + limit - 1);
      if (table === 'organizations') {
        query = query.eq('id', profile.organization_id);
      } else if (table === 'appointment_private_details') {
        // This table intentionally has no organization_id column. Scope its rows
        // through the parent appointments table without changing the DB schema.
        const appointmentIds: string[] = [];
        const pageSize = 1000;
        for (let pageOffset = 0; ; pageOffset += pageSize) {
          const { data: appointments, error: appointmentsError } = await admin
            .from('appointments')
            .select('id')
            .eq('organization_id', profile.organization_id)
            .range(pageOffset, pageOffset + pageSize - 1);
          if (appointmentsError) throw appointmentsError;
          const page = appointments || [];
          appointmentIds.push(...page.map((item: any) => item.id));
          if (page.length < pageSize) break;
        }
        if (!appointmentIds.length) {
          return NextResponse.json({ table, rows: [], next_offset: null });
        }
        query = query.in('appointment_id', appointmentIds);
      } else {
        query = query.eq('organization_id', profile.organization_id);
      }
      const { data, error } = await query;
      if (error) {
        return NextResponse.json({ error: `تعذر نسخ جدول ${table}: ${error.message}` }, { status: 500 });
      }
      const rows = data || [];
      return NextResponse.json({ table, rows, next_offset: rows.length === limit ? offset + rows.length : null });
    }

    if (mode === 'auth-users') {
      const { data: profiles, error: profilesError } = await admin
        .from('profiles').select('id').eq('organization_id', profile.organization_id);
      if (profilesError) throw profilesError;
      const ids = new Set((profiles || []).map((item: any) => item.id));
      const page = Math.max(1, Number(params.get('page') || 1));
      const perPage = 500;
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      const users = (data.users || [])
        .filter((user: any) => ids.has(user.id))
        .map((user: any) => ({
          id: user.id,
          email: user.email,
          phone: user.phone,
          user_metadata: user.user_metadata,
          app_metadata: user.app_metadata,
          created_at: user.created_at,
        }));
      return NextResponse.json({ users, next_page: (data.users || []).length === perPage ? page + 1 : null });
    }

    // Explicitly export every image path referenced by this clinic, including legacy paths
    // that were uploaded before the organization/branch/patient folder convention.
    if (mode === 'storage-paths') {
      const offset = Math.max(0, Number(params.get('offset') || 0));
      const limit = Math.min(500, Math.max(1, Number(params.get('limit') || 500)));
      const { data, error } = await admin
        .from('patient_images')
        .select('storage_path')
        .eq('organization_id', profile.organization_id)
        .range(offset, offset + limit - 1);
      if (error) throw error;
      const paths = [...new Set((data || []).map((row: any) => String(row.storage_path || '')).filter(validStoragePath))];
      return NextResponse.json({ paths, next_offset: (data || []).length === limit ? offset + limit : null });
    }

    if (mode === 'storage') {
      const bucket = params.get('bucket') || PATIENT_IMAGES_BUCKET;
      const requestedPrefix = (params.get('prefix') || '').replace(/^\/+|\/+$/g, '');
      const prefix = requestedPrefix || profile.organization_id;
      if (prefix !== profile.organization_id && !prefix.startsWith(`${profile.organization_id}/`)) {
        return NextResponse.json({ error: 'المسار خارج المؤسسة الحالية.' }, { status: 403 });
      }
      const offset = Math.max(0, Number(params.get('offset') || 0));
      const { data, error } = await admin.storage.from(bucket).list(prefix, {
        limit: 500,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw error;
      return NextResponse.json({ bucket, prefix, entries: data || [], next_offset: (data || []).length === 500 ? offset + 500 : null });
    }

    if (mode === 'file-url') {
      const bucket = params.get('bucket') || PATIENT_IMAGES_BUCKET;
      const path = params.get('path') || '';
      if (!validStoragePath(path)) {
        return NextResponse.json({ error: 'مسار الملف غير صالح.' }, { status: 400 });
      }
      const organizationScoped = path.startsWith(`${profile.organization_id}/`);
      const referencedImage = !organizationScoped && bucket === PATIENT_IMAGES_BUCKET
        ? await isOrganizationImageReference(admin, profile.organization_id, path)
        : false;
      if (!organizationScoped && !referencedImage) {
        return NextResponse.json({ error: 'الملف غير مرتبط بالمؤسسة الحالية.' }, { status: 403 });
      }
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 300);
      if (error || !data?.signedUrl) throw error || new Error(`تعذر إنشاء رابط تنزيل آمن للملف: ${path}`);
      return NextResponse.json({ url: data.signedUrl });
    }

    return NextResponse.json({ error: 'طلب غير معروف.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'تعذر تجهيز النسخة الاحتياطية.' }, { status: 500 });
  }
}

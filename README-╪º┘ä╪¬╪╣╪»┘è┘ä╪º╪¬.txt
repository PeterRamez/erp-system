Hair Clinic OS - Patch
=====================

1) Dashboard
------------
استبدل ملف Dashboard الحالي بمحتوى HairClinic_Dashboard_Updated.tsx (مع الاحتفاظ بمسار الملف الحالي في مشروعك).

2) Backup API
-------------
انسخ app/api/admin/backup/route.ts إلى نفس المسار داخل المشروع.
يتطلب وجود متغيرات البيئة الموجودة بالفعل:
- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY
لا تضع Service Role Key في كود المتصفح أو في متغير NEXT_PUBLIC.

زر Backup يصدر ملف ZIP إلى جهاز الـ Admin، ويحتوي على JSON لجداول بيانات المؤسسة وصور/ملفات bucket باسم clinic-patient-images التابعة لنفس organization_id، مع backup-manifest.json يوضح الجداول التي تم تصديرها وأي تحذيرات.
ملاحظة: إذا ظهر تحذير في backup-manifest.json فهذا يعني أن الجدول/الملف المحدد لم يتم تصديره ويجب مراجعة سبب التحذير قبل الاعتماد على النسخة.

3) Daily report permission
--------------------------
شغّل migration:
supabase/migrations/0018_reception_daily_reports_cairo.sql
من Supabase SQL Editor أو عبر Supabase migrations.

السكرتارية ترى التقارير اليومية فقط، وتُقيد بيانات financial_transactions في قاعدة البيانات على تاريخ اليوم بتوقيت Africa/Cairo. الـ Admin وباقي الأدوار لا تتغير صلاحياتها بهذه السياسة.

4) Egypt clock
--------------
تمت إضافة ساعة وتاريخ القاهرة المتحركين في الشريط العلوي، باستخدام Africa/Cairo، مع تحديث كل ثانية.

Important
---------
الملفات المرسلة المتاحة في المحادثة كانت Dashboard وملف API للمستخدمين، وليست نسخة مشروع كاملة حديثة؛ لذلك هذا Patch يحافظ على ملف Dashboard الذي أرسلته ويضيف route وmigration مستقلين دون استبدال بقية المشروع.

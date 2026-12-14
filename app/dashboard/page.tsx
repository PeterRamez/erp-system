'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import DateTimePicker from '@/components/DateTimePicker';
import { fetchPatientFormData, findExistingPatient } from '@/lib/patient-autofill';
import { createZip, jsonBytes, parseJson, readZip } from '@/lib/backup-archive';

type ModuleKey='home'|'patients'|'patient_files'|'appointments'|'operations'|'staff'|'users'|'finance'|'reports';
type Profile=any; type Row=Record<string,any>;
const nav:[ModuleKey,string,string][]=[['home','◫','لوحة التحكم'],['patients','♙','قائمة العملاء'],['patient_files','▣','ملفات المرضى'],['operations','✚','عمليات زراعة الشعر'],['appointments','▦','المواعيد والتقويم'],['finance','▤','الحسابات والمالية'],['users','⚙','المستخدمون والصلاحيات'],['reports','▧','التقارير']];
const roleModules:Record<string,ModuleKey[]>={reception:['home','appointments','patients','operations','staff','finance'],doctor:['home','patient_files','operations'],hair_team:['home','patients','operations','staff'],image_manager:['home','patients'],finance:['home','finance','reports'],admin:nav.map(n=>n[0])};
const services=[{label:'كشف',kind:'consultation',fee:350},{label:'إعاده',kind:'follow_up',fee:200},{label:'متابعة',kind:'follow_up',fee:0},{label:'ميزوسربي',kind:'mesotherapy',fee:800},{label:'بلازما',kind:'plasma',fee:700},{label:'بوتكس',kind:'botox',fee:0},{label:'تقشير بارد',kind:'cold_peel',fee:0},{label:'سكين بوستر',kind:'skin_booster',fee:0}];
const dayNames=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const paymentLabels:Record<string,string>={cash:'كاش',vodafone_cash:'فودافون كاش',visa:'فيزا',instapay:'إنستا باي'};const bookingStatusLabels:Record<string,string>={confirmed:'مؤكدة',scheduled:'في الموعد',postponed:'تم التأجيل',cancelled:'تم الإلغاء'};
const flowLabels:Record<string,string>={booked:'حجز',arrived:'دخل عند الدكتور',with_doctor:'دخل عند الدكتور',completed:'دخل عند الدكتور',cancelled:'ملغي',converted_to_operation:'تحويل للعمليات'};
const ageFromDob=(value:string)=>{if(!value)return '';const dob=new Date(`${value}T00:00:00`);if(Number.isNaN(dob.getTime()))return '';const now=new Date();let age=now.getFullYear()-dob.getFullYear();if(now.getMonth()<dob.getMonth()||(now.getMonth()===dob.getMonth()&&now.getDate()<dob.getDate()))age--;return age>=0&&age<=125?age:'';};
const money=(v:any)=>`${Number(v||0).toLocaleString('en-US')} ج.م`;
const dateTime=(v:string)=>v?new Date(v).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'}):'—';
const asLocalInput=(date=new Date())=>{const d=new Date(date.getTime()-date.getTimezoneOffset()*60000);return d.toISOString().slice(0,16)};
const monthGrid=(month:Date)=>{const first=new Date(month.getFullYear(),month.getMonth(),1);const offset=first.getDay();const start=new Date(first);start.setDate(first.getDate()-offset);return Array.from({length:42},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return d;});};
const dateKey=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthLabel=(d:Date)=>d.toLocaleDateString('ar-EG',{month:'long',year:'numeric'});
const monthChange=(d:Date,n:number)=>new Date(d.getFullYear(),d.getMonth()+n,1);
function PatientAutocomplete({patients,selectedId,onSelect,allowNew=false}:{patients:Row[],selectedId:string,onSelect:(id:string,name?:string)=>void,allowNew?:boolean}){const [query,setQuery]=useState('');const [open,setOpen]=useState(false);const selected=patients.find(p=>p.id===selectedId);const norm=(v:string)=>v.trim().toLowerCase().replace(/[\u0640\u064B-\u065F]/g,'');const matches=patients.filter(p=>!query||norm(String(p.full_name||'')).includes(norm(query))).slice(0,10);return <div className="patient-autocomplete"><input placeholder={selected?.full_name||'اكتب اسم المريض للبحث'} value={query} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);onSelect('');}}/>{open&&query.trim()&&<div className="patient-autocomplete-results">{matches.map(p=><button type="button" key={p.id} onClick={()=>{onSelect(p.id);setQuery(p.full_name);setOpen(false);}}><b>{p.full_name}</b><small>{p.patient_number||''}</small></button>)}{allowNew&&query.trim()&&<button type="button" className="patient-new-option" onClick={()=>{onSelect('__new__',query);setOpen(false);}}><b>＋ تسجيل مريض جديد</b><small>{query}</small></button>}{!matches.length&&!allowNew&&<div className="patient-no-results">لا توجد نتائج</div>}</div>}{selected&&<button type="button" className="patient-selected-clear" onClick={()=>{onSelect('');setQuery('');setOpen(true);}}>إلغاء الاختيار ×</button>}</div>;}

export default function Dashboard(){
 const router=useRouter();const [profile,setProfile]=useState<Profile>(null);const [moduleKey,setModuleKey]=useState<ModuleKey>('home');const [branchId,setBranchId]=useState('');const [branches,setBranches]=useState<Row[]>([]);const [userBranchIds,setUserBranchIds]=useState<string[]>([]);const [editUserBranchIds,setEditUserBranchIds]=useState<string[]>([]);const [liveConnected,setLiveConnected]=useState(false);const [rows,setRows]=useState<Row[]>([]);const [patients,setPatients]=useState<Row[]>([]);const [appointmentPatients,setAppointmentPatients]=useState<Row[]>([]);const [staff,setStaff]=useState<Row[]>([]);const [customServices,setCustomServices]=useState<Row[]>([]);const [busy,setBusy]=useState(false);const [successMessage,setSuccessMessage]=useState('');const [uploadProgress,setUploadProgress]=useState('');const [error,setError]=useState('');const [search,setSearch]=useState('');const [modal,setModal]=useState('');const [operationStep,setOperationStep]=useState<1|2>(1);const [form,setForm]=useState<Row>({});const [selectedPatient,setSelectedPatient]=useState<Row|null>(null);const [patientPrivate,setPatientPrivate]=useState<Row|null>(null);const [patientImages,setPatientImages]=useState<Row[]>([]);const [viewingPatientImage,setViewingPatientImage]=useState<Row|null>(null);const [patientVisits,setPatientVisits]=useState<Row[]>([]);const [patientAppointments,setPatientAppointments]=useState<Row[]>([]);const [patientOperations,setPatientOperations]=useState<Row[]>([]);const [patientTransactions,setPatientTransactions]=useState<Row[]>([]);const [patientTab,setPatientTab]=useState<'overview'|'clinical'|'appointments'|'operations'|'finance'|'files'>('overview');const [counts,setCounts]=useState<Row>({});const [weekOffset,setWeekOffset]=useState(0);const [calendarMonth,setCalendarMonth]=useState(new Date(new Date().getFullYear(),new Date().getMonth(),1));const [calendarSelected,setCalendarSelected]=useState(new Date());const [operationSelectedDate,setOperationSelectedDate]=useState<Date|null>(null);const [appointmentSelectedDate,setAppointmentSelectedDate]=useState<Date|null>(null);const [calendarOperations,setCalendarOperations]=useState<Row[]>([]);const [patientSearch,setPatientSearch]=useState('');const [staffMonth,setStaffMonth]=useState(new Date(new Date().getFullYear(),new Date().getMonth(),1));const [staffDate,setStaffDate]=useState(new Date());const [reportPeriod,setReportPeriod]=useState<'day'|'week'|'month'>('week');const [reportDetailMode,setReportDetailMode]=useState<'summary'|'detailed'>('summary');const [reportDirection,setReportDirection]=useState<'all'|'income'|'expense'>('all');const [backupBusy,setBackupBusy]=useState(false);const [restoreBusy,setRestoreBusy]=useState(false);const [backupStatus,setBackupStatus]=useState('');const [employeeAdvances,setEmployeeAdvances]=useState<Row[]>([]);const [advancePayments,setAdvancePayments]=useState<Row[]>([]);const [advanceEmployeeFilter,setAdvanceEmployeeFilter]=useState('');const [reportAppointments,setReportAppointments]=useState<Row[]>([]);const [reportOperations,setReportOperations]=useState<Row[]>([]);const [reportVisits,setReportVisits]=useState<Row[]>([]);const [outstandingOperations,setOutstandingOperations]=useState<Row[]>([]);const [financeDate,setFinanceDate]=useState(dateKey(new Date()));const [financeDirection,setFinanceDirection]=useState('all');
 const isAdmin=profile?.role==='admin';const isReception=profile?.role==='reception';const roleNav:ModuleKey[]=roleModules[profile?.role||'']||['home'];const savedModules=Array.isArray(profile?.permissions?.modules)?profile.permissions.modules as ModuleKey[]:null;const visibleNav=nav.filter(n=>roleNav.includes(n[0])&&(isAdmin||!savedModules||savedModules.includes(n[0])));const branch=branches.find(b=>b.id===branchId);const org=profile?.organization_id;const currentModule=nav.find(n=>n[0]===moduleKey)?.[2]||'';const allServices=[...services.map((x,index)=>({...x,id:`default-${index}`})),...customServices.filter((x:Row)=>x.active!==false&&(branchId==='__all__'||!x.branch_id||x.branch_id===branchId)).map((x:Row)=>({id:x.id,label:x.name,kind:x.kind||'custom_service',fee:Number(x.fee||0)}))];const visibleCustomServices=customServices.filter((x:Row)=>x.active!==false&&(branchId==='__all__'||!x.branch_id||x.branch_id===branchId));
 const loadModule=useCallback(async()=>{if(!supabase||!profile||!org||!branchId)return;setBusy(true);setError('');let table='patients';if(moduleKey==='patient_files')table='patients';if(moduleKey==='appointments')table='appointments';if(moduleKey==='operations')table='operations';if(moduleKey==='staff')table='staff_schedules';if(moduleKey==='users')table='profiles';if(moduleKey==='finance')table='financial_transactions';if(moduleKey==='reports')table='financial_transactions';if(moduleKey==='home'){setBusy(false);return;}if(moduleKey==='users'&&!isAdmin){setError('إدارة المستخدمين متاحة للـ Admin فقط.');setRows([]);setBusy(false);return;}if(moduleKey==='users'&&isAdmin){const session=await supabase.auth.getSession();const token=session.data.session?.access_token;if(!token){setError('انتهت الجلسة.');setBusy(false);return;}const response=await fetch('/api/admin/users',{headers:{Authorization:`Bearer ${token}`}});const result=await response.json();if(!response.ok){setError(result.error||'تعذر تحميل المستخدمين');setRows([]);}else setRows(result.users||[]);setBusy(false);return;}const queryTable=moduleKey==='operations'?(['admin','reception','finance'].includes(profile.role)?'operations':'operations_clinical'):table;let q=supabase.from(queryTable).select('*').limit(1000);if(queryTable!=='profiles'&&branchId!=='__all__')q=q.eq('branch_id',branchId);else if(queryTable==='profiles')q=q.eq('active',true);if(moduleKey==='patient_files'&&profile.role==='doctor')q=q.order('created_at',{ascending:false});if(moduleKey==='staff'&&branchId!=='__all__')q=q.eq('branch_id',branchId);if(moduleKey==='appointments')q=q.order('created_at',{ascending:true});else if(moduleKey==='operations')q=q.order('scheduled_at',{ascending:false});else if(moduleKey==='finance'||moduleKey==='reports')q=q.order('paid_at',{ascending:false});else if(moduleKey==='staff')q=q.order('weekday',{ascending:true});else q=q.order('created_at',{ascending:false});let r:any;
 if(moduleKey==='reports'){
  const allReportRows:Row[]=[];
  for(let from=0;;from+=1000){
   let pageQuery=supabase.from(queryTable).select('*').range(from,from+999);
   if(branchId!=='__all__')pageQuery=pageQuery.eq('branch_id',branchId);
   pageQuery=pageQuery.order('paid_at',{ascending:false});
   const page=await pageQuery;
   if(page.error){r=page;break;}
   allReportRows.push(...(page.data||[]));
   if((page.data||[]).length<1000){r={data:allReportRows,error:null};break;}
  }
 }else r=await q;
 if(r.error){setError(r.error.message);setRows([]);}else if(moduleKey==='users'&&isAdmin){const ids=(r.data||[]).map((u:Row)=>u.id);const memberships=ids.length?await supabase.from('user_branch_access').select('user_id,branch_id').in('user_id',ids):{data:[]};setRows((r.data||[]).map((u:Row)=>{const branchIds=(memberships.data||[]).filter((m:Row)=>m.user_id===u.id).map((m:Row)=>m.branch_id);const selected=branchIds.length?branchIds:(u.branch_id?[u.branch_id]:[]);return {...u,branch_ids:selected,branch_names:selected.map((id:string)=>branches.find((b:Row)=>b.id===id)?.name).filter(Boolean).join(' + ')};}));}else setRows(r.data||[]);setBusy(false);},[moduleKey,profile,org,branchId,branches]);
 useEffect(()=>{let cancelled=false;async function init(){if(!supabase){router.replace('/login');return;}const {data:{user}}=await supabase.auth.getUser();if(!user){router.replace('/login');return;}const p=await supabase.from('profiles').select('*').eq('id',user.id).maybeSingle();if(p.error||!p.data){setError('الملف الشخصي غير مهيأ. يحتاج Admin إنشاء Profile وربطه بالمؤسسة والفرع.');return;}if(cancelled)return;setProfile(p.data);const b=await supabase.from('branches').select('*').eq('organization_id',p.data.organization_id);if(cancelled)return;setBranches(b.data||[]);const serviceRows=await supabase.from('clinic_services').select('id,name,kind,fee,branch_id').eq('organization_id',p.data.organization_id).eq('active',true);if(!cancelled)setCustomServices(serviceRows.data||[]);let permittedBranches:string[]=(b.data||[]).map((x:Row)=>x.id);if(p.data.role!=='admin'){const memberships=await supabase.from('user_branch_access').select('branch_id').eq('user_id',user.id);permittedBranches=(memberships.data||[]).map((x:Row)=>x.branch_id);if(!permittedBranches.includes(p.data.branch_id)&&p.data.branch_id)permittedBranches.push(p.data.branch_id);setUserBranchIds(permittedBranches);}else setUserBranchIds((b.data||[]).map((x:Row)=>x.id));const firstBranch=p.data.role==='admin'?'__all__':p.data.branch_id||permittedBranches[0]||'';setBranchId(firstBranch);const pt=await supabase.from('patients').select('id,full_name,patient_number,age,created_at').in('branch_id',permittedBranches.length?permittedBranches:[firstBranch]).limit(1000).order('created_at',{ascending:false});setPatients(pt.data||[]);if(p.data.role==='doctor'){setAppointmentPatients([]);}else{const ap=await supabase.from('appointments').select('patient_id').in('branch_id',permittedBranches.length?permittedBranches:[firstBranch]);const eligible=new Set((ap.data||[]).map((x:Row)=>x.patient_id));setAppointmentPatients((pt.data||[]).filter((x:Row)=>eligible.has(x.id)));}const st=await supabase.from('profiles').select('id,full_name,role,branch_id,active').eq('organization_id',p.data.organization_id).eq('active',true);const stAccess=st.data?.length?await supabase.from('user_branch_access').select('user_id,branch_id').in('user_id',st.data.map((x:Row)=>x.id)):{data:[]};setStaff((st.data||[]).map((u:Row)=>({...u,branch_ids:(stAccess.data||[]).filter((x:Row)=>x.user_id===u.id).map((x:Row)=>x.branch_id)})));}init();return()=>{cancelled=true}},[router]);
 useEffect(()=>{loadModule()},[loadModule]);
 useEffect(()=>{if(!supabase||!profile||!branchId)return;let cancelled=false;const loadExtras=async()=>{if(moduleKey==='finance'){let oq=supabase!.from('operations').select('*').gt('total_amount',0).order('scheduled_at',{ascending:false}).limit(2000);if(branchId!=='__all__')oq=oq.eq('branch_id',branchId);const outstanding=await oq;if(!cancelled)setOutstandingOperations((outstanding.data||[]).filter((o:Row)=>Number(o.total_amount||0)>Number(o.deposit_amount||0)));let q=supabase!.from('employee_advances').select('*').order('advance_date',{ascending:false}).limit(1000);if(branchId!=='__all__')q=q.eq('branch_id',branchId);const r=await q;if(!cancelled){if(r.error)setError('تعذر تحميل سلف الموظفين: '+r.error.message);else{setEmployeeAdvances(r.data||[]);const ids=(r.data||[]).map((a:Row)=>a.id);if(ids.length){const payments=await supabase!.from('employee_advance_payments').select('*').in('advance_id',ids).order('paid_at',{ascending:false});if(!cancelled){if(payments.error)setError('تعذر تحميل سجل سداد السلف: '+payments.error.message);else setAdvancePayments(payments.data||[]);}}else setAdvancePayments([]);}}}if(moduleKey==='reports'){const target=branchId==='__all__'?branches.map((b:Row)=>b.id):[branchId];if(!target.length)return;const [a,o,v]=await Promise.all([supabase!.from('appointments').select('*').in('branch_id',target).limit(5000),supabase!.from('operations').select('*').in('branch_id',target).limit(5000),supabase!.from('visits').select('*').in('branch_id',target).limit(5000)]);if(!cancelled){setReportAppointments(a.data||[]);setReportOperations(o.data||[]);setReportVisits(v.data||[]);if(a.error||o.error||v.error)setError('تعذر تحميل بعض بيانات تقرير الأطباء.');}}};void loadExtras();return()=>{cancelled=true;};},[moduleKey,branchId,profile,branches]);
 useEffect(()=>{if(!supabase||!profile||!branchId||moduleKey!=='appointments'){setCalendarOperations([]);return;}let cancelled=false;async function loadCalendarOperations(){let q=supabase!.from('operations_clinical').select('*').order('scheduled_at',{ascending:true}).limit(1000);if(branchId!=='__all__')q=q.eq('branch_id',branchId);const result=await q;if(!cancelled)setCalendarOperations(result.data||[]);}loadCalendarOperations();return()=>{cancelled=true;};},[profile,branchId,moduleKey]); useEffect(()=>{const client=supabase;if(!client||!profile||!org)return;const refreshLive=async()=>{await loadModule();const freshProfile=await client.from('profiles').select('*').eq('id',profile.id).maybeSingle();if(freshProfile.data&&(freshProfile.data.role!==profile.role||freshProfile.data.active!==profile.active||freshProfile.data.branch_id!==profile.branch_id||JSON.stringify(freshProfile.data.permissions)!==JSON.stringify(profile.permissions)))setProfile(freshProfile.data);else if(freshProfile.error)setError('تعذر تحديث صلاحيات الحساب.');if(freshProfile.data?.active===false){await client.auth.signOut();router.replace('/login');return;}const targetBranches=branchId==='__all__'?branches.map((b:Row)=>b.id):[branchId];if(targetBranches.length){const pt=await client.from('patients').select('id,full_name,patient_number,age,created_at').in('branch_id',targetBranches).limit(1000).order('created_at',{ascending:false});setPatients(pt.data||[]);if(profile.role==='doctor'){setAppointmentPatients([]);}else{const ap=await client.from('appointments').select('patient_id').in('branch_id',targetBranches);const eligible=new Set((ap.data||[]).map((x:Row)=>x.patient_id));setAppointmentPatients((pt.data||[]).filter((x:Row)=>eligible.has(x.id)));}const st=await client.from('profiles').select('id,full_name,role,branch_id,active').eq('organization_id',org).eq('active',true);const stAccess=st.data?.length?await client.from('user_branch_access').select('user_id,branch_id').in('user_id',st.data.map((x:Row)=>x.id)):{data:[]};setStaff((st.data||[]).map((u:Row)=>({...u,branch_ids:(stAccess.data||[]).filter((x:Row)=>x.user_id===u.id).map((x:Row)=>x.branch_id)})));if(profile.role!=='admin'){const memberships=await client.from('user_branch_access').select('branch_id').eq('user_id',profile.id);setUserBranchIds((memberships.data||[]).map((x:Row)=>x.branch_id));}if(moduleKey==='home'){const [patientCount,appointmentCount,operationCount]=await Promise.all([client.from('patients').select('id',{count:'exact',head:true}).in('branch_id',targetBranches),client.from('appointments').select('id',{count:'exact',head:true}).in('branch_id',targetBranches),client.from('operations_clinical').select('id',{count:'exact',head:true}).in('branch_id',targetBranches)]);setCounts({patients:patientCount.count||0,appointments:appointmentCount.count||0,operations:operationCount.count||0});}}};const channel=client.channel(`clinic-live-${profile.id}`).on('postgres_changes',{event:'*',schema:'public',table:'patients'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'appointments'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'operations'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'financial_transactions'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'profiles'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'user_branch_access'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'staff_schedules'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'operation_labs'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'patient_images'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'patient_private_details'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'appointment_private_details'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'visits'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'operation_team_assignments'},refreshLive).on('postgres_changes',{event:'*',schema:'public',table:'operation_private_details'},refreshLive).subscribe((status)=>{setLiveConnected(status==='SUBSCRIBED');});return()=>{setLiveConnected(false);client.removeChannel(channel);};},[profile,org,branchId,moduleKey,branches,loadModule,router]);
 useEffect(()=>{if(!supabase||!branchId)return;async function loadBranchPatients(){const targetBranches=branchId==='__all__'?branches.map((b:Row)=>b.id):[branchId];const pt=await supabase!.from('patients').select('id,full_name,patient_number,age,created_at').in('branch_id',targetBranches).limit(1000).order('created_at',{ascending:false});setPatients(pt.data||[]);const ap=await supabase!.from('appointments').select('patient_id').in('branch_id',targetBranches);const eligible=new Set((ap.data||[]).map((x:Row)=>x.patient_id));setAppointmentPatients((pt.data||[]).filter((x:Row)=>eligible.has(x.id)));}loadBranchPatients();},[branchId,branches]);
 useEffect(()=>{},[moduleKey,branchId,profile]);
 useEffect(()=>{if(!supabase||!profile||!branchId||moduleKey!=='home')return;async function getCounts(){const target=branchId==='__all__'?branches.map((b:Row)=>b.id):[branchId];const [patientCount,appointmentCount,operationCount]=await Promise.all([supabase!.from('patients').select('id',{count:'exact',head:true}).in('branch_id',target),supabase!.from('appointments').select('id',{count:'exact',head:true}).in('branch_id',target),supabase!.from('operations_clinical').select('id',{count:'exact',head:true}).in('branch_id',target)]);setCounts({patients:patientCount.count||0,appointments:appointmentCount.count||0,operations:operationCount.count||0});}getCounts()},[moduleKey,profile,branchId,branches]);
 const filtered=useMemo(()=>rows.filter(r=>!search||JSON.stringify(r).toLowerCase().includes(search.toLowerCase())||patients.find((p:Row)=>p.id===r.patient_id)?.full_name?.toLowerCase().includes(search.toLowerCase())),[rows,search,patients]);
 const financeFiltered=useMemo(()=>filtered.filter((r:Row)=>dateKey(new Date(r.paid_at||r.created_at||0))===financeDate&&(financeDirection==='all'||r.direction===financeDirection)),[filtered,financeDate,financeDirection]);
 const appointmentFiltered=useMemo(()=>appointmentSelectedDate?filtered.filter((a:Row)=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate.toDateString()).slice().sort((a:Row,b:Row)=>new Date(a.created_at||a.scheduled_at).getTime()-new Date(b.created_at||b.scheduled_at).getTime()):[],[filtered,appointmentSelectedDate]);
 const operationFiltered=useMemo(()=>operationSelectedDate?filtered.filter((o:Row)=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===operationSelectedDate.toDateString()).slice().sort((a:Row,b:Row)=>new Date(a.scheduled_at).getTime()-new Date(b.scheduled_at).getTime()):[],[filtered,operationSelectedDate]);
 const resetForm=()=>setForm({});
 const openModal=(type:string,row?:Row)=>{if(type==='operation')setOperationStep(1);setForm(type==='user'?{role:'reception',branch_id:branches[0]?.id||'',branch_ids:branches[0]?.id?[branches[0].id]:[],permissions:{modules:[...roleModules.reception]}}:type==='finance'?{direction:'expense',payment_method:'cash',expense_category:'other'}:{});setModal(type);setSelectedPatient(row||null);};
 async function refresh(){await loadModule();if(supabase&&org){const [pt,st]=await Promise.all([supabase.from('patients').select('id,full_name,patient_number,age,created_at').in('branch_id',branchId==='__all__'?branches.map((b:Row)=>b.id):[branchId]).limit(1000).order('created_at',{ascending:false}),supabase.from('profiles').select('id,full_name,role,branch_id,active').eq('organization_id',org).eq('active',true)]);setPatients(pt.data||[]);const stAccess=st.data?.length?await supabase.from('user_branch_access').select('user_id,branch_id').in('user_id',st.data.map((x:Row)=>x.id)):{data:[]};setStaff((st.data||[]).map((u:Row)=>({...u,branch_ids:(stAccess.data||[]).filter((x:Row)=>x.user_id===u.id).map((x:Row)=>x.branch_id)})));if(moduleKey==='finance'){let aq=supabase.from('employee_advances').select('*').order('advance_date',{ascending:false}).limit(1000);if(branchId!=='__all__')aq=aq.eq('branch_id',branchId);const advances=await aq;setEmployeeAdvances(advances.data||[]);const ids=(advances.data||[]).map((a:Row)=>a.id);if(ids.length){const payments=await supabase.from('employee_advance_payments').select('*').in('advance_id',ids).order('paid_at',{ascending:false});setAdvancePayments(payments.data||[]);}else setAdvancePayments([]);let oq=supabase.from('operations').select('*').gt('total_amount',0).limit(2000);if(branchId!=='__all__')oq=oq.eq('branch_id',branchId);const ops=await oq;setOutstandingOperations((ops.data||[]).filter((o:Row)=>Number(o.total_amount||0)>Number(o.deposit_amount||0)));}}}
 async function deleteCustomService(service:Row){
  if(!supabase||!org||!isAdmin||!service?.id)return;
  const serviceName=String(service.name||'الخدمة');
  if(!window.confirm(`هل أنت متأكد من إيقاف خدمة «${serviceName}»؟ لن تظهر في الحجوزات الجديدة، وستظل محفوظة في المواعيد القديمة.`))return;
  setBusy(true);setError('');
  try{
   const result=await supabase.from('clinic_services').update({active:false}).eq('id',service.id).eq('organization_id',org).select('id');
   if(result.error)throw new Error(result.error.message);
   if(!result.data?.length)throw new Error('لم يتم إيقاف الخدمة. تحقق من صلاحيات الحساب وسياسة التعديل في قاعدة البيانات.');
   setCustomServices(prev=>prev.filter((item:Row)=>item.id!==service.id));
   if(form.service===serviceName)setForm((prev:Row)=>({...prev,service:'كشف',fee:350,service_mode:'paid'}));
  }catch(err:any){setError(`تعذر حذف الخدمة: ${err?.message||'خطأ غير معروف'}`);}
  finally{setBusy(false);}
 }
 async function logout(){await supabase?.auth.signOut();router.replace('/login');}
 async function deleteRecord(table:string,row:Row){
  if(branchId==='__all__'&&table==='patients'){setError('اختار فرعًا محددًا قبل حذف سجل.');return;}const canDeleteRecord=table==='operations'?!!profile&&(profile.active!==false):(isAdmin||profile?.role==='image_manager');if(!supabase||!canDeleteRecord||!row?.id)return;
  const labels:Record<string,string>={patients:'ملف المريض',appointments:'الموعد',operations:'العملية',visits:'الزيارة',staff_schedules:'جدول الفريق',financial_transactions:'الحركة المالية',patient_images:'الصورة',operation_labs:'التحليل'};
  const label=labels[table]||'السجل';
  const identity=row.full_name||row.patient_name||row.description||row.test_name||row.title||'';
  if(!window.confirm(`هل أنت متأكد من حذف ${label}${identity?` (${identity})`:''} نهائيًا؟ لا يمكن التراجع عن هذا الإجراء.`))return;
  setBusy(true);setError('');
  try{
   if(table==='appointments'){const linked=await supabase.from('financial_transactions').delete().eq('appointment_id',row.id).select('id');if(linked.error)throw new Error('تعذر حذف الحركة المالية المرتبطة بالموعد: '+linked.error.message);}
   if(table==='patient_images'){
    const storage=await supabase.storage.from('clinic-patient-images').remove([row.storage_path]);
    if(storage.error)throw new Error(`تعذر حذف الصورة من التخزين: ${storage.error.message}`);
   }
   if(table==='patients'){
    const [ops,ledger,imgs]=await Promise.all([
     supabase.from('operations').select('id').eq('patient_id',row.id).limit(1),
     supabase.from('financial_transactions').select('id').eq('patient_id',row.id).limit(1),
     supabase.from('patient_images').select('storage_path').eq('patient_id',row.id)
    ]);
    if(ops.error||ledger.error||imgs.error)throw new Error(ops.error?.message||ledger.error?.message||imgs.error?.message||'تعذر فحص ارتباطات ملف المريض');
    if(ops.data?.length||ledger.data?.length)throw new Error('لا يمكن حذف ملف المريض لأنه مرتبط بعملية زراعة أو حركة مالية. احذف/سوِّ السجلات المرتبطة أولًا للحفاظ على السجل الطبي والمالي.');
    if(imgs.data?.length){const storage=await supabase.storage.from('clinic-patient-images').remove(imgs.data.map((x:Row)=>x.storage_path));if(storage.error)throw new Error(`تعذر حذف صور المريض: ${storage.error.message}`);}
   }
   // حذف الحركات المالية المرتبطة بهذه العملية تلقائيًا قبل حذف العملية، حتى لا تمنعها علاقة المفتاح الأجنبي.
   // الربط هنا باستخدام operation_id فقط حتى لا تتأثر أي حركات مالية أخرى تخص المريض.
   if(table==='operations'){
    const linkedFinance=await supabase.from('financial_transactions').delete().eq('operation_id',row.id).select('id');
    if(linkedFinance.error)throw new Error('تعذر حذف الحركات المالية المرتبطة بالعملية: '+linkedFinance.error.message);
   }
   const result=await supabase.from(table).delete().eq('id',row.id).select('id');
   if(result.error)throw new Error(result.error.message);
   if(!result.data?.length)throw new Error('لم يتم حذف السجل. تحقق من صلاحيات الحساب وسياسة الحذف في قاعدة البيانات.');
   if(table==='patient_images'&&selectedPatient)await showPatientDetails(selectedPatient);
   if(table==='operation_labs')setForm((prev:Row)=>({...prev,labs_data:(prev.labs_data||[]).filter((x:Row)=>x.id!==row.id)}));
   await refresh();
  }catch(err:any){setError(`فشل حذف ${label}: ${err?.message||'خطأ غير معروف'}. قد يكون السجل مرتبطًا بعملية أو حركة مالية يجب الاحتفاظ بها.`);}
  finally{setBusy(false);}
 }
 async function deleteUser(user:Row){
  if(!supabase||!isAdmin||!user?.id)return;
  if(user.id===profile?.id){setError('لا يمكنك حذف المستخدم الذي سجلت الدخول به.');return;}
  if(!window.confirm(`هل أنت متأكد من حذف المستخدم ${user.full_name||''} نهائيًا؟ سيتم حذف حساب الدخول والملف الشخصي.`))return;
  const session=await supabase.auth.getSession();const token=session.data.session?.access_token;if(!token){setError('انتهت الجلسة. سجل الدخول مرة أخرى.');return;}
  setBusy(true);setError('');
  try{const response=await fetch('/api/admin/users',{method:'DELETE',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({user_id:user.id})});const result=await response.json();if(!response.ok)throw new Error(result.error||'فشل حذف المستخدم');await refresh();}
  catch(err:any){setError(err?.message||'تعذر حذف المستخدم');}
  finally{setBusy(false);}
 }
 async function handlePatientSelect(id:string,name=''){
  if(id==='__new__'){setForm((prev:Row)=>({...prev,patient_id:'__new__',patient_name:name,phone:'',national_id:'',address:'',age:'',date_of_birth:'',gender:''}));return;}
  if(!id){setForm((prev:Row)=>({...prev,patient_id:'',patient_name:'',phone:'',national_id:'',address:'',age:'',date_of_birth:'',gender:''}));return;}
  if(!supabase||!profile){setError('تعذر تحميل بيانات المريض: الجلسة غير متاحة.');return;}
  setBusy(true);
  const result=await fetchPatientFormData(supabase,id,profile.role);
  setBusy(false);
  if(result.error||!result.data){setError(`تعذر تحميل بيانات المريض. ${result.error?.message||'حاول مرة أخرى.'}`);return;}
  const p=result.data;
  setForm((prev:Row)=>({...prev,patient_id:p.id,patient_name:p.full_name,age:p.age??'',date_of_birth:p.date_of_birth||'',gender:p.gender||'',phone:p.phone||'',national_id:p.national_id||'',address:p.address||'',acquisition_source:p.acquisition_source||'',patient_notes:p.notes||''}));
 }
 async function savePatient(e:any){e.preventDefault();if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل إضافة مريض.');return;}if(!supabase||!org||!branchId)return;const duplicate=await findExistingPatient(supabase,{organizationId:org,branchId,fullName:String(form.full_name||''),phone:form.phone||'',role:profile?.role||'',knownPatients:patients});if(duplicate.error){setError('تعذر التحقق من عدم تكرار المريض: '+duplicate.error.message);return;}if(duplicate.data){setError(`المريض مسجل بالفعل باسم ${duplicate.data.full_name}. اختر ملفه الموجود بدل إنشاء سجل مكرر.`);return;}setBusy(true);const payload={organization_id:org,branch_id:branchId,full_name:String(form.full_name||'').trim(),age:form.date_of_birth?null:(form.age?Number(form.age):null),date_of_birth:form.date_of_birth||null,gender:form.gender||null,acquisition_source:form.acquisition_source||null,notes:form.notes||null,created_by:profile.id};const p=await supabase.from('patients').insert(payload).select('*').single();if(p.error){setError(p.error.message);setBusy(false);return;}if(form.phone||form.national_id||form.address){const pr=await supabase.from('patient_private_details').insert({patient_id:p.data.id,organization_id:org,branch_id:branchId,phone:form.phone||null,national_id:form.national_id||null,address:form.address||null});if(pr.error){setError('تم تسجيل المريض لكن تعذر حفظ بيانات التواصل: '+pr.error.message);setBusy(false);return;}}setModal('');setBusy(false);await refresh();}
 async function openAppointmentEdit(row:Row){
   if(!supabase||!['booked','arrived'].includes(row.flow)){setError('يمكن تعديل الموعد قبل دخول المريض عند الدكتور فقط.');return;}
   setBusy(true);setError('');
   try{
    const [privateResult,paymentResult]=await Promise.all([
     supabase.from('appointment_private_details').select('*').eq('appointment_id',row.id).maybeSingle(),
     supabase.from('financial_transactions').select('payment_method,amount').eq('appointment_id',row.id).eq('direction','income').order('paid_at',{ascending:false}).limit(1).maybeSingle()
    ]);
    if(privateResult.error)throw new Error('تعذر تحميل بيانات الموعد الخاصة: '+privateResult.error.message);
    if(paymentResult.error)throw new Error('تعذر تحميل بيانات الدفع: '+paymentResult.error.message);
    setSelectedPatient(row);
    setForm({
     edit_appointment_id:row.id,patient_id:row.patient_id||'',
     patient_name:row.patient_name||patients.find((p:Row)=>p.id===row.patient_id)?.full_name||'',
     age:row.age??'',doctor_id:row.doctor_id||'',
     service:row.service_name||row.kind||row.service||'كشف',
     fee:Number(row.service_fee??row.fee??0),
     service_mode:row.service_payment_mode||row.service_mode||'paid',
     payment_method:paymentResult.data?.payment_method||'cash',
     arrival_source:row.arrival_source||'',
     scheduled_at:row.scheduled_at?asLocalInput(new Date(row.scheduled_at)):'',
     notes:row.notes||'',phone:privateResult.data?.phone||'',
     address:privateResult.data?.address||'',national_id:privateResult.data?.national_id||'',
     date_of_birth:privateResult.data?.date_of_birth||'',gender:privateResult.data?.gender||''
    });
    setModal('appointment');
   }catch(err:any){setError(err?.message||'تعذر تحميل بيانات الموعد للتعديل.');}
   finally{setBusy(false);}
  }
  async function saveAppointmentEdit(e:any){
   e.preventDefault();
   if(!supabase||!org||!form.edit_appointment_id||!selectedPatient)return;
   if(!['booked','arrived'].includes(selectedPatient.flow)){setError('لا يمكن تعديل الموعد بعد دخول المريض عند الدكتور.');return;}
   if(!form.doctor_id){setError('اختار الدكتور المعالج قبل حفظ الموعد.');return;}
   if(!String(form.service||selectedPatient.service_name||'').trim()){setError('اختار الخدمة قبل حفظ الموعد.');return;}
   const patient=patients.find((p:Row)=>p.id===form.patient_id);
   const patientName=String(form.patient_name||patient?.full_name||selectedPatient.patient_name||'').trim();
   if(!patientName){setError('اسم المريض مطلوب.');return;}
   const service=allServices.find((x:any)=>x.label===form.service);
   const serviceName=String(form.service||selectedPatient.service_name||'كشف');
   const fee=Number(form.fee??service?.fee??0);
   if(!Number.isFinite(fee)||fee<0){setError('أدخل سعر خدمة صحيحًا.');return;}
   setBusy(true);setError('');
   try{
    const updated=await supabase.from('appointments').update({
     patient_id:selectedPatient.patient_id||null,patient_name:String(selectedPatient.patient_name||patientName),
     age:form.age?Number(form.age):null,doctor_id:form.doctor_id||null,
     service_name:serviceName,kind:service?.kind||selectedPatient.kind||'consultation',
     fee,service_fee:fee,service_mode:form.service_mode||'paid',
     service_payment_mode:form.service_mode||'paid',
     scheduled_at:form.scheduled_at?new Date(form.scheduled_at).toISOString():null,
     arrival_source:form.arrival_source||null,notes:form.notes||null,
     updated_at:new Date().toISOString()
    }).eq('id',selectedPatient.id).in('flow',['booked','arrived']).select('*').maybeSingle();
    if(updated.error)throw new Error('تعذر تعديل الموعد: '+updated.error.message);
    if(!updated.data)throw new Error('لم يتم تعديل الموعد؛ ربما دخل المريض عند الدكتور بالفعل.');
    const privatePayload={phone:form.phone||null,address:form.address||null,national_id:form.national_id||null,date_of_birth:form.date_of_birth||null,gender:form.gender||null};
    const existingPrivate=await supabase.from('appointment_private_details').select('appointment_id').eq('appointment_id',selectedPatient.id).maybeSingle();
    if(existingPrivate.error)throw new Error('تم تعديل الموعد لكن تعذر التحقق من بيانات التواصل: '+existingPrivate.error.message);
    const privateSave=existingPrivate.data
     ? await supabase.from('appointment_private_details').update(privatePayload).eq('appointment_id',selectedPatient.id)
     : await supabase.from('appointment_private_details').insert({appointment_id:selectedPatient.id,...privatePayload});
    if(privateSave.error)throw new Error('تم تعديل الموعد لكن تعذر حفظ بيانات التواصل: '+privateSave.error.message);
    if(fee>0){
     const existingPayment=await supabase.from('financial_transactions').select('id').eq('appointment_id',selectedPatient.id).eq('direction','income').order('paid_at',{ascending:false}).limit(1).maybeSingle();
     if(existingPayment.error)throw new Error('تم تعديل الموعد لكن تعذر التحقق من الحركة المالية: '+existingPayment.error.message);
     if(existingPayment.data){
      const paymentUpdate=await supabase.from('financial_transactions').update({amount:fee,payment_method:form.payment_method||'cash',description:`رسوم موعد ${serviceName} - ${patientName}`}).eq('id',existingPayment.data.id);
      if(paymentUpdate.error)throw new Error('تم تعديل الموعد لكن تعذر تحديث الحركة المالية: '+paymentUpdate.error.message);
     }
    }
    setModal('');setSelectedPatient(null);await refresh();
   }catch(err:any){setError(err?.message||'حدث خطأ أثناء تعديل الموعد.');}
   finally{setBusy(false);}
  }
  async function saveAppointment(e:any){e.preventDefault();if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل موعد.');return;}if(!supabase||!org||!branchId)return;let patient=patients.find(p=>p.id===form.patient_id);if(!patient&&form.patient_id==='__new__'){const duplicate=await findExistingPatient(supabase,{organizationId:org,branchId,fullName:String(form.patient_name||''),phone:form.phone||'',role:profile?.role||'',knownPatients:patients});if(duplicate.error){setError('تعذر التحقق من ملف المريض الموجود: '+duplicate.error.message);return;}patient=duplicate.data||undefined;}const isNew=!patient;const patientName=String(isNew?form.patient_name:patient?.full_name||'').trim();if(!patientName){setError('أدخل اسم المريض أو اختر ملفًا مسجلًا');return;}if(!form.doctor_id){setError('اختار الدكتور المعالج قبل حفظ الموعد.');return;}if(!String(form.service||'').trim()){setError('اختار الخدمة قبل حفظ الموعد.');return;}let s=allServices.find(x=>x.label===form.service)||null;if(!s&&form.service!=='__custom__'){setError('اختار خدمة صحيحة من القائمة.');return;}if(form.service==='__custom__'){const customName=String(form.custom_service_name||'').trim();const customFee=Number(form.custom_service_fee||0);if(!customName||!Number.isFinite(customFee)||customFee<0){setError('أدخل اسم الخدمة وسعرًا صحيحًا أو اترك السعر فارغًا.');return;}const savedService=await supabase.from('clinic_services').insert({organization_id:org,branch_id:branchId,name:customName,kind:'custom_service',fee:customFee,created_by:profile.id}).select('*').single();if(savedService.error){setError(savedService.error.message);return;}s={id:savedService.data.id,label:customName,kind:'custom_service',fee:customFee};setCustomServices(prev=>[...prev,savedService.data]);}if(!s){setError('اختار خدمة صحيحة من القائمة.');return;}const manual=['بوتكس','تقشير بارد','سكين بوستر'].includes(s.label);const special=['ميزوسربي','بلازما'].includes(s.label);const mode=manual?'manual_price':special?(form.service_mode||'paid'):'paid';const fee=(mode==='operation'||mode==='free')?0:form.service==='__custom__'?Number(form.custom_service_fee||0):Number(form.fee??s.fee??0);if(fee<0){setError('السعر لا يمكن أن يكون سالبًا');return;}setBusy(true);const scheduled=form.scheduled_at?new Date(form.scheduled_at).toISOString():null;const appt={organization_id:org,branch_id:branchId,patient_id:patient?.id||null,patient_name:patientName,age:form.age?Number(form.age):patient?.age||null,kind:s.kind,scheduled_at:scheduled,fee,service_mode:mode,service_name:s.label,service_fee:fee,service_payment_mode:mode,arrival_source:form.arrival_source||null,flow:'booked',notes:form.notes||null,created_by:profile.id,doctor_id:form.doctor_id||null};const a=await supabase.from('appointments').insert(appt).select('*').single();if(a.error){setError(a.error.message);setBusy(false);return;}if(patient&&(profile?.role==='admin'||profile?.role==='reception')){const patientUpdate=await supabase.from('patients').update({date_of_birth:form.date_of_birth||null,age:form.date_of_birth?null:(form.age?Number(form.age):patient.age||null),gender:form.gender||null}).eq('id',patient.id);if(patientUpdate.error){setError('تم حفظ الموعد لكن تعذر تحديث بيانات المريض: '+patientUpdate.error.message);}else{const privateUpdate=await supabase.from('patient_private_details').upsert({patient_id:patient.id,organization_id:org,branch_id:patient.branch_id,phone:form.phone||null,national_id:form.national_id||null,address:form.address||null},{onConflict:'patient_id'});if(privateUpdate.error)setError('تم حفظ الموعد لكن تعذر تحديث بيانات التواصل للمريض: '+privateUpdate.error.message);}}if(form.phone||form.address||form.national_id||form.date_of_birth||form.gender){const pp=await supabase.from('appointment_private_details').insert({appointment_id:a.data.id,phone:form.phone||null,address:form.address||null,national_id:form.national_id||null,date_of_birth:form.date_of_birth||null,gender:form.gender||null});if(pp.error)setError('تم حفظ الموعد لكن لم يتم حفظ رقم الهاتف: '+pp.error.message);}if(fee>0){const paid=await supabase.from('financial_transactions').insert({organization_id:org,branch_id:branchId,direction:'income',description:`رسوم موعد ${s.label} - ${patientName}`,amount:fee,payment_method:form.payment_method||'cash',patient_id:patient?.id||null,appointment_id:a.data.id,created_by:profile.id});if(paid.error)setError('تم حجز الموعد لكن تعذر تسجيل الإيراد: '+paid.error.message);}setModal('');setBusy(false);await refresh();}
 async function changeAppointment(row:Row,flow:string){if(!supabase)return;const allowed:Record<string,string>={booked:'with_doctor',arrived:'with_doctor'};if(allowed[row.flow]!==flow){setError('غير مسموح تخطي مرحلة أو الرجوع إلى مرحلة سابقة.');return;}const data:any={flow,updated_at:new Date().toISOString()};if(flow==='with_doctor'){data.doctor_entered_at=new Date().toISOString();if(!row.patient_id){const priv=await supabase.from('appointment_private_details').select('phone,national_id,address,date_of_birth,gender').eq('appointment_id',row.id).maybeSingle();if(priv.error){setError('تعذر قراءة بيانات التواصل الخاصة بالموعد: '+priv.error.message);return;}const normalize=(v:string)=>String(v||'').trim().toLowerCase().replace(/[\u0640\u064B-\u065F]/g,'').replace(/\s+/g,' ');let existing=(patients||[]).find((p:Row)=>normalize(p.full_name)===normalize(row.patient_name));if(!existing){const exactName=await supabase.from('patients').select('id,full_name,age,branch_id').eq('organization_id',row.organization_id).eq('branch_id',row.branch_id).eq('full_name',row.patient_name).limit(1).maybeSingle();if(exactName.error){setError('تعذر البحث عن ملف مريض مطابق للاسم: '+exactName.error.message);return;}if(exactName.data)existing=exactName.data;}if(!existing&&priv.data?.phone){const match=await supabase.from('patient_private_details').select('patient_id').eq('organization_id',row.organization_id).eq('branch_id',row.branch_id).eq('phone',priv.data.phone).limit(1).maybeSingle();if(match.error){setError('تعذر التحقق من وجود ملف مريض بنفس رقم الهاتف: '+match.error.message);return;}if(match.data?.patient_id){const found=await supabase.from('patients').select('id,full_name,age,branch_id').eq('id',match.data.patient_id).maybeSingle();if(found.error){setError(found.error.message);return;}if(found.data)existing=found.data;}}if(existing){data.patient_id=existing.id;}else{const patient=await supabase.from('patients').insert({organization_id:row.organization_id,branch_id:row.branch_id,full_name:row.patient_name,age:priv.data?.date_of_birth?null:(row.age||null),date_of_birth:priv.data?.date_of_birth||null,gender:priv.data?.gender||null,acquisition_source:row.arrival_source||null,created_by:profile.id}).select('*').single();if(patient.error){setError('تعذر تحويل الموعد إلى ملف مريض: '+patient.error.message);return;}data.patient_id=patient.data.id;}if(priv.data&&(priv.data.phone||priv.data.national_id||priv.data.address)){const existingPrivate=await supabase.from('patient_private_details').select('phone,national_id,address').eq('patient_id',data.patient_id).maybeSingle();if(existingPrivate.error){setError('تعذر قراءة بيانات التواصل الحالية للمريض: '+existingPrivate.error.message);return;}const saved=await supabase.from('patient_private_details').upsert({patient_id:data.patient_id,organization_id:row.organization_id,branch_id:row.branch_id,phone:priv.data.phone||existingPrivate.data?.phone||null,national_id:priv.data.national_id||existingPrivate.data?.national_id||null,address:priv.data.address||existingPrivate.data?.address||null},{onConflict:'patient_id'});if(saved.error){setError('تم ربط الموعد بالمريض لكن تعذر نقل بيانات التواصل: '+saved.error.message);return;}}}}const r=await supabase.from('appointments').update(data).eq('id',row.id).eq('flow',row.flow);if(r.error)setError(r.error.message);else await refresh();}
 async function convertOperation(row:Row){if(!supabase||!org||!branchId)return;if(!row.patient_id||!['with_doctor','completed'].includes(row.flow)){setError('تحويل العمليات متاح بعد دخول المريض عند الدكتور وتسجيله في ملف المرضى.');return;}const p=patients.find(x=>x.id===row.patient_id);if(!p){setError('لازم المريض يكون مسجل في ملف المرضى قبل تحويله لعملية');return;}if(isAdmin&&branchId==='__all__')setBranchId(row.branch_id);const full=await fetchPatientFormData(supabase,p.id,profile?.role||'');if(full.error||!full.data){setError(`تعذر تحميل بيانات المريض قبل التحويل. ${full.error?.message||''}`);return;}setForm({...full.data,patient_id:p.id,patient_name:p.full_name,appointment_id:row.id,scheduled_at:row.scheduled_at,procedure_type:'hair_transplant',total_amount:'',deposit_amount:'0'});setSelectedPatient(row);setOperationStep(1);setModal('operation');}
 async function continueOperation(){
  setError('');
  const selectedPatientRecord=patients.find((p:Row)=>p.id===form.patient_id);
  const operationBranchIdForStep=branchId==='__all__'?(selectedPatient?.branch_id||selectedPatientRecord?.branch_id||''):branchId;
  if(!operationBranchIdForStep){setError('اختار مريضًا تابعًا لفرع محدد أو اختار فرعًا قبل تسجيل العملية.');return;}
  if(!form.patient_id){setError('اختار المريض أو سجل اسم مريض جديد.');return;}
  if(form.patient_id==='__new__'&&!String(form.patient_name||'').trim()){setError('اكتب اسم المريض الجديد.');return;}
  const deposit=Number(form.deposit_amount||0);
  if(!Number.isFinite(deposit)||deposit<0){setError('أدخل قيمة مقدم صحيحة.');return;}
  setOperationStep(2);
 }
 async function saveOperation(e:any){
  e.preventDefault();
  
  setError('');
  if(!supabase||!org||!profile){setError('جلسة الدخول أو بيانات المؤسسة غير مكتملة. سجل الدخول مرة أخرى.');return;}
  // عند عرض كل الفروع، نستخدم فرع الموعد الذي نحوله بدل قيمة __all__.
  const selectedPatientRecord=patients.find((p:Row)=>p.id===form.patient_id);
   const operationBranchId=branchId==='__all__'?(selectedPatient?.branch_id||selectedPatientRecord?.branch_id||''):branchId;
  if(!operationBranchId){setError('اختار فرعًا محددًا قبل تسجيل العملية.');return;}
  const total=Number(form.total_amount||0),deposit=Number(form.deposit_amount||0);
  if(!Number.isFinite(total)||total<0){setError('أدخل إجمالي عملية صحيحًا.');return;}
  if(!Number.isFinite(deposit)||deposit<0){setError('أدخل قيمة مقدم صحيحة.');return;}
  if(total>0&&deposit>total){setError('المقدم لا يمكن أن يكون أكبر من الإجمالي');return;}
  setBusy(true);
  try{
   let patient=patients.find(p=>p.id===form.patient_id);
   if(form.patient_id==='__new__'){
    const newName=String(form.patient_name||'').trim();
    if(!newName){setError('اكتب اسم المريض الجديد');return;}
    const duplicate=await findExistingPatient(supabase,{organizationId:org,branchId:operationBranchId,fullName:newName,phone:form.phone||'',role:profile?.role||'',knownPatients:patients});
    if(duplicate.error){setError('تعذر التحقق من ملف المريض الموجود: '+duplicate.error.message);return;}
    if(duplicate.data){patient=duplicate.data;}
    else{
     const created=await supabase.from('patients').insert({organization_id:org,branch_id:operationBranchId,full_name:newName,date_of_birth:form.date_of_birth||null,age:form.date_of_birth?null:(form.age?Number(form.age):null),gender:form.gender||null,created_by:profile.id}).select('*').single();
     if(created.error){setError('تعذر إنشاء ملف المريض: '+created.error.message);return;}
     patient=created.data;
    }
   }
   if(!patient){setError('اختار المريض من قائمة المرضى قبل الحفظ.');return;}
   if(profile?.role==='admin'||profile?.role==='reception'){
    // تاريخ الميلاد والرقم القومي يظلان ضمن ملف المريض ولا يتم تعديلهما من نموذج العملية.
    const patientChanges:Row={};
    if(form.age!==undefined&&form.age!==null&&form.age!=='')patientChanges.age=Number(form.age);
    if(form.gender)patientChanges.gender=form.gender;
    if(Object.keys(patientChanges).length){
     const patientUpdate=await supabase.from('patients').update(patientChanges).eq('id',patient.id);
     if(patientUpdate.error){setError('تعذر تحديث بيانات المريض: '+patientUpdate.error.message);return;}
    }
    if(form.phone||form.address){
     const privateExisting=await supabase.from('patient_private_details').select('patient_id').eq('patient_id',patient.id).limit(1).maybeSingle();
     if(privateExisting.error){setError('تعذر قراءة بيانات التواصل الحالية للمريض: '+privateExisting.error.message);return;}
     const privatePayload={phone:form.phone||null,address:form.address||null};
     const privateUpdate=privateExisting.data
      ? await supabase.from('patient_private_details').update(privatePayload).eq('patient_id',patient.id)
      : await supabase.from('patient_private_details').insert({patient_id:patient.id,organization_id:org,branch_id:patient.branch_id||operationBranchId,...privatePayload});
     if(privateUpdate.error){setError('تعذر تحديث بيانات التواصل للمريض: '+privateUpdate.error.message);return;}
    }
   }
   const operationPayload={organization_id:org,branch_id:operationBranchId,patient_id:patient.id,appointment_id:form.appointment_id||null,scheduled_at:form.scheduled_at?new Date(form.scheduled_at).toISOString():null,procedure_type:form.procedure_type||'hair_transplant',total_amount:total,deposit_amount:deposit,planned_grafts:form.planned_grafts?Number(form.planned_grafts):null,extractor_doctor_id:form.extractor_doctor_id||null,opening_doctor_ids:form.opening_doctor_ids||[],opening_doctor_names:form.opening_doctor_names||null,implant_doctor_name:form.implant_doctor_name||null,chronic_disease:!!form.chronic_disease,chronic_disease_details:form.chronic_disease?form.chronic_disease_details||null:null,transplant_team:form.transplant_team||null,lab_remarks:form.lab_remarks||{},notes:form.notes||null,created_by:profile.id};
   // التحويل من موعد لا ينشئ عملية ثانية إذا سبق إنشاء العملية ثم تعطل جزء تابع لها.
   let existingOperation:any=null;
   if(form.appointment_id){
    const existing=await supabase.from('operations').select('id').eq('appointment_id',form.appointment_id).limit(1).maybeSingle();
    if(existing.error){setError('تعذر التحقق من وجود عملية مرتبطة بالموعد: '+existing.error.message);return;}
    existingOperation=existing.data;
   }
   const op=existingOperation
    ? await supabase.from('operations').update(operationPayload).eq('id',existingOperation.id).select('id').single()
    : await supabase.from('operations').insert(operationPayload).select('id').single();
   if(op.error){setError('فشل حفظ العملية في جدول operations: '+op.error.message);return;}
   const operationId=op.data.id;
   const warnings=[];
   if(form.phone||form.national_id){
    const privateExisting=await supabase.from('operation_private_details').select('id').eq('operation_id',operationId).limit(1).maybeSingle();
    if(privateExisting.error)warnings.push('قراءة بيانات التواصل: '+privateExisting.error.message);
    else{
     const privatePayload={phone:form.phone||null,national_id:form.national_id||null};
     const priv=privateExisting.data
      ? await supabase.from('operation_private_details').update(privatePayload).eq('id',privateExisting.data.id)
      : await supabase.from('operation_private_details').insert({operation_id:operationId,organization_id:org,branch_id:operationBranchId,...privatePayload});
     if(priv.error)warnings.push('بيانات التواصل: '+priv.error.message);
    }
   }
   if(deposit>0){
    const existingDeposit=await supabase.from('financial_transactions').select('id').eq('operation_id',operationId).eq('direction','income').limit(1).maybeSingle();
    if(existingDeposit.error)warnings.push('التحقق من المقدم المالي: '+existingDeposit.error.message);
    else if(existingDeposit.data){
     const fin=await supabase.from('financial_transactions').update({amount:deposit,payment_method:form.deposit_payment_method||'cash',description:`مقدم عملية زراعة - ${patient.full_name}`}).eq('id',existingDeposit.data.id);
     if(fin.error)warnings.push('تحديث المقدم ماليًا: '+fin.error.message);
    }else{
     const fin=await supabase.from('financial_transactions').insert({organization_id:org,branch_id:operationBranchId,direction:'income',description:`مقدم عملية زراعة - ${patient.full_name}`,amount:deposit,payment_method:form.deposit_payment_method||'cash',patient_id:patient.id,operation_id:operationId,created_by:profile.id});
     if(fin.error)warnings.push('تسجيل المقدم ماليًا: '+fin.error.message);
    }
   }
   if(form.appointment_id){
    const ap=await supabase.from('appointments').update({flow:'converted_to_operation',converted_to_operation:true}).eq('id',form.appointment_id);
    if(ap.error)warnings.push('تحديث حالة الموعد: '+ap.error.message);
   }

   const labNames=['HBV','H.W','HIV','CBC','INR'];
   const labs=operationStep===1?[]:labNames.filter(test_name=>form.lab_selected?.[test_name]!==false);
   if(labs.length){
    const existingLabs=await supabase.from('operation_labs').select('test_name').eq('operation_id',operationId);
    if(existingLabs.error)warnings.push('التحقق من التحاليل: '+existingLabs.error.message);
    else{
     const existingNames=new Set((existingLabs.data||[]).map((x:Row)=>x.test_name));
     const missingLabs=labs.filter(test_name=>!existingNames.has(test_name));
     if(missingLabs.length){
      const l=await supabase.from('operation_labs').insert(missingLabs.map(test_name=>({organization_id:org,branch_id:operationBranchId,operation_id:operationId,test_name,required:true,remarks:form.lab_remarks?.[test_name]||null})));
      if(l.error)warnings.push('تسجيل التحاليل: '+l.error.message);
     }
    }
   }
   // العملية أصبحت محفوظة؛ منع الضغط مرة أخرى حتى لا تتكرر.
   if(warnings.length){
    setError(`تم حفظ العملية (رقمها: ${operationId})، لكن توجد خطوات لم تكتمل. يمكنك الضغط على إعادة المحاولة دون إنشاء عملية مكررة:
• ${warnings.join('\n• ')}`);
    await refresh();
    return;
   }
   setModal('');
   setError('');
   setSuccessMessage('تم حفظ العملية بنجاح.');
   await refresh();
  }catch(err:any){
   setError('حدث خطأ غير متوقع أثناء حفظ العملية: '+(err?.message||String(err)));
  }finally{setBusy(false);}
 }
 async function openOperationEdit(operation:Row){
  if(!supabase)return;
  setError('');
  setSelectedPatient(operation);
  setBusy(true);
  try{
   const labsResult=await supabase.from('operation_labs').select('*').eq('operation_id',operation.id);
   if(labsResult.error)throw new Error('تعذر تحميل تحاليل العملية: '+labsResult.error.message);
   const labs:Row[]=labsResult.data||[];
   const labNames=['HBV','H.W','HIV','CBC','INR'];
   const labSelected:Row={};
   const labRemarks:Row={};
   for(const test of labNames){
    const existing=labs.find((x:Row)=>x.test_name===test);
    labSelected[test]=!!existing&&existing.required!==false;
    labRemarks[test]=existing?.remarks||existing?.notes||'';
   }
   setForm({...operation,scheduled_at:operation.scheduled_at?asLocalInput(new Date(operation.scheduled_at)):'',booking_status:operation.booking_status||'confirmed',total_amount:operation.total_amount??'',planned_grafts:operation.planned_grafts??'',actual_grafts:operation.actual_grafts??'',extractor_doctor_id:operation.extractor_doctor_id||'',opening_doctor_names:operation.opening_doctor_names||'',implant_doctor_name:operation.implant_doctor_name||'',chronic_disease:!!operation.chronic_disease,chronic_disease_details:operation.chronic_disease_details||'',transplant_team:operation.transplant_team||'',notes:operation.notes||'',lab_selected:labSelected,lab_remarks:labRemarks});
   setModal('operation-edit');
  }catch(err:any){setError(err?.message||'تعذر فتح تعديل العملية.');}
  finally{setBusy(false);}
 }
 async function saveOperationEdit(e:any){
  e.preventDefault();
  if(!supabase||!selectedPatient?.id){setError('بيانات العملية غير مكتملة.');return;}
  const total=Number(form.total_amount||0);
  if(!Number.isFinite(total)||total<0){setError('أدخل إجمالي عملية صحيحًا.');return;}
  if(total>0&&total<Number(selectedPatient.deposit_amount||0)){setError('إجمالي العملية لا يمكن أن يكون أقل من المقدم المسجل.');return;}
  setBusy(true);setError('');
  try{
   const bookingStatus=form.booking_status||selectedPatient.booking_status||'confirmed';
   const payload={
    scheduled_at:form.scheduled_at?new Date(form.scheduled_at).toISOString():null,
    booking_status:bookingStatus,
    previous_scheduled_at:bookingStatus==='postponed'?(selectedPatient.scheduled_at||null):(selectedPatient.previous_scheduled_at||null),
    postponed_to:bookingStatus==='postponed'?(form.scheduled_at?new Date(form.scheduled_at).toISOString():selectedPatient.postponed_to||null):null,
    procedure_type:form.procedure_type||'hair_transplant',
    total_amount:total,
    planned_grafts:form.planned_grafts===''||form.planned_grafts==null?null:Number(form.planned_grafts),
    actual_grafts:form.actual_grafts===''||form.actual_grafts==null?null:Number(form.actual_grafts),
    extractor_doctor_id:form.extractor_doctor_id||null,
    opening_doctor_names:form.opening_doctor_names||null,
    implant_doctor_name:form.implant_doctor_name||null,
    chronic_disease:!!form.chronic_disease,
    chronic_disease_details:form.chronic_disease?form.chronic_disease_details||null:null,
    transplant_team:form.transplant_team||null,
    notes:form.notes||null,
   };
   const result=await supabase.from('operations').update(payload).eq('id',selectedPatient.id).select('*').single();
   if(result.error){setError('تعذر تعديل العملية: '+result.error.message);return;}
   const labNames=['HBV','H.W','HIV','CBC','INR'];
   const existingLabsResult=await supabase.from('operation_labs').select('*').eq('operation_id',selectedPatient.id);
   if(existingLabsResult.error){setError('تم حفظ بيانات العملية، لكن تعذر تحديث التحاليل: '+existingLabsResult.error.message);return;}
   const existingLabs:Row[]=existingLabsResult.data||[];
   for(const testName of labNames){
    const checked=!!form.lab_selected?.[testName];
    const existing=existingLabs.find((lab:Row)=>lab.test_name===testName);
    const labPayload={required:checked,remarks:form.lab_remarks?.[testName]||null};
    if(existing){
     const labUpdate=await supabase.from('operation_labs').update(labPayload).eq('id',existing.id);
     if(labUpdate.error){setError('تم حفظ بيانات العملية، لكن تعذر تحديث تحليل '+testName+': '+labUpdate.error.message);return;}
    }else if(checked){
     const labInsert=await supabase.from('operation_labs').insert({organization_id:org,branch_id:result.data.branch_id,operation_id:selectedPatient.id,test_name:testName,...labPayload});
     if(labInsert.error){setError('تم حفظ بيانات العملية، لكن تعذر إضافة تحليل '+testName+': '+labInsert.error.message);return;}
    }
   }
   setSelectedPatient(result.data);
   setModal('operation-details');
   await refresh();
  }catch(err:any){setError('حدث خطأ أثناء تعديل العملية: '+(err?.message||String(err)));}
  finally{setBusy(false);}
 }
 async function addOperationPayment(e:any){
  e.preventDefault();if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل دفعة.');return;}if(!supabase||!form.operation_id)return;
  const amount=Number(form.amount||0);if(!Number.isFinite(amount)||amount<=0){setError('أدخل قيمة دفعة صحيحة.');return;}
  setBusy(true);setError('');
  const result=await supabase.rpc('record_operation_payment',{p_operation_id:form.operation_id,p_amount:amount,p_payment_method:form.payment_method||'cash',p_paid_at:form.paid_at?new Date(form.paid_at).toISOString():new Date().toISOString()});
  if(result.error){setError('تعذر تسجيل الدفعة: '+result.error.message);setBusy(false);return;}
  const patientForReturn=patients.find((p:Row)=>p.id===(selectedPatient?.patient_id||form.patient_id));
  setModal('');setBusy(false);await refresh();
  if(patientForReturn){await showPatientDetails(patientForReturn);setPatientTab('finance');}
 }
 async function rescheduleOperation(e:any){e.preventDefault();if(!supabase||!selectedPatient||!form.scheduled_at)return;setBusy(true);const next=new Date(form.scheduled_at).toISOString();const r=await supabase.from('operations').update({previous_scheduled_at:selectedPatient.scheduled_at,scheduled_at:next,postponed_to:next,booking_status:'confirmed'}).eq('id',selectedPatient.id).select('*').single();if(r.error)setError('تعذر تحديد الموعد الجديد: '+r.error.message);else{setSelectedPatient(r.data);setModal('operation-details');await refresh();}setBusy(false);}
 async function addFinance(e:any){e.preventDefault();if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل حركة مالية.');return;}if(!supabase||!org||!branchId)return;const r=await supabase.from('financial_transactions').insert({organization_id:org,branch_id:branchId,direction:form.direction,description:form.description,expense_category:form.direction==='expense'?(form.expense_category||'other'):null,amount:Number(form.amount),payment_method:form.payment_method,paid_at:form.paid_at?new Date(form.paid_at).toISOString():new Date().toISOString(),patient_id:form.patient_id||null,created_by:profile.id}).select('id').single();if(r.error)setError(r.error.message);else{const n=await supabase.from('finance_notifications').insert({organization_id:org,branch_id:branchId,transaction_id:r.data.id,event_type:form.direction,message:`تم تسجيل ${form.direction==='income'?'إيراد':'مصروف'} بقيمة ${Number(form.amount||0)} بواسطة ${profile.full_name||profile.email||'مستخدم'}`,created_by:profile.id});if(n.error)setError('تم تسجيل الحركة ولكن تعذر إنشاء إشعار: '+n.error.message);setModal('');await refresh();}}
 async function addEmployeeAdvance(e:any){e.preventDefault();if(!supabase||!org||branchId==='__all__')return;const amount=Number(form.amount||0);if(!form.employee_id||amount<=0){setError('اختر الموظف وأدخل قيمة سلفة صحيحة.');return;}setBusy(true);setError('');const r=await supabase.rpc('record_employee_advance',{p_employee_id:form.employee_id,p_branch_id:branchId,p_amount:amount,p_advance_date:form.advance_date?new Date(form.advance_date).toISOString():new Date().toISOString(),p_notes:form.notes||null});if(r.error)setError('تعذر تسجيل السلفة: '+r.error.message);else{setModal('');await refresh();}setBusy(false);}
 async function addAdvancePayment(e:any){e.preventDefault();if(!supabase||!org||branchId==='__all__')return;const amount=Number(form.amount||0);if(!form.advance_id||amount<=0){setError('أدخل قيمة سداد صحيحة.');return;}setBusy(true);setError('');const r=await supabase.rpc('record_employee_advance_payment',{p_advance_id:form.advance_id,p_amount:amount,p_payment_method:form.payment_method||'cash',p_paid_at:form.paid_at?new Date(form.paid_at).toISOString():new Date().toISOString()});if(r.error)setError('تعذر تسجيل السداد: '+r.error.message);else{setModal('');await refresh();}setBusy(false);}
 async function addSchedule(e:any){e.preventDefault();if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل إضافة جدول.');return;}if(!supabase||!org||!branchId)return;const r=await supabase.from('staff_schedules').insert({organization_id:org,branch_id:branchId,staff_profile_id:form.staff_profile_id,weekday:Number(form.weekday),schedule_date:form.schedule_date||null,start_time:form.start_time||'09:00',end_time:form.end_time||'17:00',active:true,title:form.title||null});if(r.error)setError(r.error.message);else{setModal('');await refresh();}}
 async function saveUserPermissions(e:any){e.preventDefault();if(!supabase||!isAdmin||!selectedPatient)return;if(!editUserBranchIds.length){setError('اختار فرعًا واحدًا على الأقل للمستخدم.');return;}setBusy(true);const r=await supabase.from('profiles').update({branch_id:editUserBranchIds[0],permissions:{...(selectedPatient.permissions||{}),modules:Array.isArray(form.permissions?.modules)?form.permissions.modules:[]}}).eq('id',selectedPatient.id);if(r.error){setError(r.error.message);setBusy(false);return;}const del=await supabase.from('user_branch_access').delete().eq('user_id',selectedPatient.id);if(del.error){setError('تم تحديث صلاحيات الأقسام لكن تعذر تحديث الفروع: '+del.error.message);setBusy(false);return;}const ins=await supabase.from('user_branch_access').insert(editUserBranchIds.map(branch_id=>({user_id:selectedPatient.id,organization_id:org,branch_id})));if(ins.error){setError('تم تحديث صلاحيات الأقسام لكن تعذر حفظ الفروع: '+ins.error.message);setBusy(false);return;}setModal('');await refresh();setBusy(false);}
 async function getAdminAccessToken(){if(!supabase)return null;let current=await supabase.auth.getSession();let session=current.data.session;if(!session)return null;const exp=session.expires_at||0;if(exp*1000<Date.now()+60000){const refreshed=await supabase.auth.refreshSession();if(refreshed.error||!refreshed.data.session)return null;session=refreshed.data.session;}return session.access_token;}
 async function adminUsersRequest(method:'POST'|'PUT',body:any){let token=await getAdminAccessToken();if(!token)return {response:null,result:{error:'انتهت جلسة الدخول. سجل الدخول مرة أخرى وحاول.'}};let response=await fetch('/api/admin/users',{method,headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify(body)});let result=await response.json();if(response.status===401){token=await getAdminAccessToken();if(token){response=await fetch('/api/admin/users',{method,headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify(body)});result=await response.json();}}return {response,result};}
 async function saveUserEdit(e:any){e.preventDefault();if(!supabase||!isAdmin||!selectedPatient)return;setBusy(true);const {response,result}=await adminUsersRequest('PUT',{...form,user_id:selectedPatient.id,branch_ids:form.branch_ids,active:form.active});if(!response){setError(result.error||'تعذر التحقق من الجلسة');setBusy(false);return;}if(!response.ok){setError(result.error||'فشل تحديث المستخدم');setBusy(false);return;}setModal('');setBusy(false);await refresh();}
 async function saveUser(e:any){e.preventDefault();if(!supabase||!isAdmin){setError('Admin فقط');return;}if(!Array.isArray(form.branch_ids)||form.branch_ids.length===0){setError('اختار فرعًا واحدًا على الأقل للمستخدم');return;}setBusy(true);const {response,result}=await adminUsersRequest('POST',form);if(!response){setError(result.error||'تعذر التحقق من الجلسة');setBusy(false);return;}if(!response.ok){const diagnostic=result.diagnostic?`\nDiagnostic: ${typeof result.diagnostic==='string'?result.diagnostic:JSON.stringify(result.diagnostic)}`:'';setError((result.error||'فشل إنشاء المستخدم')+diagnostic);setBusy(false);return;}setModal('');await refresh();setBusy(false);}

 async function savePatientEdit(e:any){e.preventDefault();if(!supabase||!selectedPatient)return;const updated=await supabase.from('patients').update({full_name:String(form.full_name||'').trim(),age:form.date_of_birth?null:(form.age?Number(form.age):null),date_of_birth:form.date_of_birth||null,gender:form.gender||null,acquisition_source:form.acquisition_source||null,notes:form.notes||null}).eq('id',selectedPatient.id);if(updated.error){setError(updated.error.message);return;}if(patientPrivate){const pr=await supabase.from('patient_private_details').update({phone:form.phone||null,national_id:form.national_id||null,address:form.address||null}).eq('patient_id',selectedPatient.id);if(pr.error){setError(pr.error.message);return;}}else if(form.phone||form.national_id||form.address){const pr=await supabase.from('patient_private_details').insert({patient_id:selectedPatient.id,organization_id:org,branch_id:selectedPatient.branch_id||branchId,phone:form.phone||null,national_id:form.national_id||null,address:form.address||null});if(pr.error){setError(pr.error.message);return;}}setModal('');await refresh();}
 async function showPatientDetails(p:Row){
  setSelectedPatient(p);setModal('patient-details');setPatientTab('overview');setPatientPrivate(null);setPatientImages([]);setPatientVisits([]);setPatientAppointments([]);setPatientOperations([]);setPatientTransactions([]);
  if(!supabase)return;
  const canSeeFinance=['admin','finance','reception'].includes(profile?.role);
  // Appointments and booking are Reception-only. Doctors get clinical visit history,
  // not appointment or booking records.
  const appointmentRequest=profile?.role==='doctor'
   ? Promise.resolve({data:[],error:null})
   : supabase.from('appointments').select('*').eq('patient_id',p.id).order('scheduled_at',{ascending:false});
  const requests:any[]=[
   supabase.from('patient_images').select('*').eq('patient_id',p.id).order('captured_at',{ascending:false}),
   supabase.from('visits').select('*').eq('patient_id',p.id).order('visited_at',{ascending:false}),
   appointmentRequest,
   (['admin','reception','finance'].includes(profile?.role)?supabase.from('operations').select('*').eq('patient_id',p.id).order('scheduled_at',{ascending:false}):supabase.from('operations_clinical').select('*').eq('patient_id',p.id).order('scheduled_at',{ascending:false})),
  ];
  if(['admin','reception'].includes(profile?.role))requests.push(supabase.from('patient_private_details').select('*').eq('patient_id',p.id).maybeSingle());
  if(canSeeFinance)requests.push(supabase.from('financial_transactions').select('*').eq('patient_id',p.id).order('paid_at',{ascending:false}));
  const results=await Promise.all(requests);const imageResult=results[0];const visitResult=results[1];const appointmentResult=results[2];const operationResult=results[3];
  setPatientVisits(visitResult.data||[]);setPatientAppointments(appointmentResult.data||[]);setPatientOperations(operationResult.data||[]);
  let idx=4;if(['admin','reception'].includes(profile?.role)){setPatientPrivate(results[idx]?.data||null);idx++;}if(canSeeFinance)setPatientTransactions(results[idx]?.data||[]);
  const signed=await Promise.all((imageResult.data||[]).map(async (i:Row)=>{const result=await supabase!.storage.from('clinic-patient-images').createSignedUrl(i.storage_path,3600);return {...i,url:result.data?.signedUrl||''};}));
  setPatientImages(signed);
 }
 async function openPatientFileFromRecord(record:Row){
  if(!supabase||!profile)return;
  setError('');
  let patient:Row|undefined=record.patient_id?patients.find((p:Row)=>p.id===record.patient_id):undefined;
  if(record.patient_id&&!patient){
   const byId=await supabase.from('patients').select('*').eq('id',record.patient_id).maybeSingle();
   if(byId.error){setError('تعذر تحميل ملف العميل: '+byId.error.message);return;}
   patient=byId.data||undefined;
  }
  if(!patient){
   const name=String(record.patient_name||'').trim();
   if(!name){setError('لا يوجد ملف عميل مرتبط بهذا السجل حتى الآن.');return;}
   let q=supabase.from('patients').select('*').eq('organization_id',record.organization_id||org).eq('branch_id',record.branch_id||branchId).ilike('full_name',name).limit(2);
   const match=await q;
   if(match.error){setError('تعذر البحث عن ملف العميل: '+match.error.message);return;}
   if((match.data||[]).length>1){setError('يوجد أكثر من عميل بنفس الاسم. يجب ربط الموعد بملف العميل الصحيح أولاً.');return;}
   patient=match.data?.[0];
  }
  if(!patient){setError('لا يوجد ملف عميل مرتبط بهذا الموعد. إذا كان الموعد جديدًا، افتح الملف بعد تسجيل دخول العميل عند الدكتور.');return;}
  if(isAdmin&&branchId==='__all__'&&patient.branch_id)setBranchId(patient.branch_id);
  await showPatientDetails(patient);
 }
 async function savePatientVisit(e:any){e.preventDefault();if(!supabase||!selectedPatient||!org)return;setBusy(true);const result=await supabase.from('visits').insert({organization_id:org,branch_id:selectedPatient.branch_id||branchId,patient_id:selectedPatient.id,doctor_id:profile?.role==='doctor'?profile.id:null,visited_at:form.visited_at?new Date(form.visited_at).toISOString():new Date().toISOString(),complaint:form.complaint||null,diagnosis:form.diagnosis||null,examination:form.examination||null,treatment_plan:form.treatment_plan||null,prescription:form.prescription||null,notes:form.notes||null,created_by:profile?.id});if(result.error){setError(result.error.message);setBusy(false);return;}setBusy(false);setModal('patient-details');await showPatientDetails(selectedPatient);}
async function uploadImage(e: React.ChangeEvent<HTMLInputElement>) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';

  if(!files.length||!supabase||!selectedPatient||!org||!branchId)return;

  const imageBranchId=selectedPatient.branch_id||branchId;
  const uploadedPaths:string[]=[];
  const failures:string[]=[];
  let successCount=0;
  setBusy(true);
  setError('');
  setUploadProgress(`جاري تجهيز ${files.length} صورة للرفع...`);

  try{
   for(let index=0;index<files.length;index++){
    const file=files[index];
    setUploadProgress(`جاري رفع الصورة ${index+1} من ${files.length}: ${file.name}`);
    try{
     if(!file.type.startsWith('image/')){
      failures.push(`${file.name}: الملف ليس صورة`);
      continue;
     }
     const watermarked=await watermarkFile(file);
     const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
     const path=`${org}/${imageBranchId}/${selectedPatient.id}/${Date.now()}-${index}-${safeName}`;
     const up=await supabase.storage.from('clinic-patient-images').upload(path,watermarked,{contentType:watermarked.type||file.type||'image/jpeg'});
     if(up.error)throw new Error(up.error.message);

     uploadedPaths.push(path);
     const record=await supabase.from('patient_images').insert({
      organization_id:org,
      branch_id:imageBranchId,
      patient_id:selectedPatient.id,
      storage_path:path,
      captured_at:new Date().toISOString(),
      category:form.upload_category||'clinical',
      uploaded_by:profile.id,
      watermark_applied:true
     });
     if(record.error){
      await supabase.storage.from('clinic-patient-images').remove([path]);
      uploadedPaths.pop();
      throw new Error(record.error.message);
     }
     successCount++;
    }catch(err:any){
     failures.push(`${file.name}: ${err?.message||'تعذر رفع الصورة'}`);
    }
   }

   if(successCount>0)await showPatientDetails(selectedPatient);
   if(failures.length){
    setError(`تم رفع ${successCount} من ${files.length} صورة. تعذر رفع: ${failures.join(' | ')}`);
   }else{
    setError('');
   }
  }catch(err:any){
   setError(`حدث خطأ أثناء رفع الصور: ${err?.message||'خطأ غير معروف'}`);
  }finally{
   setBusy(false);
   setUploadProgress('');
  }
 }
  async function backupRequest(url:string,token:string,init?:RequestInit){
   const response=await fetch(url,{...init,headers:{...(init?.headers||{}),Authorization:`Bearer ${token}`}});
   if(!response.ok){let message='حدث خطأ في عملية النسخ الاحتياطي.';try{const body=await response.json();message=body.error||message;}catch{}throw new Error(message);}
   return response;
  }
  async function handleBackup(){
   if(!isAdmin||backupBusy||restoreBusy||!supabase)return;
   setBackupBusy(true);setBackupStatus('جاري تجهيز النسخة الاحتياطية…');setError('');
   try{
    const {data:{session}}=await supabase.auth.getSession();
    if(!session?.access_token)throw new Error('جلسة الدخول انتهت. سجل الدخول مرة أخرى.');
    const token=session.access_token;
    const infoResponse=await backupRequest('/api/admin/backup?mode=info',token);
    const info=await infoResponse.json();
    if(info.format!=='hair-clinic-os-full-backup'||!info.organization_id||!Array.isArray(info.tables))throw new Error('استجابة معلومات النسخ الاحتياطي غير صالحة.');

    const entries:{name:string;data:Uint8Array}[]=[];
    const tableCounts:Record<string,number>={};
    for(const table of info.tables as string[]){
     let offset=0;const all:any[]=[];
     while(true){
      setBackupStatus(`نسخ بيانات ${table}… (${all.length} سجل)`);
      const r=await backupRequest(`/api/admin/backup?mode=table&table=${encodeURIComponent(table)}&offset=${offset}&limit=20`,token);
      const page=await r.json();
      if(page.warning||page.error)throw new Error(page.warning||page.error||`تعذر نسخ جدول ${table}.`);
      all.push(...(page.rows||[]));
      if(page.next_offset===null||page.next_offset===undefined)break;
      if(page.next_offset<=offset)throw new Error(`توقف ترقيم صفحات جدول ${table} بشكل غير صحيح.`);
      offset=page.next_offset;
     }
     tableCounts[table]=all.length;
     entries.push({name:`database/${table}.json`,data:jsonBytes(all)});
    }

    const authUsers:any[]=[];let authPage=1;
    while(true){
     const r=await backupRequest(`/api/admin/backup?mode=auth-users&page=${authPage}`,token);
     const page=await r.json();authUsers.push(...(page.users||[]));
     if(!page.next_page)break;
     if(page.next_page<=authPage)throw new Error('تعذر إكمال صفحات حسابات المستخدمين.');
     authPage=page.next_page;
    }
    entries.push({name:'auth/users.json',data:jsonBytes(authUsers)});

    // Discover files stored below the organization folder in every bucket.
    const filesByKey=new Map<string,{bucket:string;path:string;contentType:string;size:number}>();
    const queue:{bucket:string;prefix:string}[]=[];
    for(const bucket of info.buckets||[])queue.push({bucket:bucket.id,prefix:info.organization_id});
    const visitedPrefixes=new Set<string>();
    while(queue.length){
     const current=queue.shift()!;const prefixKey=`${current.bucket}\u0000${current.prefix}`;
     if(visitedPrefixes.has(prefixKey))continue;visitedPrefixes.add(prefixKey);
     let offset=0;
     while(true){
      const qs=new URLSearchParams({mode:'storage',bucket:current.bucket,prefix:current.prefix,offset:String(offset)});
      const r=await backupRequest(`/api/admin/backup?${qs.toString()}`,token);const page=await r.json();
      if(!Array.isArray(page.entries))throw new Error(`تعذر فحص مجلد التخزين ${current.prefix}.`);
      for(const item of page.entries){
       const path=`${current.prefix}/${item.name}`;
       if(item.id==null&&!item.metadata){queue.push({bucket:current.bucket,prefix:path});}
       else{
        const key=`${current.bucket}\u0000${path}`;
        filesByKey.set(key,{bucket:current.bucket,path,contentType:item.metadata?.mimetype||'application/octet-stream',size:Number(item.metadata?.size||0)});
       }
      }
      if(page.next_offset===null||page.next_offset===undefined)break;
      if(page.next_offset<=offset)throw new Error(`توقف فحص ملفات التخزين في ${current.prefix}.`);
      offset=page.next_offset;
     }
    }

    // Also include every image path referenced by patient_images, even if it uses a legacy path.
    const referencedPaths:string[]=[];let referenceOffset=0;
    while(true){
     const qs=new URLSearchParams({mode:'storage-paths',offset:String(referenceOffset),limit:'500'});
     const r=await backupRequest(`/api/admin/backup?${qs.toString()}`,token);const page=await r.json();
     if(!Array.isArray(page.paths))throw new Error(page.error||'تعذر قراءة مسارات صور المرضى.');
     referencedPaths.push(...page.paths);
     if(page.next_offset===null||page.next_offset===undefined)break;
     if(page.next_offset<=referenceOffset)throw new Error('توقف ترقيم مسارات صور المرضى بشكل غير صحيح.');
     referenceOffset=page.next_offset;
    }
    for(const path of referencedPaths){
     const key=`clinic-patient-images\u0000${path}`;
     if(!filesByKey.has(key))filesByKey.set(key,{bucket:'clinic-patient-images',path,contentType:'application/octet-stream',size:0});
    }

    const storageFiles:{bucket:string;path:string;contentType:string;size:number;downloaded_size:number;archive_path:string}[]=[];
    const fileList=[...filesByKey.values()];let fileIndex=0;
    for(const file of fileList){
     fileIndex++;setBackupStatus(`تنزيل صور المرضى والملفات فعلياً… ${fileIndex}/${fileList.length}`);
     const qs=new URLSearchParams({mode:'file-url',bucket:file.bucket,path:file.path});
     const signedResponse=await backupRequest(`/api/admin/backup?${qs.toString()}`,token);
     const signed=await signedResponse.json();
     if(!signed.url)throw new Error(`لم يتم إنشاء رابط تنزيل للملف: ${file.path}`);
     const fileResponse=await fetch(signed.url);
     if(!fileResponse.ok)throw new Error(`تعذر تنزيل الملف ${file.path} (HTTP ${fileResponse.status}).`);
     const responseType=fileResponse.headers.get('content-type')||file.contentType;
     const bytes=new Uint8Array(await fileResponse.arrayBuffer());
     if(file.size>0&&bytes.byteLength!==file.size)throw new Error(`حجم الملف بعد التنزيل غير مطابق: ${file.path} (المتوقع ${file.size}، تم تنزيل ${bytes.byteLength}).`);
     const archivePath=`storage/${file.bucket}/${file.path}`;
     entries.push({name:archivePath,data:bytes});
     storageFiles.push({...file,contentType:responseType,size:file.size||bytes.byteLength,downloaded_size:bytes.byteLength,archive_path:archivePath});
    }

    const archivedKeys=new Set(storageFiles.map(file=>`${file.bucket}\u0000${file.path}`));
    const missingReferenced=referencedPaths.filter(path=>!archivedKeys.has(`clinic-patient-images\u0000${path}`));
    if(missingReferenced.length)throw new Error(`هناك ${missingReferenced.length} صورة مرتبطة بملفات المرضى لم تدخل النسخة الاحتياطية.`);

    const migrationNames=['0001_core_schema.sql','0002_appointment_fields.sql','0003_clinic_workflows.sql','0004_operation_privacy_and_users.sql','0005_role_permissions.sql','0006_opening_doctor_names.sql','0006_strict_appointment_flow.sql','0007_permanent_delete_support.sql','0008_date_based_staff_schedule.sql','0009_multi_branch_realtime_permissions.sql','0010_doctor_dashboard_expense_categories.sql','0011_clinic_os_v2_features.sql','0012_image_manager_and_notifications.sql','0013_v2_reception_notifications_and_service_catalog.sql','0014_doctor_clinical_read_only.sql','0015_doctor_clinical_access_repair.sql','0016_patient_autofill_and_free_services.sql','0016_reception_limited_finance_and_operation_details.sql','0017_doctor_multi_role_dashboard.sql'];
    const includedMigrations:string[]=[];
    for(const name of migrationNames){const r=await fetch(`/backup-schema/migrations/${name}`);if(r.ok){entries.push({name:`schema/migrations/${name}`,data:new Uint8Array(await r.arrayBuffer())});includedMigrations.push(name);}}
    const schemaGuide=await fetch('/backup-schema/RESTORE-INSTRUCTIONS.txt');
    if(schemaGuide.ok)entries.push({name:'schema/RESTORE-INSTRUCTIONS.txt',data:new Uint8Array(await schemaGuide.arrayBuffer())});

    const manifest={
     ...info,version:3,backup_format:'zip-store-v3',created_at:new Date().toISOString(),
     table_names:info.tables,table_counts:tableCounts,storage_files:storageFiles,
     auth_users_count:authUsers.length,patient_image_references_count:referencedPaths.length,
     patient_image_unique_paths_count:new Set(referencedPaths).size,
     schema_migrations:includedMigrations,warnings:[],
     important_notes:[
      'تتضمن النسخة بيانات جداول المؤسسة وجميع الملفات التي تم العثور عليها داخل مجلد المؤسسة في Storage.',
      'تتضمن النسخة أيضاً كل مسارات الصور المسجلة في patient_images حتى لو كانت محفوظة بمسار قديم خارج مجلد المؤسسة.',
      'كل ملف مدرج في storage_files تم تنزيل محتواه الفعلي وإضافته إلى ZIP، وتم التحقق من الحجم عند توفره.',
      'كلمات مرور المستخدمين لا يمكن تصديرها من Supabase؛ عند الاستعادة يجب إعادة تعيين كلمات المرور.',
      'استعادة قاعدة البيانات تتطلب تطبيق مخطط الجداول وملفات migrations المرفقة أولاً.'
     ]
    };
    entries.unshift({name:'backup-manifest.json',data:jsonBytes(manifest)});
    setBackupStatus('جاري إنشاء ملف ZIP والتحقق من محتوياته…');
    const blob=createZip(entries);
    if(blob.size<=0)throw new Error('ملف النسخة الاحتياطية الناتج فارغ.');
    const objectUrl=URL.createObjectURL(blob);const link=document.createElement('a');
    link.href=objectUrl;link.download=`HairClinic-Full-Backup-${new Date().toISOString().replace(/[:.]/g,'-')}.zip`;
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
    setBackupStatus(`اكتمل النسخ الاحتياطي: ${Object.values(tableCounts).reduce((a,b)=>a+b,0)} سجل، و${storageFiles.length} ملف تم تنزيل محتواه الفعلي، منها ${referencedPaths.length} مرجع صورة في ملفات المرضى.`);
   }catch(err:any){setError(err?.message||'فشل إنشاء النسخة الاحتياطية.');setBackupStatus('');}
   finally{setBackupBusy(false);}
  }
  async function handleRestoreFile(event:any){
   const file=event.target.files?.[0] as File|undefined;event.target.value='';
   if(!file||!isAdmin||!supabase||backupBusy||restoreBusy)return;
   if(!window.confirm('تحذير: استعادة النسخة ستضيف أو تحدّث سجلات العيادة وترفع الملفات إلى Supabase. لا تبدأ إلا بعد التأكد من وجود نسخة احتياطية من البيانات الحالية. هل تريد المتابعة؟'))return;
   setRestoreBusy(true);setBackupStatus('جاري فحص ملف النسخة…');setError('');
   try{
    const files=await readZip(file);const manifestBytes=files.get('backup-manifest.json');if(!manifestBytes)throw new Error('ملف النسخة لا يحتوي على backup-manifest.json.');
    const manifest=parseJson<any>(manifestBytes);if(manifest.format!=='hair-clinic-os-full-backup'||!['zip-store-v2','zip-store-v3'].includes(manifest.backup_format))throw new Error('صيغة النسخة غير معروفة أو غير مدعومة.');
    const authUsersBytes=files.get('auth/users.json');const authUsers=authUsersBytes?parseJson<any[]>(authUsersBytes):[];
    const {data:{session}}=await supabase.auth.getSession();if(!session?.access_token)throw new Error('جلسة الدخول انتهت. سجل الدخول مرة أخرى.');const token=session.access_token;
    const prepare=await backupRequest('/api/admin/restore',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'prepare-users',users:authUsers,backup_admin_id:manifest.created_by})});const prepared=await prepare.json();const userMap=prepared.user_map||{};
    const order=['organizations','branches','profiles','patients','patient_private_details','appointments','appointment_private_details','visits','operations','operation_private_details','operation_labs','operation_team_assignments','staff_schedules','clinic_services','patient_images','financial_transactions','audit_events','finance_notifications','user_branch_access'];
    for(const table of order){
     const data=files.get(`database/${table}.json`);if(!data)continue;const rows=parseJson<any[]>(data);
     for(let i=0;i<rows.length;i+=20){setBackupStatus(`استعادة جدول ${table}… ${Math.min(i+20,rows.length)}/${rows.length}`);await backupRequest('/api/admin/restore',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'upsert',table,rows:rows.slice(i,i+20),user_map:userMap,organization_id:manifest.organization_id})});}
    }
    const storageFiles=manifest.storage_files||[];
    for(let i=0;i<storageFiles.length;i++){
     const item=storageFiles[i];const archivePath=`storage/${item.bucket}/${item.path}`;const bytes=files.get(archivePath);if(!bytes)throw new Error(`الملف غير موجود داخل النسخة: ${item.path}`);
     setBackupStatus(`استعادة الصور والمرفقات… ${i+1}/${storageFiles.length}`);
     const signed=await backupRequest('/api/admin/restore',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'storage-url',bucket:item.bucket,path:item.path,bucket_meta:(manifest.buckets||[]).find((b:any)=>b.id===item.bucket)||{}})});const upload=await signed.json();
    const result=await supabase.storage.from(item.bucket).uploadToSignedUrl(upload.path,upload.token,new Blob([new Uint8Array(bytes).buffer as ArrayBuffer],{type:item.contentType||'application/octet-stream'}),{upsert:true,contentType:item.contentType||'application/octet-stream'});
     if(result.error)throw new Error(`تعذر استعادة الملف ${item.path}: ${result.error.message}`);
    }
    setBackupStatus(`اكتملت الاستعادة. تم إنشاء ${prepared.created_users?.length||0} حساب مستخدم جديد بكلمات مرور مؤقتة غير معروفة؛ يجب إعادة تعيين كلمات المرور من شاشة الدخول.`);
    alert('تمت استعادة البيانات والملفات. يجب على المستخدمين إعادة تعيين كلمات المرور إذا تمت الاستعادة إلى مشروع Supabase جديد.');
   }catch(err:any){setError(err?.message||'فشلت استعادة النسخة الاحتياطية.');setBackupStatus('');}
   finally{setRestoreBusy(false);}
  }
 const startOfWeek=(offset:number)=>{const now=new Date();const day=(now.getDay()+6)%7;now.setDate(now.getDate()-day+offset*7);now.setHours(0,0,0,0);return now;};
 const weekStart=startOfWeek(weekOffset);const weekEnd=new Date(weekStart);weekEnd.setDate(weekEnd.getDate()+7);
 const weekDates=Array.from({length:7},(_,i)=>{const d=new Date(weekStart);d.setDate(d.getDate()+i);return d;});
 const reportStart=new Date(weekStart);const reportEnd=new Date(weekEnd);if(reportPeriod==='day'){reportStart.setTime(new Date().setHours(0,0,0,0));reportStart.setDate(reportStart.getDate()+weekOffset);reportEnd.setTime(reportStart.getTime()+86400000);}else if(reportPeriod==='month'){reportStart.setTime(new Date().setHours(0,0,0,0));reportStart.setDate(1);reportStart.setMonth(reportStart.getMonth()+weekOffset);reportEnd.setTime(reportStart.getTime());reportEnd.setMonth(reportEnd.getMonth()+1);}const reportRows=rows.filter(r=>{const d=new Date(r.paid_at||r.created_at||0);return d>=reportStart&&d<reportEnd&&(r.financial_category||'standard')==='standard';});
 const reportVisibleRows=reportRows.filter((r:Row)=>reportDirection==='all'||r.direction===reportDirection);
 const detailIncome=reportVisibleRows.filter((r:Row)=>r.direction==='income').reduce((n:number,r:Row)=>n+Number(r.amount||0),0);const detailExpenses=reportVisibleRows.filter((r:Row)=>r.direction==='expense').reduce((n:number,r:Row)=>n+Number(r.amount||0),0);const detailIncomeCount=reportVisibleRows.filter((r:Row)=>r.direction==='income').length;const detailExpenseCount=reportVisibleRows.filter((r:Row)=>r.direction==='expense').length;const detailNet=detailIncome-detailExpenses;
 const reportIncome=reportRows.filter(r=>r.direction==='income').reduce((a,r)=>a+Number(r.amount||0),0);
 const reportExpenses=reportRows.filter(r=>r.direction==='expense').reduce((a,r)=>a+Number(r.amount||0),0);
 const reportIncomeCount=reportRows.filter(r=>r.direction==='income').length;
 const reportExpenseCount=reportRows.filter(r=>r.direction==='expense').length;
 const reportNet=reportIncome-reportExpenses;
 const reportPaymentSummary=Object.entries(paymentLabels).map(([method,label])=>{
  const income=reportVisibleRows.filter(r=>r.direction==='income'&&r.payment_method===method).reduce((sum,r)=>sum+Number(r.amount||0),0);
  const expenses=reportVisibleRows.filter(r=>r.direction==='expense'&&r.payment_method===method).reduce((sum,r)=>sum+Number(r.amount||0),0);
  return {method,label,income,expenses,net:income-expenses,
   incomeCount:reportVisibleRows.filter(r=>r.direction==='income'&&r.payment_method===method).length,
   expenseCount:reportVisibleRows.filter(r=>r.direction==='expense'&&r.payment_method===method).length};
 });
 const expenseCategoryLabels:Record<string,string>={supplies:'مستلزمات',salaries:'رواتب',operations:'تشغيل',maintenance:'صيانة',marketing:'تسويق',other:'أخرى'};
 const reportExpenseCategories=Object.entries(expenseCategoryLabels).map(([category,label])=>({
  category,label,
  amount:reportVisibleRows.filter(r=>r.direction==='expense'&&(r.expense_category||'other')===category).reduce((sum,r)=>sum+Number(r.amount||0),0),
  count:reportVisibleRows.filter(r=>r.direction==='expense'&&(r.expense_category||'other')===category).length
 })).filter(item=>item.count>0);
 return <div className="app-shell" dir="rtl"><input id="clinic-backup-restore-file" type="file" accept=".zip,application/zip" style={{display:'none'}} onChange={handleRestoreFile}/><aside className="side"><div className="logo-block"><img src="/hair-clinic-logo.jpg" alt="DHC Hair Experts"/><div><strong>HAIR CLINIC OS</strong><small>نظام إدارة العيادة</small></div></div><div className="nav-caption">القائمة الرئيسية</div><nav>{visibleNav.map(([key,icon,label])=><button key={key} className={moduleKey===key?'selected':''} onClick={()=>{setModuleKey(key);if(key==='appointments')setAppointmentSelectedDate(null);if(key==='operations')setOperationSelectedDate(null);setSearch('');setError('');}}><span className="nav-icon">{icon}</span><span>{label}</span></button>)}</nav><div className="sidebar-bottom">DHC HAIR EXPERTS<br/><span>Clinic Operations</span></div></aside>
 <main className="workspace"><header className="topbar"><div className="crumb">Hair Clinic OS <span>/</span> {currentModule}</div><div className="userbar"><small className={liveConnected?'live-status':'live-status offline'}>{liveConnected?'● مباشر':'○ جاري الاتصال'}</small>{isAdmin&&<><button type="button" className="row-action" onClick={handleBackup} disabled={backupBusy||restoreBusy}>{backupBusy?'جاري النسخ…':'⬇ Backup كامل'}</button><button type="button" className="row-action" onClick={()=>document.getElementById('clinic-backup-restore-file')?.click()} disabled={backupBusy||restoreBusy}>استعادة Backup</button></>}<select className="branch-select" value={branchId} disabled={!isAdmin&&userBranchIds.length<=1} onChange={e=>setBranchId(e.target.value)}>{isAdmin&&<option value="__all__">كل الفروع</option>}{branches.filter(b=>isAdmin||userBranchIds.includes(b.id)).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select><span className="user-dot">{(profile?.full_name||'م').slice(0,1)}</span><div><b>{profile?.full_name||'المستخدم'}</b><small>{profile?.role||'عضو فريق'}</small></div><button onClick={logout} className="logout-btn">تسجيل الخروج</button></div></header>
 <div className="page-area">{isAdmin&&backupStatus&&<div className="success" role="status" style={{marginBottom:12,padding:12,borderRadius:8,background:'#e8f5e9',color:'#1b5e20'}}>{backupStatus}</div>}<div className="heading-row"><div><h1>{currentModule}</h1><p>{branch?.name||(branchId==='__all__'?'كل الفروع':'اختر الفرع')} · بيانات تشغيلية متصلة بقاعدة البيانات</p></div>{moduleKey!=='home'&&moduleKey!=='reports'&&moduleKey!=='users'&&moduleKey!=='finance'&&moduleKey!=='patient_files'&&!(profile?.role==='doctor'&&moduleKey==='operations')&&<button className="add-btn" onClick={()=>{if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل إضافة سجل جديد.');return;}openModal(moduleKey==='patients'?'patient':moduleKey==='appointments'?'appointment':moduleKey==='operations'?'operation':moduleKey==='staff'?'schedule':'finance');if(String(moduleKey)==='finance')setForm({direction:'expense',payment_method:'cash',expense_category:'other'});if(moduleKey==='appointments'){setPatientSearch('');setForm({scheduled_at:`${dateKey(calendarSelected)}T09:00`,service:'كشف',fee:350});}if(moduleKey==='staff')setForm({schedule_date:dateKey(staffDate),weekday:String(staffDate.getDay()),start_time:'09:00',end_time:'17:00'});}}>{moduleKey==='patients'?'＋ فتح ملف مريض جديد':String(moduleKey)==='finance'?'＋ تسجيل مصروف / إيراد':'＋ إضافة جديد'}</button>}</div>
 {error&&<div className="error">{error}<button className="row-action" onClick={()=>setError('')}>إغلاق</button></div>}{successMessage&&<div className="success" role="status" style={{marginBottom:12,padding:12,borderRadius:8,background:'#e8f5e9',color:'#1b5e20',display:'flex',justifyContent:'space-between',alignItems:'center'}}>{successMessage}<button className="row-action" onClick={()=>setSuccessMessage('')}>إغلاق</button></div>}
 {moduleKey==='home'&&<><div className="overview-grid">{(profile?.role==='doctor'?[['عمليات الدكتور',counts.operations]]:[['المرضى',counts.patients],['المواعيد',counts.appointments],['عمليات الزراعة',counts.operations]]).map(([label,count])=><div className="stat-card" key={label}><div className="stat-label">{label}</div><div className="stat-value">{count??'—'}</div><div className="stat-foot">الفرع الحالي · مباشر</div></div>)}</div><section className="white-card dashboard-shortcuts"><h2>اختصارات سريعة</h2><div className="shortcut-grid">{([['patients','♙','فتح ملف مريض جديد'],['operations','✚','حجز عملية زراعة'],['appointments','▦','إضافة موعد'],['finance','▤','تسجيل دفعة']] as [ModuleKey,string,string][]).filter(([k])=>visibleNav.some(n=>n[0]===k)).map(([k,i,label])=><button key={k} onClick={()=>{setModuleKey(k);setSearch('');setError('');}}><span>{i}</span><b>{label}</b><small>فتح القسم ←</small></button>)}</div></section><section className="white-card"><h2>الوحدات التشغيلية</h2><div className="module-grid">{visibleNav.filter(x=>x[0]!=='home').map(([k,i,n])=><button key={k} onClick={()=>setModuleKey(k)}><span>{i}</span><b>{n}</b><small>فتح الوحدة ←</small></button>)}</div></section></>}
 {moduleKey==='appointments'&&<><section className="white-card calendar-card appointments-calendar-ref"><div className="appointments-calendar-top"><div className="appointments-calendar-title"><h2>التقويم الشهري</h2><small>اضغط على أي يوم لعرض حجوزاته وتفاصيله</small></div><div className="calendar-head"><button className="row-action" onClick={()=>setCalendarMonth(monthChange(calendarMonth,-1))}>‹</button><b>{monthLabel(calendarMonth)}</b><button className="row-action" onClick={()=>setCalendarMonth(monthChange(calendarMonth,1))}>›</button><button className="row-action" onClick={()=>{const n=new Date();setCalendarMonth(new Date(n.getFullYear(),n.getMonth(),1));setAppointmentSelectedDate(n);}}>اليوم</button></div></div><div className="appointments-calendar-stats"><span>هذا الشهر: <b>{rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).getMonth()===calendarMonth.getMonth()&&new Date(a.scheduled_at).getFullYear()===calendarMonth.getFullYear()).length} موعد</b></span><span>مدفوعات المواعيد: <b>{money(rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).getMonth()===calendarMonth.getMonth()&&new Date(a.scheduled_at).getFullYear()===calendarMonth.getFullYear()).reduce((sum,a)=>sum+Number(a.fee||0),0))}</b></span><span>مواعيد اليوم: <b>{rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===new Date().toDateString()).length}</b></span><span>اليوم المحدد: <b>{rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate?.toDateString()).length} موعد</b></span></div><div className="month-grid"><div className="month-weekdays">{dayNames.map(d=><span key={d}>{d}</span>)}</div>{monthGrid(calendarMonth).map(d=>{const dayAppointments=rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===d.toDateString());return <button key={dateKey(d)} className={`month-day appointments-month-day ${d.getMonth()!==calendarMonth.getMonth()?'outside-month':''} ${dateKey(d)===dateKey(appointmentSelectedDate||new Date(0))?'selected-day':''}`} onClick={()=>setAppointmentSelectedDate(d)} onDoubleClick={()=>{if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل موعد.');return;}setAppointmentSelectedDate(d);openModal('appointment');setPatientSearch('');setForm({scheduled_at:`${dateKey(d)}T09:00`,service:'كشف',fee:350});}}><span>{d.getDate()}</span><small>{dayAppointments.length} موعد</small>{dayAppointments.slice(0,2).map(a=><em key={a.id}>{new Date(a.scheduled_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})} {a.patient_name||'مريض'}</em>)}{dayAppointments.length>2&&<i>+{dayAppointments.length-2} أخرى</i>}</button>})}</div>{appointmentSelectedDate&&<><div className="selected-day-row appointments-selected-day"><div><b>مواعيد يوم {appointmentSelectedDate?.toLocaleDateString('ar-EG',{dateStyle:'full'})}</b><small>{rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate?.toDateString()).length} موعد مسجل · إجمالي المدفوع: {money(rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate?.toDateString()).reduce((sum,a)=>sum+Number(a.fee||0),0))}</small></div><button className="add-btn" onClick={()=>{if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل موعد.');return;}openModal('appointment');setPatientSearch('');setForm({scheduled_at:`${dateKey(appointmentSelectedDate||new Date(0))}T09:00`,service:'كشف',fee:350});setPatientSearch('');}}>＋ إضافة موعد بهذا اليوم</button></div><div className="selected-day-appointments appointments-selected-events">{rows.filter(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate?.toDateString()).slice().sort((a:Row,b:Row)=>new Date(a.created_at||a.scheduled_at).getTime()-new Date(b.created_at||b.scheduled_at).getTime()).map(a=><div key={a.id} className="calendar-event"><button type="button" className="row-action patient-name-link" onClick={()=>void openPatientFileFromRecord(a)}>{a.patient_name||patients.find(p=>p.id===a.patient_id)?.full_name||'مريض'} · فتح الملف</button><span>{new Date(a.scheduled_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})} · {a.service_name||a.kind||a.service||'موعد'}</span><span>{flowLabels[a.flow]||a.flow||'—'}</span>{isAdmin&&branchId==='__all__'&&<small>{branches.find(b=>b.id===a.branch_id)?.name||''}</small>}</div>)}{calendarOperations.filter(o=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===appointmentSelectedDate.toDateString()).map(o=><div className="calendar-event operation-calendar-event" key={`operation-${o.id}`}><button type="button" className="row-action patient-name-link" onClick={()=>void openPatientFileFromRecord(o)}>{patients.find(p=>p.id===o.patient_id)?.full_name||'مريض'} · فتح الملف</button><span>{dateTime(o.scheduled_at)} · عملية زراعة</span>{isAdmin&&branchId==='__all__'&&<small>{branches.find(b=>b.id===o.branch_id)?.name||''}</small>}</div>)}{!rows.some(a=>a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate.toDateString())&&!calendarOperations.some(o=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===appointmentSelectedDate.toDateString())&&<p className="muted">لا توجد مواعيد أو عمليات في هذا اليوم.</p>}</div></>}
 </section>{appointmentSelectedDate&&<>
 <div className="appointment-branch-stats">{(branchId==='__all__'?branches:[branch]).filter((b):b is Row=>Boolean(b)).map(b=><div key={b.id}><span>مواعيد {b.name}</span><b>{rows.filter(a=>a.branch_id===b.id&&a.scheduled_at&&new Date(a.scheduled_at).toDateString()===appointmentSelectedDate.toDateString()).length}</b></div>)}</div>
 <section className="white-card data-card appointments-table-ref"><div className="toolbar"><input placeholder="بحث باسم المريض أو الطبيب" value={search} onChange={e=>setSearch(e.target.value)}/><span>{appointmentFiltered.length} موعد في اليوم المحدد</span></div><div className="table-wrap"><table><thead><tr><th>التاريخ</th><th>الوقت</th><th>المريض</th><th>الطبيب المعالج</th>{isAdmin&&branchId==='__all__'&&<th>الفرع</th>}<th>نوع الموعد</th><th>الحالة</th><th>التفاصيل</th></tr></thead><tbody>{appointmentFiltered.map(r=><tr key={r.id}><td>{r.scheduled_at?new Date(r.scheduled_at).toLocaleDateString('ar-EG'):'—'}</td><td>{r.scheduled_at?new Date(r.scheduled_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):'—'}</td><td><button type="button" className="row-action patient-name-link" onClick={()=>void openPatientFileFromRecord(r)}>{r.patient_name||patients.find(p=>p.id===r.patient_id)?.full_name||'—'}</button></td><td>{staff.find((s:Row)=>s.id===r.doctor_id)?.full_name||r.doctor_name||r.doctor||r.assigned_doctor||'—'}</td>{isAdmin&&branchId==='__all__'&&<td>{branches.find(b=>b.id===r.branch_id)?.name||'—'}</td>}<td>{r.service_name||r.kind||r.service||'—'}</td><td><span className="appointment-status-chip">{flowLabels[r.flow]||r.flow||'—'}</span></td><td className="actions">{['booked','arrived'].includes(r.flow)&&<><button className="row-action" disabled={busy} onClick={()=>openAppointmentEdit(r)}>تعديل</button><button className="row-action" onClick={()=>changeAppointment(r,'with_doctor')}>دخل عند الدكتور</button></>}{['with_doctor','completed'].includes(r.flow)&&<button className="row-action" onClick={()=>convertOperation(r)}>تحويل للعمليات</button>}{isAdmin&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('appointments',r)}>حذف</button>}</td></tr>)}</tbody></table>{!appointmentFiltered.length&&<div className="empty">لا توجد مواعيد في اليوم المحدد</div>}</div></section>
 </>}</>}
 {(moduleKey==='patients'||moduleKey==='patient_files')&&<section className="white-card data-card"><div className="toolbar"><input placeholder="بحث بالاسم أو رقم المريض" value={search} onChange={e=>setSearch(e.target.value)}/><span>{filtered.length} مريض</span></div><div className="table-wrap"><table><thead><tr><th>رقم الملف</th><th>الاسم</th>{isAdmin&&branchId==='__all__'&&<th>الفرع</th>}<th>العمر</th>{moduleKey==='patients'&&<><th>مصدر الوصول</th><th>تاريخ التسجيل</th></>}<th>الملف</th></tr></thead><tbody>{filtered.map(r=><tr key={r.id}><td>{r.patient_number||'—'}</td><td>{r.full_name}</td>{isAdmin&&branchId==='__all__'&&<td>{branches.find(b=>b.id===r.branch_id)?.name||'—'}</td>}<td>{r.age??'—'}</td>{moduleKey==='patients'&&<><td>{r.acquisition_source||'—'}</td><td>{dateTime(r.created_at)}</td></>}<td><button className="row-action" onClick={()=>showPatientDetails(r)}>فتح الملف</button>{moduleKey==='patients'&&isAdmin&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('patients',r)}>حذف</button>}</td></tr>)}</tbody></table>{!filtered.length&&<div className="empty">لا توجد ملفات</div>}</div></section>}
 {moduleKey==='operations'&&<section className="white-card calendar-card operations-calendar-ref"><div className="toolbar"><input placeholder="ابحث عن عملية باسم العميل" value={search} onChange={e=>setSearch(e.target.value)}/><span>{filtered.length} عملية مطابقة</span></div><div className="calendar-head"><button className="row-action" onClick={()=>setCalendarMonth(monthChange(calendarMonth,-1))}>‹</button><b>{monthLabel(calendarMonth)}</b><button className="row-action" onClick={()=>setCalendarMonth(monthChange(calendarMonth,1))}>›</button><button className="row-action" onClick={()=>{const n=new Date();setCalendarMonth(new Date(n.getFullYear(),n.getMonth(),1));setOperationSelectedDate(n);}}>اليوم</button></div><div className="month-grid"><div className="month-weekdays">{dayNames.map(d=><span key={d}>{d}</span>)}</div>{monthGrid(calendarMonth).map(d=>{const dayOps=rows.filter(o=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===d.toDateString());return <button key={dateKey(d)} className={`month-day ${d.getMonth()!==calendarMonth.getMonth()?'outside-month':''} ${dateKey(d)===dateKey(operationSelectedDate||new Date(0))?'selected-day':''}`} onClick={()=>setOperationSelectedDate(d)} onDoubleClick={()=>{if(profile?.role==='doctor')return;if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل عملية.');return;}setOperationSelectedDate(d);openModal('operation');setPatientSearch('');setForm({scheduled_at:`${dateKey(d)}T09:00`,procedure_type:'hair_transplant'});}}><span>{d.getDate()}</span>{dayOps.length>0&&<small>{dayOps.length} عملية</small>}</button>})}</div>{operationSelectedDate&&<><div className="selected-day-row"><b>عمليات {operationSelectedDate.toLocaleDateString('ar-EG',{dateStyle:'full'})}</b>{profile?.role!=='doctor'&&<button className="add-btn" onClick={()=>{if(branchId==='__all__'){setError('اختار فرعًا محددًا قبل تسجيل عملية.');return;}openModal('operation');setPatientSearch('');setForm({scheduled_at:`${dateKey(operationSelectedDate||new Date(0))}T09:00`,procedure_type:'hair_transplant'});}}>＋ حجز عملية في اليوم المحدد</button>}</div><div className="selected-day-appointments">{rows.filter(o=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===operationSelectedDate?.toDateString()).map(o=><div className="calendar-event" key={o.id}><b>{patients.find(p=>p.id===o.patient_id)?.full_name||'مريض'}</b><span>{dateTime(o.scheduled_at)}{['admin','reception','finance'].includes(profile?.role)?` · ${money(o.total_amount)}`:''}</span>{isAdmin&&branchId==='__all__'&&<small>{branches.find(b=>b.id===o.branch_id)?.name||''}</small>}</div>)}{!rows.some(o=>o.scheduled_at&&new Date(o.scheduled_at).toDateString()===operationSelectedDate?.toDateString())&&<p className="muted">لا توجد عمليات في اليوم المحدد</p>}</div></> }</section>}
 {moduleKey==='operations'&&operationSelectedDate&&<section className="white-card data-card operations-table-ref"><div className="operation-metrics"><div><span>عمليات اليوم المحدد</span><b>{operationFiltered.length}</b></div>{['admin','reception','finance'].includes(profile?.role)&&<><div><span>إجمالي عمليات اليوم</span><b>{money(operationFiltered.reduce((sum,r)=>sum+Number(r.total_amount||0),0))}</b></div><div><span>مقدمات اليوم</span><b>{money(operationFiltered.reduce((sum,r)=>sum+Number(r.deposit_amount||0),0))}</b></div></>}</div><div className="toolbar"><input placeholder="بحث بالمريض أو الفريق" value={search} onChange={e=>setSearch(e.target.value)}/><span>{operationFiltered.length} عملية في اليوم المحدد</span></div><div className="table-wrap"><table><thead><tr><th>التاريخ</th><th>الوقت</th><th>المريض</th><th>حالة الحجز</th><th>الطبيب المسؤول</th>{isAdmin&&branchId==='__all__'&&<th>الفرع</th>}<th>الغرفة</th><th>عدد البصيلات</th>{['admin','reception','finance'].includes(profile?.role)&&<><th>الإجمالي</th><th>المقدم</th><th>المتبقي</th></>}<th>التحاليل / الفريق</th></tr></thead><tbody>{operationFiltered.map(r=><tr key={r.id}><td>{r.scheduled_at?new Date(r.scheduled_at).toLocaleDateString('ar-EG'):'—'}</td><td>{r.scheduled_at?new Date(r.scheduled_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):'—'}</td><td><button type="button" className="row-action patient-name-link" onClick={()=>void openPatientFileFromRecord(r)}>{patients.find(p=>p.id===r.patient_id)?.full_name||r.patient_name||r.patient_id||'—'}</button></td><td>{bookingStatusLabels[r.booking_status||'confirmed']||'مؤكدة'}</td><td>{r.opening_doctor_names||r.implant_doctor_name||staff.find(s=>s.id===r.extractor_doctor_id)?.full_name||'—'}</td>{isAdmin&&branchId==='__all__'&&<td>{branches.find(b=>b.id===r.branch_id)?.name||'—'}</td>}<td>{r.room_number||r.room||'—'}</td><td>{r.planned_grafts??'—'}</td>{['admin','reception','finance'].includes(profile?.role)&&<><td>{money(r.total_amount)}</td><td>{money(r.deposit_amount)}</td><td>{money(Number(r.total_amount||0)-Number(r.deposit_amount||0))}</td></>}<td><button className="row-action" onClick={()=>{if(isAdmin&&branchId==='__all__')setBranchId(r.branch_id);setSelectedPatient(r);if(['admin','reception'].includes(profile?.role)){void openOperationEdit(r);}else{setModal('operation-details');}}}>التفاصيل</button>{profile?.active!==false&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('operations',r)}>حذف</button>}</td></tr>)}</tbody></table>{!operationFiltered.length&&<div className="empty">لا توجد عمليات في اليوم المحدد</div>}</div></section>}
 {(moduleKey==='staff'||moduleKey==='users')&&<section className="white-card data-card"><div className="toolbar"><span>{moduleKey==='users'?'إدارة المستخدمين والصلاحيات · Admin فقط':'جدول الفريق الأسبوعي · الجمعة إجازة افتراضية لدكتور عبد الرحمن'}</span>{moduleKey==='staff'&&<button className="row-action" onClick={()=>openModal('schedule')}>＋ إضافة جدول</button>}{moduleKey==='users'&&isAdmin&&<button className="row-action" onClick={()=>openModal('user')}>＋ إنشاء مستخدم</button>}</div>{moduleKey==='staff'&&<div className="staff-calendar"><div className="calendar-head"><button className="row-action" onClick={()=>setStaffMonth(monthChange(staffMonth,-1))}>‹</button><b>{monthLabel(staffMonth)}</b><button className="row-action" onClick={()=>setStaffMonth(monthChange(staffMonth,1))}>›</button><button className="row-action" onClick={()=>{const n=new Date();setStaffMonth(new Date(n.getFullYear(),n.getMonth(),1));setStaffDate(n);}}>اليوم</button></div><div className="month-grid"><div className="month-weekdays">{dayNames.map(d=><span key={d}>{d}</span>)}</div>{monthGrid(staffMonth).map(d=>{const schedules=rows.filter(r=>r.schedule_date===dateKey(d)||(!r.schedule_date&&Number(r.weekday)===d.getDay()));return <button key={dateKey(d)} className={`month-day ${d.getMonth()!==staffMonth.getMonth()?'outside-month':''} ${dateKey(d)===dateKey(staffDate)?'selected-day':''}`} onClick={()=>setStaffDate(d)}><span>{d.getDate()}</span>{schedules.length>0&&<small>{schedules.length} تواجد</small>}</button>})}</div><div className="selected-day-row"><b>تواجد يوم {staffDate.toLocaleDateString('ar-EG',{dateStyle:'full'})}</b><button className="row-action" onClick={()=>{openModal('schedule');setForm({schedule_date:dateKey(staffDate),weekday:String(staffDate.getDay()),start_time:'09:00',end_time:'17:00'});}}>＋ تحديد تواجد</button></div><div className="selected-day-appointments">{rows.filter(r=>r.schedule_date===dateKey(staffDate)||(!r.schedule_date&&Number(r.weekday)===staffDate.getDay())).map(r=><div className="calendar-event" key={r.id}><b>{staff.find(s=>s.id===r.staff_profile_id)?.full_name||r.title||'عضو فريق'}</b><span>{r.start_time?.slice(0,5)} – {r.end_time?.slice(0,5)}</span></div>)}</div></div>}{moduleKey==='staff'&&<div className="table-wrap"><table><thead><tr><th>الطبيب / عضو الفريق</th><th>اليوم</th><th>من</th><th>إلى</th>{isAdmin&&<th>الإجراءات</th>}</tr></thead><tbody>{filtered.map(r=><tr key={r.id}><td>{staff.find(s=>s.id===r.staff_profile_id)?.full_name||r.title||r.staff_profile_id}</td><td>{dayNames[r.weekday]}</td><td>{r.start_time?.slice(0,5)}</td><td>{r.end_time?.slice(0,5)}</td>{isAdmin&&<td><button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('staff_schedules',r)}>حذف</button></td>}</tr>)}</tbody></table></div>}{moduleKey==='users'&&<div className="table-wrap"><table><thead><tr><th>الاسم</th><th>البريد الإلكتروني</th><th>الدور</th><th>الفرع</th><th>Active</th><th>الصلاحيات</th></tr></thead><tbody>{rows.map(u=><tr key={u.id}><td>{u.full_name}</td><td>{u.email||'—'}</td><td>{u.role}</td><td>{u.branch_names||branches.find(b=>b.id===u.branch_id)?.name||'—'}</td><td>{u.active?'نعم':'لا'}</td><td><button className="row-action" onClick={()=>{setSelectedPatient(u);setForm({full_name:u.full_name,email:u.email||'',password:'',role:u.role,active:u.active!==false,branch_ids:[...(u.branch_ids||[u.branch_id])],permissions:{modules:Array.isArray(u.permissions?.modules)?[...u.permissions.modules]:[...(roleModules[u.role]||['home'])]}});setModal('user-edit')}}>تعديل الحساب</button><button className="row-action" onClick={async()=>{setSelectedPatient(u);setForm({role:u.role,permissions:{modules:Array.isArray(u.permissions?.modules)?[...u.permissions.modules]:[...(roleModules[u.role]||['home'])]}});const access=await supabase!.from('user_branch_access').select('branch_id').eq('user_id',u.id);setEditUserBranchIds((access.data||[]).map((x:Row)=>x.branch_id).length?(access.data||[]).map((x:Row)=>x.branch_id):u.branch_id?[u.branch_id]:[]);setModal('permissions')}}>تعديل الوصول</button>{u.id!==profile?.id&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteUser(u)}>حذف</button>}</td></tr>)}</tbody></table></div>}</section>}
 {moduleKey==='finance'&&<section className="white-card data-card"><div className="toolbar"><input placeholder="بحث في البيان أو اسم العميل" value={search} onChange={e=>setSearch(e.target.value)}/><label>اليوم <input type="date" value={financeDate} onChange={e=>setFinanceDate(e.target.value)}/></label><select aria-label="نوع الحركة المالية" value={financeDirection} onChange={e=>setFinanceDirection(e.target.value)}><option value="all">الإيرادات والمصروفات</option><option value="income">الإيرادات فقط</option><option value="expense">المصروفات فقط</option></select><span>{rows.filter((r:Row)=>dateKey(new Date(r.paid_at||r.created_at))===financeDate).length} حركة في اليوم</span><span>{financeFiltered.length} حركة في التاريخ المحدد</span>{isReception&&<span>صلاحيات استقبال محدودة</span>}<button className="add-btn" onClick={()=>openModal('finance')}>＋ تسجيل إيراد / مصروف</button></div><div className="overview-grid finance-metrics"><div className="stat-card"><div className="stat-label">الإيرادات</div><div className="stat-value">{money(financeFiltered.filter((r:Row)=>r.direction==='income'&&(r.financial_category||'standard')==='standard').reduce((s:number,r:Row)=>s+Number(r.amount),0))}</div></div><div className="stat-card"><div className="stat-label">المصروفات</div><div className="stat-value">{money(financeFiltered.filter((r:Row)=>r.direction==='expense'&&(r.financial_category||'standard')==='standard').reduce((s:number,r:Row)=>s+Number(r.amount),0))}</div></div>{!isReception&&<div className="stat-card"><div className="stat-label">الصافي</div><div className="stat-value">{money(financeFiltered.filter((r:Row)=>(r.financial_category||'standard')==='standard').reduce((s:number,r:Row)=>s+(r.direction==='income'?Number(r.amount):-Number(r.amount)),0))}</div></div>}</div><div className="white-card" style={{margin:'16px 0',padding:16}}><h3>العملاء المتبقي عليهم مبالغ</h3><div className="overview-grid"><div className="stat-card"><div className="stat-label">إجمالي المستحقات</div><div className="stat-value">{money(outstandingOperations.reduce((n:number,o:Row)=>n+Number(o.total_amount||0)-Number(o.deposit_amount||0),0))}</div></div><div className="stat-card"><div className="stat-label">عدد العمليات ذات الرصيد</div><div className="stat-value">{outstandingOperations.length}</div></div></div><div className="table-wrap"><table><thead><tr><th>العميل</th><th>العملية</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الملف</th></tr></thead><tbody>{outstandingOperations.map((o:Row)=><tr key={o.id}><td>{patients.find((p:Row)=>p.id===o.patient_id)?.full_name||'—'}</td><td>{dateTime(o.scheduled_at)}</td><td>{money(o.total_amount)}</td><td>{money(o.deposit_amount)}</td><td>{money(Number(o.total_amount)-Number(o.deposit_amount))}</td><td><button className="row-action" onClick={()=>{const p=patients.find((x:Row)=>x.id===o.patient_id);if(p)void showPatientDetails(p);else{setSelectedPatient(o);setModal('operation-details');}}}>فتح الحساب</button></td></tr>)}</tbody></table></div></div><div className="white-card" style={{margin:'16px 0',padding:16}}><div className="toolbar"><h3>سلف الموظفين</h3><select value={advanceEmployeeFilter} onChange={e=>setAdvanceEmployeeFilter(e.target.value)}><option value="">كل الموظفين</option>{staff.map((u:Row)=><option key={u.id} value={u.id}>{u.full_name}</option>)}</select><button className="add-btn" onClick={()=>{if(branchId==='__all__'){setError('اختار فرعًا محددًا لتسجيل سلفة.');return;}setForm({employee_id:'',amount:'',advance_date:asLocalInput(),notes:''});setModal('employee-advance');}}>＋ تسجيل سلفة</button></div><div className="overview-grid"><div className="stat-card"><div className="stat-label">إجمالي السلف</div><div className="stat-value">{money(employeeAdvances.filter((a:Row)=>!advanceEmployeeFilter||a.employee_id===advanceEmployeeFilter).reduce((n:number,a:Row)=>n+Number(a.amount||0),0))}</div></div><div className="stat-card"><div className="stat-label">إجمالي المسدد</div><div className="stat-value">{money(employeeAdvances.filter((a:Row)=>!advanceEmployeeFilter||a.employee_id===advanceEmployeeFilter).reduce((n:number,a:Row)=>n+Number(a.paid_back_amount||0),0))}</div></div><div className="stat-card"><div className="stat-label">المتبقي</div><div className="stat-value">{money(employeeAdvances.filter((a:Row)=>!advanceEmployeeFilter||a.employee_id===advanceEmployeeFilter).reduce((n:number,a:Row)=>n+Number(a.amount||0)-Number(a.paid_back_amount||0),0))}</div></div></div><div className="table-wrap"><table><thead><tr><th>الموظف</th><th>التاريخ</th><th>قيمة السلفة</th><th>المسدد</th><th>المتبقي</th><th>سجل السداد</th><th>ملاحظات</th><th>إجراء</th></tr></thead><tbody>{employeeAdvances.filter((a:Row)=>!advanceEmployeeFilter||a.employee_id===advanceEmployeeFilter).map((a:Row)=><tr key={a.id}><td>{staff.find((u:Row)=>u.id===a.employee_id)?.full_name||'—'}</td><td>{dateTime(a.advance_date)}</td><td>{money(a.amount)}</td><td>{money(a.paid_back_amount)}</td><td>{money(Number(a.amount)-Number(a.paid_back_amount))}</td><td><details><summary>{advancePayments.filter((p:Row)=>p.advance_id===a.id).length} دفعة</summary>{advancePayments.filter((p:Row)=>p.advance_id===a.id).map((p:Row)=><div key={p.id} className="table-subtitle">{dateTime(p.paid_at)} · {money(p.amount)} · {paymentLabels[p.payment_method]||p.payment_method}</div>)}</details></td><td>{a.notes||'—'}</td><td>{Number(a.amount)>Number(a.paid_back_amount)&&<button className="row-action" onClick={()=>{setForm({advance_id:a.id,amount:'',payment_method:'cash',paid_at:asLocalInput()});setModal('advance-payment');}}>تسجيل سداد</button>}</td></tr>)}</tbody></table></div></div><div className="table-wrap"><table><thead><tr><th>النوع</th>{isAdmin&&branchId==='__all__'&&<th>الفرع</th>}<th>البيان</th><th>المبلغ</th><th>طريقة الدفع</th><th>التاريخ</th>{isAdmin&&<th>الإجراءات</th>}</tr></thead><tbody>{financeFiltered.map((r:Row)=><tr key={r.id}><td>{r.financial_category==='employee_advance'?'سلفة موظف':r.financial_category==='advance_repayment'?'استرداد سلفة':r.direction==='income'?'إيراد':'مصروف'}</td>{isAdmin&&branchId==='__all__'&&<td>{branches.find(b=>b.id===r.branch_id)?.name||'—'}</td>}<td>{r.description}{r.direction==='expense'&&r.expense_category?<small className='table-subtitle'> · {({supplies:'مستلزمات',salaries:'رواتب',operations:'تشغيل',maintenance:'صيانة',marketing:'تسويق',other:'أخرى'} as any)[r.expense_category]||r.expense_category}</small>:null}</td><td>{money(r.amount)}</td><td>{paymentLabels[r.payment_method]||r.payment_method}</td><td>{dateTime(r.paid_at)}</td>{isAdmin&&<td><button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('financial_transactions',r)}>حذف</button></td>}</tr>)}</tbody></table></div></section>}
 {moduleKey==='reports'&&<section className="white-card print-report">
 <style jsx global>{`@media print {
  .print-report .stat-card::before,
  .print-report .stat-card::after { content: none !important; display: none !important; }
  .print-report .toolbar { display: none !important; }
  .print-report .table-wrap { overflow: visible !important; }
  .print-report table { width: 100%; border-collapse: collapse; }
  .print-report tr { break-inside: avoid; page-break-inside: avoid; }
 }`}</style>
 <div className="print-report-header"><img src="/hair-clinic-logo.jpg" alt="DHC Hair Experts"/><div><h2>DHC HAIR EXPERTS</h2><p>التقرير المالي للعيادة</p><small>تاريخ الطباعة: {new Date().toLocaleDateString('ar-EG')}</small></div></div>
 <div className="toolbar"><button className="row-action" onClick={()=>setWeekOffset(weekOffset-1)}>الفترة السابقة</button><select value={reportPeriod} onChange={e=>setReportPeriod(e.target.value as any)}><option value="day">يومي</option><option value="week">أسبوعي</option><option value="month">شهري</option></select><select value={reportDetailMode} onChange={e=>setReportDetailMode(e.target.value as any)}><option value="summary">ملخص إجمالي</option><option value="detailed">تقرير تفصيلي</option></select><select value={reportDirection} onChange={e=>setReportDirection(e.target.value as any)}><option value="all">الإيرادات والمصروفات</option><option value="income">الإيرادات فقط</option><option value="expense">المصروفات فقط</option></select><b>{reportStart.toLocaleDateString('ar-EG')} — {new Date(reportEnd.getTime()-1).toLocaleDateString('ar-EG')}</b><button className="row-action" onClick={()=>setWeekOffset(weekOffset+1)}>الفترة التالية</button><button className="row-action" onClick={()=>window.print()}>تحميل / طباعة PDF</button></div>
 <h3 className="report-section-title">الملخص المالي للفترة</h3>
 <div className="overview-grid">
  <div className="stat-card"><div className="stat-label">إجمالي الإيرادات · {reportIncomeCount} حركة</div><div className="stat-value">{money(reportIncome)}</div></div>
  <div className="stat-card"><div className="stat-label">إجمالي المصروفات · {reportExpenseCount} حركة</div><div className="stat-value">{money(reportExpenses)}</div></div>
  <div className="stat-card"><div className="stat-label">صافي الفترة بعد خصم المصروفات</div><div className="stat-value">{money(reportNet)}</div></div>
  <div className="stat-card"><div className="stat-label">إجمالي عدد الحركات</div><div className="stat-value">{reportRows.length}</div></div>
 </div>
 {reportDetailMode==='detailed'&&<><h3 className="report-section-title">تفصيل الإيرادات والمصروفات حسب وسيلة الدفع</h3>
 <div className="table-wrap"><table><thead><tr><th>وسيلة الدفع</th><th>عدد الإيرادات</th><th>إجمالي الإيرادات</th><th>عدد المصروفات</th><th>إجمالي المصروفات</th><th>الصافي بعد الخصم</th></tr></thead><tbody>
 {reportPaymentSummary.map(item=><tr key={item.method}><td>{item.label}</td><td>{item.incomeCount}</td><td>{money(item.income)}</td><td>{item.expenseCount}</td><td>{money(item.expenses)}</td><td><b>{money(item.net)}</b></td></tr>)}
 <tr><th>الإجمالي</th><th>{detailIncomeCount}</th><th>{money(detailIncome)}</th><th>{detailExpenseCount}</th><th>{money(detailExpenses)}</th><th>{money(detailNet)}</th></tr>
 </tbody></table></div>
 <h3 className="report-section-title">تفصيل المصروفات حسب التصنيف</h3>
 <div className="table-wrap"><table><thead><tr><th>تصنيف المصروف</th><th>عدد الحركات</th><th>إجمالي المصروفات</th><th>النسبة من المصروفات</th></tr></thead><tbody>
 {reportExpenseCategories.map(item=><tr key={item.category}><td>{item.label}</td><td>{item.count}</td><td>{money(item.amount)}</td><td>{detailExpenses>0?`${((item.amount/detailExpenses)*100).toFixed(1)}%`:'0%'}</td></tr>)}
 {!reportExpenseCategories.length&&<tr><td colSpan={4}>لا توجد مصروفات مسجلة في هذه الفترة</td></tr>}
 <tr><th>إجمالي المصروفات</th><th>{detailExpenseCount}</th><th>{money(detailExpenses)}</th><th>{detailExpenses>0?'100%':'0%'}</th></tr>
 </tbody></table></div>
 <h3 className="report-section-title">سجل كل الحركات المالية</h3>
 <div className="table-wrap"><table><thead><tr><th>م</th><th>النوع</th>{branchId==='__all__'&&<th>الفرع</th>}<th>البيان والتصنيف</th><th>المريض المرتبط</th><th>مرجع الحركة</th><th>المبلغ</th><th>طريقة الدفع</th><th>تاريخ الحركة</th><th>سجلها</th></tr></thead><tbody>
 {reportVisibleRows.map((r,i)=><tr key={r.id}><td>{i+1}</td><td>{r.financial_category==='employee_advance'?'سلفة موظف':r.financial_category==='advance_repayment'?'استرداد سلفة':r.direction==='income'?'إيراد':'مصروف'}</td>{branchId==='__all__'&&<td>{branches.find(b=>b.id===r.branch_id)?.name||'—'}</td>}<td>{r.description||'—'}{r.direction==='expense'&&<small className='table-subtitle'> · تصنيف: {expenseCategoryLabels[r.expense_category||'other']||r.expense_category||'أخرى'}</small>}</td><td>{patients.find(p=>p.id===r.patient_id)?.full_name||'—'}</td><td>{r.operation_id?'عملية زراعة':r.appointment_id?'موعد':'حركة عامة'}</td><td>{money(r.amount)}</td><td>{paymentLabels[r.payment_method]||r.payment_method||'—'}</td><td>{dateTime(r.paid_at||r.created_at)}</td><td>{staff.find(u=>u.id===r.created_by)?.full_name||'—'}</td></tr>)}
 {!reportVisibleRows.length&&<tr><td colSpan={branchId==='__all__'?10:9}>لا توجد حركات مالية في هذه الفترة حسب الفلتر المحدد</td></tr>}
 </tbody></table></div></>}
 <h3 className="report-section-title">تقرير أداء الأطباء</h3><div className="table-wrap"><table><thead><tr><th>الدكتور</th><th>الكشوفات</th><th>الجلسات</th><th>العمليات</th><th>أسماء العملاء والعمليات</th></tr></thead><tbody>{staff.filter((u:Row)=>u.role==='doctor').map((doctor:Row)=>{const inRange=(v:any)=>{const d=new Date(v||0);return d>=reportStart&&d<reportEnd;};const ap=reportAppointments.filter((a:Row)=>a.doctor_id===doctor.id&&a.flow!=='cancelled'&&inRange(a.scheduled_at));const consultations=ap.filter((a:Row)=>a.kind==='consultation').length;const sessions=ap.filter((a:Row)=>a.kind!=='consultation').length;const visits=reportVisits.filter((v:Row)=>v.doctor_id===doctor.id&&inRange(v.visited_at));const ops=reportOperations.filter((o:Row)=>inRange(o.scheduled_at||o.created_at)&&(o.extractor_doctor_id===doctor.id||o.implant_doctor_name===doctor.full_name||String(o.opening_doctor_names||'').split(/[,،;|/]/).map((x:string)=>x.trim()).includes(doctor.full_name)));return <tr key={doctor.id}><td>{doctor.full_name}</td><td>{consultations}</td><td>{sessions+visits.length}</td><td>{ops.length}</td><td>{ops.map((o:Row)=>(o.procedure_type||'عملية')+' - '+(patients.find((pt:Row)=>pt.id===o.patient_id)?.full_name||'عميل')).join('، ')||'—'}</td></tr>})}</tbody></table></div>
 </section>}
 </div></main>
 {modal&&<div className="modal-backdrop" onClick={()=>setModal('')}><div className={`modal ${modal==='patient-details'?'patient-file-modal':''} ${modal==='operation'?'operation-modal':''}`} onClick={e=>e.stopPropagation()}>{(modal==='user'||modal==='user-edit'||modal==='permissions')&&error&&<div className="error user-modal-error" role="alert" style={{position:'sticky',top:0,zIndex:5,whiteSpace:'pre-wrap',maxHeight:220,overflow:'auto'}}>{error}<button type="button" className="row-action" onClick={()=>setError('')}>إغلاق الرسالة</button></div>}{(modal==='operation'||modal==='operation-edit')&&error&&<div className="error user-modal-error" role="alert" style={{position:'sticky',top:0,zIndex:5,whiteSpace:'pre-wrap',maxHeight:220,overflow:'auto',marginBottom:12}}>{error}<button type="button" className="row-action" onClick={()=>setError('')}>إغلاق الرسالة</button></div>}<h2>{modal==='patient'?'تسجيل مريض':modal==='appointment'?(form.edit_appointment_id?'تعديل الموعد':'حجز موعد فوري'):modal==='operation'?'تسجيل عملية زراعة شعر':modal==='schedule'?'تحديد تواجد الطبيب':modal==='finance'?'إضافة حركة مالية':modal==='patient-details'?(profile?.role==='doctor'?'ملفات المرضى':'قائمة العملاء'):modal==='operation-details'?'تفاصيل العملية':modal==='operation-edit'?'تعديل تفاصيل العملية':modal==='patient-edit'?'تعديل ملف المريض':modal==='patient-visit'?'تسجيل زيارة طبية':modal==='employee-advance'?'تسجيل سلفة موظف':modal==='advance-payment'?'تسجيل سداد سلفة':modal==='operation-reschedule'?'تحديد موعد جديد':modal==='user'?'إنشاء مستخدم جديد':modal==='user-edit'?'تعديل حساب المستخدم':modal==='permissions'?'تعديل صلاحيات المستخدم':modal==='patient-edit'?'تعديل ملف المريض':''}</h2>
 {modal==='finance'&&<form onSubmit={addFinance}><label>نوع الحركة<select value={form.direction||'expense'} onChange={e=>setForm({...form,direction:e.target.value,expense_category:e.target.value==='expense'?(form.expense_category||'other'):null})}><option value='expense'>مصروف</option><option value='income'>إيراد</option></select></label><label>المبلغ<input required type='number' min='0.01' step='0.01' value={form.amount||''} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label className='span2'>السبب / البيان<input required value={form.description||''} onChange={e=>setForm({...form,description:e.target.value})} placeholder='صرفنا الفلوس في إيه؟'/></label>{form.direction==='expense'&&<label>تصنيف المصروف<select value={form.expense_category||'other'} onChange={e=>setForm({...form,expense_category:e.target.value})}><option value='supplies'>مستلزمات</option><option value='salaries'>رواتب</option><option value='operations'>تشغيل</option><option value='maintenance'>صيانة</option><option value='marketing'>تسويق</option><option value='other'>أخرى</option></select></label>}<label>طريقة الدفع<select value={form.payment_method||'cash'} onChange={e=>setForm({...form,payment_method:e.target.value})}>{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>التاريخ<input type='datetime-local' value={form.paid_at||asLocalInput()} onChange={e=>setForm({...form,paid_at:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='patient'&&<form onSubmit={savePatient}><label>الاسم الكامل<input required value={form.full_name||''} onChange={e=>setForm({...form,full_name:e.target.value})}/></label><label>تاريخ الميلاد<input type="date" value={form.date_of_birth||''} onChange={e=>setForm({...form,date_of_birth:e.target.value,age:ageFromDob(e.target.value)})}/></label><label>العمر<input type="number" min="0" max="125" value={form.age||''} onChange={e=>setForm({...form,age:e.target.value})}/></label><label>رقم الهاتف<input value={form.phone||''} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>الرقم القومي<input value={form.national_id||''} onChange={e=>setForm({...form,national_id:e.target.value})}/></label><label>العنوان<input value={form.address||''} onChange={e=>setForm({...form,address:e.target.value})}/></label><label>النوع<select value={form.gender||''} onChange={e=>setForm({...form,gender:e.target.value})}><option value="">—</option><option>ذكر</option><option>أنثى</option></select></label><label>طريقة الوصول<input placeholder="ترشيح / إعلان / سوشيال ميديا" value={form.acquisition_source||''} onChange={e=>setForm({...form,acquisition_source:e.target.value})}/></label><label className="span2">ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='appointment'&&<form onSubmit={form.edit_appointment_id?saveAppointmentEdit:saveAppointment}>{form.edit_appointment_id?<label className="span2">المريض<input value={form.patient_name||''} readOnly/></label>:<label className="span2">المريض<PatientAutocomplete patients={patients} selectedId={form.patient_id||''} allowNew onSelect={handlePatientSelect}/></label>}{form.patient_id==='__new__'&&<label className="span2">اسم المريض الجديد<input required value={form.patient_name||''} onChange={e=>setForm({...form,patient_name:e.target.value})} placeholder="اسم المريض بالكامل"/></label>}<label>رقم الهاتف (اختياري)<input value={form.phone||''} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label className='span2'>العنوان<input value={form.address||''} onChange={e=>setForm({...form,address:e.target.value})} placeholder='عنوان المريض'/></label><label>الدكتور المعالج *<select required value={form.doctor_id||''} onChange={e=>setForm({...form,doctor_id:e.target.value})}><option value="">غير محدد</option>{staff.filter(s=>s.role==='doctor').map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label><label>الخدمة<select required value={form.service||'كشف'} onChange={e=>setForm({...form,service:e.target.value,service_mode:'paid',fee:allServices.find(x=>x.label===e.target.value)?.fee??0})}>{allServices.map((s,index)=><option key={s.id||`${s.kind}-${s.label}-${index}`} value={s.label}>{s.label}</option>)}<option value='__custom__'>＋ إضافة خدمة جديدة</option></select></label>{visibleCustomServices.length>0&&<div className="span2 white-card" style={{padding:12,marginTop:4}}><b style={{display:'block',marginBottom:8}}>الخدمات المضافة</b><div style={{display:'grid',gap:8}}>{visibleCustomServices.map((service:Row)=><div key={service.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',borderBottom:'1px solid #eee',paddingBottom:8}}><span>{service.name} · {money(service.fee)}</span>{isAdmin&&<button type="button" className="row-action delete-action" disabled={busy} onClick={()=>deleteCustomService(service)}>حذف الخدمة</button>}</div>)}</div>{!isAdmin&&<small className="muted">إدارة حذف الخدمات متاحة للمدير فقط.</small>}</div>}{form.service==='__custom__'&&<><label>اسم الخدمة الجديدة<input required value={form.custom_service_name||''} onChange={e=>setForm({...form,custom_service_name:e.target.value})}/></label><label>سعر الخدمة الجديدة<input type='number' min='0' value={form.custom_service_fee??''} onChange={e=>setForm({...form,custom_service_fee:e.target.value})}/></label></>}{['ميزوسربي','بلازما'].includes(form.service)&&<label>نوع الخدمة<select value={form.service_mode||'paid'} onChange={e=>{const mode=e.target.value;const normalFee=allServices.find(x=>x.label===form.service)?.fee??(form.service==='ميزوسربي'?800:700);setForm({...form,service_mode:mode,fee:(mode==='free'||mode==='operation')?0:normalFee});}}><option value="paid">مدفوع</option><option value="operation">عملية (مجاني)</option><option value="free">مجاني</option></select></label>}<label>سعر الخدمة (جنيه)<input type="number" min="0" disabled={['free','operation'].includes(form.service_mode||'')&&['ميزوسربي','بلازما'].includes(form.service)} value={['free','operation'].includes(form.service_mode||'')&&['ميزوسربي','بلازما'].includes(form.service)?0:(form.service==='__custom__'?(form.custom_service_fee??0):form.fee??allServices.find(x=>x.label===(form.service||'كشف'))?.fee??0)} onChange={e=>setForm({...form,fee:e.target.value})}/></label><label>العمر<input type="number" min="0" max="125" value={form.age||''} onChange={e=>setForm({...form,age:e.target.value})}/></label><label>طريقة الدفع<select value={form.payment_method||'cash'} onChange={e=>setForm({...form,payment_method:e.target.value})}>{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>طريقة الوصول<input value={form.arrival_source||''} onChange={e=>setForm({...form,arrival_source:e.target.value})}/></label><label>التاريخ والوقت بالدقيقة<DateTimePicker value={form.scheduled_at||''} onChange={v=>setForm({...form,scheduled_at:v})} label="موعد المريض"/></label><label>ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='operation'&&operationStep===1&&<form onSubmit={saveOperation}>
  <div className="span2 operation-step-indicator"><b className="active">1. بيانات الحجز والمريض</b><span>2. تفاصيل العملية</span></div>
  <label className="span2">اسم المريض<PatientAutocomplete patients={patients} selectedId={form.patient_id||''} allowNew onSelect={handlePatientSelect}/></label>
  {form.patient_id==='__new__'&&<label className="span2">اسم المريض الجديد<input required value={form.patient_name||''} onChange={e=>setForm({...form,patient_name:e.target.value})} placeholder="اسم المريض بالكامل"/></label>}
  <label>يوم ووقت العملية<DateTimePicker value={form.scheduled_at||''} onChange={v=>setForm({...form,scheduled_at:v})} label="يوم ووقت العملية"/></label>
  <label>المقدم<input type="number" min="0" value={form.deposit_amount??'0'} onChange={e=>setForm({...form,deposit_amount:e.target.value})}/></label>
  <label>طريقة دفع المقدم<select value={form.deposit_payment_method||'cash'} onChange={e=>setForm({...form,deposit_payment_method:e.target.value})}>{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <div className="span2 modal-actions"><button type="button" className="cancel" onClick={()=>setModal('')}>إلغاء</button><button type="submit" className="add-btn" disabled={busy}>حفظ العملية</button></div>
 </form>}
 {modal==='operation'&&operationStep===2&&<form onSubmit={saveOperation}>
  <div className="span2 operation-step-indicator"><span>1. بيانات الحجز والمريض</span><b className="active">2. تفاصيل العملية</b></div>
  <div className="span2 operation-summary"><b>المريض: {form.patient_name||patients.find(p=>p.id===form.patient_id)?.full_name||'—'}</b><span>موعد العملية: {dateTime(form.scheduled_at)}</span><span>المقدم: {money(form.deposit_amount)}</span></div>
  <label>إجمالي العملية<input type="number" min="0" value={form.total_amount??''} onChange={e=>setForm({...form,total_amount:e.target.value})}/></label>
  <label>النوع<select value={form.gender||''} onChange={e=>setForm({...form,gender:e.target.value})}><option value=''>—</option><option>ذكر</option><option>أنثى</option></select></label>
  <label>الهاتف<input value={form.phone||''} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
  <label>العنوان<input value={form.address||''} onChange={e=>setForm({...form,address:e.target.value})}/></label>
  <label>عدد البصيلات المتوقع<input type="number" value={form.planned_grafts||''} onChange={e=>setForm({...form,planned_grafts:e.target.value})}/></label>
  <label>دكتور الاقتطاف * (أو دكتور الزراعة)<select value={form.extractor_doctor_id||''} onChange={e=>setForm({...form,extractor_doctor_id:e.target.value})}><option value="">اختيار</option>{staff.filter(s=>s.role==='doctor').map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
  <label>دكتور التفتيح / الفريق<input placeholder='يمكن كتابة أكثر من اسم' value={form.opening_doctor_names||''} onChange={e=>setForm({...form,opening_doctor_names:e.target.value})}/></label>
  <label>دكتور الزراعة * (أو دكتور الاقتطاف)<select value={form.implant_doctor_name||''} onChange={e=>setForm({...form,implant_doctor_name:e.target.value})}><option value="">اختيار الدكتور</option>{staff.filter(s=>s.role==='doctor').map(s=><option key={s.id} value={s.full_name}>{s.full_name}</option>)}</select></label>
  <div className='span2'><b>تحاليل العملية</b>{['HBV','H.W','HIV','CBC','INR'].map(test=><div className='detail-line' key={test}><label><input type='checkbox' checked={form.lab_selected?.[test]!==false} onChange={e=>setForm({...form,lab_selected:{...(form.lab_selected||{}),[test]:e.target.checked}})}/> {test}</label><input placeholder='Remark' value={form.lab_remarks?.[test]||''} onChange={e=>setForm({...form,lab_remarks:{...(form.lab_remarks||{}),[test]:e.target.value}})}/></div>)}</div>
  <label>هل يوجد مرض مزمن؟<select value={form.chronic_disease?'yes':'no'} onChange={e=>setForm({...form,chronic_disease:e.target.value==='yes'})}><option value='no'>لا</option><option value='yes'>نعم</option></select></label>
  {form.chronic_disease&&<label className='span2'>تفاصيل المرض المزمن<textarea value={form.chronic_disease_details||''} onChange={e=>setForm({...form,chronic_disease_details:e.target.value})}/></label>}
  <label className='span2'>فريق الزراعة<textarea placeholder='اكتب أسماء أعضاء الفريق' value={form.transplant_team||''} onChange={e=>setForm({...form,transplant_team:e.target.value})}/></label>
  <label className="span2">ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
  <div className="span2 modal-actions"><button type="button" className="cancel" onClick={()=>setOperationStep(1)}>→ رجوع للخطوة الأولى</button><button type="submit" className="add-btn" disabled={busy}>حفظ العملية / إعادة المحاولة</button><button type="button" className="cancel" onClick={()=>setModal('')}>إلغاء</button></div>
 </form>}
 {modal==='operation-edit'&&selectedPatient&&<form onSubmit={saveOperationEdit}>
  <label>موعد العملية<DateTimePicker value={form.scheduled_at||''} onChange={v=>setForm({...form,scheduled_at:v})} label="موعد العملية / الموعد الجديد"/></label>
  <label>حالة حجز العملية<select value={form.booking_status||selectedPatient.booking_status||'confirmed'} onChange={e=>setForm({...form,booking_status:e.target.value})}><option value="confirmed">مؤكدة</option><option value="scheduled">في الموعد</option><option value="postponed">تم التأجيل</option><option value="cancelled">تم الإلغاء</option></select></label>
  <label>نوع الإجراء<input value={form.procedure_type||''} onChange={e=>setForm({...form,procedure_type:e.target.value})}/></label>
  <label>إجمالي العملية<input type="number" min="0" value={form.total_amount??''} onChange={e=>setForm({...form,total_amount:e.target.value})}/></label>
  <label>البصيلات المتوقعة<input type="number" min="0" value={form.planned_grafts??''} onChange={e=>setForm({...form,planned_grafts:e.target.value})}/></label>
  <label>البصيلات الفعلية<input type="number" min="0" value={form.actual_grafts??''} onChange={e=>setForm({...form,actual_grafts:e.target.value})}/></label>
  <label>دكتور الاقتطاف (اختياري)<select value={form.extractor_doctor_id||''} onChange={e=>setForm({...form,extractor_doctor_id:e.target.value})}><option value="">غير محدد</option>{staff.filter(s=>s.role==='doctor').map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
  <label>دكتور التفتيح / الفريق<input value={form.opening_doctor_names||''} onChange={e=>setForm({...form,opening_doctor_names:e.target.value})} placeholder="يمكن كتابة أكثر من اسم"/></label>
  <label>دكتور الزراعة (اختياري)<select value={form.implant_doctor_name||''} onChange={e=>setForm({...form,implant_doctor_name:e.target.value})}><option value="">غير محدد</option>{staff.filter(s=>s.role==='doctor').map(s=><option key={s.id} value={s.full_name}>{s.full_name}</option>)}</select></label>
  <div className="span2 permission-box"><b>تحاليل العملية</b><small>حدد التحاليل المطلوبة للعملية، ويمكن إضافة ملاحظة لكل تحليل.</small><div className="permission-grid">{['HBV','H.W','HIV','CBC','INR'].map(test=><label key={test} className="permission-option"><input type="checkbox" checked={!!form.lab_selected?.[test]} onChange={e=>setForm({...form,lab_selected:{...(form.lab_selected||{}),[test]:e.target.checked}})}/><span>{test}</span></label>)}</div>{['HBV','H.W','HIV','CBC','INR'].filter(test=>form.lab_selected?.[test]).map(test=><label key={'remark-'+test}>ملاحظة {test}<input value={form.lab_remarks?.[test]||''} onChange={e=>setForm({...form,lab_remarks:{...(form.lab_remarks||{}),[test]:e.target.value}})} placeholder="ملاحظة اختيارية"/></label>)}</div>
  <label>هل المريض لديه مرض مزمن؟<select value={form.chronic_disease?'yes':'no'} onChange={e=>setForm({...form,chronic_disease:e.target.value==='yes',chronic_disease_details:e.target.value==='yes'?form.chronic_disease_details||'':''})}><option value="no">لا</option><option value="yes">نعم</option></select></label>
  {form.chronic_disease&&<label className="span2">تفاصيل المرض المزمن<textarea value={form.chronic_disease_details||''} onChange={e=>setForm({...form,chronic_disease_details:e.target.value})}/></label>}
  <label className="span2">فريق الزراعة<textarea value={form.transplant_team||''} onChange={e=>setForm({...form,transplant_team:e.target.value})}/></label>
  <label className="span2">ملاحظات العملية<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
  <div className="span2 muted">تعديل المقدمات المسجلة يتم من الحركات المالية حتى لا تختلف بيانات العملية عن سجل الإيرادات.</div>
  <ModalActions close={()=>setModal('operation-details')} busy={busy}/>
 </form>}
 {modal==='schedule'&&<form onSubmit={addSchedule}><label>الطبيب / الفريق<select required value={form.staff_profile_id||''} onChange={e=>setForm({...form,staff_profile_id:e.target.value})}><option value="">اختيار</option>{staff.map(s=><option key={s.id} value={s.id}>{s.full_name} ({s.role})</option>)}</select></label><label>تاريخ تواجد الدكتور<select required value={form.schedule_date||''} onChange={e=>{const dt=new Date(`${e.target.value}T12:00:00`);setForm({...form,schedule_date:e.target.value,weekday:String(dt.getDay())})}}><option value="">اختيار تاريخ</option>{Array.from({length:120},(_,i)=>{const dt=new Date();dt.setDate(dt.getDate()+i);const val=dateKey(dt);return <option key={val} value={val}>{dt.toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</option>})}</select></label><label>من<input type="time" value={form.start_time||'09:00'} onChange={e=>setForm({...form,start_time:e.target.value})}/></label><label>إلى<input type="time" value={form.end_time||'17:00'} onChange={e=>setForm({...form,end_time:e.target.value})}/></label><label className="span2">مسمى / ملاحظة<input value={form.title||''} onChange={e=>setForm({...form,title:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='user-edit'&&selectedPatient&&<form onSubmit={saveUserEdit}><label>الاسم الكامل<input required value={form.full_name||''} onChange={e=>setForm({...form,full_name:e.target.value})}/></label><label>البريد الإلكتروني<input required type='email' value={form.email||''} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>كلمة مرور جديدة (اختياري)<input type='password' minLength={8} value={form.password||''} onChange={e=>setForm({...form,password:e.target.value})} placeholder='اتركها فارغة بدون تغيير'/></label><label>الدور<select value={form.role||'reception'} onChange={e=>setForm({...form,role:e.target.value,permissions:{...(form.permissions||{}),modules:[...(roleModules[e.target.value]||['home'])]}})}><option value='reception'>سكرتارية</option><option value='doctor'>دكتور</option><option value='hair_team'>فريق زراعة</option><option value='image_manager'>مسؤول الصور</option><option value='finance'>حسابات</option><option value='admin'>Admin</option></select></label><label>الحساب نشط<input type='checkbox' checked={form.active!==false} onChange={e=>setForm({...form,active:e.target.checked})}/></label><div className='span2 permission-box'><b>الفروع المسموح بها</b><div className='permission-grid'>{branches.map(b=><label className='permission-option' key={b.id}><input type='checkbox' checked={(form.branch_ids||[]).includes(b.id)} onChange={e=>setForm({...form,branch_ids:e.target.checked?[...(form.branch_ids||[]),b.id]:(form.branch_ids||[]).filter((x:string)=>x!==b.id)})}/><span>{b.name}</span></label>)}</div></div><div className="modal-actions"><button type="button" className="cancel" onClick={()=>setModal('')}>إغلاق</button><button type="submit" className="add-btn" disabled={busy||!!form.operation_saved}>{busy?'جارٍ الحفظ…':form.operation_saved?'تم إنشاء العملية':'حفظ'}</button></div></form>}
 {modal==='user'&&<form onSubmit={saveUser}><label>الاسم الكامل<input required value={form.full_name||''} onChange={e=>setForm({...form,full_name:e.target.value})}/></label><label>البريد (للدخول)<input required type="email" value={form.email||''} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>كلمة المرور<input required type="password" minLength={8} value={form.password||''} onChange={e=>setForm({...form,password:e.target.value})}/></label><label>الدور<select value={form.role||'reception'} onChange={e=>{const role=e.target.value;setForm({...form,role,permissions:{...(form.permissions||{}),modules:[...(roleModules[role]||['home'])]}})}}><option value="reception">سكرتارية</option><option value="doctor">دكتور</option><option value="hair_team">فريق زراعة</option><option value="image_manager">مسؤول الصور</option><option value="finance">حسابات</option><option value="admin">Admin</option></select></label><div className="span2 permission-box"><b>الفروع المسموح للمستخدم بالعمل فيها</b><small>اختار فرعًا واحدًا أو أكثر. المستخدم يرى بيانات الفروع المحددة فقط.</small><div className="permission-grid">{branches.map(b=><label key={b.id} className="permission-option"><input type="checkbox" checked={(form.branch_ids||[]).includes(b.id)} onChange={e=>{const current=form.branch_ids||[];const next=e.target.checked?[...current,b.id]:current.filter((x:string)=>x!==b.id);setForm({...form,branch_ids:next,branch_id:next[0]||''});}}/><span>{b.name}</span></label>)}</div></div><div className="span2 permission-box"><b>صلاحيات الوحدات لهذا المستخدم</b><small>اختار الأقسام التي يقدر يفتحها. الصلاحيات المحددة هنا هي الأقسام المتاحة لهذا المستخدم داخل دوره.</small><div className="permission-grid">{nav.filter(([k])=>k!=='home'&&k!=='users'&&(roleModules[form.role||'reception']||[]).includes(k)).map(([key,icon,label])=><label key={key} className="permission-option"><input type="checkbox" checked={(form.permissions?.modules||[]).includes(key)} onChange={e=>{const current=Array.isArray(form.permissions?.modules)?form.permissions.modules:[];const next=e.target.checked?[...current,key]:current.filter((x:string)=>x!==key);setForm({...form,permissions:{...(form.permissions||{}),modules:next}});}}/><span>{label}</span></label>)}</div></div><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='permissions'&&selectedPatient&&<form onSubmit={saveUserPermissions}><div className="span2 permission-box"><b>فروع {selectedPatient.full_name}</b><small>حدد كل الفروع التي يستطيع هذا المستخدم العمل فيها.</small><div className="permission-grid">{branches.map(b=><label key={b.id} className="permission-option"><input type="checkbox" checked={editUserBranchIds.includes(b.id)} onChange={e=>setEditUserBranchIds(current=>e.target.checked?[...current,b.id]:current.filter(x=>x!==b.id))}/><span>{b.name}</span></label>)}</div></div><div className="span2 permission-box"><b>صلاحيات {selectedPatient.full_name}</b><small>تقدر تقلل أو تزيد الأقسام المتاحة ضمن الدور الحالي.</small><div className="permission-grid">{nav.filter(([k])=>k!=='home'&&k!=='users'&&(roleModules[selectedPatient.role]||[]).includes(k)).map(([key,icon,label])=><label key={key} className="permission-option"><input type="checkbox" checked={(form.permissions?.modules||[]).includes(key)} onChange={e=>{const current=Array.isArray(form.permissions?.modules)?form.permissions.modules:[];const next=e.target.checked?[...current,key]:current.filter((x:string)=>x!==key);setForm({...form,permissions:{...(form.permissions||{}),modules:next}});}}/><span>{label}</span></label>)}</div></div><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='patient-visit'&&selectedPatient&&<form onSubmit={savePatientVisit}><label className="span2">تاريخ الزيارة<DateTimePicker value={form.visited_at||asLocalInput()} onChange={v=>setForm({...form,visited_at:v})} label="تاريخ الزيارة"/></label><label className="span2">شكوى المريض<textarea value={form.complaint||''} onChange={e=>setForm({...form,complaint:e.target.value})} placeholder="الشكوى الرئيسية..."/></label><label className="span2">التشخيص<textarea value={form.diagnosis||''} onChange={e=>setForm({...form,diagnosis:e.target.value})} placeholder="التشخيص الطبي..."/></label><label className="span2">الفحص<textarea value={form.examination||''} onChange={e=>setForm({...form,examination:e.target.value})} placeholder="نتائج الفحص..."/></label><label className="span2">الخطة العلاجية<textarea value={form.treatment_plan||''} onChange={e=>setForm({...form,treatment_plan:e.target.value})} placeholder="خطة العلاج..."/></label><label className="span2">الروشتة<textarea value={form.prescription||''} onChange={e=>setForm({...form,prescription:e.target.value})} placeholder="الأدوية وتعليمات الاستخدام..."/></label><label className="span2">ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label><ModalActions close={()=>setModal('patient-details')} busy={busy}/></form>}
 {modal==='patient-edit'&&selectedPatient&&<form onSubmit={savePatientEdit}><label>الاسم<input required value={form.full_name||''} onChange={e=>setForm({...form,full_name:e.target.value})}/></label><label>تاريخ الميلاد<input type="date" value={form.date_of_birth||''} onChange={e=>setForm({...form,date_of_birth:e.target.value,age:ageFromDob(e.target.value)})}/></label><label>العمر<input type="number" value={form.age||''} onChange={e=>setForm({...form,age:e.target.value})}/></label><label>تاريخ الميلاد<input type='date' value={form.date_of_birth||''} onChange={e=>setForm({...form,date_of_birth:e.target.value,age:ageFromDob(e.target.value)})}/></label><label>النوع<select value={form.gender||''} onChange={e=>setForm({...form,gender:e.target.value})}><option value=''>—</option><option>ذكر</option><option>أنثى</option></select></label><label>الهاتف<input value={form.phone||''} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>العنوان<input value={form.address||''} onChange={e=>setForm({...form,address:e.target.value})}/></label><label>الرقم القومي<input value={form.national_id||''} onChange={e=>setForm({...form,national_id:e.target.value})}/></label><label>العنوان<input value={form.address||''} onChange={e=>setForm({...form,address:e.target.value})}/></label><label>النوع<select value={form.gender||''} onChange={e=>setForm({...form,gender:e.target.value})}><option value="">—</option><option>ذكر</option><option>أنثى</option></select></label><label>مصدر الوصول<input value={form.acquisition_source||''} onChange={e=>setForm({...form,acquisition_source:e.target.value})}/></label><label className="span2">ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='patient-details'&&selectedPatient&&<div className="patient-detail patient-file">
  <div className="patient-profile-header"><div><h3>{selectedPatient.full_name}</h3><small>ملف #{selectedPatient.patient_number} · {selectedPatient.age?`${selectedPatient.age} سنة`:'العمر غير مسجل'}</small></div><div className="patient-profile-actions">{['admin','reception'].includes(profile?.role)&&<button className="row-action" onClick={()=>{setForm({...selectedPatient,...(patientPrivate||{})});setModal('patient-edit')}}>تعديل البيانات</button>}{['admin','reception'].includes(profile?.role)&&<button className="add-btn" onClick={()=>{setForm({});setModal('patient-visit')}}>+ تسجيل زيارة طبية</button>}</div></div>
  <div className="patient-tabs"><button className={patientTab==='overview'?'active':''} onClick={()=>setPatientTab('overview')}>الملخص</button><button className={patientTab==='clinical'?'active':''} onClick={()=>setPatientTab('clinical')}>السجل الطبي</button>{profile?.role!=='doctor'&&<button className={patientTab==='appointments'?'active':''} onClick={()=>setPatientTab('appointments')}>المواعيد</button>}<button className={patientTab==='operations'?'active':''} onClick={()=>setPatientTab('operations')}>العمليات</button>{['admin','finance','reception'].includes(profile?.role)&&<button className={patientTab==='finance'?'active':''} onClick={()=>setPatientTab('finance')}>المالية</button>}<button className={patientTab==='files'?'active':''} onClick={()=>setPatientTab('files')}>صور المريض</button></div>
  {patientTab==='overview'&&<div className="patient-overview"><div className="patient-info-grid"><div><small>العمر</small><b>{selectedPatient.age||'—'}</b></div><div><small>مصدر الوصول</small><b>{selectedPatient.acquisition_source||'—'}</b></div><div><small>عدد الزيارات</small><b>{patientVisits.length}</b></div>{profile?.role!=='doctor'&&<div><small>عدد المواعيد</small><b>{patientAppointments.length}</b></div>}{profile?.role==='doctor'&&<div><small>آخر زيارة طبية</small><b>{patientVisits[0]?.visited_at?dateTime(patientVisits[0].visited_at):'لا توجد زيارة طبية مسجلة'}</b></div>}<div><small>عمليات زراعة الشعر</small><b>{patientOperations.length}</b></div><div><small>صور وملفات</small><b>{patientImages.length}</b></div></div>{patientPrivate&&profile?.role!=='doctor'&&<div className="private-box"><b>بيانات الإدارة</b><p>الهاتف: {patientPrivate.phone||'—'}</p><p>العنوان: {patientPrivate.address||'—'}</p><p>الرقم القومي: {patientPrivate.national_id||'—'}</p></div>}<div className="private-box"><b>ملاحظات ملف المريض</b><p>{selectedPatient.notes||'لا توجد ملاحظات مسجلة.'}</p></div></div>}
  {patientTab==='clinical'&&<div><div className="patient-tab-heading"><h3>السجل الطبي والزيارات</h3>{profile?.role!=='doctor'&&<button className="add-btn" onClick={()=>{setForm({});setModal('patient-visit')}}>+ إضافة زيارة / ملاحظة طبية</button>}</div>{patientVisits.length===0?<div className="empty">لا يوجد سجل زيارات طبي حتى الآن.</div>:patientVisits.map(v=><div className="patient-record-card" key={v.id}><b>{dateTime(v.visited_at)}</b>{v.complaint&&<p><strong>الشكوى:</strong> {v.complaint}</p>}{v.diagnosis&&<p><strong>التشخيص:</strong> {v.diagnosis}</p>}{v.examination&&<p><strong>الفحص:</strong> {v.examination}</p>}{v.treatment_plan&&<p><strong>الخطة العلاجية:</strong> {v.treatment_plan}</p>}{v.prescription&&<p><strong>العلاج / الروشتة:</strong> {v.prescription}</p>}{v.notes&&<p><strong>ملاحظات:</strong> {v.notes}</p>}</div>)}</div>}
  {patientTab==='appointments'&&profile?.role!=='doctor'&&<div><h3>سجل المواعيد</h3>{patientAppointments.length===0?<div className="empty">لا يوجد مواعيد مرتبطة بالملف.</div>:patientAppointments.map(a=><div className="patient-record-card" key={a.id}><b>{dateTime(a.scheduled_at)}</b><p>الخدمة: {a.kind||a.service||'—'} · الحالة: {flowLabels[a.flow]||a.flow||'—'}</p><p>الرسوم: {money(a.fee)}</p>{a.notes&&<p>{a.notes}</p>}</div>)}</div>}
  {patientTab==='operations'&&<div><h3>عمليات زراعة الشعر</h3>{patientOperations.length===0?<div className="empty">لا توجد عمليات مرتبطة بالملف.</div>:patientOperations.map(o=><div className="patient-record-card" key={o.id}><b>{o.scheduled_at?dateTime(o.scheduled_at):'موعد العملية غير محدد'}</b>{['admin','reception','finance'].includes(profile?.role)&&<p>الإجمالي: {money(o.total_amount)} · المقدم: {money(o.deposit_amount)} · المتبقي: {money(Math.max(0,Number(o.total_amount||0)-Number(o.deposit_amount||0)))}</p>}<p>نوع الإجراء: {o.procedure_type||'—'} · الحالة: {o.status||'—'}</p><p>البصيلات المتوقعة: {o.planned_grafts??'—'} · الفعلية: {o.actual_grafts??'—'}</p><p>دكتور الزراعة: {o.implant_doctor_name||'—'} · فريق التفتيح: {o.opening_doctor_names||'—'}</p>{o.chronic_disease&&<p><strong>أمراض مزمنة:</strong> {o.chronic_disease_details||'نعم'}</p>}{o.transplant_team&&<p><strong>فريق الزراعة:</strong> {o.transplant_team}</p>}{o.notes&&<p><strong>ملاحظات العملية:</strong> {o.notes}</p>}</div>)}</div>}
  {patientTab==='finance'&&<div><div className="patient-profile-actions"><h3>الحساب المالي للعميل</h3>{['admin','reception'].includes(profile?.role)&&patientOperations.some((o:Row)=>Number(o.total_amount||0)>Number(o.deposit_amount||0))&&<button className="add-btn" onClick={()=>{const op=patientOperations.find((o:Row)=>Number(o.total_amount||0)>Number(o.deposit_amount||0));if(op){setSelectedPatient(op);setForm({operation_id:op.id,payment_method:'cash',paid_at:asLocalInput()});setModal('operation-payment');}}}>＋ تسجيل دفعة عملية</button>}</div>{patientOperations.length>0&&<div className="overview-grid">{patientOperations.map((o:Row)=><div className="stat-card" key={o.id}><div className="stat-label">عملية · {dateTime(o.scheduled_at)}</div><div>الإجمالي: {money(o.total_amount)}</div><div>المدفوع: {money(o.deposit_amount)}</div><b>المتبقي: {money(Math.max(0,Number(o.total_amount||0)-Number(o.deposit_amount||0)))}</b></div>)}</div>}<h3>الحركات المالية المرتبطة بالمريض</h3>{patientTransactions.length===0?<div className="empty">لا توجد حركات مالية مرتبطة بالمريض أو لا توجد صلاحية عرضها.</div>:patientTransactions.map(t=><div className="patient-record-card" key={t.id}><b>{dateTime(t.paid_at)}</b><p>{t.direction==='income'?'إيراد':'مصروف'} · {money(t.amount)} · {paymentLabels[t.payment_method]||t.payment_method}</p><p>{t.description}</p></div>)}</div>}
  {['admin','image_manager'].includes(profile?.role) && (
  <>
    <div className="patient-upload-box">
      <label htmlFor="patient-multiple-images" className="patient-upload-button">
        <span>＋</span>
        اختيار صور متعددة
      </label>

      <input
        id="patient-multiple-images"
        className="patient-hidden-file-input"
        type="file"
        accept="image/*"
        multiple
        disabled={busy}
        onChange={uploadImage}
      />

      <small>يمكنك تحديد أكثر من صورة في نفس المرة</small>
    </div>

    {uploadProgress && (
      <small className="muted">{uploadProgress}</small>
    )}
  </>
)}
  {patientTab==='files'&&<div><h3>صور وملفات المريض</h3>{patientImages.length===0?<div className="empty">لا توجد صور أو ملفات مسجلة لهذا المريض.</div>:<div className="patient-images-grid" style={{display:'flex',flexDirection:'column',alignItems:'stretch',gap:10}}>{patientImages.map(img=><div key={img.id} className="patient-image-card" style={{display:'flex',flexDirection:'row',alignItems:'center',gap:12,padding:9,border:'1px solid var(--border,#e5e7eb)',borderRadius:10,background:'var(--card,#fff)',width:'100%',boxSizing:'border-box'}}><img src={img.url} alt={img.description||'صورة المريض'} title="اضغط لعرض الصورة بالحجم الكامل" onClick={()=>setViewingPatientImage(img)} style={{width:76,height:76,minWidth:76,objectFit:'cover',borderRadius:8,cursor:'zoom-in',border:'1px solid #ddd'}}/><div style={{display:'flex',flexDirection:'column',alignItems:'flex-start',gap:5,flex:1,minWidth:0}}><p style={{margin:0,overflowWrap:'anywhere'}}>{img.description||'صورة المريض'}</p><small>{dateTime(img.uploaded_at)}</small>{['admin','image_manager'].includes(profile?.role)&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('patient_images',img)}>حذف</button>}</div></div>)}</div>}{viewingPatientImage&&<div role="dialog" aria-modal="true" aria-label="معاينة صورة المريض" onClick={()=>setViewingPatientImage(null)} style={{position:'fixed',inset:0,zIndex:10000,background:'rgba(0,0,0,.88)',display:'flex',alignItems:'center',justifyContent:'center',padding:20,cursor:'zoom-out'}}><button type="button" aria-label="إغلاق الصورة" onClick={()=>setViewingPatientImage(null)} style={{position:'absolute',top:18,right:20,border:0,borderRadius:20,width:38,height:38,fontSize:24,cursor:'pointer',background:'#fff',color:'#222'}}>×</button><img src={viewingPatientImage.url} alt={viewingPatientImage.description||'صورة المريض'} onClick={e=>e.stopPropagation()} style={{display:'block',maxWidth:'min(94vw,1200px)',maxHeight:'88vh',width:'auto',height:'auto',objectFit:'contain',borderRadius:8,boxShadow:'0 8px 40px rgba(0,0,0,.45)',cursor:'default'}}/></div>}</div>}
 </div>}
 {modal==='employee-advance'&&<form onSubmit={addEmployeeAdvance}><label>الموظف<select required value={form.employee_id||''} onChange={e=>setForm({...form,employee_id:e.target.value})}><option value="">اختيار الموظف</option>{staff.map((u:Row)=><option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label><label>قيمة السلفة<input required type="number" min="1" value={form.amount||''} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label>التاريخ<DateTimePicker value={form.advance_date||asLocalInput()} onChange={v=>setForm({...form,advance_date:v})} label="تاريخ السلفة"/></label><label className="span2">ملاحظات<textarea value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='advance-payment'&&<form onSubmit={addAdvancePayment}><label>قيمة السداد<input required type="number" min="1" value={form.amount||''} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label>طريقة السداد<select value={form.payment_method||'cash'} onChange={e=>setForm({...form,payment_method:e.target.value})}>{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>التاريخ<DateTimePicker value={form.paid_at||asLocalInput()} onChange={v=>setForm({...form,paid_at:v})} label="تاريخ السداد"/></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='operation-reschedule'&&<form onSubmit={rescheduleOperation}><label>الموعد الجديد<DateTimePicker value={form.scheduled_at||''} onChange={v=>setForm({...form,scheduled_at:v})} label="الموعد الجديد"/></label><ModalActions close={()=>setModal('operation-details')} busy={busy}/></form>}
 {modal==='operation-payment'&&<form onSubmit={addOperationPayment}><label>تاريخ الدفعة<DateTimePicker value={form.paid_at||asLocalInput()} onChange={v=>setForm({...form,paid_at:v})} label="تاريخ الدفعة"/></label><label>قيمة الدفعة<input required type="number" min="1" value={form.amount||''} onChange={e=>setForm({...form,amount:e.target.value})}/></label><label>طريقة الدفع<select value={form.payment_method||'cash'} onChange={e=>setForm({...form,payment_method:e.target.value})}>{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><ModalActions close={()=>setModal('')} busy={busy}/></form>}
 {modal==='operation-details'&&selectedPatient&&<div className="patient-detail"><div className="patient-profile-actions">{['admin','reception'].includes(profile?.role)&&<button className="add-btn" onClick={()=>{void openOperationEdit(selectedPatient);}}>تعديل تفاصيل العملية</button>}</div><p>عملية: {patients.find(p=>p.id===selectedPatient.patient_id)?.full_name||selectedPatient.patient_id}</p>{['admin','reception','finance'].includes(profile?.role)&&<p>إجمالي العملية: {money(selectedPatient.total_amount)} · المدفوع: {money(selectedPatient.deposit_amount)} · المتبقي: {money(Math.max(0,Number(selectedPatient.total_amount)-Number(selectedPatient.deposit_amount)))}</p>}{['admin','reception'].includes(profile?.role)&&<button className="row-action" onClick={()=>{setForm({operation_id:selectedPatient.id,payment_method:'cash'});setModal('operation-payment')}}>تسجيل دفعة جديدة</button>}<p>نوع الإجراء: {selectedPatient.procedure_type||'—'} · الحالة التشغيلية: {selectedPatient.status||'—'}</p><p>حالة الحجز: {bookingStatusLabels[selectedPatient.booking_status||'confirmed']||'مؤكدة'}</p>{['admin','reception'].includes(profile?.role)&&<div className="patient-profile-actions"><select aria-label="حالة حجز العملية" value={selectedPatient.booking_status||'confirmed'} onChange={async e=>{const next=e.target.value;const upd=await supabase!.from('operations').update({booking_status:next,previous_scheduled_at:next==='postponed'?selectedPatient.scheduled_at:selectedPatient.previous_scheduled_at}).eq('id',selectedPatient.id).select('*').single();if(upd.error)setError(upd.error.message);else{setSelectedPatient(upd.data);await refresh();}}}><option value="confirmed">مؤكدة</option><option value="scheduled">في الموعد</option><option value="postponed">تم التأجيل</option><option value="cancelled">تم الإلغاء</option></select>{selectedPatient.booking_status==='postponed'&&<button className="row-action" onClick={()=>{setForm({scheduled_at:asLocalInput(new Date(selectedPatient.scheduled_at||Date.now())),booking_status:'confirmed'});setModal('operation-reschedule');}}>تحديد موعد جديد</button>}</div>}<p>البصيلات المتوقعة: {selectedPatient.planned_grafts??'—'} · الفعلية: {selectedPatient.actual_grafts??'—'}</p><p>دكتور / أطباء التفتيح: {selectedPatient.opening_doctor_names||'—'}</p><p>دكتور الزراعة: {selectedPatient.implant_doctor_name||'—'}</p><p>دكتور الاقتطاف: {staff.find(s=>s.id===selectedPatient.extractor_doctor_id)?.full_name||'—'}</p>{selectedPatient.chronic_disease&&<p><strong>أمراض مزمنة:</strong> {selectedPatient.chronic_disease_details||'نعم'}</p>}{selectedPatient.transplant_team&&<p><strong>فريق الزراعة:</strong> {selectedPatient.transplant_team}</p>}{selectedPatient.notes&&<p><strong>ملاحظات العملية:</strong> {selectedPatient.notes}</p>}{selectedPatient.lab_remarks&&Object.keys(selectedPatient.lab_remarks).length>0&&<div><b>ملاحظات التحاليل</b>{Object.entries(selectedPatient.lab_remarks).map(([k,v])=><p key={k}>{k}: {String(v||'—')}</p>)}</div>}<button className="row-action" onClick={async()=>{if(!supabase)return;const labs=await supabase.from('operation_labs').select('*').eq('operation_id',selectedPatient.id);if(labs.error){setError(labs.error.message);return;}setForm({labs_data:labs.data||[]});setModal('operation-labs')}}>التحاليل</button></div>}
 {modal==='operation-labs'&&<div className="patient-detail">{(form.labs_data||[]).map((lab:Row)=><div className="detail-line" key={lab.id}><span>{lab.test_name}</span><span>{lab.status==='received'?'تم الاستلام':'لم يتم الاستلام'}</span>{(lab.remarks||lab.notes)&&<small>{lab.remarks||lab.notes}</small>}{lab.status!=='received'&&profile?.role!=='doctor'&&<button className="row-action" onClick={async()=>{const r=await supabase!.from('operation_labs').update({status:'received',received_at:new Date().toISOString(),received_by:profile.id}).eq('id',lab.id);if(r.error)setError(r.error.message);else setForm({...form,labs_data:form.labs_data.map((x:Row)=>x.id===lab.id?{...x,status:'received'}:x)});}}>تم الاستلام</button>}{isAdmin&&<button className="row-action delete-action" disabled={busy} onClick={()=>deleteRecord('operation_labs',lab)}>حذف</button>}</div>)}{['admin','reception'].includes(profile?.role)&&<button className="row-action" onClick={()=>{setForm({...selectedPatient,...(patientPrivate||{})});setModal('patient-edit')}}>تعديل البيانات</button>}<button className="cancel" onClick={()=>setModal('')}>إغلاق</button></div>}
 </div></div>}
 </div>
}
function ModalActions({close,busy}:{close:()=>void;busy:boolean}){return <div className="modal-actions"><button type="button" className="cancel" onClick={close}>إلغاء</button><button type="submit" className="add-btn" disabled={busy}>{busy?'جارٍ الحفظ…':'حفظ'}</button></div>}
async function watermarkFile(file:File):Promise<File>{try{if(!file.type.startsWith('image/'))return file;const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');if(!ctx)return file;ctx.drawImage(bitmap,0,0);const logo=new Image();logo.src='/hair-clinic-logo.jpg';await new Promise<void>(resolve=>{logo.onload=()=>resolve();logo.onerror=()=>resolve();});const pad=Math.max(16,canvas.width*.02);const logoW=Math.min(canvas.width*.23,320);const logoH=logo.naturalWidth?logoW*(logo.naturalHeight/logo.naturalWidth):logoW*.5;if(logo.naturalWidth){ctx.globalAlpha=.55;ctx.drawImage(logo,canvas.width-logoW-pad,canvas.height-logoH-pad,logoW,logoH);ctx.globalAlpha=1;}else{ctx.fillStyle='rgba(255,255,255,.45)';ctx.font=`bold ${Math.max(14,canvas.width*.025)}px Arial`;ctx.fillText('DHC HAIR EXPERTS',canvas.width-pad-210,canvas.height-pad-12);}const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,file.type==='image/png'?'image/png':'image/jpeg',.92));if(!blob)return file;return new File([blob],file.name,{type:blob.type});}catch{return file;}}

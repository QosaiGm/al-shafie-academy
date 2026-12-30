import { FormEvent, ReactNode, useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2, ChevronLeft, CircleHelp, Clock3, Download, Expand, FileQuestion, GraduationCap, Home as HomeIcon, Languages, Library, LogOut, Megaphone, Menu, MessageCircle, Play, Plus, Search, Send, Settings, ShieldCheck, Sparkles, Trash2, Users, Video, Wallet, X } from 'lucide-react'
import { configured, supabase } from '../lib/supabase'
import { appRedirectUrl, publicAsset } from '../lib/publicAsset'
import './portal.css'
import './modern.css'
import './mobile-pwa.css'
import { AllStudentsPanel, StudentExamsPage, StudentLibraryPage, StudentRevisionPlansPage, TeacherAnnouncementsPanel, TeacherExamsPanel, TeacherLibraryPanel, TeacherRevisionPlansPanel } from './TeacherTools'
import { AccountControls } from './AccountControls'
import { NotificationsBell, StudentAnnouncements } from './Notifications'
import { SemesterPaymentPage, StudentSemesterBilling, TeacherSemesterSettings } from './SemesterBilling'
import { AudiencePicker, AudienceKey, audienceLabel } from './AudiencePicker'
import { formatLocale, Language, localizeDom, translateText } from './localization'

type Semester = 'semester_one'|'semester_two'
type StudyPlan = 'semester_one'|'semester_two'|'both'|'monthly'
type Lesson = { id:string; title:string; duration_minutes:number|null; bunny_video_id?:string|null; status?:string; is_preview?:boolean; semester?:Semester; academic_branch?:string; target_audiences?:AudienceKey[] }
type Course = { id:string; title:string; description:string; category:string; thumbnail_url:string|null; status?:string; lessons?:Lesson[] }
type SessionUser = { id:string; email?:string; user_metadata?:Record<string,unknown> }
type AuthSession = { access_token:string; user:SessionUser }
type AcademySettings = { academy_name:string; wallet_provider:string; wallet_number:string; wallet_holder:string; wallet_instructions:string; bank_name:string; bank_account_holder:string; bank_account_number:string; bank_iban:string; bank_instructions:string; palpay_number:string; palpay_holder:string; palpay_instructions:string; price_currency:string; semester_one_price_cents:number; semester_two_price_cents:number; both_semesters_price_cents:number; monthly_price_cents:number; semester_one_scientific_price_cents:number; semester_one_scientific_installments:number; semester_one_literary_price_cents:number; semester_one_literary_installments:number; semester_two_scientific_price_cents:number; semester_two_scientific_installments:number; semester_two_literary_price_cents:number; semester_two_literary_installments:number; semester_pricing?:Record<string,{price_cents:number;installments:number;amounts_cents:number[]}> }
type PaymentMethod = 'jawwal_pay'|'bank_of_palestine'|'palpay'
type InstallPromptEvent = Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed';platform:string}>}

const demoCourse:Course={id:'starter',title:'اللغة الإنجليزية — التوجيهي الفلسطيني',category:'الصف الثاني عشر · فلسطين',description:'دروس منظمة لمادة اللغة الإنجليزية حسب المنهاج الفلسطيني، مع متابعة الطالب وامتحانات ومراجعة.',thumbnail_url:null,lessons:[{id:'preview-1',title:'الوحدة الأولى · الدرس الأول',duration_minutes:25,is_preview:true},{id:'preview-2',title:'قواعد اللغة الإنجليزية',duration_minutes:30,is_preview:true}]}
const defaultSettings:AcademySettings={academy_name:'Al-Shafie Academy',wallet_provider:'Jawwal Pay',wallet_number:'',wallet_holder:'',wallet_instructions:'',bank_name:'بنك فلسطين',bank_account_holder:'',bank_account_number:'',bank_iban:'',bank_instructions:'',palpay_number:'',palpay_holder:'',palpay_instructions:'',price_currency:'ILS',semester_one_price_cents:15000,semester_two_price_cents:0,both_semesters_price_cents:0,monthly_price_cents:0,semester_one_scientific_price_cents:15000,semester_one_scientific_installments:3,semester_one_literary_price_cents:15000,semester_one_literary_installments:3,semester_two_scientific_price_cents:0,semester_two_scientific_installments:3,semester_two_literary_price_cents:0,semester_two_literary_installments:3}
const planLabels:Record<string,string>={semester_one:'الفصل الأول',semester_two:'الفصل الثاني',both:'اشتراك سابق',monthly:'اشتراك سابق'}
const paymentMethodLabels:Record<PaymentMethod,string>={jawwal_pay:'محفظة جوال باي',bank_of_palestine:'تحويل بنكي · بنك فلسطين',palpay:'محفظة PalPay'}
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isUuid=(value:string|undefined):value is string=>Boolean(value&&UUID_PATTERN.test(value))
function getBrowserDeviceId(){const key='alshafie-device-id';try{let value=window.localStorage.getItem(key);if(!value){value=globalThis.crypto?.randomUUID?.()??`${Date.now()}-${Math.random()}-${Math.random()}`;window.localStorage.setItem(key,value)}return value}catch{return 'unavailable-device-id'}}
function useClock(){const [now,setNow]=useState(()=>new Date());useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),1000);return()=>clearInterval(timer)},[]);return now}

export default function App(){
  const [user,setUser]=useState<SessionUser|null>(null),[role,setRole]=useState('student'),[courses,setCourses]=useState<Course[]>([demoCourse]),[coursesLoaded,setCoursesLoaded]=useState(!configured),[busy,setBusy]=useState(false),[error,setError]=useState(''),[menu,setMenu]=useState(false),[profileIncomplete,setProfileIncomplete]=useState(false)
  const [language,setLanguage]=useState<Language>(()=>{try{return window.localStorage.getItem('alshafie-language')==='en'?'en':'ar'}catch{return 'ar'}})
  const [installPrompt,setInstallPrompt]=useState<InstallPromptEvent|null>(null),[installed,setInstalled]=useState(()=>window.matchMedia?.('(display-mode: standalone)').matches??false)
  const nav=useNavigate()
  useEffect(()=>{
    if(!import.meta.env.PROD||!('serviceWorker'in navigator))return
    const base=new URL(import.meta.env.BASE_URL,window.location.href)
    void navigator.serviceWorker.register(new URL('sw.js',base),{scope:base.pathname}).catch(error=>console.warn('PWA service worker registration failed',error))
  },[])
  useEffect(()=>{
    const capture=(event:Event)=>{event.preventDefault();setInstallPrompt(event as InstallPromptEvent)}
    const done=()=>{setInstalled(true);setInstallPrompt(null)}
    window.addEventListener('beforeinstallprompt',capture)
    window.addEventListener('appinstalled',done)
    return()=>{window.removeEventListener('beforeinstallprompt',capture);window.removeEventListener('appinstalled',done)}
  },[])
  async function installApp(){
    if(installed)return
    if(!installPrompt){window.alert(language==='en'?'Open your browser menu and choose “Install app” or “Add to Home Screen”. On iPhone, use Share → Add to Home Screen.':'افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». على iPhone اختر مشاركة ثم «إضافة إلى الشاشة الرئيسية».');return}
    await installPrompt.prompt()
    const choice=await installPrompt.userChoice
    if(choice.outcome==='accepted')setInstalled(true)
    setInstallPrompt(null)
  }
  useEffect(()=>{document.documentElement.dataset.theme='light';try{window.localStorage.removeItem('alshafie-theme')}catch{}},[])
  useEffect(()=>{document.documentElement.lang=language;document.documentElement.dir=language==='en'?'ltr':'rtl';try{window.localStorage.setItem('alshafie-language',language)}catch{}},[language])
  useEffect(()=>{
    const root=document.querySelector('.app')
    if(!root)return
    localizeDom(root,language)
    const observer=new MutationObserver(records=>{
      for(const record of records){
        if(record.type==='attributes'||record.type==='characterData')localizeDom(record.target,language)
        else for(const node of Array.from(record.addedNodes))localizeDom(node,language)
      }
    })
    observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['placeholder','title','aria-label']})
    return()=>observer.disconnect()
  },[language])
  async function activateSession(session:AuthSession){
    const {data:claimedRole,error:claimError}=await supabase.rpc('claim_student_device',{p_device_hash:getBrowserDeviceId()})
    if(claimError){await supabase.auth.signOut();setUser(null);setRole('student');setProfileIncomplete(false);setError(claimError.message.includes('تواصل مع الأستاذ')?claimError.message:'تعذّر اعتماد تسجيل الدخول. إذا سبق وسجّلت الخروج، اطلب من الأستاذ إعادة السماح لحسابك.');return false}
    const {data:profile,error:profileError}=await supabase.from('profiles').select('role,whatsapp_number,academic_branch').eq('id',session.user.id).maybeSingle()
    if(profileError||!profile){await supabase.auth.signOut();setUser(null);setError('تعذّر تحميل بيانات الحساب. تواصل مع الأستاذ.');return false}
    const sessionRole=String(claimedRole??profile.role??'student')
    setRole(sessionRole)
    setProfileIncomplete(!['teacher','admin'].includes(sessionRole)&&(!profile.whatsapp_number||!profile.academic_branch))
    setUser(session.user)
    setError('')
    return true
  }
  useEffect(()=>{if(!configured)return;let active=true;const authCallback=new URLSearchParams(window.location.search).has('code')||window.location.hash.includes('access_token=');supabase.auth.getSession().then(async({data})=>{if(!active||!data.session)return;await activateSession(data.session as AuthSession);if(authCallback)nav('/dashboard')});const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){setUser(null);setRole('student');setProfileIncomplete(false)}});return()=>{active=false;subscription.unsubscribe()}},[nav])
  useEffect(()=>{if(!configured){setCoursesLoaded(true);return}let active=true;supabase.from('courses').select('id,title,description,category,thumbnail_url,status,lessons(id,title,duration_minutes,bunny_video_id,status,is_preview,semester,academic_branch,target_audiences)').eq('status','published').then(({data})=>{if(!active)return;if(data?.length)setCourses(data as Course[]);setCoursesLoaded(true)});return()=>{active=false}},[])
  useEffect(()=>{if(!user||!configured)return;void supabase.rpc('refresh_overdue_semester_subscriptions')},[user?.id])
  async function auth(e:FormEvent<HTMLFormElement>,mode:'login'|'signup'){
    e.preventDefault();setError('');setBusy(true);const fd=new FormData(e.currentTarget);const email=String(fd.get('email')),password=String(fd.get('password'))
    if(mode==='signup'){
      const metadata={full_name:String(fd.get('full_name')),whatsapp_number:String(fd.get('whatsapp_number')),academic_branch:String(fd.get('academic_branch'))}
      const {data,error:signupError}=await supabase.auth.signUp({email,password,options:{data:metadata,emailRedirectTo:appRedirectUrl()}})
      if(signupError)setError(signupError.message);else if(!data.session||!data.user)setError('تم إنشاء الحساب. افحص بريدك لتأكيده، ثم سجّل الدخول.');else if(await activateSession(data.session as AuthSession))nav('/dashboard')
    }else{
      const {data,error:loginError}=await supabase.auth.signInWithPassword({email,password})
      if(loginError)setError(loginError.message);else if(data.session&&await activateSession(data.session as AuthSession))nav('/dashboard')
    }
    setBusy(false)
  }
  async function logout(){await supabase.auth.signOut();document.documentElement.dataset.theme='light';setUser(null);setRole('student');nav('/')}
  function studentRoute(content:ReactNode):ReactNode{if(!user)return <Auth mode="login" onSubmit={auth} error={error} busy={busy}/>;return content}
  const isStaff=['teacher','admin'].includes(role)
  return <div className={user?`app app-with-sidebar ${isStaff?'app-staff':'app-student'}`:''} dir={language==='en'?'ltr':'rtl'}>{user&&(isStaff?<TeacherTopNavigation user={user} logout={logout} language={language} onInstall={installApp} installed={installed} courses={courses}/>:<StudentTopNavigation user={user} logout={logout} language={language} onInstall={installApp} installed={installed} courses={courses}/>)}<div className={user?`app-main authenticated-main${isStaff?'':' app-student-main'}`:'app-main'}>{user?null:<header className="topbar"><Link className="brand" to="/"><span className="brand-icon"><img src={publicAsset('academy-192.png')} alt=""/></span><span>الشافعي</span></Link><nav className={menu?'nav open':'nav'}><Link to="/courses" onClick={()=>setMenu(false)}>المواد والدروس</Link><a href="/#about" onClick={()=>setMenu(false)}>عن الأكاديمية</a></nav><div className="top-actions"><Link className="login-link" to="/login">تسجيل الدخول</Link><Link className="button button-dark button-small" to="/signup">إنشاء حساب <ArrowLeft size={15}/></Link>{!installed&&<button className="install-app-button" type="button" onClick={installApp}><Download size={15}/><span>تثبيت التطبيق</span></button>}<button className="icon-button mobile-menu" aria-label="القائمة" onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button></div></header>}
    {!configured&&<div className="setup-banner"><CircleHelp size={15}/> وضع المعاينة · فعّل Supabase لتشغيل الحسابات والدفع.</div>}
    <Routes><Route path="/" element={<Home courses={courses}/>}/><Route path="/courses" element={<CoursePage courses={courses} user={user}/>}/><Route path="/courses/:id" element={<CoursePage courses={courses} user={user}/>}/><Route path="/payment/:courseId" element={user?<SemesterPaymentPage user={user} courses={courses} coursesLoaded={coursesLoaded}/>:<Auth mode="login" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/lesson/:lessonId" element={<LessonPage user={user}/>}/><Route path="/teacher" element={user?<TeacherDashboard user={user}/>:<Auth mode="login" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/library" element={studentRoute(<StudentLibraryPage user={user!}/>)} /><Route path="/exams" element={studentRoute(<StudentExamsPage user={user!}/>)} /><Route path="/revision" element={studentRoute(<StudentRevisionPlansPage user={user!}/>)} /><Route path="/settings" element={studentRoute(<StudentSettingsPage user={user!} language={language} onLanguageChange={setLanguage}/>)} /><Route path="/support" element={user?<SupportPage user={user}/>:<Auth mode="login" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/complete-profile" element={user?<CompleteProfile user={user} onComplete={()=>{setProfileIncomplete(false);nav('/dashboard')}}/>:<Auth mode="login" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/login" element={<Auth mode="login" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/signup" element={<Auth mode="signup" onSubmit={auth} error={error} busy={busy}/>}/><Route path="/dashboard" element={user&&profileIncomplete?<CompleteProfile user={user} onComplete={()=>{setProfileIncomplete(false);nav('/dashboard')}}/>:studentRoute(<StudentDashboard user={user!} courses={courses}/>)} /><Route path="*" element={<Home courses={courses}/>}/></Routes>
    <footer><Link className="brand" to="/"><span className="brand-icon"><img src={publicAsset('academy-192.png')} alt=""/></span><span>الشافعي</span></Link><span>أكاديمية الشافعي · التوجيهي الفلسطيني</span>{user&&<Link to="/support">محادثات الطلاب</Link>}</footer></div></div>
}


function HeaderSearch({language,courses}:{language:Language;courses:Course[]}){const [query,setQuery]=useState('');const nav=useNavigate();const normalized=query.trim().toLocaleLowerCase();const matches=normalized?courses.flatMap(course=>{const out:Array<{label:string;detail:string;to:string}>=[];if(course.title.toLocaleLowerCase().includes(normalized)||course.description.toLocaleLowerCase().includes(normalized))out.push({label:course.title,detail:language==='en'?'Subject':'المادة',to:'/courses/'+course.id});for(const lesson of course.lessons??[])if(lesson.title.toLocaleLowerCase().includes(normalized))out.push({label:lesson.title,detail:course.title,to:'/lesson/'+lesson.id});return out}).slice(0,8):[];return <div className="header-search-wrap"><form className="header-search" role="search" onSubmit={event=>{event.preventDefault();if(matches[0]){nav(matches[0].to);setQuery('')}}}><Search size={15}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder={language==='en'?'Search lessons and subjects':'ابحث في الدروس والمواد'} aria-label={language==='en'?'Search the platform':'ابحث في المنصة'}/></form>{normalized&&<div className="header-search-results">{matches.length?matches.map((item,index)=><button type="button" key={item.to+'-'+index} onClick={()=>{nav(item.to);setQuery('')}}><b>{item.label}</b><small>{item.detail}</small></button>):<span>{language==='en'?'No results':'ما في نتائج مطابقة'}</span>}</div>}</div>}
function HeaderAccount({user,logout,language,showNotifications=false,onInstall,installed}:{user:SessionUser;logout:()=>void;language:Language;showNotifications?:boolean;onInstall:()=>void;installed:boolean}){const [open,setOpen]=useState(false);const name=String(user.user_metadata?.full_name??user.email??(language==='en'?'Student':'طالب'));return <div className="header-account"><div className="header-account-controls">{showNotifications&&<NotificationsBell user={user}/>}<button type="button" className="header-account-trigger" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><span className="header-account-name">{name}</span><span className="avatar">{String(user.user_metadata?.full_name??(language==='en'?'S':'ط')).slice(0,1)}</span></button></div>{open&&<div className="header-account-menu">{!installed&&<button type="button" onClick={()=>{setOpen(false);onInstall()}}><Download size={15}/>{language==='en'?'Install app':'تثبيت التطبيق'}</button>}<Link to="/settings" onClick={()=>setOpen(false)}><Settings size={15}/>{language==='en'?'Settings':'الإعدادات'}</Link><button type="button" onClick={logout}><LogOut size={15}/>{language==='en'?'Log out':'تسجيل الخروج'}</button></div>}</div>}
function StudentTopNavigation({user,logout,language,onInstall,installed,courses}:{user:SessionUser;logout:()=>void;language:Language;onInstall:()=>void;installed:boolean;courses:Course[]}){const {pathname}=useLocation();const links:Array<[string,string]>= language==='en'?[['/dashboard','Home'],['/courses','Lessons'],['/library','Library'],['/exams','Exams'],['/revision','Revision'],['/support','Chat']]:[['/dashboard','مساحتي'],['/courses','الدروس'],['/library','الملفات'],['/exams','الاختبارات'],['/revision','خطة المراجعة'],['/support','المحادثة']];const brand=language==='en'?'Al-Shafie':'الشافعي';return <header className="student-top-navigation"><div className="top-brand-nav"><Link to="/dashboard" className="student-nav-brand"><span><img src={publicAsset('academy-192.png')} alt=""/></span><b>{brand}<small>{language==='en'?'English Tawjihi':'إنجليزي التوجيهي'}</small></b></Link><nav aria-label={language==='en'?'Main navigation':'التنقل الرئيسي'}>{links.map(([href,label])=><Link key={href} to={href} className={pathname===href?'active':''}>{label}</Link>)}</nav></div><HeaderSearch language={language} courses={courses}/><HeaderAccount user={user} logout={logout} language={language} showNotifications onInstall={onInstall} installed={installed}/></header>}
function TeacherTopNavigation({user,logout,language,onInstall,installed,courses}:{user:SessionUser;logout:()=>void;language:Language;onInstall:()=>void;installed:boolean;courses:Course[]}){const {pathname}=useLocation();const links:Array<[string,string]>= language==='en'?[['/teacher','Teacher dashboard'],['/courses','Subject & lessons'],['/support','Student chats']]:[['/teacher','لوحة الأستاذ'],['/courses','المادة والدروس'],['/support','محادثات الطلاب']];return <header className="staff-top-navigation"><div className="top-brand-nav"><Link to="/teacher" className="staff-nav-brand"><span><img src={publicAsset('academy-192.png')} alt=""/></span><b>{language==='en'?'Al-Shafie':'الشافعي'}<small>{language==='en'?'Teacher dashboard':'لوحة الأستاذ'}</small></b></Link><nav aria-label={language==='en'?'Teacher navigation':'تنقل الأستاذ'}>{links.map(([href,label])=><Link key={href} to={href} className={pathname===href?'active':''}>{label}</Link>)}</nav></div><HeaderSearch language={language} courses={courses}/><HeaderAccount user={user} logout={logout} language={language} onInstall={onInstall} installed={installed}/></header>}function Home({courses}:{courses:Course[]}){const now=useClock();return <><section className="hero"><div className="hero-copy"><div className="eyebrow"><Sparkles size={14}/> أكاديمية الشافعي · التوجيهي الفلسطيني</div><h1>خطوتك نحو<br/><em>علامة تفرحك.</em></h1><p className="hero-lede">تعلم الإنجليزي للتوجيهي مع أستاذك، بخطة واضحة ودروس مرتبة ومتابعة تساعدك توصل لهدفك.</p><div className="hero-buttons"><Link className="button button-dark" to="/signup">ابدأ التسجيل <ArrowLeft size={17}/></Link><Link className="text-link" to="/courses">تعرّف على المادة <ChevronLeft size={16}/></Link></div><div className="social-proof"><span className="float-icon"><BookOpen size={18}/></span><span><b>منهاج التوجيهي الفلسطيني</b><br/><small>حصص مرتبة · متابعة من الأستاذ</small></span></div></div><div className="hero-art"><div className="sun-disc"/><div className="hero-image academy-preview"><div className="image-label"><span className="live-dot"/> لوحة الطالب</div><h2>أهلًا بعودتك،</h2><div className="preview-name">طالب التوجيهي</div><div className="preview-date"><CalendarDays size={15}/>{now.toLocaleDateString(formatLocale(),{weekday:'long',day:'numeric',month:'long'})}</div><div className="preview-time"><Clock3 size={15}/>{now.toLocaleTimeString(formatLocale(),{hour:'2-digit',minute:'2-digit'})}</div><div className="preview-progress"><span>مادة الإنجليزي</span><b>الفصل الدراسي</b><div><i/></div></div></div><div className="floating-card progress-float"><span className="float-icon"><CheckCircle2 size={18}/></span><span><b>تعلمك منظم</b><small>الدروس بانتظارك</small></span></div><div className="floating-card note-float"><div className="note-top"><span>باقات الاشتراك</span><span>2026</span></div><b>الفصل الأول أو الفصل الثاني، وكل فصل على ثلاث دفعات شهرية</b><small>اختر الباقة المناسبة وأرسل وصل الدفع</small></div></div></section><div className="trust-strip"><span>أكاديمية الشافعي</span><i>منهاج التوجيهي الفلسطيني</i><i>دروس فيديو مرتبة</i><i>دعم مباشر من الأستاذ</i></div><section id="about" className="section method"><div className="section-head"><div><div className="eyebrow">رحلتك الدراسية بخطوات واضحة</div><h2>سجّل، فعّل، وابدأ التعلّم.</h2></div><p>حسابك ودروسك وتقدّمك الدراسي في مكان واحد، حسب الباقة التي اخترتها.</p></div><div className="steps"><article><span className="step-num">01</span><span className="step-icon mint-bg"><GraduationCap/></span><h3>أنشئ حسابك</h3><p>أضف بياناتك ورقم واتساب للتواصل مع الأستاذ.</p></article><article><span className="step-num">02</span><span className="step-icon peach-bg"><Wallet/></span><h3>اختر الباقة وادفع</h3><p>ادفع عبر محفظة جوال باي وأرفق صورة الوصل.</p></article><article><span className="step-num">03</span><span className="step-icon blue-bg"><Play/></span><h3>تابع حصصك</h3><p>بعد اعتماد الوصل يفتح لك الأستاذ دروس الفصل.</p></article></div></section><section className="section course-section"><div className="section-head"><div><div className="eyebrow">المادة المتاحة</div><h2>الإنجليزي · التوجيهي الفلسطيني</h2></div><Link className="text-link" to="/courses">عرض المادة <ArrowLeft size={16}/></Link></div><div className="course-grid">{courses.slice(0,1).map((c,i)=><CourseCard key={c.id} course={c} index={i}/>)}</div></section><section className="bottom-cta"><span className="cta-spark">✳</span><div><div className="eyebrow">ابدأ رحلتك اليوم</div><h2>سجّل حسابك<br/>وتواصل مع الأستاذ.</h2></div><Link className="button button-dark" to="/signup">إنشاء حساب طالب <ArrowLeft size={17}/></Link></section></>}

function CourseCard({course,index}:{course:Course;index:number}){return <Link className="course-card" to={`/courses/${course.id}`}><div className={`course-art course-art-${index%3}`}><span>{course.category}</span><div className="course-art-title">اللغة<br/><i>الإنجليزية</i></div><span className="course-mark">✳</span></div><div className="course-meta"><div><h3>{course.title}</h3><p>{course.description}</p></div><ChevronLeft size={19}/></div><div className="course-foot"><span><Play size={13}/> {course.lessons?.length??0} دروس</span><span><Clock3 size={13}/> مشاهدة آمنة</span></div></Link>}
function CoursePage({courses,user}:{courses:Course[];user:SessionUser|null}) {
  const {id=''}=useParams()
  const nav=useNavigate()
  const course=courses.find(item=>item.id===id)??courses.find(item=>isUuid(item.id))??demoCourse
  const [settings,setSettings]=useState<AcademySettings>(defaultSettings)
  const [branch,setBranch]=useState<'scientific'|'literary'>('scientific')
  useEffect(()=>{supabase.from('platform_settings').select('*').eq('id',true).maybeSingle().then(({data})=>{if(data)setSettings({...defaultSettings,...data})})},[])
  useEffect(()=>{if(!user)return;supabase.from('profiles').select('academic_branch').eq('id',user.id).maybeSingle().then(({data})=>setBranch(['literary','arts','أدبي','ادبي'].includes((data?.academic_branch??'').trim().toLocaleLowerCase())?'literary':'scientific'))},[user?.id])
  const plans:StudyPlan[]=['semester_one','semester_two']
  function subscribe(plan:StudyPlan){if(!user){nav('/signup');return}if(!isUuid(course.id))return;nav(`/payment/${course.id}?plan=${plan}`)}
  return <main className="page-main course-detail"><div className="course-detail-layout"><div className="course-detail-main"><section className="course-detail-banner"><img className="course-teacher-photo" src={publicAsset('academy-teacher-portrait.png')} alt="Teacher portrait"/><div className="course-art-copy"><span>مادة · الصف الثاني عشر</span><h1>{course.title}</h1><small>ENGLISH · PALESTINIAN TAWJIHI</small></div><span className="course-art-spark spark-one">✦</span><span className="course-art-spark spark-two">✧</span></section><section className="teacher-summary"><div className="teacher-avatar">ش</div><div><small>مدرس المادة</small><h2>أكاديمية الشافعي</h2><p>شرح ومتابعة لمادة اللغة الإنجليزية · المنهاج الفلسطيني</p></div><span className="teacher-badge">مدرس معتمد</span></section><section className="detail-lessons"><div className="section-heading"><div><small>محتوى المادة</small><h2>دروس اللغة الإنجليزية</h2></div><span>{course.lessons?.length??0} دروس</span></div><p className="page-lede">{course.description}</p><div className="lesson-list">{(course.lessons??[]).map((lesson,index)=><Link className="lesson-row" key={lesson.id} to={'/lesson/'+lesson.id}><span className="lesson-number">{String(index+1).padStart(2,'0')}</span><span><b>{lesson.title}</b><small>{lesson.semester==='semester_two'?'الفصل الثاني':'الفصل الأول'} · {(lesson.target_audiences??[]).map(audienceLabel).join('، ')||lesson.academic_branch} · {lesson.duration_minutes??10} دقيقة · {lesson.is_preview?'معاينة مجانية':'درس ضمن الاشتراك'}</small></span><Play size={16}/></Link>)}</div></section></div><aside className="package-panel"><div className="package-panel-heading"><div><small>باقات الاشتراك</small><h2>اختر الباقة المناسبة</h2></div><span className="package-current">مادة الإنجليزي</span></div><label className="package-branch-select">فرع الاشتراك<select value={branch} disabled={Boolean(user)} onChange={event=>setBranch(event.target.value as typeof branch)}><option value="scientific">الفرع العلمي</option><option value="literary">الفرع الأدبي</option></select></label>{plans.map(plan=><article className="package-card" key={plan}><div className="package-card-top"><b>{planLabels[plan]}</b><strong>{branchPriceLabel(plan,settings,branch)}</strong></div><p>ادفع الفصل كاملًا أو قسّمه على الدفعات التي يحددها الأستاذ؛ وبعد اعتماد الدفع يبقى الفصل متاحًا دائمًا.</p><button type="button" className="button button-dark full-button" disabled={Boolean(user&&!isUuid(course.id))} onClick={()=>subscribe(plan)}>{isUuid(course.id)?(user?'اشترك في الباقة':'سجّل واختر الباقة'):'المادة غير متاحة للاشتراك حاليًا'} <ArrowLeft size={14}/></button></article>)}<div className="package-note"><ShieldCheck size={15}/><span>تُفعّل الحصص بعد مراجعة وصل الدفع من الأستاذ.</span></div></aside></div></main>
}

function CompleteProfile({user,onComplete}:{user:SessionUser;onComplete:()=>void}){const nav=useNavigate();const [busy,setBusy]=useState(false),[error,setError]=useState(''),[values,setValues]=useState({full_name:String(user.user_metadata?.full_name??user.user_metadata?.name??''),whatsapp_number:'',academic_branch:''});useEffect(()=>{let active=true;supabase.from('profiles').select('role,full_name,whatsapp_number,academic_branch').eq('id',user.id).maybeSingle().then(({data})=>{if(!active)return;if(['teacher','admin'].includes(data?.role??'')||(data?.whatsapp_number&&data?.academic_branch)){onComplete();return}if(data)setValues(v=>({...v,full_name:data.full_name||v.full_name,whatsapp_number:data.whatsapp_number||'',academic_branch:data.academic_branch||''}))});return()=>{active=false}},[user.id]);async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');const form=new FormData(e.currentTarget);const profile={full_name:String(form.get('full_name')).trim(),whatsapp_number:String(form.get('whatsapp_number')).trim(),academic_branch:String(form.get('academic_branch'))};const {error:saveError}=await supabase.from('profiles').update(profile).eq('id',user.id);if(saveError)setError('تعذّر حفظ بياناتك: '+saveError.message);else{await supabase.auth.updateUser({data:profile});onComplete()}setBusy(false)}return <main className="auth-wrap"><div className="auth-card"><span className="auth-mark"><GraduationCap/></span><div className="eyebrow">AL-SHAFIE ACADEMY</div><h1>أكمل بيانات الطالب</h1><p>أضف اسمك ورقم واتساب واختر فرعك الدراسي.</p><form onSubmit={submit}><label>الاسم الكامل<input name="full_name" value={values.full_name} onChange={e=>setValues({...values,full_name:e.target.value})} required/></label><label>رقم واتساب<input name="whatsapp_number" type="tel" value={values.whatsapp_number} onChange={e=>setValues({...values,whatsapp_number:e.target.value})} required/></label><label>الفرع الدراسي<select name="academic_branch" value={values.academic_branch} onChange={e=>setValues({...values,academic_branch:e.target.value})} required><option value="">اختر الفرع</option><option value="scientific">الفرع العلمي</option><option value="literary">الفرع الأدبي</option></select></label>{error&&<div className="form-error" role="alert">{error}</div>}<button className="button button-dark full-button" disabled={busy}>{busy?'جارٍ الحفظ…':'حفظ ومتابعة'} <ArrowLeft size={16}/></button><button type="button" className="google-auth-button" onClick={async()=>{await supabase.auth.signOut();nav('/')}}>تسجيل الخروج</button></form></div></main>}function Auth({mode,onSubmit,error,busy}:{mode:'login'|'signup';onSubmit:(e:FormEvent<HTMLFormElement>,mode:'login'|'signup')=>void;error:string;busy:boolean}){const [oauthError,setOauthError]=useState(''),[oauthBusy,setOauthBusy]=useState(false);async function googleSignIn(){setOauthError('');setOauthBusy(true);const {error}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:appRedirectUrl(),queryParams:{prompt:'select_account'}}});if(error){setOauthError('تعذّر بدء تسجيل الدخول عبر Google: '+error.message);setOauthBusy(false)}}return <main className="auth-wrap"><div className="auth-card"><span className="auth-mark"><GraduationCap/></span><div className="eyebrow">AL-SHAFIE ACADEMY</div><h1>{mode==='signup'?'إنشاء حساب طالب':'أهلًا بعودتك'}</h1><p>{mode==='signup'?'أدخل بياناتك بدقة ليتمكن الأستاذ من التواصل معك ومراجعة اشتراكك.':'سجّل الدخول بحسابك لمتابعة دروسك.'}</p><form onSubmit={e=>onSubmit(e,mode)}>{mode==='signup'&&<><label>الاسم الكامل<input name="full_name" placeholder="الاسم كما يظهر في المدرسة" autoComplete="name" required/></label><label>رقم واتساب<input name="whatsapp_number" type="tel" placeholder="05xxxxxxxx" autoComplete="tel" required/></label><label>الفرع الدراسي<select name="academic_branch" required defaultValue=""><option value="" disabled>اختر الفرع</option><option value="scientific">الفرع العلمي</option><option value="literary">الفرع الأدبي</option></select></label></>}<label>البريد الإلكتروني<input name="email" type="email" placeholder="name@example.com" autoComplete="email" required/></label><label>كلمة المرور<input name="password" type="password" placeholder="8 أحرف على الأقل" minLength={8} autoComplete={mode==='signup'?'new-password':'current-password'} required/></label>{error&&<div className="form-error" role="alert">{error}</div>}<button className="button button-dark full-button" disabled={busy}>{busy?'يرجى الانتظار…':mode==='signup'?'إنشاء الحساب':'تسجيل الدخول'} <ArrowLeft size={16}/></button></form><div className="auth-divider"><span>أو</span></div><button type="button" className="google-auth-button" onClick={googleSignIn} disabled={oauthBusy}><span className="google-g">G</span>{oauthBusy?'جارٍ التحويل إلى Google…':'المتابعة باستخدام Google'}</button>{oauthError&&<div className="form-error" role="alert">{oauthError}</div>}{mode==='login'&&<button className="forgot" onClick={async()=>{const email=prompt(document.documentElement.lang==='en'?'Enter your account email':'أدخل بريد الحساب');if(email){const {error}=await supabase.auth.resetPasswordForEmail(email);alert(error?.message??document.documentElement.lang==='en'?'Password reset email sent.':'تم إرسال رسالة استعادة كلمة المرور.')}}}>نسيت كلمة المرور؟</button>}<div className="auth-switch">{mode==='signup'?'لديك حساب؟':'طالب جديد؟'} <Link to={mode==='signup'?'/login':'/signup'}>{mode==='signup'?'تسجيل الدخول':'إنشاء حساب'}</Link></div></div></main>}

type StudentProfile={full_name:string;whatsapp_number:string;phone_number:string;school_name:string;governorate:string;academic_branch:string;status:string}

export function PaymentPage({user,courses,coursesLoaded}:{user:SessionUser;courses:Course[];coursesLoaded:boolean}) {
  const {courseId=''}=useParams()
  const nav=useNavigate()
  const course=courses.find(item=>item.id===courseId&&isUuid(item.id))
  const availableCourse=courses.find(item=>isUuid(item.id))
  const [settings,setSettings]=useState<AcademySettings>(defaultSettings)
  const [plan]=useState<StudyPlan>(()=>{const value=new URLSearchParams(window.location.search).get('plan');return value==='semester_two'||value==='both'||value==='monthly'?value:'semester_one'})
  const [method,setMethod]=useState<PaymentMethod>('jawwal_pay')
  const [file,setFile]=useState<File|null>(null)
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [contact,setContact]=useState({full_name:'',whatsapp_number:'',phone_number:''})
  useEffect(()=>{supabase.from('platform_settings').select('*').eq('id',true).maybeSingle().then(({data})=>{if(data)setSettings({...defaultSettings,...data})});supabase.from('profiles').select('full_name,whatsapp_number,phone_number').eq('id',user.id).single().then(({data})=>{if(data)setContact(data)})},[user.id])
  useEffect(()=>{if(coursesLoaded&&!course&&availableCourse)nav(`/payment/${availableCourse.id}${window.location.search}`,{replace:true})},[coursesLoaded,course?.id,availableCourse?.id,courseId,nav])
  const price=plan==='monthly'?settings.monthly_price_cents:plan==='semester_one'?settings.semester_one_price_cents:plan==='semester_two'?settings.semester_two_price_cents:settings.both_semesters_price_cents
  async function submit(e:FormEvent) {
    e.preventDefault()
    if (!file) return
    if (!course || course.id !== courseId || !isUuid(course.id)) {
      setMessage('لا توجد مادة منشورة صالحة للتسجيل الآن. حدّث الصفحة أو تواصل مع الأستاذ.')
      return
    }
    setBusy(true)
    setMessage('')
    let stage = 'التحقق من الملف'
    let uploadedReceiptPath: string | null = null
    try {
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        throw new Error('ارفق صورة JPG أو PNG أو ملف PDF بحجم أقل من 5 MB.')
      }

      stage = 'التحقق من الاشتراك الحالي'
      const { data: existing, error: existingError } = await supabase
        .from('enrollments')
        .select('status,expires_at')
        .eq('student_id', user.id)
        .eq('course_id', course.id)
        .maybeSingle()
      if (existingError) throw existingError

      const hasActiveSubscription = existing?.status === 'approved'
        && (!existing.expires_at || Date.parse(existing.expires_at) > Date.now())
      if (!hasActiveSubscription) {
        stage = 'حفظ طلب تسجيل المادة'
        const enrollment = await supabase.from('enrollments').upsert(
          { student_id: user.id, course_id: course.id, status: 'pending', study_plan: plan },
          { onConflict: 'student_id,course_id' },
        )
        if (enrollment.error) throw enrollment.error
      }

      const path = `${user.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      stage = 'رفع الملف إلى مساحة الإيصالات'
      const upload = await supabase.storage.from('receipts').upload(path, file, { contentType: file.type })
      if (upload.error) throw upload.error
      uploadedReceiptPath = path

      stage = 'حفظ سجل وصل الدفع'
      const result = await supabase.from('payment_submissions').insert({
        student_id: user.id,
        course_id: course.id,
        receipt_path: path,
        status: 'submitted',
        study_plan: plan,
        amount_cents: price,
        payment_method: method,
      })
      if (result.error) throw result.error
      uploadedReceiptPath = null
      setMessage('وصل الدفع وصل للأستاذ، وبانتظار المراجعة. تابع حالة الطلب من لوحة الطالب.')
    } catch (err) {
      if (uploadedReceiptPath) {
        try {
          const { error: cleanupError } = await supabase.storage.from('receipts').remove([uploadedReceiptPath])
          if (cleanupError) console.warn('Could not remove an unreferenced payment receipt', cleanupError)
        } catch (cleanupError) {
          console.warn('Could not remove an unreferenced payment receipt', cleanupError)
        }
      }
      const details = err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : err instanceof Error ? err.message : String(err)
      console.error('Payment receipt submission failed', { stage, error: err })
      setMessage(`تعذّر ${stage}: ${details || 'خطأ غير معروف'}`)
    } finally {
      setBusy(false)
    }
  }
  if(!coursesLoaded)return <main className="page-main"><div className="status-card">جارٍ تحميل المادة…</div></main>
  if(!course&&availableCourse)return <main className="page-main"><div className="status-card">جارٍ فتح صفحة الاشتراك الصحيحة…</div></main>
  if(!course)return <main className="page-main"><section className="admin-section payment-unavailable"><h1 className="page-title">التسجيل غير متاح حاليًا</h1><p className="page-lede">لا توجد مادة منشورة صالحة لبدء طلب الدفع. يرجى التواصل مع الأستاذ أو العودة لاحقًا.</p><Link className="button button-dark" to="/courses">العودة للمادة</Link></section></main>
  return <div className="checkout-screen"><div className="checkout-background" aria-hidden="true"><div className="checkout-background-banner"/><div className="checkout-background-card"/><div className="checkout-background-grid"><i/><i/><i/><i/></div></div><div className="checkout-scrim" onMouseDown={event=>{if(event.target===event.currentTarget)nav(`/courses/${course.id}`)}}><section className="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title"><header className="checkout-header"><Link to={`/courses/${course.id}`} className="checkout-close" aria-label="إغلاق"><X size={17}/></Link><span className="brand-icon"><GraduationCap size={20}/></span><b>AL-SHAFIE ACADEMY</b><small id="checkout-title">تأكيد الاشتراك</small></header><form className="checkout-form" onSubmit={submit}><div className="checkout-step-title"><span>١</span><div><b>اختر طريقة الدفع</b><small>يمكنك اختيار التحويل البنكي أو إحدى المحافظ</small></div></div><div className="payment-method-grid"><button type="button" className={method==='bank_of_palestine'?'payment-method-card selected':'payment-method-card'} aria-pressed={method==='bank_of_palestine'} onClick={()=>setMethod('bank_of_palestine')}><span className="payment-method-icon bank-logo-icon"><img src={publicAsset('payments/bank-of-palestine.png')} alt="بنك فلسطين"/></span><b>تحويل بنكي</b><small>بنك فلسطين</small>{method==='bank_of_palestine'&&<CheckCircle2 size={14}/>}</button><button type="button" className={method==='jawwal_pay'?'payment-method-card selected':'payment-method-card'} aria-pressed={method==='jawwal_pay'} onClick={()=>setMethod('jawwal_pay')}><span className="payment-method-icon"><img src={publicAsset('payments/jawwal-pay.png')} alt=""/></span><b>محفظة جوال باي</b><small>Jawwal Pay</small>{method==='jawwal_pay'&&<CheckCircle2 size={14}/>}</button><button type="button" className={method==='palpay'?'payment-method-card selected':'payment-method-card'} aria-pressed={method==='palpay'} onClick={()=>setMethod('palpay')}><span className="payment-method-icon"><img src={publicAsset('payments/palpay.png')} alt=""/></span><b>محفظة PalPay</b><small>PalPay</small>{method==='palpay'&&<CheckCircle2 size={14}/>}</button></div><PaymentMethodDetails method={method} settings={settings} plan={plan}/><label className="receipt-dropzone"><span className="upload-icon">↑</span><b>٣. أرفق صورة أو ملف الوصل</b><small>{file?file.name:'اضغط لاختيار الملف · JPG أو PNG أو PDF حتى 5 MB'}</small><input type="file" accept="image/jpeg,image/png,application/pdf" required onChange={event=>setFile(event.target.files?.[0]??null)}/></label><div className="checkout-step-title contact-title"><span>٤</span><div><b>بيانات التواصل</b><small>ستصل هذه البيانات للأستاذ مع طلبك</small></div></div><div className="payment-contact-grid"><label>اسم الطالب<input value={contact.full_name||String(user.user_metadata?.full_name??'')} readOnly/></label><label>رقم الجوال<input value={contact.whatsapp_number||contact.phone_number||''} readOnly dir="ltr"/></label></div><button className="button button-dark full-button checkout-submit" disabled={busy}>{busy?'جارٍ إرسال الطلب…':'إرسال طلب الاشتراك'} <ArrowLeft size={16}/></button>{message&&<div className={message.startsWith('وصل الدفع')?'success-message':'form-error'} role="status">{message}</div>}</form></section></div></div>
}
function PaymentMethodDetails({method,settings,plan}:{method:PaymentMethod;settings:AcademySettings;plan:StudyPlan}) {
  const rows=method==='jawwal_pay'?[['اسم المستفيد',settings.wallet_holder],['اسم المحفظة','جوال باي'],['رقم المحفظة',settings.wallet_number]]:method==='bank_of_palestine'?[['البنك',settings.bank_name],['اسم صاحب الحساب',settings.bank_account_holder],['رقم الحساب',settings.bank_account_number],['IBAN',settings.bank_iban]]:[['اسم المحفظة','PalPay'],['اسم المستفيد',settings.palpay_holder],['رقم المحفظة',settings.palpay_number]]
  const instructions=method==='jawwal_pay'?settings.wallet_instructions:method==='bank_of_palestine'?settings.bank_instructions:settings.palpay_instructions
  return <section className="wallet-details checkout-wallet"><div className="checkout-step-title"><span>٢</span><div><b>تفاصيل الدفع · {paymentMethodLabels[method]}</b><small>الباقة: {planLabels[plan]} · {priceLabel(plan,settings)}</small></div></div>{rows.map(([label,value])=><div className="wallet-detail-row" key={label}><span>{label}</span><b dir={label==='IBAN'||label.includes('رقم')?'ltr':undefined}>{value||'ستُضاف بيانات الدفع لاحقًا'}</b></div>)}{instructions&&<p className="wallet-instructions">{instructions}</p>}</section>
}
function priceLabel(plan:StudyPlan,s:AcademySettings){const amount=plan==='monthly'?s.monthly_price_cents:plan==='semester_one'?s.semester_one_price_cents:plan==='semester_two'?s.semester_two_price_cents:s.both_semesters_price_cents;return amount?`${(amount/100).toLocaleString(formatLocale())} ${s.price_currency}`:'السعر يحدده الأستاذ'}
function branchPriceLabel(plan:StudyPlan,s:AcademySettings,branch:'scientific'|'literary'){const semester=plan==='semester_two'?'semester_two':'semester_one',inside=s.semester_pricing?.[`${semester}_${branch}_inside_gaza`],outside=s.semester_pricing?.[`${semester}_${branch}_outside_gaza`];if(!inside&&!outside)return 'السعر حسب المنطقة';const values=[inside?.price_cents,outside?.price_cents].filter((value):value is number=>typeof value==='number'&&value>0);if(!values.length)return 'السعر يحدده الأستاذ';const low=Math.min(...values),high=Math.max(...values),prices=low===high?`${(low/100).toLocaleString(formatLocale())} ${s.price_currency}`:`${(low/100).toLocaleString(formatLocale())}–${(high/100).toLocaleString(formatLocale())} ${s.price_currency}`;return `${prices} · حسب المنطقة`}

async function edgeFunctionErrorMessage(error:unknown){
  const fallback=error instanceof Error?error.message:String(error)
  if(!error||typeof error!=='object'||!('context'in error))return fallback
  const response=(error as {context?:unknown}).context
  if(!(response instanceof Response))return fallback
  const body=await response.clone().json().catch(()=>null) as {error?:unknown;message?:unknown}|null
  const detail=body?.error??body?.message
  if(typeof detail==='string'){
    if(detail==='Video service is not configured.')return 'خدمة الفيديو غير مكتملة الإعداد. أضف BUNNY_LIBRARY_ID وBUNNY_TOKEN_AUTH_KEY إلى أسرار Edge Functions في Supabase.'
    if(detail==='Lesson unavailable')return 'الدرس غير منشور أو لا يحتوي معرّف فيديو Bunny صالحًا.'
    if(detail==='Invalid Bunny video ID. Use the video GUID only, not a URL.')return 'معرّف Bunny غير صحيح. أدخل GUID الخاص بالفيديو فقط، وليس رابط المشاهدة.'
    return detail
  }
  return fallback
}

function LessonPage({user}:{user:SessionUser|null}) {
  const {lessonId=''}=useParams()
  const [url,setUrl]=useState(''),[message,setMessage]=useState('جارٍ التحقق من صلاحية الحصة…'),[stamp,setStamp]=useState(()=>new Date()),[isPreview,setIsPreview]=useState(false)
  useEffect(()=>{const timer=setInterval(()=>setStamp(new Date()),15000);return()=>clearInterval(timer)},[])
  useEffect(()=>{let active=true;setUrl('');setMessage('جارٍ التحقق من صلاحية الحصة…');void(async()=>{const {data,error}=await supabase.functions.invoke('bunny-playback',{body:{lesson_id:lessonId}});if(!active)return;if(error)setMessage(await edgeFunctionErrorMessage(error));else if(data?.error)setMessage(data.error);else if(data?.embed_url){setUrl(data.embed_url);setIsPreview(Boolean(data.is_preview));setMessage('')}else setMessage('لم تُرجع خدمة الفيديو رابط تشغيل صالحًا.')})();return()=>{active=false}},[lessonId,user?.id])
  const identity=String(user?.user_metadata?.full_name??user?.email??'معاينة مجانية')
  return <main className="page-main lesson-watch-page"><Link className="text-link" to={user?'/dashboard':'/courses'}><ArrowRight size={16}/> {user?'لوحة الطالب':'العودة للمادة'}</Link><div className="eyebrow" style={{marginTop:30}}>درس التوجيهي</div><h1 className="page-title">حصة اللغة الإنجليزية</h1>{url?<><div className="video-frame" onContextMenu={e=>e.preventDefault()}><iframe src={url} allow="accelerometer; autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen title={isPreview?'فيديو تجريبي مجاني':'درس محمي'}/><button type="button" className="video-expand-button" aria-label="تكبير الفيديو إلى ملء الشاشة" title="ملء الشاشة" onClick={event=>{const frame=event.currentTarget.closest('.video-frame');if(frame?.requestFullscreen)void frame.requestFullscreen()}}><Expand size={18}/></button>{user&&<><div className="video-watermark" aria-hidden="true"><span>{identity}</span><span>{stamp.toLocaleString(formatLocale())}</span></div><div className="video-watermark video-watermark-secondary" aria-hidden="true"><span>{identity}</span><span>{stamp.toLocaleTimeString(formatLocale())}</span></div></>}</div><p className="video-protection-note"><ShieldCheck size={14}/>{isPreview?'هذا فيديو تجريبي مجاني من أكاديمية الشافعي.':'هذا الدرس مخصص لحسابك ويظهر اسم الحساب ووقت المشاهدة للمساعدة في حماية المحتوى.'}</p></>:<><div className="status-card">{message}</div>{!user&&<div className="preview-signin-actions"><Link className="button button-dark button-small" to="/signup">إنشاء حساب</Link><Link className="text-link" to="/login">تسجيل الدخول</Link></div>}<Link className="text-link" to="/courses">عرض باقات الاشتراك</Link></>}</main>
}

type ChatMessage={id:string;student_id:string;sender_id:string;sender_role:'student'|'teacher';body:string;created_at:string;profiles?:{full_name:string;whatsapp_number:string}|null}
function StudentTeacherChat({userId}:{userId:string}){const [items,setItems]=useState<ChatMessage[]>([]),[body,setBody]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);async function load(){const {data,error}=await supabase.from('support_chat_messages').select('id,student_id,sender_id,sender_role,body,created_at').eq('student_id',userId).order('created_at',{ascending:true});if(error)setNotice('تعذّر تحميل المحادثة: '+error.message);else setItems((data??[]) as ChatMessage[])}useEffect(()=>{void load();const timer=setInterval(()=>void load(),7000);return()=>clearInterval(timer)},[userId]);async function send(e:FormEvent){e.preventDefault();const text=body.trim();if(!text||busy)return;setBusy(true);setNotice('');const {error}=await supabase.from('support_chat_messages').insert({student_id:userId,sender_id:userId,sender_role:'student',body:text});if(error)setNotice('تعذّر إرسال الرسالة: '+error.message);else{setBody('');await load()}setBusy(false)}return <section className="chat-window"><header className="chat-window-head"><span><MessageCircle size={18}/></span><div><b>محادثة الأستاذ</b><small>اسأل عن المادة أو اشتراكك، وسيرد الأستاذ هنا.</small></div></header><div className="chat-messages" aria-live="polite">{items.length?items.map(item=><article key={item.id} className={`chat-bubble ${item.sender_role==='student'?'mine':'theirs'}`}><p>{item.body}</p><time>{new Date(item.created_at).toLocaleString(formatLocale(),{dateStyle:'short',timeStyle:'short'})}</time></article>):<div className="chat-empty">ابدأ المحادثة برسالة للأستاذ.</div>}</div><form className="chat-compose" onSubmit={send}><input value={body} onChange={e=>setBody(e.target.value)} placeholder="اكتب رسالتك للأستاذ…" aria-label="رسالتك" maxLength={2000}/><button className="button button-dark" disabled={busy||!body.trim()}><Send size={15}/><span>{busy?'جارٍ الإرسال…':'إرسال'}</span></button></form>{notice&&<div className="form-error" role="status">{notice}</div>}</section>}
function SupportPage({user}:{user:SessionUser}){return <main className="page-main student-content-page"><div className="eyebrow">تواصل مباشر مع مدرسك</div><h1 className="page-title">محادثة الأستاذ</h1><StudentTeacherChat userId={user.id}/></main>}

type PendingPayment={id:string;student_id:string;course_id:string;receipt_path:string;study_plan:StudyPlan;academic_branch:string;study_location:'inside_gaza'|'outside_gaza'|null;payment_option:'installment'|'full';installment_number:number|null;installment_count:number;payment_method:PaymentMethod;amount_cents:number;created_at:string;profiles:{full_name:string;whatsapp_number:string}|null;courses:{title:string}|null}
type TeacherSection = 'payments'|'students'|'announcements'|'videos'|'exams'|'library'|'revision'|'chats'|'settings'

function TeacherDashboard({user}:{user:SessionUser}){
  const [isTeacher,setIsTeacher]=useState<boolean|null>(null),[isOwner,setIsOwner]=useState(false)
  const [payments,setPayments]=useState<PendingPayment[]>([])
  const [courses,setCourses]=useState<Course[]>([])
  const [message,setMessage]=useState('')
  const [activeSection,setActiveSection]=useState<TeacherSection>('payments')
  async function load(){
    const {data:profile}=await supabase.from('profiles').select('role').eq('id',user.id).single()
    setIsTeacher(['teacher','admin'].includes(profile?.role??''));setIsOwner(profile?.role==='teacher')
    if(!['teacher','admin'].includes(profile?.role??''))return
    const [p,c]=await Promise.all([
      supabase.from('payment_submissions').select('id,student_id,course_id,receipt_path,study_plan,academic_branch,study_location,payment_option,payment_method,amount_cents,installment_number,installment_count,created_at,profiles!payment_submissions_student_id_fkey(full_name,whatsapp_number),courses(title)').eq('status','submitted').order('created_at'),
      supabase.from('courses').select('id,title,description,category,thumbnail_url,status,lessons(id,title,duration_minutes)').order('created_at',{ascending:false})
    ])
    if(p.error)setMessage('تعذّر تحميل طلبات الدفع: '+p.error.message)
    setPayments((p.data??[]) as unknown as PendingPayment[])
    setCourses((c.data??[]) as Course[])
  }
  useEffect(()=>{void load()},[user.id])
  async function decide(row:PendingPayment,decision:'approved'|'rejected'){
    setMessage('جارٍ تحديث طلب الدفع…')
    const {data,error}=await supabase.rpc('review_payment_submission',{p_submission_id:row.id,p_decision:decision})
    if(error){setMessage('تعذّر '+(decision==='approved'?'تفعيل':'رفض')+' الطلب: '+error.message);return}
    if(data&&typeof data==='object'&&'error'in data){setMessage('تعذّر تحديث الطلب: '+String(data.error));return}
    setMessage(decision==='approved'?(row.payment_option==='full'?'تم اعتماد الدفعة الكاملة، وأصبح الفصل متاحًا دائمًا.':'تم اعتماد القسط وتحديث اشتراك الطالب.'):'تم رفض طلب الدفع.')
    await load()
  }
  async function viewReceipt(path:string){
    const receiptWindow=window.open('about:blank','_blank')
    const {data,error}=await supabase.storage.from('receipts').createSignedUrl(path,60)
    if(error){receiptWindow?.close();setMessage('تعذّر فتح الوصل: '+error.message)}
    else if(receiptWindow)receiptWindow.location.href=data.signedUrl
    else setMessage('اسمح بالنوافذ المنبثقة لفتح صورة الوصل.')
  }
  if(isTeacher===null)return <main className="page-main"><div className="status-card">جارٍ التحقق من صلاحية الأستاذ…</div></main>
  if(!isTeacher)return <main className="page-main"><h1 className="page-title">هذه الصفحة للأستاذ فقط</h1></main>
  const sections:Array<{id:TeacherSection;label:string;Icon:typeof HomeIcon}>=[
    {id:'payments',label:'وصلات الدفع',Icon:Wallet},
    {id:'students',label:'الطلاب',Icon:Users},
    {id:'announcements',label:'الإعلانات',Icon:Megaphone},
    {id:'videos',label:'الفيديوهات والدروس',Icon:Video},
    {id:'exams',label:'الاختبارات',Icon:FileQuestion},
    {id:'library',label:'الكتب والملفات',Icon:Library},
    {id:'revision',label:'خطط المراجعة',Icon:CalendarDays},
    {id:'chats',label:'محادثات الطلاب',Icon:MessageCircle},
    {id:'settings',label:'الإعدادات والأسعار',Icon:Settings}
  ]
  return <main className="page-main dashboard teacher-dashboard">
    <div className="eyebrow">مساحة الأستاذ</div>
    <h1 className="page-title">لوحة الأكاديمية</h1>
    <p className="page-lede">كل أداة في قسم مستقل. اختر القسم المطلوب بدل التنقل بين صفحة طويلة.</p>
    <nav className="teacher-dashboard-nav" aria-label="أقسام لوحة الأستاذ">
      {sections.map(({id,label,Icon})=><button type="button" key={id} className={activeSection===id?'teacher-tab active':'teacher-tab'} aria-current={activeSection===id?'page':undefined} onClick={()=>setActiveSection(id)}><Icon size={16}/><span>{label}</span>{id==='payments'&&payments.length>0&&<b>{payments.length}</b>}</button>)}
    </nav>
    {message&&<div className={message.startsWith('تعذّر')?'form-error':'success-message'} role="status">{message}</div>}
    <div className="teacher-dashboard-content" key={activeSection}>
      {activeSection==='payments'&&<section className="admin-section"><h2>وصلات الدفع <span className="muted">{payments.length} بانتظار المراجعة</span></h2>{payments.length?payments.map(row=><div className="admin-row" key={row.id}><div><b>{row.profiles?.full_name||row.student_id.slice(0,8)}</b><small>{row.courses?.title} · {planLabels[row.study_plan]} · {row.academic_branch==='literary'?'الفرع الأدبي':'الفرع العلمي'} · {row.study_location==='inside_gaza'?'داخل غزة':row.study_location==='outside_gaza'?'خارج غزة':'موقع سابق غير محدد'} · {row.payment_option==='full'?'دفعة كاملة':'القسط '+(row.installment_number??1)+'/'+row.installment_count} · {(row.amount_cents/100).toLocaleString(formatLocale())} شيكل · {paymentMethodLabels[row.payment_method]} · واتساب {row.profiles?.whatsapp_number}</small></div><button className="text-button" type="button" onClick={()=>viewReceipt(row.receipt_path)}>عرض صورة الوصل</button><button className="button button-dark button-small" type="button" onClick={()=>decide(row,'approved')}>{row.payment_option==='full'?'اعتماد الدفع الكامل':'اعتماد القسط'}</button><button className="button button-light button-small" type="button" onClick={()=>decide(row,'rejected')}>رفض الطلب</button></div>):<div className="empty-state">لا توجد وصلات بانتظار المراجعة.</div>}</section>}
      {activeSection==='students'&&<AllStudentsPanel canManageRoles={isOwner}/>}
      {activeSection==='announcements'&&<TeacherAnnouncementsPanel userId={user.id}/>}
      {activeSection==='videos'&&<LessonBuilder courses={courses}/>}
      {activeSection==='exams'&&<TeacherExamsPanel courses={courses}/>}
      {activeSection==='library'&&<TeacherLibraryPanel courses={courses}/>}
      {activeSection==='revision'&&<TeacherRevisionPlansPanel courses={courses}/>}
      {activeSection==='chats'&&<TeacherChatInbox teacherId={user.id}/>}
      {activeSection==='settings'&&<TeacherSemesterSettings/>}
    </div>
  </main>
}
function AcademySettings(){
  const [form,setForm]=useState<AcademySettings>(defaultSettings),[notice,setNotice]=useState('')
  useEffect(()=>{supabase.from('platform_settings').select('*').eq('id',true).maybeSingle().then(({data})=>{if(data)setForm({...defaultSettings,...data})})},[])
  function set<K extends keyof AcademySettings>(key:K,value:AcademySettings[K]){setForm(old=>({...old,[key]:value}))}
  async function save(e:FormEvent){e.preventDefault();const {error}=await supabase.from('platform_settings').upsert({id:true,...form,updated_at:new Date().toISOString()});setNotice(error?.message??'تم حفظ بيانات الدفع والأسعار.')}
  return <section className="admin-section"><h2>بيانات الدفع والأسعار</h2><p className="page-lede">أضف بيانات كل وسيلة؛ ستظهر للطالب عند اختيارها.</p><form className="course-form settings-form payment-settings-form" onSubmit={save}><section className="payment-settings-group"><h3><img src={publicAsset('payments/jawwal-pay.png')} alt=""/> جوال باي</h3><label>اسم المحفظة<input value={form.wallet_provider} onChange={e=>set('wallet_provider',e.target.value)}/></label><label>رقم المحفظة<input value={form.wallet_number} onChange={e=>set('wallet_number',e.target.value)}/></label><label>اسم صاحب المحفظة<input value={form.wallet_holder} onChange={e=>set('wallet_holder',e.target.value)}/></label><label>تعليمات التحويل<textarea value={form.wallet_instructions} onChange={e=>set('wallet_instructions',e.target.value)}/></label></section><section className="payment-settings-group"><h3><img src={publicAsset('payments/bank-of-palestine.png')} alt=""/> بنك فلسطين</h3><label>اسم البنك<input value={form.bank_name} onChange={e=>set('bank_name',e.target.value)}/></label><label>اسم صاحب الحساب<input value={form.bank_account_holder} onChange={e=>set('bank_account_holder',e.target.value)}/></label><label>رقم الحساب<input value={form.bank_account_number} onChange={e=>set('bank_account_number',e.target.value)}/></label><label>IBAN<input dir="ltr" value={form.bank_iban} onChange={e=>set('bank_iban',e.target.value)}/></label><label>تعليمات التحويل<textarea value={form.bank_instructions} onChange={e=>set('bank_instructions',e.target.value)}/></label></section><section className="payment-settings-group"><h3><img src={publicAsset('payments/palpay.png')} alt=""/> PalPay</h3><label>رقم المحفظة<input value={form.palpay_number} onChange={e=>set('palpay_number',e.target.value)}/></label><label>اسم صاحب المحفظة<input value={form.palpay_holder} onChange={e=>set('palpay_holder',e.target.value)}/></label><label>تعليمات التحويل<textarea value={form.palpay_instructions} onChange={e=>set('palpay_instructions',e.target.value)}/></label></section><section className="payment-settings-group price-settings-group"><h3>أسعار الباقات</h3><label>سعر الفصل الأول<input type="number" min="0" step="0.01" value={form.semester_one_price_cents/100} onChange={e=>set('semester_one_price_cents',Math.round(Number(e.target.value)*100))}/></label><label>سعر الفصل الثاني<input type="number" min="0" step="0.01" value={form.semester_two_price_cents/100} onChange={e=>set('semester_two_price_cents',Math.round(Number(e.target.value)*100))}/></label><label>سعر الفصلين معًا<input type="number" min="0" step="0.01" value={form.both_semesters_price_cents/100} onChange={e=>set('both_semesters_price_cents',Math.round(Number(e.target.value)*100))}/></label><label>سعر الاشتراك الشهري<input type="number" min="0" step="0.01" value={form.monthly_price_cents/100} onChange={e=>set('monthly_price_cents',Math.round(Number(e.target.value)*100))}/></label><label>العملة<input value={form.price_currency} onChange={e=>set('price_currency',e.target.value.toUpperCase())}/></label></section><button className="button button-dark">حفظ الإعدادات</button></form>{notice&&<div className="success-message">{notice}</div>}</section>
}


function TeacherChatInbox({teacherId}:{teacherId:string}){const [items,setItems]=useState<ChatMessage[]>([]),[selected,setSelected]=useState(''),[body,setBody]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);async function load(){const {data,error}=await supabase.from('support_chat_messages').select('id,student_id,sender_id,sender_role,body,created_at,profiles!support_chat_messages_student_id_fkey(full_name,whatsapp_number)').order('created_at',{ascending:true});if(error)setNotice('تعذّر تحميل المحادثات: '+error.message);else{const rows=(data??[]) as unknown as ChatMessage[];setItems(rows);if(!selected&&rows.length)setSelected(current=>current||rows[rows.length-1].student_id)}}useEffect(()=>{void load();const timer=setInterval(()=>void load(),7000);return()=>clearInterval(timer)},[teacherId]);const chats=Array.from(new Map(items.map(item=>[item.student_id,item])).values()).reverse();const thread=items.filter(item=>item.student_id===selected);async function send(e:FormEvent){e.preventDefault();const text=body.trim();if(!selected||!text||busy)return;setBusy(true);setNotice('');const {error}=await supabase.from('support_chat_messages').insert({student_id:selected,sender_id:teacherId,sender_role:'teacher',body:text});if(error)setNotice('تعذّر إرسال الرد: '+error.message);else{setBody('');await load()}setBusy(false)}return <section className="chat-window teacher-chat-window"><header className="chat-window-head"><span><MessageCircle size={18}/></span><div><b>محادثات الطلاب</b><small>مراسلات مباشرة بينك وبين طلابك.</small></div></header><div className="teacher-chat-layout"><nav className="chat-people" aria-label="الطلاب في المحادثة">{chats.length?chats.map(person=><button type="button" key={person.student_id} className={selected===person.student_id?'selected':''} onClick={()=>setSelected(person.student_id)}><b>{person.profiles?.full_name||'طالب'}</b><small>{person.profiles?.whatsapp_number||'محادثة الطالب'}</small></button>):<p className="chat-empty">لا توجد محادثات بعد.</p>}</nav><div className="teacher-chat-thread"><div className="chat-messages" aria-live="polite">{thread.map(item=><article key={item.id} className={`chat-bubble ${item.sender_role==='teacher'?'mine':'theirs'}`}><p>{item.body}</p><time>{new Date(item.created_at).toLocaleString(formatLocale(),{dateStyle:'short',timeStyle:'short'})}</time></article>)}</div><form className="chat-compose" onSubmit={send}><input value={body} onChange={e=>setBody(e.target.value)} placeholder={selected?'اكتب ردك للطالب…':'اختر محادثة أولًا'} aria-label="الرد" maxLength={2000} disabled={!selected}/><button className="button button-dark" disabled={busy||!body.trim()||!selected}><Send size={15}/><span>إرسال</span></button></form></div></div>{notice&&<div className="form-error" role="status">{notice}</div>}</section>}

type TeacherLesson = {id:string;title:string;description:string;bunny_video_id:string|null;duration_minutes:number|null;status:string;is_preview:boolean;semester:string;academic_branch:string;target_audiences:AudienceKey[];created_at:string;courses:{title:string}|null}

function encodeTusMetadata(value:string){const bytes=new TextEncoder().encode(value);let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);return btoa(binary)}
async function uploadVideoToBunny(file:File,lessonTitle:string,onProgress:(value:number)=>void){
  const {data,error}=await supabase.functions.invoke('bunny-upload',{body:{action:'create_upload',title:lessonTitle}})
  if(error||!data?.video_id||!data?.library_id||!data?.signature||!data?.expires_at)throw new Error(error?.message??data?.error??'تعذّر تجهيز الرفع إلى Bunny.')
  const endpoint=String(data.upload_endpoint||'https://video.bunnycdn.com/tusupload')
  const authHeaders={'AuthorizationSignature':String(data.signature),'AuthorizationExpire':String(data.expires_at),'VideoId':String(data.video_id),'LibraryId':String(data.library_id)}
  const create=await fetch(endpoint,{method:'POST',headers:{...authHeaders,'Tus-Resumable':'1.0.0','Upload-Length':String(file.size),'Upload-Metadata':`filetype ${encodeTusMetadata(file.type||'application/octet-stream')},title ${encodeTusMetadata(lessonTitle)}`}})
  if(!create.ok)throw new Error(`رفض Bunny بدء رفع الفيديو (HTTP ${create.status}). تأكد من تفعيل الرفع المباشر ومفتاح Stream API.`)
  const location=create.headers.get('Location');if(!location)throw new Error('بدأ Bunny الرفع دون إرجاع رابط TUS. تحقق من إعدادات CORS لمكتبة Bunny.')
  const uploadUrl=new URL(location,endpoint).toString();let offset=Number(create.headers.get('Upload-Offset')||0);const chunkSize=8*1024*1024
  while(offset<file.size){
    const end=Math.min(offset+chunkSize,file.size)
    let response:Response|undefined,lastError:unknown,recoveredOffset:number|null=null
    for(let retry=0;retry<3;retry++){
      try{response=await fetch(uploadUrl,{method:'PATCH',headers:{...authHeaders,'Tus-Resumable':'1.0.0','Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'},body:file.slice(offset,end)});if(response.ok)break;lastError=new Error(`HTTP ${response.status}`)}catch(error){lastError=error}
      if(retry<2){try{const check=await fetch(uploadUrl,{method:'HEAD',headers:{...authHeaders,'Tus-Resumable':'1.0.0'}});if(check.ok){const serverOffset=Number(check.headers.get('Upload-Offset'));if(Number.isFinite(serverOffset)&&serverOffset>offset){recoveredOffset=serverOffset;break}}}catch{}await new Promise(resolve=>setTimeout(resolve,800*(retry+1)))}
    }
    if(recoveredOffset!==null){offset=recoveredOffset;onProgress(Math.min(100,Math.round(offset/file.size*100)));continue}
    if(!response?.ok)throw new Error(`توقف رفع الفيديو عند ${Math.round(offset/file.size*100)}% (${lastError instanceof Error?lastError.message:'خطأ اتصال'}). أعد المحاولة.`)
    const next=Number(response.headers.get('Upload-Offset')||end);if(next<=offset)throw new Error('لم يتقدم رفع Bunny. أعد المحاولة أو تحقق من إعدادات CORS.')
    offset=next;onProgress(Math.min(100,Math.round(offset/file.size*100)))
  }
  return String(data.video_id)
}

function LessonBuilder({courses}:{courses:Course[]}){
  const [course,setCourse]=useState('')
  const [semester,setSemester]=useState<Semester>('semester_one')
  const [audiences,setAudiences]=useState<AudienceKey[]>(['scientific_inside_gaza'])
  const [title,setTitle]=useState('')
  const [description,setDescription]=useState('')
  const [video,setVideo]=useState('')
  const [videoFile,setVideoFile]=useState<File|null>(null)
  const [uploadProgress,setUploadProgress]=useState<number|null>(null)
  const [duration,setDuration]=useState('')
  const [isPreview,setIsPreview]=useState(false)
  const [notice,setNotice]=useState('')
  const [lessons,setLessons]=useState<TeacherLesson[]>([])
  const [search,setSearch]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{if(!course&&courses[0])setCourse(courses[0].id)},[course,courses])
  async function load(){
    const {data,error}=await supabase.from('lessons').select('id,title,description,bunny_video_id,duration_minutes,status,is_preview,semester,academic_branch,target_audiences,created_at,courses(title)').order('created_at',{ascending:false})
    if(error)setNotice('تعذّر تحميل الدروس: '+error.message)
    else setLessons((data??[]) as unknown as TeacherLesson[])
  }
  useEffect(()=>{void load()},[])
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!videoFile&&!video.trim()){setNotice('اختر ملف فيديو أو أدخل معرّف Bunny موجودًا.');return}
    setBusy(true)
    setNotice('')
    try{
      let videoId=video.trim()
      if(videoFile){setUploadProgress(0);setNotice('جارٍ رفع الفيديو مباشرة إلى Bunny…');videoId=await uploadVideoToBunny(videoFile,title.trim(),setUploadProgress)}
      if(!audiences.length)throw new Error('اختر فئة طالب واحدة على الأقل.')
      const {error}=await supabase.from('lessons').insert({course_id:course,semester,academic_branch:'all',target_audiences:audiences,title:title.trim(),description:description.trim(),bunny_video_id:videoId,duration_minutes:duration?Number(duration):null,status:'published',is_preview:isPreview})
      if(error)throw error
      setTitle('');setDescription('');setVideo('');setVideoFile(null);setDuration('');setIsPreview(false);setUploadProgress(null);setNotice('تم رفع الفيديو وإضافة الدرس.')
      await load()
    }catch(error){setNotice('تعذّرت إضافة الدرس: '+(error instanceof Error?error.message:String(error)))}finally{setBusy(false)}
  }
  async function removeLesson(lesson:TeacherLesson){
    const confirmed=window.confirm(translateText('حذف الدرس «'+lesson.title+'» من المنصة؟ سيُحذف معه تقدّم الطلاب وملفاته المرتبطة. سيبقى الفيديو الأصلي في Bunny Stream، ويمكن حذفه من هناك يدويًا.',document.documentElement.lang==='en'?'en':'ar'))
    if(!confirmed)return
    const {error}=await supabase.from('lessons').delete().eq('id',lesson.id)
    if(error){setNotice('تعذّر حذف الدرس: '+error.message);return}
    setNotice('تم حذف الدرس من المنصة. الفيديو الأصلي ما زال في Bunny Stream.')
    await load()
  }
  const filteredLessons=lessons.filter(lesson=>(lesson.title+' '+lesson.description).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  return <section className="admin-section teacher-videos">
    <div className="teacher-section-head"><div><h2>الفيديوهات والدروس</h2><p>أضف درسًا جديدًا أو ابحث عن درس واحذفه من المنصة.</p></div><span className="teacher-count">{lessons.length} درس</span></div>
    <form className="course-form" onSubmit={submit}>
      {courses.length===1?<div className="readonly-course"><small>المادة</small><b>{courses[0].title}</b></div>:<label>المادة<select required value={course} onChange={e=>setCourse(e.target.value)}><option value="">اختر المادة</option>{courses.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>}
      <label>الفصل الدراسي<select value={semester} onChange={e=>setSemester(e.target.value as Semester)}><option value="semester_one">الفصل الأول</option><option value="semester_two">الفصل الثاني</option></select></label>
      <AudiencePicker value={audiences} onChange={setAudiences}/>
      <label>عنوان الدرس<input required value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label>وصف الدرس<input value={description} onChange={e=>setDescription(e.target.value)}/></label>
      <label className="lesson-video-upload"><Video size={16}/> رفع الفيديو من جهازك<input type="file" accept="video/*" onChange={event=>setVideoFile(event.target.files?.[0]??null)}/><small>{videoFile?`${videoFile.name} · ${(videoFile.size/1024/1024).toFixed(1)} MB`:'اختر فيديو لرفعه مباشرة إلى Bunny Stream بشكل آمن.'}</small>{uploadProgress!==null&&<progress max="100" value={uploadProgress}>{uploadProgress}%</progress>}</label>
      <label>أو معرّف فيديو Bunny موجود<input value={video} onChange={e=>setVideo(e.target.value)} placeholder="اختياري عند رفع ملف جديد"/><small>أدخل GUID فقط إذا كان الفيديو مرفوعًا مسبقًا.</small></label>
      <label>مدة الدرس بالدقائق<input type="number" min="1" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
      <label className="preview-checkbox"><input type="checkbox" checked={isPreview} onChange={e=>setIsPreview(e.target.checked)}/> إتاحة هذا الفيديو مجانًا كمعاينة قبل التسجيل والاشتراك</label>
      <button className="button button-dark" disabled={busy||!course}>{busy?uploadProgress!==null?`جارٍ الرفع ${uploadProgress}%…`:'جارٍ الحفظ…':<><Plus size={15}/> رفع الفيديو وإضافة الدرس</>}</button>
    </form>
    {lessons.length>0&&<label className="teacher-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث عن درس أو وصفه"/></label>}
    {filteredLessons.length?<div className="exam-admin-list lesson-admin-list">{filteredLessons.map(lesson=><article className="exam-admin-row" key={lesson.id}><div><b><Play size={14}/>{lesson.title}</b><small>{lesson.courses?.title||'اللغة الإنجليزية'} · {lesson.semester==='semester_two'?'الفصل الثاني':'الفصل الأول'} · {(lesson.target_audiences??[]).map(audienceLabel).join('، ')||lesson.academic_branch} · {lesson.duration_minutes||'—'} دقيقة · {lesson.is_preview?'معاينة مجانية':'ضمن الاشتراك'} · {lesson.status==='published'?'منشور':'مسودة'}</small></div><button type="button" className="button button-light button-small delete-action" onClick={()=>removeLesson(lesson)}><Trash2 size={14}/> حذف الدرس</button></article>)}</div>:<div className="empty-state">{lessons.length?'لا توجد دروس تطابق البحث.':'لم تتم إضافة دروس بعد.'}</div>}
    {notice&&<div className={notice.startsWith('تعذّر')||notice.startsWith('تعذّرت')?'form-error':'success-message'} role="status">{notice}</div>}
  </section>
}
function PortalDashboard({user,courses,courseId}:{user:SessionUser;courses:Course[];courseId:string}){const now=useClock(),[profile,setProfile]=useState<StudentProfile|null>(null),[enrolled,setEnrolled]=useState<{course_id:string;status:string;study_plan:string;expires_at:string|null;courses:{title:string}|null}[]>([]);useEffect(()=>{supabase.from('profiles').select('full_name,whatsapp_number,phone_number,school_name,governorate,academic_branch,status').eq('id',user.id).single().then(({data})=>setProfile(data as StudentProfile|null));supabase.from('semester_subscriptions').select('course_id,status,semester,grace_until,courses(title)').eq('student_id',user.id).then(({data})=>setEnrolled((data??[]).map(item=>{const active=item.status==='completed'||(item.status==='active'&&(!item.grace_until||Date.parse(item.grace_until)>Date.now()));return {course_id:item.course_id,status:active?'approved':item.status==='active'?'suspended':item.status,study_plan:item.semester,expires_at:item.status==='active'?item.grace_until:null,courses:item.courses}}) as unknown as typeof enrolled))},[user.id]);const statusCopy:Record<string,[string,string]>={pending_payment:['حسابك جاهز لاختيار الباقة','اختر الفصل الدراسي وأرسل وصل الدفع عبر جوال باي.'],payment_submitted:['وصل الدفع قيد المراجعة','سيراجع الأستاذ الوصل ويعتمد اشتراكك قريبًا.'],approved:['تم تفعيل اشتراكك','افتح المادة وابدأ متابعة دروسك.'],rejected:['يحتاج الوصل إلى مراجعة','تواصل مع الأستاذ أو أرسل وصلًا واضحًا.'],suspended:['الحساب موقوف مؤقتًا','أرسل رسالة للأستاذ من المحادثة.']};const [heading,subheading]=statusCopy[profile?.status??'pending_payment']??statusCopy.pending_payment;const approved=enrolled.filter(item=>item.status==='approved'&&(!item.expires_at||Date.parse(item.expires_at)>now.getTime()));const name=profile?.full_name||String(user.user_metadata?.full_name??'طالب'),paymentCourse=courses.find(item=>isUuid(item.id));return <main className="portal-dashboard"><section className="portal-banner"><div><div className="portal-kicker">أكاديمية الشافعي · التوجيهي الفلسطيني</div><h1>خطوة صغيرة اليوم، فرق كبير وقت الامتحان.</h1><p>{`أهلًا ${name} · `}{now.toLocaleDateString(formatLocale(),{weekday:'long',day:'numeric',month:'long',year:'numeric'})}<b> · </b>{now.toLocaleTimeString(formatLocale(),{hour:'2-digit',minute:'2-digit'})}</p></div><div className="paper-plane"><Send size={42}/></div><span className="dotted-path">〰〰〰</span><span className="portal-mascot">✳</span></section><StudentSemesterBilling userId={user.id} courseId={courseId}/><StudentAnnouncements userId={user.id}/><section className="portal-metrics"><article><span>حصصي المفعّلة</span><b>{approved.length}</b><small>مادة جاهزة للدراسة</small><i/></article><article><span>دروسي المكتملة</span><b>0</b><small>كل خطوة تقرّبك لهدفك</small><i/></article><article><span>اختباراتي</span><b>0</b><small>اختبارات بانتظارك</small><i/></article></section><section className="portal-progress"><div className="portal-section-title"><div><small>متابعة خطتك</small><h2>تقدّمك الدراسي</h2></div><strong>0%</strong></div><div className="progress-landscape"><span className="progress-mascot">🌱</span><div><b>{heading}</b><small>{subheading}</small></div><div className="progress-circle">0%</div></div><div className="progress-caption"><span>{approved.length} اشتراك مفعّل</span><span>{courses[0]?.lessons?.length??0} دروس في المادة</span></div></section><section id="subjects" className="portal-subjects"><div className="portal-section-title"><div><small>خطة دراستك</small><h2>مادتي الدراسية</h2></div><Link to="/courses">استكشف المادة <ArrowLeft size={14}/></Link></div>{approved.length?courses.filter(c=>approved.some(e=>e.course_id===c.id)).map((c,i)=><CourseCard key={c.id} course={c} index={i}/>):<div className="portal-empty"><span>📘</span><b>{enrolled.length?'اشتراكك بانتظار موافقة الأستاذ':'ما في اشتراك مفعّل لسه'}</b><small>{enrolled.length?'راح تظهر المادة هون بعد اعتماد وصل الدفع.':'اختار مادة الإنجليزي وباقة الفصل لحتى تبدأ.'}</small><Link className="button button-dark button-small" to={paymentCourse?`/payment/${paymentCourse.id}`:'/courses'}>{enrolled.length?'تفاصيل الاشتراك':'اختيار الباقة'} <ArrowLeft size={14}/></Link></div>}</section><div className="portal-lower"><section id="library" className="portal-small-panel"><h2><Library size={17}/> مكتبتي</h2><p>ملخصات ومواد المقرر تظهر هنا بعد تفعيل الاشتراك.</p></section><section id="exams" className="portal-small-panel"><h2><FileQuestion size={17}/> اختباراتي</h2><p>ستظهر الاختبارات والنتائج في هذا القسم.</p></section></div><section className="portal-account"><div className="portal-section-title"><div><small>ملف الطالب</small><h2>بيانات التواصل</h2></div><Link to="/support">تحدث مع الأستاذ</Link></div><div className="portal-account-grid"><span>واتساب<b>{profile?.whatsapp_number||'—'}</b></span><span>المدرسة<b>{profile?.school_name||'—'}</b></span><span>المحافظة<b>{profile?.governorate||'—'}</b></span><span>الفرع<b>{profile?.academic_branch||'—'}</b></span></div></section><StudentTeacherChat userId={user.id}/></main>}



function StudentSettingsPage({user,language,onLanguageChange}:{user:SessionUser;language:Language;onLanguageChange:(language:Language)=>void}){const [profile,setProfile]=useState<StudentProfile|null>(null);useEffect(()=>{supabase.from('profiles').select('full_name,whatsapp_number,phone_number,school_name,governorate,academic_branch,status').eq('id',user.id).single().then(({data})=>setProfile(data as StudentProfile|null))},[user.id]);return <main className="page-main"><div className="eyebrow">إعدادات الحساب</div><h1 className="page-title">حسابي الشخصي</h1><section className="appearance-settings language-settings"><div className="appearance-settings-copy"><span className="appearance-settings-icon"><Languages size={20}/></span><div><h2>لغة المنصة</h2><p>اختر لغة المنصة.</p></div></div><div className="language-choice" role="group" aria-label="تبديل اللغة" data-no-translate><button type="button" className={language==='ar'?'selected':''} aria-pressed={language==='ar'} onClick={()=>onLanguageChange('ar')}>العربية</button><button type="button" className={language==='en'?'selected':''} aria-pressed={language==='en'} onClick={()=>onLanguageChange('en')}>English</button></div></section><section className="portal-account"><div className="portal-account-grid"><span>الاسم الكامل<b>{profile?.full_name||'—'}</b></span><span>واتساب<b>{profile?.whatsapp_number||'—'}</b></span><span>رقم الهاتف<b>{profile?.phone_number||'—'}</b></span><span>المدرسة<b>{profile?.school_name||'—'}</b></span><span>المحافظة<b>{profile?.governorate||'—'}</b></span><span>الفرع<b>{profile?.academic_branch||'—'}</b></span><span>حالة الحساب<b>{profile?.status||'—'}</b></span></div></section><AccountControls user={user}/></main>}
function StudentDashboard({user,courses}:{user:SessionUser;courses:Course[]}){const courseId=courses.find(course=>isUuid(course.id))?.id??'';return <PortalDashboard user={user} courses={courses} courseId={courseId}/>}


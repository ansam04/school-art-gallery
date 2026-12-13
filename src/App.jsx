import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Brush, ChevronLeft, ChevronRight,
  Eye, Flower2, ImagePlus, Info, LogIn, LogOut, Move, Palette, Stamp,
  Search, Settings2, Shield, Shapes, Trash2, UploadCloud, X
} from 'lucide-react'
import { SCHOOL, classes, sections, ROOM_ARTWORK_CAPACITY } from './data'
import './credits.css'

const World = lazy(() => import('./World'))
const FIELD_ICONS = {
  drawing: Palette,
  ornament: Flower2,
  printing: Stamp,
  ceramics: Shapes,
}
const emptyForm = { student_name: '', class_id: 1, section: 'drawing', image: null }

function parseCsvRow(line) {
  const values = []
  let value = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"'
        i += 1
      } else {
        quoted = !quoted
      }
    } else if (char === ',' && !quoted) {
      values.push(value.trim())
      value = ''
    } else {
      value += char
    }
  }
  values.push(value.trim())
  return values
}

function parseArtworkManifest(text) {
  const lines = text.replace(/^\\uFEFF/, '').split(/\\r?\\n/).filter(line => line.trim())
  if (lines.length < 2) throw new Error('ملف الأسماء فارغ أو لا يحتوي على أعمال')
  const headers = parseCsvRow(lines[0]).map(header => header.trim())
  const required = ['student_name', 'class_id', 'section', 'image']
  const missing = required.filter(key => !headers.includes(key))
  if (missing.length) throw new Error('ملف الأسماء لا يحتوي على الأعمدة المطلوبة: ' + missing.join(', '))
  return lines.slice(1).map(line => {
    const values = parseCsvRow(line)
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || '']))
  }).filter(row => row.student_name && row.image)
}

function parseRoute(hash = window.location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  const section = sections.find(item => item.id === parts[0])
  if (!section) return { page: 'home' }
  if (parts.length === 1) return { page: 'field', section: section.id }
  const classId = Number(parts[1])
  if (Number.isInteger(classId) && classes.some(item => item.id === classId)) {
    return { page: 'exhibition', section: section.id, classId }
  }
  return { page: 'field', section: section.id }
}

function routeHash(route) {
  if (route.page === 'home') return '#/'
  if (route.page === 'field') return '#/' + route.section
  return '#/' + route.section + '/' + route.classId
}

function App() {
  const [route, setRoute] = useState(() => parseRoute())
  const [artworks, setArtworks] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [artOffset, setArtOffset] = useState(0)
  const [activeArt, setActiveArt] = useState(null)

  const [adminOpen, setAdminOpen] = useState(false)
  const [cloudConfigured, setCloudConfigured] = useState(null)
  const [session, setSession] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [adminMessage, setAdminMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [savedPhoto, setSavedPhoto] = useState(null)
  const [bulkManifest, setBulkManifest] = useState(null)
  const [bulkFiles, setBulkFiles] = useState([])

  const currentSection = sections.find(item => item.id === route.section) || null
  const currentClass = classes.find(item => item.id === route.classId) || null
  const fieldArtworks = useMemo(
    () => artworks.filter(item => item.section === route.section),
    [artworks, route.section]
  )
  const roomArtworks = useMemo(
    () => artworks.filter(item =>
      Number(item.class_id) === route.classId && item.section === route.section
    ),
    [artworks, route.classId, route.section]
  )
  const filteredArtworks = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    if (!term) return roomArtworks
    return roomArtworks.filter(item =>
      item.student_name?.toLocaleLowerCase().includes(term)
    )
  }, [roomArtworks, query])
  const pageCount = Math.max(1, Math.ceil(filteredArtworks.length / ROOM_ARTWORK_CAPACITY))
  const visibleArtworks = filteredArtworks.slice(
    artOffset * ROOM_ARTWORK_CAPACITY,
    (artOffset + 1) * ROOM_ARTWORK_CAPACITY
  )

  const navigate = useCallback(nextRoute => {
    const nextHash = routeHash(nextRoute)
    setRoute(nextRoute)
    setQuery('')
    setArtOffset(0)
    setActiveArt(null)
    if (window.location.hash !== nextHash) window.location.hash = nextHash
  }, [])

  useEffect(() => {
    const syncRoute = () => {
      setRoute(parseRoute())
      setQuery('')
      setArtOffset(0)
      setActiveArt(null)
    }
    window.addEventListener('hashchange', syncRoute)
    return () => window.removeEventListener('hashchange', syncRoute)
  }, [])

  // The home page intentionally does not import the gallery data client or request artwork.
  // Data is fetched only after a visitor chooses a field, a class, or opens administration.
  useEffect(() => {
    let active = true
    const shouldLoad = adminOpen || route.page === 'field' || route.page === 'exhibition'
    if (!shouldLoad) {
      setArtworks([])
      setLoading(false)
      setError('')
      return () => { active = false }
    }

    const filters = adminOpen
      ? {}
      : route.page === 'field'
        ? { section: route.section }
        : { section: route.section, classId: route.classId }

    setLoading(true)
    setError('')
    import('./gallery')
      .then(({ listArtworks }) => listArtworks(filters))
      .then(data => {
        if (active) setArtworks(data)
      })
      .catch(exception => {
        if (active) setError('تعذر تحميل الأعمال: ' + exception.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [route.page, route.section, route.classId, adminOpen])

  // Supabase and its authentication client are loaded only when the admin panel is opened.
  useEffect(() => {
    if (!adminOpen) return
    let active = true
    let subscription

    async function initialiseAdmin() {
      try {
        const { configured, supabase } = await import('./supabase')
        if (!active) return
        setCloudConfigured(configured)
        if (!supabase) {
          setSession(null)
          setIsAdmin(false)
          return
        }

        const checkAdmin = async user => {
          if (!user) {
            if (active) setIsAdmin(false)
            return
          }
          const { data, error: readError } = await supabase
            .from('admin_users')
            .select('user_id')
            .eq('user_id', user.id)
            .maybeSingle()
          if (active) {
            setIsAdmin(Boolean(data && !readError))
            if (readError) setAdminMessage('تعذّر التحقق من صلاحية الإدارة: ' + readError.message)
          }
        }

        const { data } = await supabase.auth.getSession()
        if (!active) return
        setSession(data.session)
        await checkAdmin(data.session?.user)

        const auth = await supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return
          setSession(nextSession)
          checkAdmin(nextSession?.user)
        })
        subscription = auth.data.subscription
      } catch (exception) {
        if (active) setAdminMessage('تعذّر تهيئة لوحة الإدارة: ' + exception.message)
      }
    }

    initialiseAdmin()
    return () => {
      active = false
      subscription?.unsubscribe()
    }
  }, [adminOpen])

  useEffect(() => {
    if (!adminOpen) return
    const escape = event => {
      if (event.key === 'Escape') setAdminOpen(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [adminOpen])

  function openEditor(item = null) {
    setEditing(item)
    setSavedPhoto(item?.image_url || null)
    setForm(item
      ? { student_name: item.student_name, class_id: item.class_id, section: item.section, image: null }
      : { ...emptyForm, class_id: route.classId || 1, section: route.section || 'drawing' })
    setAdminMessage('')
  }

  async function login(event) {
    event.preventDefault()
    setAuthBusy(true)
    setAdminMessage('')
    try {
      const { supabase } = await import('./supabase')
      if (!supabase) throw new Error('إعداد Supabase غير مكتمل')
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: authEmail.trim(),
        password: authPassword,
      })
      if (loginError) throw loginError
      setAdminMessage('تم تسجيل الدخول. جارٍ التحقق من صلاحيات الإدارة.')
      setAuthPassword('')
    } catch (exception) {
      setAdminMessage('لم ينجح تسجيل الدخول: ' + exception.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function logout() {
    try {
      const { supabase } = await import('./supabase')
      await supabase?.auth.signOut()
      setIsAdmin(false)
      setEditing(null)
      setAdminMessage('تم تسجيل الخروج')
    } catch (exception) {
      setAdminMessage('تعذّر تسجيل الخروج: ' + exception.message)
    }
  }

  async function refreshAdminArtworks() {
    const { listArtworks } = await import('./gallery')
    const data = await listArtworks()
    setArtworks(data)
  }

  async function submitArtwork(event) {
    event.preventDefault()
    if (!isAdmin) return
    setWorking(true)
    setAdminMessage('')
    try {
      const { saveArtwork } = await import('./gallery')
      await saveArtwork(form, editing)
      await refreshAdminArtworks()
      openEditor(null)
      setAdminMessage(editing ? 'تم تعديل العمل بنجاح' : 'تم رفع العمل بنجاح')
    } catch (exception) {
      setAdminMessage('تعذّر حفظ العمل: ' + exception.message)
    } finally {
      setWorking(false)
    }
  }

  async function importArtworkBatch(event) {
    event.preventDefault()
    if (!isAdmin || !bulkManifest || bulkFiles.length === 0) {
      setAdminMessage('اختاري ملف manifest.csv وصور الأعمال أولاً')
      return
    }

    let entries
    try {
      const manifest = parseArtworkManifest(await bulkManifest.text())
      const filesByName = new Map(bulkFiles.map(file => [file.name.toLocaleLowerCase(), file]))
      const missingFiles = manifest
        .filter(row => !filesByName.has(row.image.toLocaleLowerCase()))
        .map(row => row.image)
      if (missingFiles.length) {
        throw new Error('لم يتم اختيار الصور التالية: ' + missingFiles.join('، '))
      }

      entries = manifest.map(row => ({
        student_name: row.student_name,
        class_id: Number(row.class_id),
        section: row.section,
        image: filesByName.get(row.image.toLocaleLowerCase()),
      }))
    } catch (exception) {
      setAdminMessage('تعذّر قراءة ملف الأعمال: ' + exception.message)
      return
    }

    const confirmed = window.confirm(
      'سيتم إضافة ' + entries.length + ' عملاً فنياً إلى المعرض. تأكدي من اختيار الفصل والمجال الصحيحين، ولا تعيدي استيراد الملف نفسه حتى لا تتكرر الأعمال. هل تريدين المتابعة؟'
    )
    if (!confirmed) return

    setWorking(true)
    setAdminMessage('جارٍ رفع الأعمال وربط كل صورة باسم الطالبة...')
    try {
      const { saveArtworksBatch } = await import('./gallery')
      const inserted = await saveArtworksBatch(entries)
      await refreshAdminArtworks()
      setBulkManifest(null)
      setBulkFiles([])
      setAdminMessage('تم رفع ' + inserted.length + ' عملاً فنياً بنجاح')
    } catch (exception) {
      setAdminMessage('تعذّر إكمال الرفع الجماعي: ' + exception.message)
    } finally {
      setWorking(false)
    }
  }

  async function removeArtwork(item) {
    if (!isAdmin || !window.confirm('هل تريدين حذف عمل الطالبة «' + item.student_name + '» نهائيًا؟')) return
    setWorking(true)
    setAdminMessage('')
    try {
      const { deleteArtwork } = await import('./gallery')
      await deleteArtwork(item)
      await refreshAdminArtworks()
      if (activeArt?.id === item.id) setActiveArt(null)
      setAdminMessage('تم حذف العمل')
    } catch (exception) {
      setAdminMessage('تعذّر الحذف: ' + exception.message)
    } finally {
      setWorking(false)
    }
  }

  const home = () => navigate({ page: 'home' })
  const backToClasses = () => navigate({ page: 'field', section: route.section })
  const fieldIndex = Math.max(0, sections.findIndex(item => item.id === route.section))
  const FieldIcon = currentSection ? (FIELD_ICONS[currentSection.id] || Brush) : Brush

  return <div className="app portal-app" dir="rtl">
    <header className="topbar">
      <button className="brand brand-button" onClick={home} aria-label="العودة إلى الصفحة الرئيسية">
        <span className="brand-emblem"><Brush size={24} /></span>
        <span>
          <span className="brand-eyebrow">مَتحف الإبداع · رحلة فنية افتراضية</span>
          <span className="brand-title">{SCHOOL}</span>
        </span>
      </button>
      <div className="header-actions">
        <span className="live-mark"><span className="live-dot" /> أربعة مجالات فنية مستقلة</span>
        <button className="outline-btn" onClick={() => { setAdminMessage(''); setAdminOpen(true) }} aria-label="لوحة الإدارة">
          <Settings2 size={17} /><span>لوحة الإدارة</span>
        </button>
      </div>
    </header>

    {route.page === 'home' && <main className="portal-home">
      <section className="portal-hero">
        <div className="portal-hero-copy">
          <span className="eyebrow">VIRTUAL ART GALLERY</span>
          <h2>أربعة مجالات،<br />ومساحة مفتوحة للإبداع.</h2>
          <p>اختاري المجال الفني الذي ترغبين في استكشافه، ثم اختاري الفصل لزيارة معرضه ثلاثي الأبعاد ومشاهدة الأعمال الفنية.</p>
          <div className="portal-stats">
            <div><strong>04</strong><span>مجالات فنية</span></div>
            <div><strong>07</strong><span>فصول دراسية</span></div>
            <div><strong>28</strong><span>قاعة فنية</span></div>
          </div>
        </div>
        <div className="portal-hero-art" aria-hidden="true">
          <div className="hero-art-ring hero-art-ring-one" />
          <div className="hero-art-ring hero-art-ring-two" />
          <div className="hero-art-center"><Brush size={70} strokeWidth={1.1} /></div>
          <span className="hero-art-caption">ART · CREATE · INSPIRE</span>
        </div>
      </section>

      <section className="school-credits" aria-label="الإشراف والقيادة المدرسية">
        <div className="school-credits-heading">
          <span className="eyebrow">SCHOOL LEADERSHIP</span>
          <h2>الإشراف والقيادة المدرسية</h2>
        </div>
        <div className="school-credits-grid">
          <article className="school-credit-card">
            <span className="school-credit-role">الإشراف الفني</span>
            <strong>المعلمة أريج الفواز</strong>
          </article>
          <article className="school-credit-card">
            <span className="school-credit-role">إدارة المدرسة</span>
            <strong>المديرة ماجدة الرفاعي</strong>
          </article>
        </div>
      </section>
      <section className="field-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">EXPLORE THE GALLERY</span>
            <h2>اختاري المجال الفني</h2>
            <p>أربعة روابط مستقلة، وفي كل مجال سبعة فصول.</p>
          </div>
          <span className="field-count">04 ART FIELDS</span>
        </div>
        <div className="field-grid">
          {sections.map((section, index) => {
            const Icon = FIELD_ICONS[section.id] || Brush
            return <a
              key={section.id}
              href={'#/' + section.id}
              className="field-card"
              style={{ '--field-accent': section.accent }}
            >
              <span className="field-card-icon"><Icon size={30} strokeWidth={1.5} /></span>
              <span className="field-card-copy">
                <span className="field-card-index">0{index + 1} / ART FIELD</span>
                <strong>{section.label}</strong>
                <span className="field-card-description">{section.desc}</span>
                <span className="field-card-count">اختيار الفصل <ArrowUpRight size={15} /></span>
              </span>
              <ArrowUpRight className="field-card-arrow" size={20} />
            </a>
          })}
        </div>
      </section>
      <p className="portal-footnote"><Shield size={15} /> تُعرض الأعمال بعد إضافتها من لوحة الإدارة والحصول على الموافقات اللازمة للنشر.</p>
    </main>}

    {route.page === 'field' && currentSection && <main className="field-page">
      <button className="back-link" onClick={home}><ArrowRight size={17} /> العودة إلى المجالات</button>
      <section className="field-intro" style={{ '--field-accent': currentSection.accent }}>
        <div className="field-intro-icon"><FieldIcon size={34} strokeWidth={1.45} /></div>
        <div className="field-intro-copy">
          <span className="eyebrow">ART FIELD / 0{fieldIndex + 1}</span>
          <h2>{currentSection.label}</h2>
          <p>{currentSection.desc}</p>
        </div>
        <div className="field-intro-count"><strong>07</strong><span>فصول متاحة</span></div>
      </section>

      <section className="class-picker">
        <div className="class-picker-heading">
          <span className="eyebrow">CHOOSE YOUR CLASS</span>
          <h3>اختاري الفصل</h3>
          <p>اختاري الفصل لفتح قاعته المستقلة داخل المعرض ثلاثي الأبعاد.</p>
        </div>
        <div className="class-grid">
          {classes.map(klass => {
            const count = fieldArtworks.filter(item => Number(item.class_id) === klass.id).length
            return <button
              key={klass.id}
              className="class-card"
              onClick={() => navigate({ page: 'exhibition', section: route.section, classId: klass.id })}
            >
              <span className="class-index">0{klass.id}</span>
              <span className="class-info"><strong>{klass.label}</strong><small>{loading ? 'جارٍ تحميل الأعمال...' : count + ' عمل فني'}</small></span>
              <ChevronLeft size={19} />
            </button>
          })}
        </div>
      </section>
      <p className="field-page-note"><Shield size={15} /> تُعرض أعمال الطالبات بعد إضافتها من لوحة الإدارة واعتمادها للنشر.</p>
    </main>}

    {route.page === 'exhibition' && currentSection && currentClass && <main className="field-experience">
      <section className="field-viewer-column">
        <div className="field-viewport">
          <Suspense fallback={<div className="scene-loading">جارٍ تحميل القاعة ثلاثية الأبعاد...</div>}>
            <World
              location={{ type: 'room', classId: route.classId, section: route.section }}
              artworks={filteredArtworks}
              onArt={setActiveArt}
              artPage={artOffset}
            />
          </Suspense>
          <div className="field-scene-top">
            <div className="scene-breadcrumb">
              <button onClick={backToClasses}>الفصول</button>
              <ChevronLeft size={13} />
              <strong>{currentClass.label}</strong>
              <ChevronLeft size={13} />
              <strong>{currentSection.label}</strong>
            </div>
            <div className="scene-chip"><Eye size={14} /> معرض ثلاثي الأبعاد</div>
          </div>
          <div className="field-scene-bottom">
            <div className="scene-caption">
              <span className="eyebrow">THE ART JOURNEY</span>
              <h2>{currentSection.label}</h2>
              <p>{currentClass.label} · قاعة مستقلة مخصصة لأعمال هذا المجال</p>
            </div>
            <div className="scene-actions">
              <button className="glass-btn" onClick={backToClasses}><ArrowRight size={17} /> اختيار فصل آخر</button>
            </div>
          </div>
          <div className="movement-pad" aria-label="التنقل بالكاميرا">
            <button title="تحركي للأمام" onClick={() => window.dispatchEvent(new CustomEvent('gallery:move', { detail: { forward: 1.2 } }))}><ArrowLeft className="move-up" size={17} /></button>
            <div>
              <button title="تحركي لليمين" onClick={() => window.dispatchEvent(new CustomEvent('gallery:move', { detail: { side: 1.2 } }))}><ChevronRight size={17} /></button>
              <button title="تحركي للخلف" onClick={() => window.dispatchEvent(new CustomEvent('gallery:move', { detail: { forward: -1.2 } }))}><ArrowRight className="move-down" size={17} /></button>
              <button title="تحركي لليسار" onClick={() => window.dispatchEvent(new CustomEvent('gallery:move', { detail: { side: -1.2 } }))}><ChevronLeft size={17} /></button>
            </div>
          </div>
        </div>
        <div className="lower-bar">
          <span><Move size={14} /> اسحبي لتدوير المشهد · عجلة الفأرة للتقريب · W A S D للحركة</span>
          <span>{filteredArtworks.length} عمل فني في هذه القاعة</span>
        </div>
      </section>

      <aside className="field-side-panel">
        <div className="field-panel-heading">
          <div><span className="eyebrow">EXHIBITION GUIDE</span><h3>أعمال {currentClass.label}</h3></div>
          <button className="panel-home-button" onClick={home} title="العودة إلى المجالات"><ArrowUpRight size={17} /></button>
        </div>
        <div className="field-panel-body">
          <p className="dimmed">{roomArtworks.length} عمل فني مسجل في قاعة {currentSection.label}</p>
          <label className="searchbox">
            <Search size={17} />
            <input
              value={query}
              onChange={event => { setQuery(event.target.value); setArtOffset(0) }}
              placeholder="بحث باسم الطالبة..."
              aria-label="البحث عن عمل فني"
            />
          </label>
          {loading
            ? <div className="empty-state">جارٍ تحميل الأعمال...</div>
            : error
              ? <div className="warning">{error} <button onClick={() => window.location.reload()}>إعادة المحاولة</button></div>
              : filteredArtworks.length === 0
                ? <div className="empty-state"><ImagePlus size={30} /><b>{roomArtworks.length ? 'لا توجد نتائج مطابقة' : 'بانتظار الأعمال الفنية'}</b><p>{roomArtworks.length ? 'جرّبي البحث باسم مختلف.' : 'ستظهر أعمال هذا الفصل هنا بعد إضافتها من لوحة الإدارة.'}</p></div>
                : <div className="art-list">
                  {visibleArtworks.map(item => <button key={item.id} className="art-list-item" onClick={() => setActiveArt(item)}>
                    <img src={item.image_url} alt={'عمل فني للطالبة ' + item.student_name} loading="lazy" />
                    <span><b>{item.student_name}</b><small>{currentClass.label} · {currentSection.label}</small></span>
                    <ChevronLeft size={16} />
                  </button>)}
                </div>
          }
          {filteredArtworks.length > ROOM_ARTWORK_CAPACITY && <div className="pagination">
            <button disabled={artOffset === 0} onClick={() => setArtOffset(value => Math.max(0, value - 1))}>السابق</button>
            <span>{artOffset + 1} / {pageCount}</span>
            <button disabled={artOffset >= pageCount - 1} onClick={() => setArtOffset(value => value + 1)}>التالي</button>
          </div>}
          <div className="note-box"><Shield size={18} /><span>يرجى التأكد من وجود الموافقات اللازمة قبل نشر أسماء الطالبات أو صور أعمالهن.</span></div>
        </div>
      </aside>
    </main>}

    <footer className="footer">
      <span>{SCHOOL}</span>
      <span>معرض الفن الافتراضي · صُنع ليُكتشف</span>
    </footer>

    {activeArt && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setActiveArt(null) }}>
      <section className="art-modal" role="dialog" aria-modal="true" aria-label="تفاصيل العمل الفني">
        <button className="close-modal" onClick={() => setActiveArt(null)} aria-label="إغلاق"><X size={22} /></button>
        <img src={activeArt.image_url} alt={'عمل فني للطالبة ' + activeArt.student_name} />
        <div className="art-details">
          <span className="eyebrow">ARTWORK DETAILS</span>
          <h2>تفاصيل العمل الفني</h2>
          <p><b>الطالبة:</b> {activeArt.student_name}</p>
          <p><b>الفصل:</b> {classes.find(item => item.id === Number(activeArt.class_id))?.label}</p>
          <p><b>نوع الفن:</b> {sections.find(item => item.id === activeArt.section)?.label}</p>
          <button className="primary-btn" onClick={() => navigate({
            page: 'exhibition',
            classId: Number(activeArt.class_id),
            section: activeArt.section,
          })}>زيارة القاعة <ArrowLeft size={16} /></button>
        </div>
      </section>
    </div>}

    {adminOpen && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setAdminOpen(false) }}>
      <section className="admin-modal" role="dialog" aria-modal="true" aria-label="لوحة إدارة المعرض">
        <div className="admin-header">
          <div><span className="eyebrow">ADMINISTRATION</span><h2>إدارة الأعمال الفنية</h2></div>
          <button onClick={() => setAdminOpen(false)} aria-label="إغلاق"><X size={22} /></button>
        </div>
        {cloudConfigured === null
          ? <div className="admin-unconfigured">جارٍ تحميل إعدادات الإدارة...</div>
          : !cloudConfigured
            ? <div className="admin-unconfigured">
              <Info size={32} /><h3>إعداد التخزين السحابي مطلوب</h3>
              <p>واجهة المعرض تعمل الآن، لكن رفع الصور وتعديلها وحذفها غير مفعلة حتى تضبطي إعدادات Supabase وصلاحيات الإدارة.</p>
              <p>لا تضعي أبدًا كلمة مرور أو مفتاح service_role في ملفات الموقع.</p>
            </div>
            : !session
              ? <form className="admin-form" onSubmit={login}>
                <h3>تسجيل دخول مسؤولة المعرض</h3>
                <label>البريد الإلكتروني<input required type="email" value={authEmail} onChange={event => setAuthEmail(event.target.value)} autoComplete="email" /></label>
                <label>كلمة المرور<input required type="password" value={authPassword} onChange={event => setAuthPassword(event.target.value)} autoComplete="current-password" /></label>
                <button className="primary-btn" disabled={authBusy}><LogIn size={16} />{authBusy ? 'جارٍ التحقق...' : 'دخول'}</button>
              </form>
              : !isAdmin
                ? <div className="admin-unconfigured">
                  <Shield size={32} /><h3>الحساب ليس ضمن المسؤولات</h3>
                  <p>تم تسجيل الدخول، ولكن لم يُضف الحساب إلى جدول admin_users. لن تتمكني من إدارة الأعمال قبل منح الصلاحية عبر لوحة Supabase.</p>
                  <button className="outline-btn" onClick={logout}><LogOut size={16} /> تسجيل خروج</button>
                </div>
                : <div className="admin-content">
                  <div className="admin-toolbar"><span>مسؤولة المعرض: {session.user.email}</span><button onClick={logout} className="outline-btn"><LogOut size={16} /> خروج</button></div>
                  <form className="bulk-import-panel" onSubmit={importArtworkBatch}>
                    <div className="bulk-import-heading">
                      <div><span className="eyebrow">BULK ARTWORK UPLOAD</span><h3>رفع مجموعة أعمال دفعة واحدة</h3></div>
                      <span className="bulk-import-count">18 لوحة جاهزة</span>
                    </div>
                    <p>فكّي ضغط ملف الأعمال، ثم اختاري ملف manifest.csv وصور JPG الثماني عشرة معًا. ستُربط كل صورة باسم الطالبة والفصل والمجال تلقائيًا.</p>
                    <div className="bulk-import-fields">
                      <label className="bulk-file-field">
                        <strong>1. ملف أسماء الطالبات</strong>
                        <input type="file" accept=".csv,text/csv" onChange={event => setBulkManifest(event.target.files?.[0] || null)} />
                        <small>{bulkManifest?.name || 'اختاري manifest.csv'}</small>
                      </label>
                      <label className="bulk-file-field">
                        <strong>2. صور الأعمال الفنية</strong>
                        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => setBulkFiles(Array.from(event.target.files || []))} />
                        <small>{bulkFiles.length ? bulkFiles.length + ' صورة مختارة' : 'اختاري الصور كلها دفعة واحدة'}</small>
                      </label>
                    </div>
                    <div className="bulk-import-footer">
                      <span>لا تعيدي استيراد الملف نفسه بعد نجاح الرفع حتى لا تتكرر الأعمال.</span>
                      <button type="submit" className="primary-btn" disabled={working || !bulkManifest || bulkFiles.length === 0}>
                        <UploadCloud size={16} />{working ? 'جارٍ رفع الأعمال...' : 'رفع الأعمال المحددة'}
                      </button>
                    </div>
                  </form>
                  <div className="admin-columns">
                    <form className="admin-form" onSubmit={submitArtwork}>
                      <h3>{editing ? 'تعديل عمل فني' : 'إضافة عمل فني جديد'}</h3>
                      <label>اسم الطالبة<input required maxLength={120} value={form.student_name} onChange={event => setForm({ ...form, student_name: event.target.value })} /></label>
                      <div className="form-row">
                        <label>الفصل<select value={form.class_id} onChange={event => setForm({ ...form, class_id: Number(event.target.value) })}>{classes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
                        <label>المجال الفني<select value={form.section} onChange={event => setForm({ ...form, section: event.target.value })}>{sections.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
                      </div>
                      <label className="upload-file">
                        <UploadCloud size={24} />
                        <span>{form.image?.name || (editing ? 'اختاري صورة جديدة لتغيير الصورة الحالية' : 'اختاري صورة JPG أو PNG أو WebP (حتى 5MB)')}</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" required={!editing} onChange={event => setForm({ ...form, image: event.target.files?.[0] || null })} />
                      </label>
                      {savedPhoto && <img className="admin-preview" src={savedPhoto} alt="الصورة الحالية" />}
                      <div className="admin-form-actions">
                        <button type="submit" className="primary-btn" disabled={working}>{working ? 'جارٍ الحفظ...' : editing ? 'حفظ التعديلات' : 'رفع العمل'}</button>
                        {editing && <button type="button" className="outline-btn" onClick={() => openEditor()}>إلغاء التعديل</button>}
                      </div>
                    </form>
                    <div className="admin-library">
                      <h3>الأعمال المسجلة ({artworks.length})</h3>
                      {artworks.length === 0
                        ? <p className="dimmed">لا توجد أعمال مضافة بعد.</p>
                        : artworks.map(item => <div className="admin-library-item" key={item.id}>
                          <img src={item.image_url} alt="" />
                          <div>
                            <b>{item.student_name}</b>
                            <small>{classes.find(klass => klass.id === Number(item.class_id))?.label} · {sections.find(section => section.id === item.section)?.label}</small>
                            <div className="library-actions">
                              <button disabled={working} onClick={() => openEditor(item)}>تعديل</button>
                              <button disabled={working} className="danger-btn" onClick={() => removeArtwork(item)}><Trash2 size={13} /> حذف</button>
                            </div>
                          </div>
                        </div>)}
                    </div>
                  </div>
                </div>
        }
        {adminMessage && <div className="admin-message" role="status">{adminMessage}</div>}
      </section>
    </div>}
  </div>
}

export default App

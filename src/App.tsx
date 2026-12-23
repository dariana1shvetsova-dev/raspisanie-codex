import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, CircleHelp, Clock3, FileUp, ImagePlus, ListTodo, LogIn, Pencil, Plus, RefreshCw, Settings, Trash2, Upload, X } from 'lucide-react'
import { fetchSchedule, loginMmis, parseScheduleText } from './mmis'
import type { AppData, Homework, Lesson } from './types'

const KEY = 'mgutm-app-v1'
const fresh: AppData = { lessons: [], homeworks: [], credentials: { login: '', password: '' }, skipped: false, ocrKey: '' }
function load(): AppData { try { return { ...fresh, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return fresh } }
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
const fmt = (date: string) => { const d = new Date(`${date}T12:00:00`); return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '') }
const weekStart = (date: Date) => { const d = new Date(date); d.setHours(0,0,0,0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
const kindShort = (kind: string) => /лек/i.test(kind) ? 'лек' : /лаб/i.test(kind) ? 'лаб' : /пр|сем/i.test(kind) ? 'пр' : kind.slice(0, 3).toLowerCase()
const kindClass = (kind: string) => /лек/i.test(kind) ? 'lecture' : /лаб/i.test(kind) ? 'lab' : 'practice'
const days = ['Пн','Вт','Ср','Чт','Пт','Сб']

export default function App() {
  const [data, setData] = useState(load)
  const [ready, setReady] = useState(() => load().skipped || Boolean(load().credentials.login))
  const [tab, setTab] = useState<'schedule'|'homework'|'settings'>('schedule')
  const [week, setWeek] = useState(() => weekStart(new Date()))
  const [selected, setSelected] = useState(() => iso(weekStart(new Date())))
  const [login, setLogin] = useState(data.credentials.login)
  const [password, setPassword] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [message, setMessage] = useState('')
  const [modal, setModal] = useState(false)
  const [editNote, setEditNote] = useState<string|null>(null)
  const [noteValue, setNoteValue] = useState('')
  const [subject, setSubject] = useState('')
  const [hwKind, setHwKind] = useState('пр')
  const [hwText, setHwText] = useState('')
  const [target, setTarget] = useState('')
  const [importText, setImportText] = useState('')
  const [ocrKey, setOcrKey] = useState(data.ocrKey)

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(data)) }, [data])
  const weekDays = useMemo(() => Array.from({length:6},(_,i)=>{const d=new Date(week); d.setDate(d.getDate()+i); return d}),[week])
  const weekLast = new Date(week); weekLast.setDate(week.getDate()+5)
  const lessons = data.lessons.filter(x=>x.date===selected).sort((a,b)=>a.start.localeCompare(b.start))
  const weekHw = data.homeworks.filter(h => !h.date || (h.date >= iso(week) && h.date <= iso(weekLast))).sort((a,b)=>(a.date||'').localeCompare(b.date||''))
  const notify = (text:string) => { setMessage(text); window.setTimeout(()=>setMessage(''),3500) }

  async function sync() {
    setSyncing(true)
    try {
      const saved=load()
      if (saved.credentials.login) await loginMmis(saved.credentials.login, saved.credentials.password)
      const current = weekStart(new Date())
      const [a,b] = await Promise.all([fetchSchedule(current), (()=>{const n=new Date(current);n.setDate(n.getDate()+7);return fetchSchedule(n)})()])
      const incoming=[...a,...b]
      if (!incoming.length) { notify('Расписание не получено. Попробуйте вставить его текст в настройках.'); return }
      setData(prev=>{
        const merged=[...prev.lessons]
        for(const lesson of incoming){const i=merged.findIndex(x=>x.id===lesson.id || (x.date===lesson.date&&x.start===lesson.start&&x.subject===lesson.subject)); if(i<0) merged.push({...lesson, id:lesson.id || uid()}); else merged[i]={...lesson,id:merged[i].id,note:merged[i].note}}
        let homeworks=[...prev.homeworks]
        homeworks=homeworks.map(h=>{
          if(h.lessonId || h.completed && h.date) return h
          const match=merged.filter(l=>l.subject.toLowerCase()===h.subject.toLowerCase()&&kindShort(l.kind)===h.kind&&l.date>=iso(current)).sort((x,y)=>x.date.localeCompare(y.date))[0]
          if(match) return {...h,lessonId:match.id,date:match.date}
          if(Date.now()-h.createdAt>86400000) {
            const existing=merged.filter(l=>l.subject.toLowerCase()===h.subject.toLowerCase()&&kindShort(l.kind)===h.kind).sort((x,y)=>x.date.localeCompare(y.date))[0]
            if(existing) return {...h,lessonId:existing.id,date:existing.date}
          }
          return h
        })
        homeworks=homeworks.map(h=>{if(h.date&&h.date<iso(current)&&!h.completed){const monday=iso(current);return {...h,date:monday,lessonId:undefined}}return h})
        return {...prev,lessons:merged,homeworks}
      })
      notify(`Расписание обновлено · ${incoming.length} занятий`)
    } catch(e) { notify(e instanceof Error?e.message:'Ошибка синхронизации') } finally { setSyncing(false) }
  }
  useEffect(()=>{if(ready) void sync()},[ready])
  function changeWeek(direction:number) { const d=new Date(week);d.setDate(d.getDate()+direction*7);setWeek(d);setSelected(iso(d)) }
  function addHomework() {
    const lesson=data.lessons.find(x=>x.id===target)
    const chosenSubject=lesson?.subject||subject.trim()
    if(!chosenSubject){notify('Укажите предмет или выберите занятие');return}
    const matching=lesson ?? data.lessons.filter(x=>x.subject.toLowerCase()===chosenSubject.toLowerCase()&&kindShort(x.kind)===hwKind&&x.date>=iso(new Date())).sort((a,b)=>a.date.localeCompare(b.date))[0]
    setData(prev=>({...prev,homeworks:[...prev.homeworks,{id:uid(),lessonId:matching?.id,date:matching?.date,subject:chosenSubject,kind:matching?kindShort(matching.kind):hwKind,text:hwText.trim(),completed:false,createdAt:Date.now()}]}))
    setModal(false);setSubject('');setHwText('');setTarget('');notify(matching?'Задание добавлено':'Добавлено в «ДЗ без даты»')
  }
  async function attach(id:string,file?:File) { if(!file)return; const reader=new FileReader();reader.onload=()=>setData(p=>({...p,homeworks:p.homeworks.map(h=>h.id===id?{...h,attachment:{name:file.name,data:String(reader.result),type:file.type}}:h)}));reader.readAsDataURL(file) }
  async function importScreenshot(file?:File) {
    if(!file)return
    if(!ocrKey){notify('Добавьте ключ OCR.space в настройках');setTab('settings');return}
    setSyncing(true)
    try { const body=new FormData();body.append('file',file);body.append('apikey',ocrKey);body.append('language','rus');body.append('OCREngine','2');const r=await fetch('https://api.ocr.space/parse/image',{method:'POST',body});const j=await r.json();const text=(j.ParsedResults||[]).map((x:{ParsedText:string})=>x.ParsedText).join('\n');setImportText(text);notify(text?'Текст распознан. Проверьте его в настройках.':'Не удалось распознать изображение');setTab('settings') } catch {notify('Ошибка распознавания')} finally{setSyncing(false)}
  }
  function saveBackup() { const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='raspisanie-backup.json';a.click();URL.revokeObjectURL(a.href) }
  function restoreBackup(file?:File) {if(!file)return;const r=new FileReader();r.onload=()=>{try{const v=JSON.parse(String(r.result));if(!Array.isArray(v.lessons)||!Array.isArray(v.homeworks))throw Error();setData({...fresh,...v});notify('Резервная копия восстановлена')}catch{notify('Файл резервной копии не подходит')}};r.readAsText(file)}

    if(!ready) return <main className="auth-screen"><div className="auth-top"><div className="brand-mark">М</div><div className="brand-copy"><strong>МГУТУ</strong><span>Личный кабинет студента</span></div></div><div className="auth-content"><div className="auth-badge"><CalendarDays size={19}/> ММСИ · Расписание</div><h1>Ваше расписание<br/>в одном месте</h1><p>Войдите в личный кабинет, чтобы загрузить расписание и не пропускать домашние задания.</p><label className="field-label">Логин<input autoComplete="username" value={login} onChange={e=>setLogin(e.target.value)} placeholder="Логин ММСИ"/></label><label className="field-label">Пароль<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Пароль"/></label><button className="primary wide" onClick={async()=>{setData(p=>({...p,credentials:{login,password},skipped:false}));localStorage.setItem(KEY,JSON.stringify({...data,credentials:{login,password},skipped:false}));setReady(true)}}><LogIn size={17}/> Войти и загрузить</button><button className="skip" onClick={()=>{setData(p=>({...p,skipped:true}));setReady(true)}}>Пропустить</button></div><div className="auth-footer"><span className="secure-dot"/> Данные хранятся только на вашем устройстве</div>{message&&<div className="toast">{message}</div>}</main>

  return <div className="app-shell"><header className="topbar"><div className="top-title"><div className="mini-mark">М</div><div><strong>{tab==='schedule'?'Расписание':tab==='homework'?'Домашние задания':'Настройки'}</strong><span>МГУТУ · ММСИ</span></div></div><button className="icon-btn sync-btn" onClick={()=>void sync()} aria-label="Обновить"><RefreshCw size={18} className={syncing?'spin':''}/></button></header>
    <main className="main-content">{tab==='schedule'&&<>
      <div className="week-heading"><div><span className="eyebrow">УЧЕБНАЯ НЕДЕЛЯ</span><h2>{fmt(iso(week))} — {fmt(iso(weekLast))}</h2></div><div className="week-arrows"><button className="icon-btn" onClick={()=>changeWeek(-1)}><ChevronLeft size={19}/></button><button className="icon-btn" onClick={()=>changeWeek(1)}><ChevronRight size={19}/></button></div></div>
      <div className="day-strip">{weekDays.map((d,i)=><button key={i} className={`day-chip ${selected===iso(d)?'active':''}`} onClick={()=>setSelected(iso(d))}><span>{days[i]}</span><strong>{d.getDate()}</strong><i/></button>)}</div>
      <div className="day-heading"><div><span className="eyebrow">РАСПИСАНИЕ НА ДЕНЬ</span><h2>{new Date(`${selected}T12:00:00`).toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})}</h2></div><span className="count-pill">{lessons.length} {lessons.length===1?'пара':lessons.length>=2&&lessons.length<=4?'пары':'пар'}</span></div>
      {!lessons.length?<div className="empty-card"><div className="empty-icon"><CalendarDays size={22}/></div><strong>Занятий пока нет</strong><span>Расписание на этот день не найдено</span><button className="subtle-button" onClick={()=>setTab('settings')}>Вставить расписание</button></div>:<div className="lesson-list">{lessons.map((l,i)=>{const hws=data.homeworks.filter(h=>h.lessonId===l.id);return <article className="lesson-card" key={l.id}><div className="lesson-line"><div className="time-col"><strong>{l.start||'—'}</strong><span>{l.end||'—'}</span></div><div className="timeline"><i className={kindClass(l.kind)}/><span/></div><div className="lesson-body"><div className="lesson-top"><span className={`kind-tag ${kindClass(l.kind)}`}>{kindShort(l.kind)}</span><span className="pair-label">{l.pair}-я пара</span></div><h3>{l.subject}</h3>{l.teacher&&<div className="detail-row"><span className="avatar">{l.teacher[0]}</span><span>{l.teacher}</span></div>}<div className="detail-row room-row"><span className="room-pin">⌖</span><span>{l.room||'Аудитория не указана'}</span>{/dist|дист/i.test(l.room)&&<span className="dist-badge">DIST</span>}</div><button className="note-button" onClick={()=>{setEditNote(l.id);setNoteValue(l.note)}}><Pencil size={12}/>{l.note||'Добавить личную заметку'}</button>{hws.length>0&&<div className="lesson-hw"><div className="hw-caption"><ListTodo size={13}/> Домашнее задание <span>{hws.length}</span></div>{hws.map(h=><HomeworkRow key={h.id} homework={h} onToggle={()=>setData(p=>({...p,homeworks:p.homeworks.map(x=>x.id===h.id?{...x,completed:!x.completed}:x)}))} onDelete={()=>setData(p=>({...p,homeworks:p.homeworks.filter(x=>x.id!==h.id)}))} onAttach={f=>void attach(h.id,f)}/>)}</div>}<button className="add-inline" onClick={()=>{setTarget(l.id);setModal(true)}}><Plus size={14}/> Добавить ДЗ</button></div></div></article>})}</div>}
      <div className="schedule-actions"><label className="secondary action-upload"><ImagePlus size={16}/> Скриншотом<input type="file" accept="image/*" onChange={e=>void importScreenshot(e.target.files?.[0])}/></label><button className="primary" onClick={()=>{setTarget('');setModal(true)}}><Plus size={17}/> ДЗ</button></div>
    </>}
    {tab==='homework'&&<><div className="page-heading"><span className="eyebrow">ВАША НЕДЕЛЯ</span><h1>ДЗ на неделю</h1><div className="hw-week-nav"><button className="icon-btn" onClick={()=>changeWeek(-1)}><ChevronLeft size={18}/></button><span>{fmt(iso(week))} — {fmt(iso(weekLast))}</span><button className="icon-btn" onClick={()=>changeWeek(1)}><ChevronRight size={18}/></button></div></div>{weekHw.filter(h=>!h.date).length>0&&<section className="hw-group undated"><div className="group-heading"><div className="group-icon"><Clock3 size={15}/></div><div><strong>ДЗ без даты</strong><span>Подберём занятие после синхронизации</span></div><b>{weekHw.filter(h=>!h.date).length}</b></div>{weekHw.filter(h=>!h.date).map(h=><HomeworkRow key={h.id} homework={h} onToggle={()=>setData(p=>({...p,homeworks:p.homeworks.map(x=>x.id===h.id?{...x,completed:!x.completed}:x)}))} onDelete={()=>setData(p=>({...p,homeworks:p.homeworks.filter(x=>x.id!==h.id)}))} onAttach={f=>void attach(h.id,f)}/>)}</section>}{Array.from(new Set(weekHw.filter(h=>h.date).map(h=>h.date!))).sort().map(date=><section className="hw-group" key={date}><div className="group-heading"><div className="group-icon"><CalendarDays size={15}/></div><div><strong>{new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})}</strong><span>{fmt(date)}</span></div><b>{weekHw.filter(h=>h.date===date).length}</b></div>{weekHw.filter(h=>h.date===date).map(h=><HomeworkRow key={h.id} homework={h} onToggle={()=>setData(p=>({...p,homeworks:p.homeworks.map(x=>x.id===h.id?{...x,completed:!x.completed}:x)}))} onDelete={()=>setData(p=>({...p,homeworks:p.homeworks.filter(x=>x.id!==h.id)}))} onAttach={f=>void attach(h.id,f)}/>)}</section>)}{!weekHw.length&&<div className="empty-card"><div className="empty-icon"><Check size={22}/></div><strong>На этой неделе всё свободно</strong><span>Добавьте задание через кнопку «+ ДЗ»</span></div>}<button className="primary floating-add" onClick={()=>{setTarget('');setModal(true)}}><Plus size={18}/> Добавить ДЗ</button></>}
    {tab==='settings'&&<><div className="page-heading"><span className="eyebrow">ПРИЛОЖЕНИЕ</span><h1>Настройки</h1><p>Расписание МГУТУ · группа 33602</p></div><section className="settings-card"><div className="settings-title"><div className="setting-icon"><LogIn size={17}/></div><div><strong>Личный кабинет ММСИ</strong><span>dec.mgutm.ru</span></div></div><label className="field-label">Логин<input value={login} onChange={e=>setLogin(e.target.value)} placeholder="Логин"/></label><label className="field-label">Пароль<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder={data.credentials.password?'Сохранённый пароль':'Пароль'}/></label><button className="primary settings-submit" onClick={()=>{setData(p=>({...p,credentials:{login,password:password||p.credentials.password},skipped:false}));void sync()}}><RefreshCw size={15}/> Сохранить и синхронизировать</button></section><section className="settings-card"><div className="settings-title"><div className="setting-icon"><ImagePlus size={17}/></div><div><strong>Распознавание расписания</strong><span>OCR.space</span></div></div><label className="field-label">API ключ OCR.space<input value={ocrKey} onChange={e=>setOcrKey(e.target.value)} placeholder="Вставьте ключ OCR.space"/></label><button className="secondary settings-submit" onClick={()=>{setData(p=>({...p,ocrKey}));notify('Ключ сохранён')}}>Сохранить ключ</button></section><section className="settings-card"><div className="settings-title"><div className="setting-icon"><FileUp size={17}/></div><div><strong>Вставить текст расписания</strong><span>Строка: дата · время · предмет · преподаватель · аудитория</span></div></div><textarea className="schedule-paste" value={importText} onChange={e=>setImportText(e.target.value)} placeholder={'2026-09-01; 09:00-10:30; Высшая математика; Иванов И.И.; 301; пр\n2026-09-01; 10:40-12:10; Физика; Петров П.П.; DIST'} rows={5}/><button className="primary settings-submit" onClick={()=>{const parsed=parseScheduleText(importText);if(!parsed.length){notify('Проверьте формат строк расписания');return}setData(p=>({...p,lessons:[...p.lessons,...parsed.filter(l=>!p.lessons.some(x=>x.date===l.date&&x.start===l.start&&x.subject===l.subject))]}));setImportText('');notify(`Добавлено занятий: ${parsed.length}`)}}><Upload size={15}/> Импортировать расписание</button></section><section className="settings-card"><div className="settings-title"><div className="setting-icon"><Upload size={17}/></div><div><strong>Резервная копия</strong><span>Экспорт или восстановление данных</span></div></div><div className="backup-actions"><button className="secondary" onClick={saveBackup}><Upload size={15}/> Экспорт JSON</button><label className="secondary file-label"><FileUp size={15}/> Импорт JSON<input type="file" accept="application/json,.json" onChange={e=>restoreBackup(e.target.files?.[0])}/></label></div></section><div className="privacy-note"><CircleHelp size={15}/> Все данные, включая пароль, хранятся только в localStorage этого устройства.</div></>}
    </main><nav className="bottom-nav"><button className={tab==='schedule'?'selected':''} onClick={()=>setTab('schedule')}><CalendarDays size={20}/><span>Расписание</span></button><button className={tab==='homework'?'selected':''} onClick={()=>setTab('homework')}><ListTodo size={20}/><span>Домашние</span></button><button className={tab==='settings'?'selected':''} onClick={()=>setTab('settings')}><Settings size={20}/><span>Настройки</span></button></nav>
    {modal&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setModal(false)}}><div className="homework-modal"><div className="modal-header"><div><span className="eyebrow">НОВОЕ ЗАДАНИЕ</span><h2>Добавить ДЗ</h2></div><button className="icon-btn" onClick={()=>setModal(false)}><X size={19}/></button></div>{data.lessons.length>0&&<label className="field-label">Занятие<select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Без привязки к занятию</option>{data.lessons.filter(l=>l.date>=iso(week)&&l.date<=iso(weekLast)).sort((a,b)=>a.date.localeCompare(b.date)).map(l=><option key={l.id} value={l.id}>{fmt(l.date)} · {l.subject} ({kindShort(l.kind)})</option>)}</select></label>}<label className="field-label">Предмет<input value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Например, Высшая математика" list="subjects"/><datalist id="subjects">{[...new Set(data.lessons.map(l=>l.subject))].map(s=><option key={s} value={s}/>)}</datalist></label><label className="field-label">Тип занятия<select value={hwKind} onChange={e=>setHwKind(e.target.value)}><option value="лек">Лекция (лек)</option><option value="пр">Практика (пр)</option><option value="лаб">Лабораторная (лаб)</option></select></label><label className="field-label">Что нужно сделать<input value={hwText} onChange={e=>setHwText(e.target.value)} placeholder="Упражнения, страницы, проект…"/></label><button className="primary wide" onClick={addHomework}><Plus size={17}/> Добавить задание</button></div></div>}
    {editNote&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)setEditNote(null)}}><div className="homework-modal"><div className="modal-header"><div><span className="eyebrow">ЛИЧНАЯ ЗАМЕТКА</span><h2>К занятию</h2></div><button className="icon-btn" onClick={()=>setEditNote(null)}><X size={19}/></button></div><textarea className="schedule-paste" rows={4} autoFocus value={noteValue} onChange={e=>setNoteValue(e.target.value)} placeholder="Что важно не забыть?"/><button className="primary wide" onClick={()=>{setData(p=>({...p,lessons:p.lessons.map(l=>l.id===editNote?{...l,note:noteValue}:l)}));setEditNote(null)}}>Сохранить заметку</button></div></div>}
    {message&&<div className="toast">{message}</div>}
  </div>
}

function HomeworkRow({homework:h,onToggle,onDelete,onAttach}:{homework:Homework;onToggle:()=>void;onDelete:()=>void;onAttach:(f?:File)=>void}) { return <div className={`homework-row ${h.completed?'done':''}`}><button className={`check-box ${h.completed?'checked':''}`} onClick={onToggle} aria-label="Отметить выполненным">{h.completed&&<Check size={13}/>}</button><div className="hw-row-content"><div className="hw-row-title"><strong>{h.subject}</strong><span className={`kind-tag tiny ${kindClass(h.kind)}`}>({h.kind})</span></div>{h.text&&<span className="hw-description">{h.text}</span>}{h.attachment&&<a className="attachment" href={h.attachment.data} download={h.attachment.name}>{h.attachment.type.startsWith('image/')?'▧':'↗'} {h.attachment.name}</a>}</div><label className="attach-btn" title="Прикрепить файл"><FileUp size={15}/><input type="file" accept="image/*,.pdf,.doc,.docx,.txt" onChange={e=>onAttach(e.target.files?.[0])}/></label><button className="delete-btn" onClick={onDelete} aria-label="Удалить задание"><Trash2 size={15}/></button></div> }

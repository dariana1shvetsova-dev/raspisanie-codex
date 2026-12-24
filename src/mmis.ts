import { Capacitor, CapacitorHttp, type HttpResponse } from '@capacitor/core'
import type { Lesson } from './types'

const BASE = 'https://dec.mgutm.ru'
const FALLBACK_GROUP = '33602'
const TOKEN_KEY = 'mgutm-jwt-access-token'
const baseHeaders = { Accept: 'application/json' }
let credentials: { login: string; password: string } | undefined

const request = async (url: string, options: { method?: 'GET' | 'POST'; headers?: Record<string, string>; data?: unknown } = {}): Promise<HttpResponse> => {
  const headers = { ...baseHeaders, ...options.headers }
  if (Capacitor.isNativePlatform()) return CapacitorHttp.request({ url, method: options.method ?? 'GET', headers, data: options.data, connectTimeout: 20000, readTimeout: 30000 })
  const response = await fetch(url, { method: options.method, headers, body: options.data == null ? undefined : JSON.stringify(options.data), credentials: 'include' })
  const contentType = response.headers.get('content-type') ?? ''
  return { data: contentType.includes('json') ? await response.json() : await response.text(), status: response.status, headers: Object.fromEntries(response.headers.entries()), url: response.url } as HttpResponse
}

function tokenFrom(res: HttpResponse): string {
  const body = (typeof res.data === 'string' ? (() => { try { return JSON.parse(res.data) } catch { return {} } })() : res.data) as Record<string, unknown> | undefined
  const data = body?.data as Record<string, unknown> | undefined
  const header = res.headers?.Authorization ?? res.headers?.authorization
  return String(data?.accessToken ?? body?.accessToken ?? body?.token ?? header ?? '').replace(/^Bearer\s+/i, '')
}

async function authenticate(login: string, password: string): Promise<void> {
  credentials = { login, password }
  const payloads = [{ userName: login, password, login }, { login, password }]
  let lastStatus = 0
  for (const data of payloads) {
    const res = await request(`${BASE}/api/tokenauth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, data })
    lastStatus = res.status
    const token = tokenFrom(res)
    if (res.status >= 200 && res.status < 300 && token) { localStorage.setItem(TOKEN_KEY, token); return }
  }
  localStorage.removeItem(TOKEN_KEY)
  throw new Error(lastStatus >= 400 ? `Не удалось войти. HTTP ${lastStatus}` : 'Не удалось получить токен. Проверьте логин и пароль.')
}

export async function loginMmis(login: string, password: string): Promise<void> { await authenticate(login, password) }

export type RaspEntity = { id: string; name: string; subtitle: string }
export async function fetchRaspEntities(type: 'group'|'teacher'|'room', year: string): Promise<RaspEntity[]> {
  const endpoint = type === 'group' ? 'raspGrouplist' : type === 'teacher' ? 'raspTeacherlist' : 'raspAudlist'
  const res = await authorized(`${BASE}/api/${endpoint}?year=${encodeURIComponent(year)}`)
  if (res.status < 200 || res.status >= 300) throw new Error(`Ошибка загрузки списка: HTTP ${res.status}`)
  const root = unwrap(res.data), list = Array.isArray(root) ? root : Object.values((root ?? {}) as Record<string, unknown>).find(Array.isArray) as unknown[] | undefined
  return (list ?? []).map((item, index) => {
    if (typeof item === 'string' || typeof item === 'number') return { id: String(item), name: String(item), subtitle: '' }
    const o = item as Record<string, unknown>
    const id = val(o, 'id', 'Id', 'idGroup', 'IdGroup', 'idTeacher', 'IdTeacher', 'idAud', 'IdAud', 'value') || String(index)
    const name = val(o, 'name', 'Name', 'group', 'Group', 'groupName', 'GroupName', 'teacher', 'Teacher', 'aud', 'Aud', 'title', 'Title') || id
    const faculty = val(o, 'faculty', 'Faculty', 'facultyName', 'FacultyName')
    const course = val(o, 'course', 'Course')
    return { id, name, subtitle: [faculty, course && `${course} курс`].filter(Boolean).join(' · ') }
  })
}
export async function fetchEntitySchedule(type: 'group'|'teacher'|'room', id: string, start: Date): Promise<Lesson[]> {
  const query = type === 'group' ? 'idGroup' : type === 'teacher' ? 'idTeacher' : 'idAud'
  const date = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`
  const res = await authorized(`${BASE}/api/Rasp?${query}=${encodeURIComponent(id)}&sdate=${encodeURIComponent(date)}`)
  if (res.status < 200 || res.status >= 300) throw new Error(`Ошибка загрузки расписания: HTTP ${res.status}`)
  return parse(res.data)
}

async function authorized(url: string): Promise<HttpResponse> {
  let token = localStorage.getItem(TOKEN_KEY)
  if (!token && credentials) { await authenticate(credentials.login, credentials.password); token = localStorage.getItem(TOKEN_KEY) }
  if (!token) throw new Error('Войдите в личный кабинет для синхронизации расписания.')
  let res = await request(url, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 401 && credentials) {
    await authenticate(credentials.login, credentials.password)
    token = localStorage.getItem(TOKEN_KEY)!
    res = await request(url, { headers: { Authorization: `Bearer ${token}` } })
  }
  return res
}

const val = (o: Record<string, unknown>, ...keys: string[]) => { for (const key of keys) if (o[key] != null) return String(o[key]); return '' }
const day = (s: string) => { const m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`; const d = new Date(s); return Number.isNaN(d.getTime()) ? s.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const unwrap = (body: unknown): unknown => { let value = body; if (typeof value === 'string') { try { value = JSON.parse(value) } catch { return [] } } if (value && typeof value === 'object' && !Array.isArray(value)) { const o = value as Record<string, unknown>; return o.data ?? o.items ?? o.result ?? value } return value }
const parse = (body: unknown): Lesson[] => {
  const root = unwrap(body)
  const list = Array.isArray(root) ? root : Object.values((root ?? {}) as Record<string, unknown>).find(Array.isArray) as unknown[] | undefined
  if (!list) return []
  return list.map((item, index) => {
    const o = item as Record<string, unknown>, group = val(o, 'подгруппа', 'п/г', 'subgroup', 'Subgroup', 'groupName')
    const room = val(o, 'аудитория', 'room', 'Room')
    return { id: `mmis-${val(o,'дата','date','Date')}-${val(o,'номерЗанятия','pair','Pair')}-${index}`, date: day(val(o,'дата','date','Date')), start: val(o,'начало','start','Start'), end: val(o,'конец','end','End'), pair: Number(val(o,'номерЗанятия','pair','Pair')) || 1, subject: val(o,'дисциплина','subject','Subject'), teacher: val(o,'преподаватель','teacher','Teacher'), room, kind: /dist/i.test(room) ? 'DIST' : val(o,'типЗанятия','видЗанятия','type','Type'), note: '', group }
  }).filter(x => x.subject && !/п\s*\/\s*г\s*2|п\s*\/\s*г2|подгрупп[аы]?\s*2/i.test(`${x.group} ${x.subject}`))
}

function strings(value: unknown): string[] {
  const root = unwrap(value)
  if (!Array.isArray(root)) return []
  return root.map(x => typeof x === 'string' ? x : val(x as Record<string, unknown>, 'дата', 'date', 'sdate', 'Date')).filter(Boolean).map(day)
}

export async function fetchSchedule(start: Date): Promise<Lesson[]> {
  const userRes = await authorized(`${BASE}/api/CurrentUserRasp`)
  let group = FALLBACK_GROUP
  if (userRes.status >= 200 && userRes.status < 300) {
    const root = unwrap(userRes.data) as Record<string, unknown>
    const user = (root?.user ?? root?.currentUser ?? root) as Record<string, unknown>
    group = val(user, 'idGroup', 'IdGroup', 'groupId') || group
  }
  const date = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`
  const datesRes = await authorized(`${BASE}/api/GetRaspDates?idGroup=${encodeURIComponent(group)}`)
  const available = datesRes.status >= 200 && datesRes.status < 300 ? strings(datesRes.data) : []
  const candidates = available.filter(d => d >= date).slice(0, 2)
  const selected = [date, ...candidates].filter((d, i, all) => all.indexOf(d) === i)
  const results: Lesson[] = []
  for (const sdate of selected) {
    const res = await authorized(`${BASE}/api/Rasp?idGroup=${encodeURIComponent(group)}&sdate=${encodeURIComponent(sdate)}`)
    if (res.status < 200 || res.status >= 300) throw new Error(`Ошибка загрузки расписания: HTTP ${res.status}`)
    results.push(...parse(res.data))
  }
  return results.filter((lesson, index, all) => all.findIndex(x => x.date === lesson.date && x.start === lesson.start && x.subject === lesson.subject) === index)
}

export function parseScheduleText(raw: string): Lesson[] {
  return raw.split(/\n+/).map((line, index) => {
    if (/п\s*\/\s*г\s*2|подгрупп[аы]?\s*2/i.test(line)) return null
    const cols = line.split(/[;\t|]+/).map(x => x.trim()).filter(Boolean)
    if (cols.length < 2) return null
    const dateMatch = cols[0].match(/\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4}/)
    const date = dateMatch?.[0] ?? ''
    const normalized = date.includes('.') ? date.split('.').reverse().join('-') : date
    const time = line.match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/)
    const rangeIndex = cols.findIndex(x => /\d{1,2}:\d{2}\s*[-–—]/.test(x))
    const subjectIndex = dateMatch ? (rangeIndex >= 0 ? rangeIndex + 1 : 1) : 0
    const subject = cols[subjectIndex]?.replace(/\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/, '').trim()
    if (!subject) return null
    return { id: `text-${Date.now()}-${index}`, date: normalized, start: time?.[1] ?? '', end: time?.[2] ?? '', pair: Number(line.match(/(?:пара\s*)?(\d+)\s*[-я]?\s*пара/i)?.[1]) || 1, subject, teacher: cols[subjectIndex + 1] ?? '', room: cols[subjectIndex + 2] ?? '', kind: cols[subjectIndex + 3] ?? '', note: '' } as Lesson
  }).filter((x): x is Lesson => x !== null)
}

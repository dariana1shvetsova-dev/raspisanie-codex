import { Capacitor, CapacitorHttp, type HttpResponse } from '@capacitor/core'
import type { Lesson } from './types'

const BASE = 'https://dec.mgutm.ru'
const GROUP_ID = '33602'
const headers = {
  Accept: 'application/json, text/html, */*',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
  Referer: `${BASE}/Rasp/Rasp.aspx?group=${GROUP_ID}`,
}
const http = async (url: string, options: { method?: 'GET' | 'POST'; headers?: Record<string, string>; data?: string } = {}): Promise<HttpResponse> => {
  if (Capacitor.isNativePlatform()) return CapacitorHttp.request({ url, method: options.method ?? 'GET', headers: { ...headers, ...options.headers, Referer: headers.Referer }, data: options.data, connectTimeout: 20000, readTimeout: 30000 })
  const response = await fetch(url, { method: options.method, headers: options.headers, body: options.data, credentials: 'include' })
  return { data: await response.text(), status: response.status, headers: Object.fromEntries(response.headers.entries()), url: response.url } as HttpResponse
}

export async function loginMmis(login: string, password: string): Promise<void> {
  const response = await http(`${BASE}/Rasp/Default.aspx`)
  const html = String(response.data)
  const field = (name: string) => {
    const input = html.match(new RegExp(`<input\\b[^>]*\\bname=["']${name}["'][^>]*>`, 'i'))?.[0] ?? ''
    return input.match(/\bvalue=["']([^"']*)/i)?.[1] ?? ''
  }
  const form = new URLSearchParams({ __VIEWSTATE: field('__VIEWSTATE'), __VIEWSTATEGENERATOR: field('__VIEWSTATEGENERATOR'), __EVENTVALIDATION: field('__EVENTVALIDATION'), txtLogin: login, txtPassword: password, LoginButton: 'Войти' })
  const result = await http(`${BASE}/Rasp/Default.aspx`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: `${BASE}/Rasp/Default.aspx` }, data: form.toString() })
  if (result.status >= 400 || /txtPassword|неверн|ошибка авторизации/i.test(String(result.data))) throw new Error('Не удалось войти. Проверьте логин и пароль.')
}

const val = (o: Record<string, unknown>, ...keys: string[]) => { for (const key of keys) if (o[key] != null) return String(o[key]); return '' }
const day = (s: string) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? s.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const parse = (body: unknown): Lesson[] => {
  const root = typeof body === 'string' ? JSON.parse(body) : body
  const list = Array.isArray(root) ? root : Object.values((root ?? {}) as Record<string, unknown>).find(Array.isArray) as unknown[] | undefined
  if (!list) return []
  return list.map((item, index) => {
    const o = item as Record<string, unknown>, group = val(o, 'подгруппа', 'п/г', 'subgroup', 'Subgroup', 'groupName')
    return { id: `mmis-${val(o,'дата','date','Date')}-${val(o,'номерЗанятия','pair','Pair')}-${index}`, date: day(val(o,'дата','date','Date')), start: val(o,'начало','start','Start'), end: val(o,'конец','end','End'), pair: Number(val(o,'номерЗанятия','pair','Pair')) || 1, subject: val(o,'дисциплина','subject','Subject'), teacher: val(o,'преподаватель','teacher','Teacher'), room: val(o,'аудитория','room','Room'), kind: val(o,'типЗанятия','видЗанятия','type','Type'), note: '', group }
  }).filter(x => x.subject && !/п\s*\/\s*г\s*2|подгрупп[аы]?\s*2/i.test(`${x.group} ${x.subject}`))
}

export async function fetchSchedule(start: Date): Promise<Lesson[]> {
  const date = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}-${String(start.getDate()).padStart(2,'0')}`
  const endpoints = [
    `${BASE}/api/Rasp?idGroup=${GROUP_ID}&sdate=${date}`,
    `${BASE}/Rasp/Rasp.aspx?group=${GROUP_ID}&sdate=${date}`,
  ]
  const errors: string[] = []
  const results: Lesson[] = []
  let lastResponse: HttpResponse | undefined
  for (const url of endpoints) {
    let response: HttpResponse
    try { response = await http(url) }
    catch (error) { errors.push(`${url}: ${error instanceof Error ? error.message : String(error)}`); continue }
    lastResponse = response
    if (response.status < 200 || response.status >= 300) { errors.push(`${url}: HTTP ${response.status}`); continue }
    try {
      let lessons: Lesson[]
      if (url.includes('/api/')) lessons = parse(response.data)
      else {
        const html = String(response.data)
        const embedded = html.match(/(?:rasp|schedule|lessons)\s*[:=]\s*(\[[\s\S]*?\])\s*[,;]/i)?.[1]
        lessons = embedded ? parse(embedded) : []
      }
      results.push(...lessons)
    } catch (error) { errors.push(`${url}: ${error instanceof Error ? error.message : String(error)}`) }
  }
  const unique = results.filter((lesson, index, all) => all.findIndex(x => x.date === lesson.date && x.start === lesson.start && x.subject === lesson.subject) === index)
  if (unique.length) return unique
  if (lastResponse) throw new Error(`API returned 0 lessons. Status ${lastResponse.status}: ${String(lastResponse.data).slice(0, 120)}`)
  if (errors.length) throw new Error(`API returned 0 lessons. ${errors.join(' · ')}`)
  throw new Error('API returned 0 lessons (regular, exam/session, and fallback HTML responses were empty).')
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

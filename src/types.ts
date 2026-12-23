export type Lesson = { id: string; date: string; start: string; end: string; pair: number; subject: string; teacher: string; room: string; kind: string; note: string; group?: string }
export type Homework = { id: string; lessonId?: string; date?: string; subject: string; kind: string; text: string; completed: boolean; attachment?: { name: string; data: string; type: string }; createdAt: number }
export type AppData = { lessons: Lesson[]; homeworks: Homework[]; credentials: { login: string; password: string }; skipped: boolean; ocrKey: string }

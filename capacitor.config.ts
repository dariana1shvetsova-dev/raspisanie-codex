import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'ru.mgutm.raspisanie',
  appName: 'Расписание',
  webDir: 'dist',
  plugins: { CapacitorHttp: { enabled: true } },
}

export default config

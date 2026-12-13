import { resolve } from 'node:path'
import { createGameServer } from '../src/server/app.ts'

const host = '127.0.0.1'
const port = Number(process.env.E2E_PORT ?? 4173)
const backend = createGameServer({
  publicOrigin: `http://${host}:${port}`,
  webRoot: resolve('dist/e2e-web'),
  random: () => 0,
})
backend.http.listen(port, host)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void backend.close() })
}

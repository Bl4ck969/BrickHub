/**
 * Erste Seite eines erzeugten PDFs als Bild (fuer pdf-export.png und schilder.png): Edge kopflos
 * zeigt PDFs im eigenen Betrachter. Danach den Betrachter-Rand wegschneiden (Seite beginnt bei y=48).
 *   node pdf-bild.mjs <pdf> <png>
 * Die PDFs kommen von der Demo-Instanz: GET /api/labels/sets-list, POST /api/labels/generate.
 */
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
const [pdf, png] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'msedge', headless: true })
const p = await (await b.newContext({ viewport: { width: 1800, height: 1300 } })).newPage()
await p.goto(pathToFileURL(pdf).href).catch(e => console.log('goto', e.message))
await p.waitForTimeout(3000)
await p.screenshot({ path: png })
await b.close()

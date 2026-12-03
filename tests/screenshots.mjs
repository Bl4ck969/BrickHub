/**
 * Screenshots fuer die README neu aufnehmen (docs/screenshots/).
 *
 * Gegen die laufende Entwicklungsumgebung (beide Server), kopflos mit dem installierten Edge -
 * nimmt also weder Fenster noch Maus. Eine Sitzung fuer alle Bilder: ein Login je Bild lief
 * frueher nach fuenf Kontexten in einen Timeout. Theme ueber localStorage plus reload().
 *
 *   BH_URL=<adresse> BH_USER=<benutzer> BH_PASS=<passwort> node screenshots.mjs
 *
 * Das Repo ist oeffentlich: NUR gegen eine Wegwerf-Instanz mit erfundenen Demo-Daten laufen lassen,
 * nie gegen die echte Sammlung (Set-Namen, Anzahlen, Preise, Benutzernamen waeren sonst zu sehen).
 * Aendert nichts in der Datenbank. BH_SET = ID des Sets fuer Bearbeiten und Bildeditor (dessen
 * Frontcover-Original sollte ein Foto sein), BH_HERSTELLER = Hersteller im Kasten „Preis pro Stein".
 * pdf-export.png und schilder.png zeigen erzeugte PDFs und entstehen nicht hier.
 */
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const URL = process.env.BH_URL || 'http://localhost:5173'
const NUTZER = process.env.BH_USER
const PASS = process.env.BH_PASS
const SET = process.env.BH_SET || '1'
const HERSTELLER = process.env.BH_HERSTELLER || ''
const ZIEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots')

if (!NUTZER || !PASS) {
  console.error('BH_USER und BH_PASS muessen gesetzt sein.')
  process.exit(2)
}

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()

const ruhe = async () => {
  await page.waitForLoadState('networkidle')
  // Sichtbare Bilder fertig laden lassen, sonst sind Cover halb leer. Nur sichtbare:
  // loading="lazy" laedt Bilder ausserhalb des Bildschirms nie - darauf zu warten haengt.
  await page.evaluate(async () => {
    const sichtbar = [...document.images].filter(i => {
      const r = i.getBoundingClientRect()
      return !i.complete && r.bottom > 0 && r.top < innerHeight && r.width > 0
    })
    const fertig = Promise.all(sichtbar.map(i => new Promise(r => { i.onload = i.onerror = r })))
    await Promise.race([fertig, new Promise(r => setTimeout(r, 8000))])
  })
  await page.waitForTimeout(400)
}
const bild = async (name, opts = {}) => {
  await ruhe()
  await page.screenshot({ path: path.join(ZIEL, name), ...opts })
  console.log('  ' + name)
}
const gehe = async (pfad) => { await page.goto(URL + pfad, { waitUntil: 'networkidle' }); await ruhe() }
const theme = async (wert) => {
  await page.evaluate((w) => localStorage.setItem('brickhub-theme', w), wert)
  await page.reload({ waitUntil: 'networkidle' })
}

try {
  await page.goto(URL + '/login', { waitUntil: 'networkidle' })
  await page.evaluate(() => {
    localStorage.setItem('brickhub-theme', 'light')
    localStorage.setItem('brickhub-cover-groesse', '0')
    localStorage.setItem('brickhub-sets-ansicht', 'tabelle')
  })
  await page.reload({ waitUntil: 'networkidle' })
  await bild('login.png')

  await page.fill('#lg-user', NUTZER)
  await page.fill('#lg-pass', PASS)
  await page.click('button[type="submit"]')
  await page.waitForURL('**/sets', { timeout: 15000 })

  // Dashboard: oben und der Kasten „Preis pro Stein"
  await gehe('/dashboard')
  await bild('dashboard.png')
  const kasten = page.locator('section', { has: page.locator('[role="tablist"][aria-label="Steinart"]') })
  if (HERSTELLER) await page.getByRole('button', { name: new RegExp('^' + HERSTELLER) }).first().click()
  await kasten.scrollIntoViewIfNeeded()
  await bild('dashboard-preis-pro-stein.png', { clip: await kasten.boundingBox() })

  // Sets: Tabelle (Cover M), Galerie, Dunkelmodus
  await page.evaluate(() => localStorage.setItem('brickhub-cover-groesse', '1'))
  await gehe('/sets')
  await page.waitForSelector('table tbody tr')
  await bild('sets-overview.png')

  await page.evaluate(() => localStorage.setItem('brickhub-sets-ansicht', 'galerie'))
  await gehe('/sets')
  // eine Karte umgedreht zeigen
  await page.getByRole('button', { name: /^Rückseite von / }).nth(1).click()
  await page.waitForTimeout(700)
  await bild('sets-galerie.png')

  await page.evaluate(() => localStorage.setItem('brickhub-sets-ansicht', 'tabelle'))
  await theme('dark')
  await gehe('/sets')
  await bild('sets-overview-dark.png')
  await theme('light')

  await gehe('/new-sets')
  await bild('neue-sets.png')
  await gehe('/storage')
  await bild('storage.png')
  await gehe('/box-inventory')
  await bild('box-inventory.png')
  await gehe('/labels')
  await bild('labels.png')

  // Set bearbeiten: Grunddaten, Bilder, Upload-Auswahl, Bildeditor
  await gehe(`/sets/${SET}/edit`)
  await bild('set-edit.png')
  await page.getByRole('heading', { name: /^Bilder/ }).scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  await bild('set-edit-bilder.png')
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).nth(1).click()
  await page.getByText('Vorhandenes Bild bearbeiten').waitFor()
  await bild('set-edit-upload.png')
  await page.getByRole('button', { name: 'Abbrechen' }).last().click()
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).first().click()
  await page.getByText('Vorhandenes Bild bearbeiten').click()
  // Cover-Editor 2.0: rechnet im Browser; ohne gespeicherten Zustand sucht er die Ecken selbst
  await page.getByRole('button', { name: 'Übernehmen' }).waitFor()
  // Bild geladen und Ecken-Suche fertig: der Knopf zeigt wieder „Automatisch“ statt „Sucht …“
  await page.getByText('Sucht …').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
  await page.getByText('Automatisch', { exact: true }).first().waitFor()
  await page.waitForTimeout(800)
  await bild('image-editor.png')
  await page.getByRole('button', { name: 'Abbrechen' }).first().click()  // zurueck ins Startfenster
  await page.getByRole('button', { name: 'Abbrechen' }).last().click()

  await gehe('/users')
  await bild('users.png')
  await gehe('/backup')
  await bild('backup.png')
} finally {
  await page.evaluate(() => localStorage.setItem('brickhub-sets-ansicht', 'tabelle')).catch(() => {})
  await browser.close()
}

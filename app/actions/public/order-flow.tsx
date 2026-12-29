import { clientEntry, on, ref, type Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import {
  describeBorder,
  describeJob,
  idPhotoSize,
  MAX_COPIES,
  MAX_FILE_MB,
  MAX_FILES,
  MAX_ID_PHOTOS,
  MAX_ORDER_MB,
  PAPER_LABELS,
} from '../../shared/order.ts'
import {
  describeAmount,
  formatBaht,
  ID_PHOTOS,
  isIdPhoto,
  isIdPhotoCount,
  papersWorthCopying,
  quote,
  toIdPhotoCount,
  type Paper,
  type PriceTable,
} from '../../shared/pricing.ts'
import {
  canLaminate,
  canStaple,
  changeSheets,
  copyInstead,
  effectiveSettings,
  isPhoto,
  printInstead,
  MAX_STAPLE_SHEETS,
  stapleSheets,
  toJobs,
  toSheets,
  type PageSettings,
} from '../../shared/sheets.ts'
import { SHOP } from '../../shared/shop.ts'
import { uploadForm } from './api.ts'
import { AskDiscount } from './ask-discount.tsx'
import { KrudProgress } from './krud.tsx'
import { orderEvents, setOrderStarted } from './order-launcher.ts'
import { PagePreview } from './page-preview.tsx'
import { printChoice } from './print-choice.ts'
import { openDocument, UnreadableFile, type PrintDocument } from './print-document.ts'
import { QuoteTable, ReceiptHead } from './receipt.tsx'
import { SheetBook } from './sheet-book.tsx'
import { Stepper } from './stepper.tsx'

const PAPERS: Paper[] = ['a4', 'a5', 'photo-4r', 'photo-a4']
const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

interface UploadedFile {
  id: number
  file: File
  document: PrintDocument
  /** การตั้งค่าของแต่ละหน้า */
  pages: PageSettings[]
  staple: boolean
}

export const OrderFlow = clientEntry(
  import.meta.url,
  function OrderFlow(handle: Handle<{ prices: PriceTable }>) {
    let files: UploadedFile[] = []
    let nextFileId = 1
    let rejected: { name: string; reason: string }[] = []
    let opening = 0
    let step: 'settings' | 'summary' | 'contact' = 'settings'
    /** ขอคุยราคากับร้านก่อนจ่าย */
    let askDiscount = false
    /** เปอร์เซ็นต์ที่ส่งแล้ว ระหว่างส่งออเดอร์ */
    let sending: number | null = null
    let sendError = ''
    /** ไฟล์ที่แผงตั้งค่ามีผล ว่างหรือถูกลบไปแล้วใช้ไฟล์แรก */
    let activeId: number | null = null
    /** ลูกค้ากดเองว่าจะตั้งค่าทุกไฟล์พร้อมกัน */
    let allFiles = false
    /** หน้าที่เลือกไว้ในไฟล์ที่กำลังตั้งค่า ถ้าว่างมีผลทั้งไฟล์ */
    let selected = new Set<PageSettings>()
    let lastPicked: PageSettings | null = null
    let dragging = false
    let panelOpen = false
    let viewing: { file: UploadedFile; index: number } | null = null

    let dialog: HTMLDialogElement
    let viewer: HTMLDialogElement
    let fileInput: HTMLInputElement

    handle.queueTask(() => {
      orderEvents.addEventListener('open', () => dialog.showModal(), { signal: handle.signal })
      window.addEventListener(
        'beforeunload',
        (event) => {
          if (files.length > 0 && sending !== 100) event.preventDefault()
        },
        { signal: handle.signal },
      )
    })

    async function addFiles(incoming: File[]) {
      rejected = []
      let room = MAX_FILES - files.length - opening
      let accepted = incoming.slice(0, Math.max(0, room))
      for (let file of incoming.slice(accepted.length)) {
        rejected.push({ name: file.name, reason: `เกิน ${MAX_FILES} ไฟล์ต่อออเดอร์` })
      }

      opening += accepted.length
      step = 'settings'
      let firstOpened = true
      handle.update()
      for (let file of accepted) {
        try {
          let total = files.reduce((sum, other) => sum + other.file.size, file.size)
          if (total > MAX_ORDER_MB * 1024 * 1024) {
            throw new UnreadableFile(`ไฟล์รวมกันเกิน ${MAX_ORDER_MB} MB`)
          }
          let document = await openDocument(file)
          files.push({
            id: nextFileId++,
            file,
            document,
            pages: Array.from({ length: document.pageCount }, () => ({
              ...printChoice,
              // จำนวนจากหน้าแรกคือของต้นฉบับแผ่นเดียว ไฟล์ที่ยาวกว่านั้นให้ลูกค้าเลือกเอง
              photocopies: document.pageCount <= printChoice.sides ? printChoice.photocopies : 0,
            })),
            staple: false,
          })
          // ตั้งค่าไฟล์ที่เพิ่งเพิ่มก่อน ไฟล์ที่ตั้งไว้แล้วไม่เปลี่ยนตาม
          if (firstOpened) pickFile(files.at(-1)!)
          firstOpened = false
        } catch (error) {
          rejected.push({
            name: file.name,
            reason: error instanceof UnreadableFile ? error.message : 'เปิดไฟล์นี้ไม่ได้',
          })
        }
        opening--
        if (handle.signal.aborted) return
        setOrderStarted(files.length > 0)
        handle.update()
      }
    }

    function removeFile(file: UploadedFile) {
      for (let page of file.pages) selected.delete(page)
      files = files.filter((candidate) => candidate !== file)
      file.document.close()
      setOrderStarted(files.length > 0)
      handle.update()
    }

    function activeFile() {
      return files.find((file) => file.id === activeId) ?? files[0]
    }

    function pickFile(file: UploadedFile) {
      activeId = file.id
      allFiles = false
      selected.clear()
      lastPicked = null
    }

    function togglePage(file: UploadedFile, page: PageSettings, extend: boolean) {
      if (allFiles || file !== activeFile()) pickFile(file)
      let from = lastPicked ? file.pages.indexOf(lastPicked) : -1
      if (extend && from !== -1) {
        let to = file.pages.indexOf(page)
        for (let item of file.pages.slice(Math.min(from, to), Math.max(from, to) + 1)) selected.add(item)
      } else if (!selected.delete(page)) {
        selected.add(page)
      }
      lastPicked = page
      handle.update()
    }

    /** บอกให้ชัดว่ากดแล้วอะไรจะเปลี่ยน */
    function describeTarget() {
      if (selected.size > 0) return `ตั้งค่า ${selected.size} หน้าที่เลือก`
      if (files.length === 1) return 'ตั้งค่าทุกหน้า'
      return allFiles ? `ตั้งค่าทั้ง ${files.length} ไฟล์` : 'ตั้งค่าไฟล์นี้'
    }

    function targets() {
      if (selected.size > 0) return [...selected]
      return allFiles ? files.flatMap((file) => file.pages) : activeFile().pages
    }

    function apply(change: Partial<PageSettings>) {
      for (let page of targets()) Object.assign(page, change)
      handle.update()
    }

    function photocopy(pages: PageSettings[], change: (count: number) => number) {
      let papers = papersWorthCopying(handle.props.prices)
      for (let file of files) {
        changeSheets(file.pages, pages, ({ paper, photocopies = 0 }) =>
          papers.includes(paper) || photocopies > 0 ? { photocopies: clamp(change(photocopies), 0) } : {},
        )
      }
      handle.update()
    }

    function laminate(pages: PageSettings[], laminate: boolean) {
      for (let file of files) changeSheets(file.pages, pages, () => ({ laminate }))
      handle.update()
    }

    /** รูปติดบัตรนับเป็นรูป กระดาษอื่นนับเป็นชุด จำนวนเดิมจึงใช้ต่อกันไม่ได้ */
    function choosePaper(paper: Paper) {
      let papers = papersWorthCopying(handle.props.prices)
      for (let page of targets()) {
        if (isIdPhoto(paper) !== isIdPhoto(page.paper)) page.copies = isIdPhoto(paper) ? 6 : 1
        page.paper = paper
        if (!papers.includes(paper)) page.photocopies = 0
      }
      handle.update()
    }

    /** วิธีทำงานชุดเดิมที่ถูกกว่า คิดทั้งออเดอร์ เพราะการถ่ายเอกสารอาจทำให้หลุดโปรโมชันปริ้น */
    function findSaving() {
      let now = new Date()
      let papers = papersWorthCopying(handle.props.prices)
      let options = [
        {
          text: 'ปริ้น 1 ชุดแล้วถ่ายเอกสารที่เหลือ',
          change: (page: PageSettings) => copyInstead(page, papers),
        },
        { text: 'ปริ้นทั้งหมดแทนการถ่าย ได้ราคาโปร', change: printInstead },
      ]
      let total = (change: (page: PageSettings) => PageSettings) => {
        let jobs = files.flatMap((file) => toJobs(file.pages.map(change)))
        return quote(jobs, handle.props.prices, now).total
      }
      let current = total((page) => page)
      for (let { text, change } of options) {
        let pages = files.flatMap((file) => file.pages.map(change))
        if (pages.some((page) => Math.max(page.copies, page.photocopies ?? 0) > MAX_COPIES)) continue
        let amount = current - total(change)
        if (amount > 0) return { text, amount, change }
      }
      return null
    }

    function renderSaving() {
      let saving = findSaving()
      if (!saving) return null
      let { text, amount, change } = saving
      return (
        <div class="saving" role="status">
          <p>
            {files.length > 1 && 'ทุกไฟล์: '}
            {text} <b>ประหยัด {formatBaht(amount)} บาท</b>
          </p>
          <button
            type="button"
            class="button"
            mix={on('click', () => {
              for (let page of files.flatMap((file) => file.pages)) Object.assign(page, change(page))
              handle.update()
            })}
          >
            เปลี่ยนให้เลย
          </button>
        </div>
      )
    }

    async function submit(form: HTMLFormElement) {
      if (sending !== null) return
      let data = new FormData(form)
      data.set('settings', JSON.stringify(files.map((file) => file.pages)))
      data.set('staple', JSON.stringify(files.map(isStapled)))
      if (askDiscount) data.set('askDiscount', 'true')
      for (let { file } of files) data.append('files', file)

      sending = 0
      sendError = ''
      handle.update()
      try {
        let { token } = await uploadForm<{ token: string }>(
          routes.orderApi.create.href(),
          data,
          (percent) => {
            sending = percent
            handle.update()
          },
        )
        sending = 100
        window.location.assign(routes.order.href({ token }))
      } catch (error) {
        sending = null
        sendError = (error as Error).message
        handle.update()
      }
    }

    async function view(file: UploadedFile, index: number) {
      viewing = { file, index }
      await handle.update()
      if (!viewer.open) viewer.showModal()
    }

    function renderDropzone() {
      return (
        <label class="dropzone">
          <svg viewBox="0 0 48 48" width="64" height="64" aria-hidden="true">
            <path
              d="M12 6h16l10 10v26H12zM28 6v10h10M25 35V23m-5 5 5-5 5 5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
          </svg>
          <strong>{dragging ? 'ปล่อยเลย!' : 'วางไฟล์ที่นี่ หรือกดเพื่อเลือกไฟล์'}</strong>
          <span>
            PDF, JPG, PNG สูงสุด {MAX_FILES} ไฟล์ ไฟล์ละไม่เกิน {MAX_FILE_MB} MB
          </span>
          {renderFileInput()}
        </label>
      )
    }

    function renderFileInput() {
      return (
        <input
          type="file"
          multiple
          accept={ACCEPT}
          class="visually-hidden"
          mix={[
            ref((node) => {
              fileInput = node as HTMLInputElement
            }),
            on('change', (event) => {
              let picked = [...(event.currentTarget.files ?? [])]
              // ล้างค่า เพื่อให้เลือกไฟล์เดิมซ้ำได้
              event.currentTarget.value = ''
              if (picked.length > 0) void addFiles(picked)
            }),
          ]}
        />
      )
    }

    function renderFile(file: UploadedFile) {
      let sheets = toSheets(file.pages)
      let mixed = sheets.filter((sheet) => sheet.mixedColor)
      let stapled = stapleSheets(file.pages)
      let papers = papersWorthCopying(handle.props.prices)
      let isActive = files.length > 1 && (allFiles || file === activeFile())
      return (
        <section class="upload" key={file.id} aria-label={file.file.name}>
          <header data-active={isActive ? 'true' : undefined}>
            <h3>
              {files.length === 1 ? (
                <>
                  <span class="file-name">{file.file.name}</span> <small>{file.pages.length} หน้า</small>
                </>
              ) : (
                <button
                  type="button"
                  class="pick-file"
                  aria-pressed={isActive ? 'true' : 'false'}
                  mix={on('click', () => {
                    pickFile(file)
                    handle.update()
                  })}
                >
                  <span class="file-name">{file.file.name}</span>
                  <small>
                    {file.pages.length} หน้า · {isActive ? 'กำลังตั้งค่า' : 'กดเพื่อตั้งค่า'}
                  </small>
                </button>
              )}
            </h3>
            {files.length > 1 && (
              <button
                type="button"
                class="file-settings"
                mix={on('click', () => {
                  pickFile(file)
                  panelOpen = true
                  handle.update()
                })}
              >
                ตั้งค่า<span class="visually-hidden"> {file.file.name}</span>
              </button>
            )}
            <button type="button" class="remove-file" mix={on('click', () => removeFile(file))}>
              ลบ<span class="visually-hidden"> {file.file.name}</span>
            </button>
          </header>
          {stapled > MAX_STAPLE_SHEETS && (
            <p class="staple-limit">
              ไฟล์นี้หนา {formatBaht(stapled)} แผ่นต่อชุด ร้านเย็บมุมได้ไม่เกิน {MAX_STAPLE_SHEETS} แผ่น
            </p>
          )}
          {canStaple(file.pages) && (
            <label class="staple">
              <input
                type="checkbox"
                checked={file.staple}
                mix={on('change', (event) => {
                  file.staple = event.currentTarget.checked
                  handle.update()
                })}
              />
              เย็บมุมไฟล์นี้ให้ด้วย
            </label>
          )}
          {mixed.length > 0 && (
            <p class="sheet-note">
              หน้า {mixed.map((sheet) => `${sheet.front}-${sheet.back}`).join(', ')}{' '}
              มีสีและขาวดำอยู่แผ่นเดียวกัน คิดราคาสีทั้งแผ่น
            </p>
          )}
          <ol class="pages">
            {file.pages.map((page, index) => {
              let settings = effectiveSettings(page)
              let { paper, color, sides, copies, borderless, photocopies = 0 } = settings
              let isSelected = selected.has(page)
              return (
                <li key={index}>
                  <div class="page-card">
                    <button
                      type="button"
                      class="page"
                      aria-pressed={isSelected ? 'true' : 'false'}
                      mix={on('click', (event) => togglePage(file, page, event.shiftKey))}
                    >
                      <span class="page-stage">
                        <PagePreview
                          document={file.document}
                          page={index + 1}
                          settings={page}
                          size={360}
                        />
                      </span>
                      <span class="page-label">
                        <b>หน้า {index + 1}</b>
                        <span>
                          {PAPER_LABELS[paper]}
                          {!isPhoto(paper) && (color === 'bw' ? ' ขาวดำ' : ' สี')}
                          {borderless !== undefined && ` ${describeBorder(borderless)}`}
                          {sides === 2 && ' หน้า-หลัง'}
                          {settings.laminate && ' เคลือบ'}
                          {photocopies === 0 &&
                            copies > 1 &&
                            (isIdPhoto(paper) ? ` ${copies} รูป` : ` x${copies}`)}
                          {photocopies > 0 && (
                            <b class="copy-sum">
                              ปริ้น {copies} + ถ่าย {photocopies} = {copies + photocopies} ชุด
                            </b>
                          )}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      class="zoom"
                      aria-label={`ขยายหน้า ${index + 1}`}
                      mix={on('click', () => view(file, index))}
                    >
                      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                        <path
                          d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        />
                      </svg>
                    </button>
                  </div>
                  {(papers.includes(paper) || photocopies > 0) &&
                    (photocopies === 0 ? (
                      <button
                        type="button"
                        class="add-photocopy"
                        aria-label={`ถ่ายเอกสารหน้า ${index + 1}`}
                        mix={on('click', () => photocopy([page], () => 1))}
                      >
                        + ถ่ายเอกสาร
                      </button>
                    ) : (
                      <Stepper
                        label={`ถ่ายเอกสารหน้า ${index + 1}`}
                        value={photocopies}
                        min={0}
                        max={MAX_COPIES}
                        onStep={(step) => photocopy([page], (count) => count + step)}
                        onType={(count) => photocopy([page], () => count)}
                      />
                    ))}
                </li>
              )
            })}
          </ol>
        </section>
      )
    }

    function renderSettings() {
      let { prices } = handle.props
      let pages = targets()
      let common = <Key extends keyof PageSettings>(key: Key): PageSettings[Key] | null =>
        pages.every((page) => page[key] === pages[0][key]) ? pages[0][key] : null
      let paper = common('paper')
      let color = common('color')
      let sides = common('sides')
      let allPhoto = pages.every((page) => isPhoto(page.paper))
      let photoA4 = pages.filter((page) => page.paper === 'photo-a4')
      let idPhotos = pages.filter((page) => isIdPhoto(page.paper))
      let sets = pages.filter((page) => !isIdPhoto(page.paper))
      let papers = papersWorthCopying(prices)
      let photocopies = pages
        .filter((page) => papers.includes(page.paper) || page.photocopies)
        .map((page) => page.photocopies ?? 0)
      let canCopy = photocopies.length > 0
      let laminatable = pages.filter((page) => canLaminate(page.paper))

      return (
        <aside class={panelOpen ? 'settings open' : 'settings'} aria-label="ตั้งค่าการพิมพ์">
          <div class="settings-head" role="status">
            <h3>{describeTarget()}</h3>
            {files.length > 1 && !allFiles && <p class="target-file">{activeFile().file.name}</p>}
            {selected.size > 0 ? (
              <button
                type="button"
                class="link-button"
                mix={on('click', () => {
                  selected.clear()
                  handle.update()
                })}
              >
                เลิกเลือก
              </button>
            ) : (
              <p>แตะหน้าเอกสาร เพื่อตั้งค่าเฉพาะหน้านั้น</p>
            )}
            {files.length > 1 && selected.size === 0 && (
              <button
                type="button"
                class="button all-files"
                mix={on('click', () => {
                  allFiles = !allFiles
                  handle.update()
                })}
              >
                {allFiles ? 'กลับไปตั้งค่าทีละไฟล์' : `ตั้งค่าทั้ง ${files.length} ไฟล์พร้อมกัน`}
              </button>
            )}
          </div>

          <fieldset>
            <legend>กระดาษ</legend>
            {PAPERS.map((id) => (
              <label key={id} class="choice">
                <input
                  type="radio"
                  name="order-paper"
                  checked={paper === id}
                  mix={on('change', () => choosePaper(id))}
                />
                <span>{PAPER_LABELS[id]}</span>
              </label>
            ))}
            <label class="choice wide">
              <input
                type="radio"
                name="order-paper"
                checked={idPhotos.length === pages.length}
                mix={on('change', () => choosePaper('id-1'))}
              />
              <span>รูปติดบัตร</span>
            </label>
          </fieldset>
          {idPhotos.length === pages.length && (
            <fieldset class="thirds">
              <legend>ขนาดรูป</legend>
              {ID_PHOTOS.map((id) => (
                <label key={id} class="choice">
                  <input
                    type="radio"
                    name="order-id-size"
                    checked={paper === id}
                    mix={on('change', () => choosePaper(id))}
                  />
                  <span>{PAPER_LABELS[id].replace('รูปติดบัตร ', '')}</span>
                </label>
              ))}
            </fieldset>
          )}
          <p class="settings-note">
            กระดาษแบบอื่น{' '}
            <a href={SHOP.lineUrl} target="_blank" rel="noreferrer">
              สั่งทางแชทไลน์
            </a>
          </p>

          {allPhoto ? (
            <>
              {photoA4.length > 0 && (
                <fieldset>
                  <legend>ขอบรูป</legend>
                  {[false, true].map((id) => (
                    <label key={String(id)} class="choice">
                      <input
                        type="radio"
                        name="order-border"
                        checked={photoA4.every((page) => (page.borderless ?? false) === id)}
                        mix={on('change', () => apply({ borderless: id }))}
                      />
                      <span>{describeBorder(id)}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <p class="settings-note">
                {idPhotos.length === pages.length
                  ? `${paper && isIdPhoto(paper) ? `รูปละ ${idPhotoSize(paper)} ` : ''}ร้านจัดและตัดให้ ใช้รูปที่คมชัดและเห็นหน้าเต็ม`
                  : 'กระดาษโฟโต้พิมพ์สีหน้าเดียว'}
                {photoA4.some((page) => page.borderless) &&
                  ' แบบไม่มีขอบจะขยายรูปเต็มแผ่น ริมรูปอาจถูกตัด'}
              </p>
            </>
          ) : (
            <>
              <fieldset>
                <legend>สี</legend>
                {(['bw', 'color'] as const).map((id) => (
                  <label key={id} class="choice">
                    <input
                      type="radio"
                      name="order-color"
                      checked={color === id}
                      mix={on('change', () => apply({ color: id }))}
                    />
                    <span>{id === 'bw' ? 'ขาวดำ' : 'สี'}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset>
                <legend>การพิมพ์</legend>
                {([1, 2] as const).map((id) => (
                  <label key={id} class="choice">
                    <input
                      type="radio"
                      name="order-sides"
                      checked={sides === id}
                      mix={on('change', () => apply({ sides: id }))}
                    />
                    <span>{id === 1 ? 'หน้าเดียว' : 'หน้า-หลัง'}</span>
                  </label>
                ))}
              </fieldset>
            </>
          )}

          {idPhotos.length > 0 && (
            <div class="copies">
              <label for="order-id-photos">รูปละกี่ใบ</label>
              <Stepper
                key="id-photos"
                id="order-id-photos"
                label="จำนวนรูปติดบัตร"
                value={sameCopies(idPhotos)}
                min={6}
                max={MAX_ID_PHOTOS}
                accepts={isIdPhotoCount}
                onStep={(step) => {
                  for (let page of idPhotos) {
                    page.copies = Math.min(MAX_ID_PHOTOS, toIdPhotoCount(page.copies + step * (step < 0 ? 12 : 1)))
                  }
                  handle.update()
                }}
                onType={(copies) => {
                  for (let page of idPhotos) page.copies = copies
                  handle.update()
                }}
              />
              <small>6 รูป หรือเป็นโหล (12, 24, 36)</small>
            </div>
          )}
          {sets.length > 0 && (
            <div class="copies">
              <label for="order-copies">{canCopy ? 'ปริ้นกี่ชุด' : 'จำนวนชุด'}</label>
              <Stepper
                key="copies"
                id="order-copies"
                label="จำนวนชุด"
                value={sameCopies(sets)}
                min={1}
                max={MAX_COPIES}
                onStep={(step) => {
                  for (let page of sets) page.copies = clamp(page.copies + step, 1)
                  handle.update()
                }}
                onType={(copies) => {
                  for (let page of sets) page.copies = copies
                  handle.update()
                }}
              />
            </div>
          )}
          {renderSaving()}
          {canCopy && (
            <div class="copies">
              <label for="order-photocopies">ถ่ายเอกสารเพิ่มกี่ชุด</label>
              <Stepper
                id="order-photocopies"
                label="ถ่ายเอกสารเพิ่ม"
                value={photocopies.every((count) => count === photocopies[0]) ? photocopies[0] : null}
                min={0}
                max={MAX_COPIES}
                onStep={(step) => photocopy(pages, (count) => count + step)}
                onType={(count) => photocopy(pages, () => count)}
              />
              <small>ถ่ายจากแผ่นที่ปริ้น ถูกกว่าปริ้นซ้ำ แต่คมชัดไม่เท่าแผ่นที่ปริ้น</small>
            </div>
          )}
          {laminatable.length > 0 && (
            <label class="tick-option">
              <input
                type="checkbox"
                checked={laminatable.every((page) => page.laminate)}
                mix={on('change', (event) => laminate(laminatable, event.currentTarget.checked))}
              />
              <span>
                เคลือบทุกแผ่น
                <small>
                  A4 {formatBaht(prices.rates['laminate-a4'])} · A5{' '}
                  {formatBaht(prices.rates['laminate-a5'])} บาท/แผ่น
                </small>
              </span>
            </label>
          )}

          <button
            type="button"
            class="button settings-done"
            mix={on('click', () => {
              panelOpen = false
              handle.update()
            })}
          >
            เสร็จ
          </button>
        </aside>
      )
    }

    return () => {
      let jobs = files.flatMap((file) => toJobs(file.pages))
      let price = quote(jobs, handle.props.prices, new Date())

      return (
        <>
          <dialog
            class="order-dialog"
            aria-labelledby="order-dialog-title"
            data-dragging={dragging ? 'true' : undefined}
            mix={[
              ref((node) => {
                dialog = node as HTMLDialogElement
              }),
              on('dragover', (event) => {
                event.preventDefault()
                if (dragging) return
                dragging = true
                handle.update()
              }),
              on('dragleave', (event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                dragging = false
                handle.update()
              }),
              on('drop', (event) => {
                event.preventDefault()
                dragging = false
                void addFiles([...(event.dataTransfer?.files ?? [])])
              }),
            ]}
          >
            <header class="order-head">
              <h2 id="order-dialog-title">
                {step === 'contact' ? (askDiscount ? 'ขอส่วนลดกับร้าน' : 'ข้อมูลติดต่อ') : step === 'summary' ? 'ตรวจงานพิมพ์' : files.length > 0 ? 'ตั้งค่าการพิมพ์' : 'อัพโหลดไฟล์'}
              </h2>
              {files.length > 0 && step === 'settings' && (
                <button
                  type="button"
                  class="button"
                  disabled={files.length + opening >= MAX_FILES}
                  mix={on('click', () => fileInput.click())}
                >
                  เพิ่มไฟล์
                </button>
              )}
              <button
                type="button"
                class="close"
                aria-label="ปิดหน้าสั่งปริ้น"
                mix={on('click', () => dialog.close())}
              >
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                  <path d="M5 5l14 14M19 5 5 19" stroke="currentColor" stroke-width="2.5" />
                </svg>
              </button>
            </header>

            <div class="order-body" data-step={files.length === 0 ? 'upload' : step === 'settings' ? step : 'summary'}>
              {step !== 'settings' ? (
                <>
                  {step === 'contact' ? renderContact() : (
                  <div class="summary-files">
                    <SheetBook files={files} />
                    {files.map((file) => (
                      <section key={file.id}>
                        <h3>{file.file.name}</h3>
                        <ul>
                          {toJobs(file.pages).map((job) => (
                            <li key={job.pageRange}>
                              <span>
                                หน้า {job.pageRange}
                                <small>{describeJob(job)}</small>
                              </span>
                              <b>{describeAmount([job])}</b>
                            </li>
                          ))}
                          {isStapled(file) && <li>เย็บมุมทีละชุด</li>}
                        </ul>
                      </section>
                    ))}
                  </div>
                  )}
                  <div class="receipt-side">
                    <div class="receipt">
                      <ReceiptHead kind="สรุปราคา" />
                      <QuoteTable quote={price} nightMinimum={handle.props.prices.nightMinimum} />
                    </div>
                    {step === 'summary' && renderSaving()}
                    {step === 'summary' && (
                      <AskDiscount
                        onAsk={() => {
                          askDiscount = true
                          step = 'contact'
                          handle.update()
                        }}
                      />
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div class="uploads">
                    {(rejected.length > 0 || opening > 0) && (
                      <div class="upload-messages" role="status">
                        {opening > 0 && <p>กำลังเปิดไฟล์ เหลือ {opening} ไฟล์</p>}
                        {rejected.length > 0 && (
                          <ul>
                            {rejected.map(({ name, reason }, index) => (
                              <li key={index}>
                                <b>{name}</b> {reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                    {files.length === 0 ? renderDropzone() : files.map(renderFile)}
                    {files.length > 0 && renderFileInput()}
                  </div>
                  {files.length > 0 && renderSettings()}
                </>
              )}
            </div>

            {files.length > 0 && (
              <footer class="order-foot">
                <p role="status">
                  <strong>{formatBaht(price.total)} บาท</strong>
                  <span>
                    {describeAmount(jobs)} · ไม่รวมค่าส่ง
                    {price.minimumTopUp > 0 && ' · ขั้นต่ำช่วง 21:00-7:00'}
                  </span>
                </p>
                {step !== 'settings' ? (
                  <>
                    <button
                      type="button"
                      class="button"
                      disabled={sending !== null}
                      mix={on('click', () => {
                        step = step === 'contact' ? 'summary' : 'settings'
                        handle.update()
                      })}
                    >
                      {step === 'contact' ? 'กลับ' : 'กลับไปแก้'}
                    </button>
                    {step === 'contact' ? (
                      <button
                        key="submit"
                        type="submit"
                        form="contact-form"
                        class="button primary"
                        disabled={sending !== null}
                      >
                        {sending === null
                          ? askDiscount
                            ? 'ส่งให้ร้านดูราคา'
                            : 'ยืนยันสั่งพิมพ์'
                          : sending < 100
                            ? `กำลังส่งไฟล์ ${sending}%`
                            : 'กำลังตรวจไฟล์'}
                      </button>
                    ) : (
                      <button
                        key="contact"
                        type="button"
                        class="button primary"
                        mix={on('click', () => {
                          askDiscount = false
                          step = 'contact'
                          handle.update()
                        })}
                      >
                        ถูกต้อง ไปต่อ
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      class="button open-settings"
                      mix={on('click', () => {
                        panelOpen = true
                        handle.update()
                      })}
                    >
                      {describeTarget()}
                    </button>
                    <button
                      type="button"
                      class="button primary"
                      disabled={opening > 0}
                      mix={on('click', () => {
                        step = 'summary'
                        panelOpen = false
                        handle.update()
                      })}
                    >
                      ต่อไป
                    </button>
                  </>
                )}
              </footer>
            )}
          </dialog>

          <dialog
            class="viewer"
            aria-label="ดูหน้าเอกสาร"
            mix={[
              ref((node) => {
                viewer = node as HTMLDialogElement
              }),
              on('close', () => {
                viewing = null
                handle.update()
              }),
              on('keydown', (event) => {
                if (!viewing) return
                let index = viewing.index + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0)
                if (index !== viewing.index && viewing.file.pages[index]) void view(viewing.file, index)
              }),
            ]}
          >
            {viewing && renderViewer(viewing.file, viewing.index)}
          </dialog>
        </>
      )
    }

    function renderContact() {
      return (
        <form
          id="contact-form"
          class="contact-form"
          mix={on('submit', (event) => {
            event.preventDefault()
            void submit(event.currentTarget)
          })}
        >
          <label>
            ชื่อ
            <input type="text" name="name" required maxLength={100} autoComplete="name" />
          </label>
          <label>
            เบอร์โทร
            <input
              type="tel"
              name="phone"
              required
              autoComplete="tel"
              placeholder="08x-xxx-xxxx"
              pattern="[+0-9][0-9 \-]{8,14}"
              title="เบอร์โทร 9-10 หลัก"
            />
          </label>
          <p>
            {askDiscount
              ? 'ขั้นต่อไปคือเลือกวิธีรับเอกสาร แล้วคุยราคากับร้านใน LINE ยังไม่ต้องจ่ายเงิน ถ้าไม่อยากรอ จ่ายราคาปกติได้ตลอด'
              : 'ร้านใช้ติดต่อเรื่องงานนี้ ขั้นต่อไปคือเลือกวิธีรับเอกสาร แล้วสแกนจ่ายและแนบสลิป'}
          </p>
          {sending !== null && <KrudProgress percent={sending} label="ส่งไฟล์ให้ร้าน" />}
          {sendError && (
            <p class="form-error" role="alert">
              {sendError}
            </p>
          )}
        </form>
      )
    }

    function renderViewer(file: UploadedFile, index: number) {
      return (
        <>
          <div class="viewer-stage">
            <PagePreview
              key={`${file.id}-${index}`}
              document={file.document}
              page={index + 1}
              settings={file.pages[index]}
              size={1600}
            />
          </div>
          <div class="viewer-bar">
            <button
              type="button"
              class="button"
              disabled={index === 0}
              mix={on('click', () => view(file, index - 1))}
            >
              ก่อนหน้า
            </button>
            <span role="status">
              หน้า {index + 1} จาก {file.pages.length}
            </span>
            <button
              type="button"
              class="button"
              disabled={index === file.pages.length - 1}
              mix={on('click', () => view(file, index + 1))}
            >
              ถัดไป
            </button>
            <button type="button" class="button primary" mix={on('click', () => viewer.close())}>
              ปิด
            </button>
          </div>
        </>
      )
    }
  },
)

/** ติ๊กไว้แล้วแต่เปลี่ยนการตั้งค่าจนบางหรือหนาเกินไป ก็ไม่ต้องเย็บ */
function isStapled(file: UploadedFile): boolean {
  return file.staple && canStaple(file.pages)
}

/** null เมื่อแต่ละหน้าไม่เท่ากัน */
function sameCopies(pages: PageSettings[]): number | null {
  return pages.every((page) => page.copies === pages[0].copies) ? pages[0].copies : null
}

function clamp(value: number, min: number): number {
  return Math.min(MAX_COPIES, Math.max(min, value))
}

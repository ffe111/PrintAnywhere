import { on, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import {
  describeBorder,
  idPhotoSize,
  PAPER_LABELS,
  workSteps,
  type Order,
  type WorkStep,
} from '../../../shared/order.ts'
import { formatBaht, isIdPhoto, unitOf, type Paper, type PrintJob } from '../../../shared/pricing.ts'
import { isPhoto } from '../../../shared/sheets.ts'

/** ขนาดกระดาษเป็นมิลลิเมตร ใช้วาดให้เห็นว่าใบไหนใหญ่กว่า */
const PAPER_SIZE: Record<Paper, [width: number, height: number]> = {
  a4: [210, 297],
  a5: [148, 210],
  'photo-a4': [210, 297],
  'photo-4r': [102, 152],
  // เล็กเกินกว่าจะวาดตามจริง
  'id-1': [72, 94],
  'id-1-5': [86, 113],
  'id-2': [100, 132],
}

const DONE_LABELS: Record<WorkStep['kind'], string> = {
  print: 'ปริ้นแล้ว',
  copy: 'ถ่ายแล้ว',
  laminate: 'เคลือบแล้ว',
}

/**
 * ใบงานปริ้น หนึ่งการ์ดต่อไฟล์ หนึ่งแถวต่อการตั้งค่าเครื่องหนึ่งครั้ง
 * ค่าเรียงเหมือนหน้าต่างสั่งพิมพ์ และค่าที่ต่างจากงานทั่วไป (A4 ขาวดำ หน้าเดียว 1 ชุด) มีสีเน้น
 */
export function PrintFiles(
  handle: Handle<{
    order: Order
    /** ไม่ส่งมาเมื่อแค่ดู ยังไม่ถึงขั้นปริ้น */
    onToggle?: (job: string, printed: boolean) => void
    /** ลูกค้ายังไม่จ่าย ซ่อนลิงก์ไฟล์กันเผลอปริ้น */
    unpaid?: boolean
  }>,
) {
  let justTicked: string | null = null

  return () => {
    let { order, onToggle, unpaid } = handle.props
    return (
      <ul class="print-files">
        {order.files.map((file) => {
          let href = routes.adminApi.file.href({ orderId: order.id, fileId: file.id })
          return (
            <li key={file.id}>
              <header>
                <div>
                  <h2 title={file.name}>{file.name}</h2>
                  <p>ไฟล์มี {formatBaht(file.pages)} หน้า</p>
                </div>
                {file.purgedAt ? (
                  <small>ลบไฟล์แล้วตามกำหนด</small>
                ) : unpaid ? (
                  <small>เปิดไฟล์ได้หลังลูกค้าจ่าย</small>
                ) : (
                  <>
                    <a href={`${href}?download`} download={file.name}>
                      ดาวน์โหลด
                    </a>
                    <a class="button" href={href} target="_blank" rel="noreferrer">
                      เปิดไฟล์
                    </a>
                  </>
                )}
              </header>
              <ul class="print-jobs">
                {workSteps(file).map((step) => {
                  let { key, kind, job, sheets } = step
                  let printed = order.printed.includes(key)
                  return (
                    <li key={key} data-kind={kind} data-printed={printed ? 'true' : undefined}>
                      <SheetIcon job={job} />
                      <JobSettings step={step} wholeFile={job.pageCount === file.pages} />
                      <p class="sheets">
                        <strong>{formatBaht(sheets)}</strong> {unitOf(job.paper)}
                      </p>
                      {onToggle && (
                        <label class="tick">
                          <input
                            type="checkbox"
                            checked={printed}
                            mix={on('change', (event) => {
                              justTicked = event.currentTarget.checked ? key : null
                              onToggle(key, event.currentTarget.checked)
                            })}
                          />
                          {DONE_LABELS[kind]}
                        </label>
                      )}
                      {justTicked === key && printed && (
                        <span class="sfx pop" aria-hidden="true">
                          แชะ!
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
              {file.staple && (
                <p class="collate">
                  <b>เย็บมุม</b> ลูกค้าขอให้เย็บไฟล์นี้ทีละชุด
                </p>
              )}
              {needsCollating(file.jobs) && (
                <p class="collate">
                  <b>ไฟล์นี้ตั้งค่าไว้ {file.jobs.length} แบบ</b> ปริ้นครบแล้วเรียงกลับตามเลขหน้า
                </p>
              )}
            </li>
          )
        })}
      </ul>
    )
  }
}

function JobSettings(handle: Handle<{ step: WorkStep; wholeFile: boolean }>) {
  return () => {
    let { step, wholeFile } = handle.props
    let { job } = step
    let { kind } = step
    let idPhoto = isIdPhoto(job.paper)
    let sets = { print: job.copies, copy: job.photocopies ?? 0, laminate: setCount(job) }[kind]
    let photo = isPhoto(job.paper)
    let settings: { label: string; value: string; note?: string; mark?: string }[] = [
      {
        label: { print: 'หน้า', copy: 'ถ่ายเอกสาร หน้า', laminate: 'เคลือบ หน้า' }[kind],
        value: job.pageRange,
        note:
          kind === 'copy'
            ? 'จากแผ่นที่ปริ้น'
            : kind === 'laminate'
              ? 'ทุกแผ่น'
              : wholeFile
                ? 'ทั้งไฟล์'
                : 'เฉพาะหน้านี้',
        mark: wholeFile ? undefined : 'pages',
      },
      {
        label: idPhoto ? 'รูปติดบัตร' : 'กระดาษ',
        value: PAPER_LABELS[job.paper].replace('รูปติดบัตร ', ''),
        note: isIdPhoto(job.paper) ? idPhotoSize(job.paper) : photo ? '180 แกรม' : '80 แกรม',
        mark: job.paper === 'a4' ? undefined : 'paper',
      },
      {
        label: 'สี',
        value: job.color === 'bw' ? 'ขาวดำ' : 'สี',
        mark: job.color === 'bw' ? undefined : 'color',
      },
      // โฟโต้พิมพ์หน้าเดียวเสมอ จึงใช้ช่องนี้บอกขอบแทน
      job.borderless === undefined
        ? {
            label: 'ด้าน',
            value: job.sides === 1 ? 'หน้าเดียว' : 'หน้า-หลัง',
            mark: job.sides === 1 ? undefined : 'sides',
          }
        : {
            label: 'ขอบ',
            value: describeBorder(job.borderless),
            mark: job.borderless ? 'border' : undefined,
          },
      {
        label: 'จำนวน',
        value: `${formatBaht(sets)} ${idPhoto ? 'รูป' : 'ชุด'}`,
        note:
          kind === 'print' && job.photocopies
            ? 'เก็บไว้ถ่ายต่อ'
            : idPhoto && job.pageCount > 1
              ? 'ต่อหนึ่งหน้า'
              : undefined,
        mark: sets === 1 ? undefined : 'copies',
      },
    ]
    return (
      <dl class="job-settings">
        {settings.map(({ label, value, note, mark }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <b data-mark={mark}>{value}</b>
              {note && <small>{note}</small>}
            </dd>
          </div>
        ))}
      </dl>
    )
  }
}

/** รูปแผ่นกระดาษ: ขนาดตามจริง เส้นสีเมื่อพิมพ์สี และมีแผ่นซ้อนเมื่อพิมพ์สองด้าน */
function SheetIcon(handle: Handle<{ job: PrintJob }>) {
  return () => {
    let { job } = handle.props
    let [width, height] = PAPER_SIZE[job.paper].map((mm) => mm / 5.2)
    let x = (58 - width) / 2
    let y = 62 - height
    let inks = job.color === 'bw' ? ['#8b8f97'] : ['#d2232b', '#1f7fc4', '#e0a800', '#1f9d61']
    let lines = Math.floor((height - 14) / 8)
    return (
      <svg class="sheet-icon" viewBox="0 0 66 66" aria-hidden="true">
        {job.sides === 2 && (
          <rect
            x={x + 6}
            y={y - 1}
            width={width}
            height={height}
            rx="2"
            fill="#c9ccd1"
            stroke="#17181a"
            stroke-width="2.5"
          />
        )}
        <rect
          x={x}
          y={y + 2}
          width={width}
          height={height}
          rx="2"
          fill="#fff"
          stroke="#17181a"
          stroke-width="2.5"
        />
        {isPhoto(job.paper) ? (
          <path
            d={`M${x + 4} ${y + height - 4}l${width * 0.3}-${height * 0.38} ${width * 0.18} ${height * 0.2} ${width * 0.14}-${height * 0.12} ${width * 0.17} ${height * 0.3}z`}
            fill="#1f7fc4"
          />
        ) : (
          Array.from({ length: lines }, (_, line) => (
            <path
              key={line}
              d={`M${x + 6} ${y + 11 + line * 8}h${(width - 12) * (line === lines - 1 ? 0.6 : 1)}`}
              stroke={inks[line % inks.length]}
              stroke-width="3"
            />
          ))
        )}
      </svg>
    )
  }
}

function setCount(job: PrintJob): number {
  return job.copies + (job.photocopies ?? 0)
}

/** กระดาษชนิดเดียวกันแต่แยกพิมพ์หลายรอบ หน้าจึงสลับกัน */
function needsCollating(jobs: PrintJob[]): boolean {
  return jobs.some((job, index) =>
    jobs.slice(index + 1).some((other) => other.paper === job.paper && setCount(other) === setCount(job)),
  )
}

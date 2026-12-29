import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { isValidPayload, withAmount } from './payment.ts'

/** QR พร้อมเพย์สมมติ เบอร์ 000-000-0000 */
const STATIC_QR = '00020101021129370016A0000006770101110113006600000000053037645802TH630456EA'

describe('payment QR', () => {
  it('fixes the amount and keeps the account', () => {
    let payload = withAmount(STATIC_QR, 13.5)
    assert.ok(isValidPayload(payload))
    assert.ok(payload.startsWith('000201010212'))
    assert.ok(payload.includes('540513.50'))
    assert.ok(payload.includes('29370016A00000067701011101130066000000000'))
    // เปลี่ยนยอดซ้ำได้ ไม่มียอดเก่าค้าง
    assert.equal(withAmount(payload, 100), withAmount(STATIC_QR, 100))
  })

  it('refuses a mistyped payload', () => {
    assert.ok(isValidPayload(STATIC_QR))
    assert.ok(!isValidPayload(STATIC_QR.replace('0066', '0067')))
    assert.ok(!isValidPayload('0812345678'))
    assert.ok(!isValidPayload(''))
  })
})

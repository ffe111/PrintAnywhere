export const SHOP = {
  name: 'ถ่ายเอกสารด่วนจี๋ สาขา 3',
  /** ที่อยู่เว็บจริง ใช้กับ canonical และการแชร์ลิงก์ เปลี่ยนโดเมนต้องแก้ robots.txt และ sitemap.xml ด้วย */
  siteUrl: 'https://xnxxprinter.duckdns.org',
  address: 'ซอยพหลโยธิน 40 แยก 4',
  fullAddress: '2/269 ซอยพหลโยธิน 40 แยก 4 แขวงเสนานิคม เขตจตุจักร กรุงเทพฯ 10900',
  /** หมุดของร้านใน Google Maps */
  mapUrl: 'https://maps.google.com/?cid=16890344599752281239',
  mapEmbedUrl: 'https://maps.google.com/maps?cid=16890344599752281239&hl=th&z=17&output=embed',
  phones: ['095-848-2945', '062-953-2735'],
  lineId: '@338yxriv',
  lineUrl: 'https://line.me/R/ti/p/%40338yxriv',
}

/** ลิงก์เปิดแชทร้านพร้อมข้อความในช่องพิมพ์ ใช้ได้เฉพาะ LINE บนมือถือ */
export function lineMessageUrl(message: string): string {
  return `https://line.me/R/oaMessage/${encodeURIComponent(SHOP.lineId)}/?${encodeURIComponent(message)}`
}

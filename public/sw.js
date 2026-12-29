// ใช้แสดงแจ้งเตือนสถานะออเดอร์เท่านั้น ไม่เก็บแคชและไม่ยุ่งกับการโหลดหน้าเว็บ
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
      let page = pages.find(({ url }) => url === event.notification.data)
      return page ? page.focus() : self.clients.openWindow(event.notification.data)
    }),
  )
})

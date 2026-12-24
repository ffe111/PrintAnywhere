import { SHOP } from '../../../shared/shop.ts'
import { CopyButton } from '../../public/copy-button.tsx'

export function ShopLocation() {
  return () => (
    <div class="shop-location">
      <iframe
        src={SHOP.mapEmbedUrl}
        title={`แผนที่ ${SHOP.name}`}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
      <div>
        <b>{SHOP.name}</b>
        <p>
          {SHOP.fullAddress}{' '}
          <CopyButton text={`${SHOP.name} ${SHOP.fullAddress}`} label="ที่อยู่ร้าน" />
        </p>
        <p>
          {SHOP.phones.map((phone, index) => (
            <span key={phone}>
              {index > 0 && ', '}
              <a href={`tel:${phone.replaceAll('-', '')}`}>{phone}</a>
            </span>
          ))}
        </p>
        <a class="button map-link" href={SHOP.mapUrl} target="_blank" rel="noreferrer">
          เปิดใน Google Maps
        </a>
      </div>
    </div>
  )
}

import { createRoot } from 'remix/component'

import { HomePage } from '../app/actions/home-page.tsx'
import { DEFAULT_PRICES } from '../app/shared/pricing.ts'

createRoot(document.getElementById('app')!).render(
  <HomePage prices={DEFAULT_PRICES} now={new Date()} />,
)

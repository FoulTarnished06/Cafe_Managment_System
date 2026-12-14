export type ThemeId = 'editorial-motion' | 'editorial' | 'editorial-green' | 'green' | 'homely' | 'irani' | 'terminal'
  | 'minimalism' | 'brutalism' | 'constructivism' | 'swiss' | 'editorial-style' | 'hand-drawn' | 'retro' | 'flat' | 'bento'

export interface DayHours { open: string; close: string; closed: boolean }

export interface Cafe {
  id: number
  slug: string
  name: string
  tagline: string
  about: string
  story_title: string
  story_text: string
  address: string
  email: string
  phone: string
  currency: string
  hours: DayHours[]
  theme: ThemeId
  layout: LayoutId
  sections: SectionId[]
  hero_photos: string[]
  story_photos: string[]
  photo_credits: string
  library_credits: string
  booking_minutes: number
  gst_rate: number
  gst_included: boolean
  gstin: string
  takeaway: boolean
  booking_deposit: number
  loyalty_stamps: number
  loyalty_reward: string
}

export type LayoutId = 'photo-first' | 'menu-first' | 'magazine' | 'split' | 'one-screen'
  | 'gallery' | 'booking-first' | 'story-first' | 'broadsheet'
export type SectionId = 'order' | 'menu' | 'story' | 'visit'

/** The admin's view: the draft page laid over the live one. */
export interface AdminCafe extends Cafe {
  has_draft: boolean
  setup_done: boolean
  live_theme: ThemeId
}

export type Diet = '' | 'veg' | 'egg' | 'non-veg'

export interface MenuItem {
  id: number
  name: string
  description: string
  category: string
  price: number
  photo: string
  available: boolean
  sort: number
  diet: Diet
  allergens: string[]
  options: OptionGroup[]
  sold_out?: boolean
}

export interface OptionGroup { name: string; required?: boolean; choices: { name: string; price: number }[] }

export interface LibraryPhoto {
  id: string
  category: string
  src: string
  thumb: string
  alt: string
  by: string
  licence: string
}

export interface AdminMenuItem extends MenuItem {
  batch_baked: boolean
  cost: number
  recipe: { ingredient_id: number; name: string; unit: string; quantity: number }[]
}

export interface Ingredient {
  id: number
  name: string
  unit: 'g' | 'ml' | 'pcs'
  stock: number
  reorder_level: number
  cost_per_unit: number
  shelf_life_days: number
  batch_expires: string | null
  low: boolean
  supplier_id: number | null
}

export interface OrderLine { id: number; item_id: number | null; name: string; quantity: number; unit_price: number; options: string[]; voided: boolean; void_reason: string }
export type OrderStatus = 'new' | 'preparing' | 'ready' | 'served'
export interface Order {
  id: number
  table: number | null
  status: OrderStatus
  total: number
  paid: boolean
  payment_method: string
  note: string
  created_at: string
  updated_at: string
  lines: OrderLine[]
  kind: 'table' | 'takeaway'
  customer_name: string
  customer_phone: string
  pickup_at: string | null
  ready_at: string | null
  discount: number
  discount_note: string
  tax: number
  amount_paid: number
  due: number
}

export interface Session {
  token: string
  user: { id: number; name: string; email: string; role: 'admin' | 'kitchen' | 'floor' }
  cafe: { id: number; name: string; slug: string; theme: ThemeId }
}

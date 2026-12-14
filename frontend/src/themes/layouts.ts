import type { LayoutId, SectionId } from '../types'

/** Page layouts. Any layout works with any style: the style sets colour and type, the layout sets the order and shape. */
export const LAYOUTS: { id: LayoutId; name: string; description: string }[] = [
  { id: 'photo-first', name: 'Photo first', description: 'Your photos fill the top, then ordering, the menu, your story and booking.' },
  { id: 'menu-first', name: 'Menu first', description: 'A short top, then the menu with photos straight away. Good for busy counters and takeaway.' },
  { id: 'magazine', name: 'Magazine', description: 'One large photo, then your story in chapters with a photo each. Good for cafes with a story to tell.' },
  { id: 'split', name: 'Split', description: 'A photo on one side that changes as people scroll, and the text on the other.' },
  { id: 'one-screen', name: 'One screen', description: 'Name, hours, address and booking on a single screen. The menu opens on top. Good for small places.' },
]

export const SECTION_NAMES: Record<SectionId, string> = {
  order: 'How to order from the table',
  menu: 'Menu and prices',
  story: 'Your story',
  visit: 'Address, hours and booking',
}

export const layoutById = (id: string) => LAYOUTS.find(l => l.id === id) || LAYOUTS[0]

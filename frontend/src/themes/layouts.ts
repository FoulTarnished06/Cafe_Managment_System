import type { LayoutId, SectionId } from '../types'

/** Page layouts. Any layout works with any style: the style sets colour and type, the layout sets the order and shape. */
export const LAYOUTS: { id: LayoutId; name: string; description: string }[] = [
  { id: 'photo-first', name: 'Photo first', description: 'Your photos fill the top, then ordering, the menu, your story and booking.' },
  { id: 'menu-first', name: 'Menu first', description: 'A short top, then the menu with photos straight away. Good for busy counters and takeaway.' },
  { id: 'magazine', name: 'Magazine', description: 'One large photo, then your story in chapters with a photo each. Good for cafes with a story to tell.' },
  { id: 'split', name: 'Split', description: 'A photo on one side that changes as people scroll, and the text on the other.' },
  { id: 'one-screen', name: 'One screen', description: 'Name, hours, address and booking on a single screen. The menu opens on top. Good for small places.' },
  { id: 'gallery', name: 'Gallery wall', description: 'A wall of your photos first, then the sections. Good when the room and the food speak for themselves.' },
  { id: 'booking-first', name: 'Booking first', description: 'The booking form at the top, next to a photo and today’s hours. Good for places that fill up.' },
  { id: 'story-first', name: 'Story first', description: 'Your story straight after the name, in chapters with photos, then the menu.' },
  { id: 'broadsheet', name: 'Broadsheet', description: 'A newspaper front page: the menu, your story and visiting details side by side in columns.' },
]

export const SECTION_NAMES: Record<SectionId, string> = {
  order: 'How to order from the table',
  menu: 'Menu and prices',
  story: 'Your story',
  visit: 'Address, hours and booking',
}

export const layoutById = (id: string) => LAYOUTS.find(l => l.id === id) || LAYOUTS[0]

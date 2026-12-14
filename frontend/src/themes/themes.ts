import type { ThemeId } from '../types'
import './fonts'
import './tokens.css'

export interface Theme {
  id: ThemeId
  name: string
  description: string
  hero: 'stack' | 'bleed' | 'split' | 'wide'
  motion: boolean
  swatch: [string, string, string]
}

// The styles a cafe's admin can pick. The choice styles the customer pages in full and the
// staff and admin portals in a quieter version of the same colours and type.
export const THEMES: Theme[] = [
  { id: 'editorial-motion', name: 'Editorial in motion', hero: 'stack', motion: true,
    description: 'Black and paper-white, tall condensed type, framed photos, and scroll scenes that turn in 3D.',
    swatch: ['#000000', '#f4f1ea', '#a19b92'] },
  { id: 'editorial', name: 'Editorial black', hero: 'bleed', motion: false,
    description: 'Tall condensed type on black, white-framed photos and a yellow booking button.',
    swatch: ['#000000', '#f4f1ea', '#ffd23a'] },
  { id: 'editorial-green', name: 'Editorial green', hero: 'split', motion: false,
    description: 'Condensed type and paper-framed photos on deep green, with a copper button.',
    swatch: ['#0d2620', '#f1e8d6', '#ee8a3c'] },
  { id: 'green', name: 'Green coffee house', hero: 'split', motion: false,
    description: 'Deep green, brass frames and a quiet serif.',
    swatch: ['#0d2620', '#c79a5b', '#ee8a3c'] },
  { id: 'homely', name: 'Warm and homely', hero: 'wide', motion: false,
    description: 'A chai-brown frame around a cream page, heavy serif headlines and a marigold button.',
    swatch: ['#3b1d12', '#f7ebd6', '#f5a40c'] },
  { id: 'irani', name: 'Irani cafe', hero: 'split', motion: false,
    description: 'Teal walls, marble white, a black-and-gold signboard and a tiled-floor strip.',
    swatch: ['#1e5a5c', '#f1f2f0', '#c9321e'] },
  { id: 'terminal', name: 'Amber terminal', hero: 'split', motion: false,
    description: 'An old computer screen: amber text on black, faint scanlines and amber-tinted photos.',
    swatch: ['#0c0904', '#ffb347', '#ff6a1a'] },
]

export const themeById = (id: string): Theme => THEMES.find(t => t.id === id) ?? THEMES[0]

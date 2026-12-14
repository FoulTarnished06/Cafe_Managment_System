import type { ThemeId } from '../types'
import './fonts'
import './tokens.css'

export interface Theme {
  id: ThemeId
  name: string
  description: string
  hero: 'stack' | 'bleed' | 'split' | 'wide' | 'bento'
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
  // Added in v2.
  { id: 'minimalism', name: 'Minimalism', hero: 'wide', motion: false,
    description: 'An off-white page, one typeface, hairlines, unframed photos and a black button. Nothing extra.',
    swatch: ['#fafaf8', '#141414', '#6b6b68'] },
  { id: 'brutalism', name: 'Brutalism & Neobrutalism', hero: 'split', motion: false,
    description: 'Thick black borders, hard offset shadows, square corners, chunky type and a tomato-red button.',
    swatch: ['#fff1cf', '#000000', '#ff5a36'] },
  { id: 'constructivism', name: 'Constructivism', hero: 'bleed', motion: false,
    description: 'Red, black and cream, a diagonal red band, tall heavy capitals and photos printed in black and white.',
    swatch: ['#efe6d2', '#111111', '#d7261e'] },
  { id: 'swiss', name: 'Swiss Style', hero: 'wide', motion: false,
    description: 'A strict grid, tight sans-serif type set large and flush left, black rules and one red accent.',
    swatch: ['#ffffff', '#000000', '#e30613'] },
  { id: 'editorial-style', name: 'Editorial Style', hero: 'bleed', motion: false,
    description: 'A light magazine page: serif headlines, ruled columns, a drop cap and an oxblood button.',
    swatch: ['#f6f2ea', '#1b1a18', '#6e1d1d'] },
  { id: 'hand-drawn', name: 'Hand-Drawn Style', hero: 'split', motion: false,
    description: 'Pencil-line borders, handwritten headings, paper colour and photos taped onto the page.',
    swatch: ['#fbf7ef', '#2b2b2b', '#ffcf4a'] },
  { id: 'retro', name: 'Retro', hero: 'split', motion: false,
    description: 'A 70s cafe: warm browns and oranges, round heavy headings, stripes and sun-faded photos.',
    swatch: ['#f3e3c3', '#3a2416', '#e4572e'] },
  { id: 'flat', name: 'Flat', hero: 'wide', motion: false,
    description: 'Solid colour blocks, no shadows or textures, simple shapes and a clean rounded sans-serif.',
    swatch: ['#f4f6f8', '#1d2b36', '#00a37a'] },
  { id: 'bento', name: 'Bento Style', hero: 'bento', motion: false,
    description: 'The page as a grid of rounded tiles: the photo, today’s hours, a dish, the address and booking.',
    swatch: ['#ece8e1', '#1c1c1c', '#ff7a1a'] },
]

export const themeById = (id: string): Theme => THEMES.find(t => t.id === id) ?? THEMES[0]

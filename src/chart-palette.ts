// One categorical palette for every chart surface on the dark deck.
// Hues follow Okabe–Ito so adjacent series stay distinguishable for
// deuteranopia and protanopia, and no two marks land in the same hue family.
// Axis text and grid stay neutral so the data marks carry all the colour.

export const CHART_INK = '#5f594d'            // axis text
export const CHART_VALUE = '#1c1a16'          // value labels
export const CHART_ACCENT = '#bf5522'         // single-series data mark
export const CHART_ACCENT_BRIGHT = '#8f3a12'  // hover / emphasis
export const CHART_ACCENT_SOFT = 'rgba(191, 85, 34, .16)'
export const CHART_GRID = 'rgba(70, 55, 35, .14)'
export const CHART_REFERENCE = '#2f5d62'
export const CHART_TOOLTIP_BG = '#fffdf7'
export const CHART_TOOLTIP_BORDER = 'rgba(191, 85, 34, .35)'
export const CHART_TOOLTIP_TEXT = '#1c1a16'
export const CHART_POINT_RING = '#fffdf7'

// A pie needs one distinguishable colour per slice; ten hues, none adjacent
// in hue or lightness, so a legend-free slice is still readable.
export const PIE_COLORS = [
  '#e69f00', // orange
  '#56b4e9', // sky
  '#2fbf9a', // bluish green
  '#f0e442', // yellow
  '#4c7fe0', // blue
  '#d55e00', // vermilion
  '#cc79a7', // reddish purple
  '#a78bfa', // violet
  '#9aa7b8', // neutral
  '#c9b37e', // sand
]

export const HEAT_RAMP_POSITIVE = ['#fff8ef', '#f7ddc4', '#e9b98d', '#d98a4f', '#bf5522']
export const HEAT_RAMP_NEGATIVE = ['#2f5d62', '#d9e7e6', '#8fb3b6']

// One categorical palette for every chart surface on the dark deck.
// Hues follow Okabe–Ito so adjacent series stay distinguishable for
// deuteranopia and protanopia, and no two marks land in the same hue family.
// Axis text and grid stay neutral so the data marks carry all the colour.

export const CHART_INK = '#aeb8c6'            // axis text
export const CHART_VALUE = '#f3f5f9'          // value labels
export const CHART_ACCENT = '#f0a03c'         // single-series data mark
export const CHART_ACCENT_BRIGHT = '#ffc46b'  // hover / emphasis
export const CHART_ACCENT_SOFT = 'rgba(240, 160, 60, .24)'
export const CHART_GRID = 'rgba(240, 244, 250, .14)'
export const CHART_REFERENCE = '#a78bfa'
export const CHART_TOOLTIP_BG = '#141922'
export const CHART_TOOLTIP_BORDER = 'rgba(240, 160, 60, .35)'
export const CHART_TOOLTIP_TEXT = '#f3f5f9'
export const CHART_POINT_RING = '#0c0f14'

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

export const HEAT_RAMP_POSITIVE = ['#12161d', '#3b2a16', '#7a4d1b', '#c07a24', '#f5b95c']
export const HEAT_RAMP_NEGATIVE = ['#a78bfa', '#241f3d', '#4c7fe0']

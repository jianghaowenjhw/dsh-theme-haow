// [青笺, 松烟]. Keep the role mapping in one place for both RCs.
const paper = ['#e3eddf', '#1d1c1a']
const desk = ['#d7e3d3', '#171614']
const ink = ['#151c14', '#ddd8ce']
const soft = ['#3a4738', '#b9b3a7']
const muted = ['#586653', '#a39c90']
const accent = ['#1a4d8f', '#e5594d']
const line = ['#c0ceb9', '#3a3834']
const code = ['#dbe6d7', '#252421']
const raised = ['#eaf2e7', '#252421']
const inset = ['#f0f6ed', '#2a2926']
const selected = ['#cbd8c6', '#32302c']
const hover = ['#cfdccb', '#2a2926']
const roles = {
  'alias-bg-base': paper,
  'alias-bg-layer-1': raised,
  'alias-bg-layer-2': inset,
  'alias-bg-layer-3': ['#f5f9f3', '#302e2a'],
  'alias-bg-module-platform': desk,
  'alias-bg-multi-select': code,
  'alias-bg-overlay': ['#d4e0cf', '#393731'],
  'alias-border-l1': ['#24381d17', '#f5dfbd12'],
  'alias-border-l2': line,
  'alias-border-l3': ['#a9b8a3', '#4a4741'],
  'alias-border-l4': ['#9cac96', '#555149'],
  'alias-label-primary': ink,
  'alias-label-secondary': soft,
  'alias-label-tertiary': muted,
  'alias-label-caption': ['#687962', '#988f84'],
  'alias-label-primary-dimmed': soft,
  'alias-brand-primary': accent,
  'alias-brand-text': ink,
  'alias-brand-primary-new-colorprimary-new-color': accent,
  'alias-link': accent,
  'alias-state-business-primary': accent,
  'alias-state-business-tertiary': ['#cbdde6', '#482d28'],
  'alias-button-primary-fill': accent,
  'alias-button-primary-hover': ['#133f79', '#f17465'],
  'alias-button-primary-dimmed': line,
  'alias-button-ghost-active-fill': selected,
  'alias-button-ghost-active-hover': hover,
  'alias-button-elevated-fill': raised,
  'alias-button-floating-fill': inset,
  'alias-button-floating-hover': hover,
  'alias-appearance-selected-fill': ['#d0e0e1', '#412c26'],
  'alias-appearance-selected-border': accent,
  'alias-card-fill': code,
  'alias-card-fill-hover': hover,
  'alias-card-tile-fill': raised,
  'alias-interactive-bg-hover': ['#2b4c2811', '#ffedd311'],
  'alias-interactive-bg-active': ['#2b4c2821', '#ffedd31c'],
  'alias-interactive-bg-hover-solid': hover,
  'alias-markdown-inline-code': code,
  'alias-markdown-code-block': code,
  'alias-markdown-code-block-banner': code,
  'alias-markdown-code-segment-selected': raised,
  'alias-markdown-code-segment-unselected': desk,
  'specific-sidebar-fill': desk,
  'specific-sidebar-nav-item-active': selected,
  'specific-sidebar-nav-item-active-accent': ['#c7dacf', '#452f28'],
  'specific-input-major': inset,
  'specific-bubble': ['#d1e3d4', '#302e29'],
  'specific-bubble-highlight': ['#bed9ca', '#50352d'],
  'specific-menu': ['#eef5ebf5', '#2b2925f5'],
  'specific-selector': code,
  'specific-tip': code,
  'alias-menu-icon': soft,
  'alias-menu-group-header-fill': raised,
  'alias-scrollbar-bg-l1': ['#5c6c5859', '#bfb6a553'],
  'alias-scrollbar-hover-l1': ['#5c6c588c', '#bfb6a586'],
  // Keep error, warning, success, and diff colors independent of the brand.
}

export const tokens = Object.fromEntries(Object.entries(roles).map(
  ([name, [light, dark]]) => [`--dsw-${name}`, { light, dark }],
))

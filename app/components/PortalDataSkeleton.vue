<script setup lang="ts">
const props = withDefaults(defineProps<{
  variant?: 'cards' | 'table' | 'stats' | 'contacts' | 'form' | 'chart' | 'detail'
  rows?: number
  columns?: number
  label?: string
  compact?: boolean
  showHeader?: boolean
}>(), {
  variant: 'cards', rows: 3, columns: 3,
  label: 'Chargement des données…', compact: false, showHeader: false
})
const rowCount = computed(() => Math.max(1, Math.min(12, Math.trunc(props.rows) || 3)))
const columnCount = computed(() => Math.max(1, Math.min(6, Math.trunc(props.columns) || 3)))
</script>

<template>
  <div class="portal-data-skeleton" :class="[`skeleton-${variant}`, { 'skeleton-compact': compact }]" :style="{ '--skeleton-columns': columnCount, '--skeleton-mobile-columns': Math.min(columnCount, 2) }">
    <span class="skeleton-label" role="status" aria-live="polite">{{ label }}</span>
    <div class="skeleton-shapes" aria-hidden="true" aria-busy="true">
      <div v-if="showHeader" class="skeleton-heading"><span class="skeleton-block skeleton-title"/><span class="skeleton-block skeleton-description"/></div>
      <div v-if="variant === 'stats'" class="skeleton-grid">
        <div v-for="column in columnCount" :key="column" class="skeleton-panel skeleton-stat"><span class="skeleton-block skeleton-description"/><span class="skeleton-block skeleton-value"/><span class="skeleton-block skeleton-short"/></div>
      </div>
      <div v-else-if="variant === 'table'" class="skeleton-panel skeleton-table">
        <div v-for="row in rowCount + 1" :key="row" class="skeleton-table-row" :class="{ 'skeleton-table-head': row === 1 }"><span v-for="column in columnCount" :key="column" class="skeleton-block"/></div>
      </div>
      <div v-else-if="variant === 'contacts'" class="skeleton-contacts">
        <div v-for="row in rowCount" :key="row" class="skeleton-contact"><span class="skeleton-block skeleton-avatar"/><div class="skeleton-contact-lines"><span class="skeleton-block skeleton-title"/><span class="skeleton-block skeleton-description"/><span class="skeleton-block skeleton-short"/></div></div>
      </div>
      <div v-else-if="variant === 'chart'" class="skeleton-panel skeleton-chart"><span class="skeleton-block skeleton-title"/><span class="skeleton-block skeleton-description"/><div class="skeleton-chart-bars"><span v-for="(height, index) in [32, 48, 42, 65, 53, 76, 64, 85, 72, 92, 81, 96]" :key="index" class="skeleton-block" :style="{ height: `${height}%` }"/></div><span class="skeleton-block skeleton-axis"/></div>
      <div v-else-if="variant === 'form'" class="skeleton-panel skeleton-form"><div v-for="row in rowCount" :key="row" class="skeleton-field"><span class="skeleton-block skeleton-short"/><span class="skeleton-block skeleton-input"/></div><span class="skeleton-block skeleton-button"/></div>
      <div v-else-if="variant === 'detail'" class="skeleton-panel skeleton-detail"><span class="skeleton-block skeleton-title"/><span class="skeleton-block skeleton-short"/><div v-for="row in rowCount" :key="row" class="skeleton-paragraph"><span class="skeleton-block"/><span class="skeleton-block"/><span class="skeleton-block skeleton-description"/></div></div>
      <div v-else class="skeleton-grid"><div v-for="row in rowCount" :key="row" class="skeleton-panel skeleton-card"><span v-if="!compact" class="skeleton-block skeleton-cover"/><span class="skeleton-block skeleton-title"/><span class="skeleton-block"/><span class="skeleton-block skeleton-description"/><span class="skeleton-block skeleton-button"/></div></div>
    </div>
  </div>
</template>

<style scoped>
.portal-data-skeleton{width:100%;min-width:0;margin:20px 0;color:var(--portal-muted,#a0a0a8)}
.skeleton-label{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.skeleton-shapes,.skeleton-panel,.skeleton-heading,.skeleton-contact-lines,.skeleton-field,.skeleton-paragraph{display:grid;min-width:0;gap:12px}
.skeleton-heading{gap:10px;margin-bottom:8px}
.skeleton-grid{display:grid;grid-template-columns:repeat(var(--skeleton-columns),minmax(0,1fr));gap:16px}
.skeleton-panel{padding:24px;border:1px solid var(--portal-line,#333);border-radius:10px;background:var(--portal-surface,#191919)}
.skeleton-block{display:block;width:100%;height:12px;border-radius:4px;background:var(--portal-line,#333);animation:portal-skeleton-pulse 1.8s ease-in-out infinite}
.skeleton-title{height:18px;width:62%}.skeleton-description{width:78%}.skeleton-short{width:40%;height:10px}
.skeleton-value{width:46%;height:32px;margin:8px 0}.skeleton-stat{gap:14px;min-height:145px}
.skeleton-cover{height:auto;aspect-ratio:16/9;border-radius:6px;margin-bottom:8px;background:var(--portal-raised,#202020)}
.skeleton-button{height:34px;width:112px;margin-top:10px;border-radius:6px}
.skeleton-table{gap:0;padding:0;overflow:hidden}.skeleton-table-row{display:grid;grid-template-columns:repeat(var(--skeleton-columns),minmax(0,1fr));align-items:center;gap:24px;padding:24px;border-top:1px solid var(--portal-line,#333);min-height:70px}.skeleton-table-head{border-top:0;min-height:50px;padding-top:18px;padding-bottom:18px;background:var(--portal-raised,#202020)}.skeleton-table-row .skeleton-block:last-child{width:65%}
.skeleton-contact{display:flex;gap:14px;padding:20px 0;border-top:1px solid var(--portal-line,#333)}.skeleton-avatar{flex:none;width:38px;height:38px;border-radius:8px}.skeleton-contact-lines{flex:1;gap:10px}.skeleton-contact-lines .skeleton-title{max-width:180px}.skeleton-contact-lines .skeleton-description{max-width:250px}.skeleton-contact-lines .skeleton-short{max-width:140px}
.skeleton-chart{gap:14px}.skeleton-chart-bars{display:flex;align-items:flex-end;gap:12px;height:220px;padding-top:32px;border-bottom:1px solid var(--portal-line,#333)}.skeleton-chart-bars .skeleton-block{flex:1;border-radius:4px 4px 0 0}.skeleton-axis{height:8px;width:100%}
.skeleton-form{gap:24px}.skeleton-input{height:44px;border:1px solid var(--portal-line,#333);background:var(--portal-raised,#202020);border-radius:7px}.skeleton-detail{gap:20px}.skeleton-paragraph{gap:10px}
.skeleton-compact .skeleton-panel{padding:20px}.skeleton-compact.skeleton-cards .skeleton-grid{grid-template-columns:1fr}.skeleton-compact .skeleton-card{gap:12px}.skeleton-compact .skeleton-card .skeleton-button{margin-top:4px}.skeleton-compact .skeleton-stat{min-height:115px}
@keyframes portal-skeleton-pulse{0%,100%{opacity:.55}50%{opacity:1}}
@media(max-width:900px){.skeleton-grid{grid-template-columns:repeat(var(--skeleton-mobile-columns),minmax(0,1fr))}}
@media(max-width:600px){.skeleton-grid{grid-template-columns:1fr}.skeleton-panel{padding:18px}.skeleton-table{padding:0}.skeleton-table-row{padding:20px 16px;gap:16px}.skeleton-table-row .skeleton-block:nth-child(n+3){display:none}.skeleton-table-row{grid-template-columns:repeat(var(--skeleton-mobile-columns),minmax(0,1fr))}.skeleton-chart-bars{height:170px;gap:7px}.skeleton-stat{min-height:115px}}
@media(prefers-reduced-motion:reduce){.skeleton-block{animation:none;opacity:.75}}
</style>

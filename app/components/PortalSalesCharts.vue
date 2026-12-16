<script setup lang="ts">
import type { SalesReport } from '#shared/portal-sales-report'
import { salesMoney, salesMonth } from '~/utils/portalSales'

const props = defineProps<{ report: SalesReport }>()
defineEmits<{ quotes: [] }>()
const active = ref('')
const total = computed(() => props.report.openCents + props.report.signedCents)
const ratio = computed(() => total.value ? props.report.signedCents / total.value : 0)
const length = computed(() => ratio.value > 0 && ratio.value < 1 ? 73.5 : 75)
const maximum = computed(() => {
  const peak = Math.max(...props.report.months.map(m => m.signedCents + m.openCents), 1)
  const unit = Math.max(1, 10 ** Math.floor(Math.log10(peak / 5)))
  return Math.ceil(peak / 5 / unit) * unit * 5
})
const tick = (i: number) => {
  const value = maximum.value * (5 - i) / 500
  const kilo = maximum.value >= 500000
  return (kilo ? value / 1000 : value).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + (kilo ? ' k€' : ' €')
}
const bars = computed(() => props.report.months.map(m => ({
  ...m, label: salesMonth(m.month, 'short', false), full: salesMonth(m.month),
  height: 100 * (m.signedCents + m.openCents) / maximum.value,
  signed: 100 * m.signedCents / (m.signedCents + m.openCents || 1)
})))
</script>

<template>
  <div class="charts">
    <article class="sales-card activity">
      <header>
        <h2>Activité commerciale</h2>
        <button class="sales-muted" @click="$emit('quotes')">Voir les devis <UIcon name="i-tabler-chevron-right" /></button>
      </header>
      <div v-if="!report.quotes.length" class="sales-empty">Aucun devis signé ou en cours sur cette période.</div>
      <div v-else class="plot">
        <div class="axis" aria-hidden="true">
          <span v-for="i in 6" :key="i">{{ tick(i - 1) }}</span>
        </div>
        <div class="columns" @mouseleave="active = ''">
          <div v-for="i in 6" :key="i" class="line" :style="{ top: ((i - 1) * 20) + '%' }" />
          <button v-for="(bar,index) in bars" :key="bar.month" :class="{highlight: active === bar.month}"
            :aria-label="bar.full + ', signés ' + salesMoney(bar.signedCents) + ', en cours ' + salesMoney(bar.openCents)"
            @mouseenter="active = bar.month" @focus="active = bar.month" @click="active = bar.month" @blur="active = ''" @keydown.esc="active = ''">
            <span class="column" :style="{height:bar.height + '%'}">
              <span :style="{height:bar.signed + '%'}" />
            </span>
            <span class="month">{{ bar.label }}</span>
            <span v-if="active === bar.month" class="tip" :class="{left:index < bars.length / 2}" aria-hidden="true">
              <strong>{{ bar.full }}</strong>
              <span><i />{{ salesMoney(bar.signedCents) }}<em>Signés</em></span>
              <span><i />{{ salesMoney(bar.openCents) }}<em>En cours</em></span>
            </span>
          </button>
        </div>
      </div>
      <footer><span><i />Devis signés</span><span><i />Devis en cours</span></footer>
    </article>
    <article class="sales-card distribution">
      <h2>Répartition des devis</h2>
      <div class="dial" :class="{ large: total >= 100000000 }">
        <svg viewBox="0 0 180 160" aria-hidden="true">
          <g transform="rotate(135 90 90)" fill="none" stroke-width="8">
            <circle cx="90" cy="90" r="77" stroke="var(--edge)" pathLength="100" stroke-dasharray="75 100"/>
            <circle v-if="report.signedCents" cx="90" cy="90" r="77" stroke="#27bce8" pathLength="100" :stroke-dasharray="(length * ratio) + ' 100'" />
            <circle v-if="report.openCents" cx="90" cy="90" r="77" stroke="#65cabc" pathLength="100"
              :stroke-dasharray="(length * (1 - ratio)) + ' 100'" :stroke-dashoffset="length * (1 - ratio) - 75" />
            <circle cx="90" cy="90" r="65" stroke="var(--edge)" stroke-width="1" stroke-dasharray="3 5"/>
          </g>
        </svg>
        <div>Total des devis<strong>{{ salesMoney(total) }}</strong></div>
      </div>
      <div class="breakdown">
        <span><strong>{{ salesMoney(report.signedCents) }}</strong>Devis signés</span>
        <span><strong>{{ salesMoney(report.openCents) }}</strong>Devis en cours</span>
      </div>
      <button class="sales-control" @click="$emit('quotes')">Voir les devis <UIcon name="i-tabler-chevron-right" /></button>
    </article>
  </div>
</template>

<style scoped>
.charts{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(295px,1fr);gap:var(--gap);font-size:11.5px;color:var(--secondary)}
article{min-width:0;display:flex;flex-direction:column}
.activity{min-height:320px}
header,.distribution{padding:12px 15px}
header,header button,.distribution button,footer,footer span,.tip span{display:flex;align-items:center;gap:6px}
header{justify-content:space-between}
header button,.distribution button{font-weight:400;font-size:11.5px;color:var(--secondary);gap:3px}
button .iconify{height:13px;width:13px}
header button:hover{color:var(--ink)}
.sales-empty{margin:auto}
.plot{flex:1;display:flex;gap:8px;margin:27px 12px 37px 14px;min-height:164px}
.axis{display:flex;flex-direction:column;justify-content:space-between;margin:-8px 0}
.columns{flex:1;display:flex;position:relative;border-left:1px solid var(--edge);min-width:0}
.line{position:absolute;height:1px;background:var(--edge);opacity:.64;width:100%}
.columns button{flex:1;position:relative;display:flex;align-items:end;justify-content:center;min-width:0}
.column{position:relative;display:flex;align-items:end;width:54%;max-width:62px;background:linear-gradient(var(--bar-top),var(--bar-mid));border-radius:7px 7px 0 0;overflow:hidden}
.column>span{display:block;width:100%;background:linear-gradient(var(--active-bar),var(--bar-bottom));box-shadow:inset 0 3px 4px #ffffff12}
.highlight .column{outline:1px solid var(--active-bar)}
.highlight .column>span{background:var(--active-bar)}
.month{position:absolute;top:calc(100% + 8px);left:50%;transform:translateX(-50%);white-space:nowrap;color:var(--secondary)}
.highlight .month{font-weight:600;color:var(--ink)}
.tip{position:absolute;z-index:1;right:60%;top:-22px;display:grid;gap:3px;padding:10px 12px;min-width:150px;white-space:nowrap;pointer-events:none;color:var(--ink);background:var(--portal-surface);border:1px solid var(--edge);border-radius:6px;box-shadow:0 3px 9px #0f172a0a;text-align:left}
.tip.left{right:auto;left:60%}
.tip strong{margin-bottom:5px;font-weight:500}
.tip em{margin-left:auto;font-style:normal;color:var(--chip)}
footer{justify-content:center;gap:18px;border-top:1px solid var(--edge);padding:8px}
i{border-radius:50%;background:var(--active-bar);width:7px;height:7px}
span:last-child>i{background:var(--bar-mid)}
.distribution{justify-content:space-between;gap:12px}
.dial{position:relative;width:min(180px,86%);margin:auto;display:grid;place-items:center}
.dial svg{width:100%;display:block}
.dial div{position:absolute;top:56.25%;left:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;justify-content:center;width:63%;aspect-ratio:1;border-radius:50%;background:var(--portal-surface);box-shadow:0 7px 18px #3353740d}
.dial strong{white-space:nowrap;font-size:17px;font-weight:600;letter-spacing:-.03em;color:var(--ink);margin-top:3px}
.dial.large strong{font-size:13px}
.breakdown{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.breakdown span{display:grid;gap:1px;border-left:3px solid #27bce8;padding-left:9px}
.breakdown span+span{border-color:#65cabc}
.breakdown strong{font-weight:600;color:var(--ink);font-size:14px;letter-spacing:-.02em;overflow-wrap:anywhere}
@container(max-width:820px){
  .charts{grid-template-columns:1fr}
  .distribution{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto 1fr auto;align-items:center}
  .distribution h2{grid-column:1/-1}
  .dial{grid-row:2/4}
  .breakdown{grid-template-columns:1fr;align-self:end}
}
@container(max-width:570px){
  .activity{min-height:280px}
  .columns button{position:static}
  .month{position:relative;display:block;left:0;top:auto;transform:none;font-size:10px;overflow:hidden;text-overflow:clip;max-width:100%}
  .columns button{display:grid;grid-template-rows:100% 24px;grid-template-columns:100%;justify-items:center}
  .columns .tip,.columns .tip.left{left:50%;right:auto;transform:translateX(-50%);top:-24px}
  .axis{font-size:10px}
  .plot{margin-left:8px;gap:5px}
  .dial strong{font-size:14px}.dial div{font-size:10px}
  .distribution{padding:12px;gap:10px}.dial{width:100%}
  .distribution button{padding-inline:4px}
}
@container(max-width:430px){
  .columns:has(button:nth-of-type(9)) .month{font-size:0}
  .columns:has(button:nth-of-type(9)) .month::first-letter{font-size:11px}
  .columns:has(button:nth-of-type(9)) .month{align-self:center}
  header{padding:12px 10px}.sales-dashboard h2{font-size:14px}
}
</style>

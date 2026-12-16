<script setup lang="ts">
import { salesReport, shiftMonth } from '#shared/portal-sales-report'
import type { SalesSnapshot, SalesQuote } from '#shared/portal-sales'
import { salesMoney, salesMonth, salesDate, exportSalesCsv } from '~/utils/portalSales'

const data = shallowRef<SalesSnapshot>()
const error = ref(false)
const period = ref(9)
const modal = ref<HTMLDialogElement>()
const detail = ref<'quotes' | 'agenda'>('quotes')
const status = ref<'all' | 'signed' | 'open'>('all')
const current = computed(() => data.value?.today.slice(0, 7) || '')
const periods = computed(() => [1, 3, 6, 9, 12].map(count => {
  const end = current.value
  const start = shiftMonth(end, 1 - count)
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return { count, label: (count > 1 ? salesMonth(start, 'long', !sameYear) + ' – ' : '') + salesMonth(end) }
}))
const report = computed(() => data.value && salesReport(data.value, current.value, period.value))
const agenda = computed(() => data.value?.opportunities.filter(item =>
  item.nextActionDate === data.value?.today && !['won', 'lost'].includes(item.stage)) || [])
const summary = computed(() => {
  const [first] = agenda.value
  if (!first) return 'Aucune action commerciale prévue aujourd’hui.'
  const count = agenda.value.length
  return (count === 1 ? 'Une action prévue aujourd’hui' : count + ' actions prévues aujourd’hui, dont une')
    + ' pour ' + (first.company || first.title) + '.'
})
const quotes = computed(() => report.value?.quotes.filter(quote =>
  status.value === 'all' || Boolean(quote.signedOn) === (status.value === 'signed')))
function show(panel: 'agenda' | 'quotes', filter: typeof status.value = 'all') {
  detail.value = panel
  status.value = filter
  nextTick(() => modal.value?.showModal())
}
function quoteLink(item: SalesQuote) {
  return { query: item.source === 'portal'
    ? { tab: 'quote', projectId: item.projectId, quoteId: item.id }
    : { tab: 'commercial', opportunityId: item.opportunityId, quoteId: item.versionId } }
}
function download() {
  const result = report.value
  if (!result) return
  exportSalesCsv('devis-mc-studio-' + result.months[0]!.month + '-' + current.value, [
    ['Émission', 'Source', 'Référence', 'Devis', 'Structure', 'Montant (€)', 'Statut', 'Signature'],
    ...result.quotes.map(q => [q.issuedOn, q.source === 'portal' ? 'Portail' : 'CRM', q.reference, q.title, q.company,
      (q.amountCents / 100).toFixed(2).replace('.', ','), q.signedOn ? 'Signé' : 'En cours', q.signedOn || ''])
  ])
}
async function load() {
  error.value = false
  try { data.value = await $fetch<SalesSnapshot>('/api/portal/admin/sales') }
  catch { error.value = true }
}
onMounted(load)
</script>

<template>
  <section class="sales-dashboard" aria-label="Tableau de bord commercial">
    <div v-if="error" role="alert">Impossible de charger le suivi commercial. <button class="sales-control" @click="load">Réessayer</button></div>
    <PortalDataSkeleton v-else-if="!data || !report" variant="stats" :columns="4" label="Chargement du suivi commercial…" />
    <template v-else>
      <button class="agenda-summary" @click="show('agenda')">
        <UIcon name="i-tabler-info-circle-filled" /><span>{{ summary }}</span><UIcon name="i-tabler-chevron-right" />
      </button>
      <div class="sales-toolbar">
        <label class="sales-control sales-select">
          <select v-model="period" aria-label="Période">
            <option v-for="option in periods" :key="option.count" :value="option.count">{{ option.label }}</option>
          </select>
          <UIcon name="i-tabler-chevron-down" />
        </label>
        <button class="sales-control" title="Exporter les devis de la période au format CSV" :disabled="!report.quotes.length" @click="download">
          <UIcon name="i-tabler-download" />Exporter
        </button>
        <button class="sales-control" @click="show('agenda')"><UIcon name="i-tabler-calendar-month" />Agenda du jour</button>
      </div>
      <div class="sales-kpis">
        <button class="sales-card" @click="show('quotes','open')">
          Devis en cours
          <span><strong>{{ salesMoney(report.openCents) }}</strong><small><b>{{ report.openCount }}</b> devis</small></span>
        </button>
        <button class="sales-card" @click="show('quotes','signed')">
          Devis signés
          <span><strong>{{ salesMoney(report.signedCents) }}</strong><small><b>{{ report.signedCount }}</b> {{ report.signedCount > 1 ? 'signés' : 'signé' }}</small></span>
        </button>
        <div class="sales-card" title="Contacts distincts et demandes reçues via le formulaire du site sur la période">
          Contacts entrants
          <span><strong>{{ report.contacts }}</strong><small><b>{{ report.submissions }}</b> {{ report.submissions > 1 ? 'demandes' : 'demande' }}</small></span>
        </div>
        <div class="sales-card" title="Part des devis signés parmi les devis signés ou en cours émis sur la période">
          Taux de signature
          <span><strong>{{ report.rate === null ? '—' : report.rate + ' %' }}</strong></span>
        </div>
      </div>
      <PortalSalesCharts :report="report" @quotes="show('quotes')" />
      <PortalSalesOpportunities :key="period" :items="report.opportunities" :today="data.today" />
      <dialog ref="modal" aria-labelledby="sales-detail-title" @click.self="modal?.close()">
        <section>
          <header>
            <h2 id="sales-detail-title">{{ detail === 'agenda' ? 'Agenda du jour' : 'Devis de la période' }}</h2>
            <button aria-label="Fermer" class="sales-control" @click="modal?.close()"><UIcon name="i-tabler-x" /></button>
          </header>
          <template v-if="detail === 'agenda'">
            <p>{{ salesDate(data.today) }} · Actions du CRM</p>
            <p v-if="!agenda.length">{{ summary }}</p>
            <NuxtLink v-for="item in agenda" :key="item.id" :to="{ query: { tab: 'commercial', opportunityId: item.id } }">
              <span><strong>{{ item.company || item.title }}</strong>{{ item.nextAction || item.title }}</span>
              <UIcon name="i-tabler-chevron-right" />
            </NuxtLink>
          </template>
          <template v-else>
            <p>Les devis sont regroupés par date d’émission. Le taux de signature correspond au nombre de devis signés divisé par le nombre de devis signés ou en cours.</p>
            <select v-model="status" class="sales-control" aria-label="État des devis">
              <option value="all">Tous les devis</option><option value="open">En cours</option><option value="signed">Signés</option>
            </select>
            <p v-if="!quotes?.length">Aucun devis pour cette sélection.</p>
            <NuxtLink v-for="item in quotes" :key="item.source + item.id" :to="quoteLink(item)">
              <span><strong>{{ item.company || item.title }}</strong>{{ item.reference }} · {{ item.title }}<small>{{ salesDate(item.issuedOn) }}</small></span>
              <span><strong>{{ salesMoney(item.amountCents) }}</strong>{{ item.signedOn ? 'Signé' : 'En cours' }}</span>
              <UIcon name="i-tabler-chevron-right" />
            </NuxtLink>
          </template>
        </section>
      </dialog>
    </template>
  </section>
</template>

<style>
.sales-dashboard {
  --edge: var(--portal-line);
  --light-fill: var(--portal-raised);
  --ink: var(--portal-text);
  --secondary: var(--portal-muted);
  --gap: 16px;
  --mint: #62cbb2;
  --mint-bg: #17362e;
  --active-bar: #679ac9;
  --bar-bottom: #3a6289;
  --bar-top: #b7d2ec;
  --bar-mid: #9fbedb;
  --chip: #8fe2d7;
  --chip-bg: #16403e;
  display:grid;gap:var(--gap);container-type:inline-size;font-size:13px;line-height:1.42;
}
html[data-portal-theme="light"] .sales-dashboard {
  --edge:#e1e4eb;--light-fill:#f7f8fa;--ink:#191c24;--secondary:#697180;
  --mint:#1faa7b;--mint-bg:#effaf6;--active-bar:#183653;--bar-bottom:#486f94;
  --bar-top:#cbe0f2;--bar-mid:#b6cfe5;--chip:#047b74;--chip-bg:#e5f7f5;
}
.sales-dashboard>*{min-width:0}
.sales-dashboard,.sales-dashboard button,.sales-dashboard a{color:var(--ink)}
.sales-dashboard button,.sales-dashboard a,.sales-dashboard select{cursor:pointer}
.sales-dashboard .sales-card,.sales-dashboard .sales-control{
  border:1px solid var(--edge);background:var(--portal-surface);border-radius:9px;box-shadow:0 2px 4px #172e4a06,0 1px 2px #172e4a02;
}
.sales-dashboard .sales-control{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:6px 11px;font-size:12px;font-weight:500;line-height:1.4;border-radius:6px}
.sales-dashboard .sales-control:hover,.sales-dashboard button.sales-card:hover{background:var(--light-fill);border-color:var(--portal-subtle)}
.sales-dashboard .sales-select{padding:0;position:relative}
.sales-dashboard .sales-select select{background:transparent;appearance:none;width:100%;padding:7px 31px 7px 11px;font:inherit}
.sales-dashboard .sales-select .iconify{pointer-events:none;position:absolute;right:9px;width:14px}
.sales-dashboard .iconify{width:16px;height:16px;flex-shrink:0}
.sales-dashboard h2{font-size:15px;line-height:1.4}
.admin-space .sales-page .sales-dashboard h2{font-weight:650;letter-spacing:-.02em;color:var(--ink)}
.sales-dashboard .sales-muted{color:var(--secondary);font-size:12px}
.sales-dashboard .sales-empty{text-align:center;padding:35px 12px;color:var(--secondary)}
</style>

<style scoped>
.agenda-summary{display:flex;align-items:center;gap:8px;border:1px solid color-mix(in srgb,var(--mint) 65%,transparent);background:var(--mint-bg);padding:7px 12px;border-radius:6px;text-align:left;color:var(--portal-success)}
.agenda-summary :first-child{color:var(--mint);width:17px;height:17px}
.agenda-summary :last-child{margin-left:auto}
.agenda-summary:hover{border-color:var(--mint)}
.sales-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.sales-toolbar label{margin-right:auto}
.sales-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--gap)}
.sales-kpis .sales-card{text-align:left;display:flex;flex-direction:column;justify-content:space-between;gap:10px;padding:13px 15px;color:color-mix(in srgb,var(--secondary) 75%,var(--ink))}
.sales-kpis span{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;width:100%;gap:4px 8px}
.sales-kpis strong{font-weight:600;font-size:clamp(20px,1.9cqw,24px);letter-spacing:-.04em;line-height:1.2;color:var(--ink);overflow-wrap:anywhere}
.sales-kpis small{font-size:11.5px;color:var(--secondary)}
.sales-kpis b{display:inline-block;font-weight:500;padding:0 4px;border-radius:4px;color:var(--chip);background:var(--chip-bg)}
.sales-kpis div b{color:var(--portal-danger);background:var(--portal-danger-soft)}
dialog{margin:auto;padding:0;background:var(--portal-surface);color:var(--ink);border:1px solid var(--edge);border-radius:12px;width:min(560px,92vw);max-height:80dvh;box-shadow:var(--portal-shadow)}
dialog::backdrop{background:#0b152a70}
dialog section{padding:20px;display:grid;gap:12px}
dialog header,dialog a{display:flex;align-items:center;justify-content:space-between;gap:12px}
dialog header button{padding:5px 8px}
dialog a{padding:12px 0 0;border-top:1px solid var(--edge);font-size:12px}
dialog span{display:grid;gap:2px;overflow-wrap:anywhere}
dialog span:nth-child(2){white-space:nowrap;margin-left:auto;text-align:right}
dialog strong{color:var(--ink);font-weight:600;font-size:13px}
dialog p,dialog a{color:var(--secondary)}
dialog a:hover strong{text-decoration:underline}
@container(max-width:800px){.sales-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}
@container(max-width:530px){
  .sales-toolbar label{width:100%}.sales-toolbar button{flex:1;white-space:nowrap}
  .sales-kpis .sales-card{padding:10px;font-size:12px;gap:6px}
  .sales-kpis strong{font-size:19px}
  .sales-kpis span{align-items:flex-start;flex-direction:column}
  .sales-kpis .sales-card{justify-content:flex-start}
  .sales-control{min-height:40px}
}
</style>

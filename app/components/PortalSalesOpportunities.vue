<script setup lang="ts">
import { salesStages, type SalesStage, type SalesOpportunity } from '#shared/portal-sales'
import { salesMoney, salesDate, exportSalesCsv } from '~/utils/portalSales'

const props = defineProps<{ items: SalesOpportunity[]; today: string }>()
const view = ref<'list' | 'kanban'>('list')
const query = ref('')
const stage = ref<SalesStage | ''>('')
const direction = ref(0)
const selection = ref<string[]>([])
const normalized = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const rows = computed(() => {
  const needle = normalized(query.value.trim())
  return props.items.filter(item => (!stage.value || stage.value === item.stage)
    && (!needle || normalized([item.company, item.title, item.contact, item.source, item.nextAction].join(' ')).includes(needle)))
    .sort((a, b) => direction.value ? direction.value * (a.amountCents - b.amountCents)
      : (a.nextActionDate || '9999').localeCompare(b.nextActionDate || '9999'))
})
const columns = computed(() => (Object.keys(salesStages) as SalesStage[]).map(key => ({
  key, items: rows.value.filter(item => item.stage === key)
})).filter(column => column.items.length))
const selected = computed(() => rows.value.filter(row => selection.value.includes(row.id)))
const allChecked = computed(() => !!rows.value.length && selected.value.length === rows.value.length)
const link = (item: SalesOpportunity) => ({ query: { tab: 'commercial', opportunityId: item.id } })
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(s => s.charAt(0).toUpperCase()).join('')
const due = (day: string) => !day ? '—' : day === props.today ? 'Aujourd’hui' : salesDate(day)
function reset() {
  query.value = ''
  stage.value = ''
  direction.value = 0
  selection.value = []
}
watch([stage, query, view], () => { selection.value = [] })
function download() {
  exportSalesCsv('opportunites-mc-studio-' + props.today, [
    ['Structure', 'Opportunité', 'Contact', 'Source', 'Montant HT (€)', 'Échéance', 'Action', 'Étape'],
    ...selected.value.map(item => [item.company, item.title, item.contact, item.source,
      (item.amountCents / 100).toFixed(2).replace('.', ','), item.nextActionDate, item.nextAction, salesStages[item.stage]])
  ])
}
</script>

<template>
  <article class="sales-card opportunities">
    <header>
      <h2>Opportunités à suivre</h2>
      <div class="views" role="group" aria-label="Affichage des opportunités">
        <button :aria-pressed="view === 'list'" @click="view = 'list'"><UIcon name="i-tabler-list" />Liste</button>
        <button :aria-pressed="view === 'kanban'" @click="view = 'kanban'"><UIcon name="i-tabler-columns-3" />Kanban</button>
      </div>
      <div class="filters">
        <label class="sales-control search">
          <UIcon name="i-tabler-search" />
          <input v-model="query" type="search" aria-label="Rechercher une opportunité" placeholder="Rechercher…" />
        </label>
        <label class="sales-control sales-select">
          <select v-model="stage" aria-label="Étape">
            <option value="">Toutes les étapes</option>
            <option v-for="(label, key) in salesStages" :key="key" :value="key">{{ label }}</option>
          </select>
          <UIcon name="i-tabler-chevron-down" />
        </label>
        <button class="sales-control reset" aria-label="Réinitialiser les filtres et le tri" title="Réinitialiser les filtres et le tri" @click="reset">
          <UIcon name="i-tabler-filter-x" />
        </button>
      </div>
    </header>
    <div v-if="!rows.length" class="sales-empty">
      <p>{{ items.length ? 'Aucune opportunité ne correspond aux filtres.' : 'Aucune opportunité créée sur cette période.' }}</p>
      <button v-if="items.length" class="sales-control" @click="reset">Effacer les filtres</button>
      <NuxtLink v-else class="sales-control" :to="{query: { tab: 'commercial', opportunityId: 'new' }}">Nouvelle opportunité</NuxtLink>
    </div>
    <template v-else-if="view === 'list'">
      <button v-if="selected.length" class="sales-control export" @click="download">
        <UIcon name="i-tabler-download" />Exporter la sélection ({{ selected.length }})
      </button>
      <table>
        <thead>
          <tr>
            <th><input type="checkbox" aria-label="Tout sélectionner" :checked="allChecked" :indeterminate="!!selected.length && !allChecked"
              @change="selection = allChecked ? [] : rows.map(row => row.id)" /></th>
            <th>Structure</th><th>Contact</th><th>Source</th>
            <th :aria-sort="direction === 1 ? 'ascending' : direction === -1 ? 'descending' : 'none'">
              <button @click="direction = direction === 1 ? -1 : 1">Montant HT
                <UIcon :name="direction === 1 ? 'i-tabler-arrow-up' : direction ? 'i-tabler-arrow-down' : 'i-tabler-arrows-sort'" />
              </button>
            </th>
            <th>Échéance</th><th>Étape</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item,index) in rows" :key="item.id">
            <td><input v-model="selection" type="checkbox" :value="item.id" :aria-label="'Sélectionner ' + item.title" /></td>
            <td><NuxtLink :to="link(item)" :title="item.title">{{ item.company || item.title }}</NuxtLink></td>
            <td><span class="contact"><span v-if="item.contact" class="avatar" :class="'tone-' + (index % 4)">{{ initials(item.contact) }}</span>{{ item.contact || '—' }}</span></td>
            <td>{{ item.source }}</td>
            <td class="amount">{{ salesMoney(item.amountCents) }}</td>
            <td :title="item.nextAction">{{ due(item.nextActionDate) }}</td>
            <td><span class="badge" :class="item.stage">{{ salesStages[item.stage] }}</span></td>
          </tr>
        </tbody>
      </table>
    </template>
    <div v-else class="board">
      <section v-for="column in columns" :key="column.key">
        <h3><span class="badge" :class="column.key">{{ salesStages[column.key] }}</span>{{ column.items.length }}</h3>
        <NuxtLink v-for="item in column.items" :key="item.id" :to="link(item)" class="sales-card">
          <strong>{{ item.company || item.title }}</strong>
          <span v-if="item.company">{{ item.title }}</span>
          <span>{{ item.contact }}</span>
          <strong>{{ salesMoney(item.amountCents) }}</strong>
          <span v-if="item.nextAction">{{ item.nextAction }}</span>
          <span v-if="item.nextActionDate" class="sales-muted">{{ due(item.nextActionDate) }}</span>
        </NuxtLink>
      </section>
    </div>
  </article>
</template>

<style scoped>
.opportunities{padding:12px 14px;min-width:0}
header,.filters,.views,.views button,th button,.contact,h3{display:flex;align-items:center;gap:6px}
header{flex-wrap:wrap;gap:12px 16px;margin-bottom:16px}
.views{background:var(--light-fill);border-radius:7px;border:1px solid var(--edge);gap:0;padding:2px}
.views button{padding:4px 9px;border-radius:5px;border:1px solid transparent;font-size:12px;line-height:16px;color:var(--secondary)}
.views button[aria-pressed=true]{background:var(--portal-surface);border-color:var(--edge);box-shadow:0 1px 3px #16283a08;color:var(--ink)}
.filters{margin-left:auto}
.search{width:190px;color:var(--secondary);font-weight:400}
.search:focus-within{border-color:var(--portal-focus)}
.search input{font-size:12px;outline:0!important;width:100%;min-width:0;font-weight:400;color:var(--ink)}
.reset{padding-inline:8px;color:var(--secondary)}
.export,.sales-empty p{margin-bottom:12px}
table{width:100%;border-collapse:separate;border-spacing:0;font-size:13px;text-align:left}
th,td{padding:10px 12px;overflow-wrap:anywhere;max-width:215px}
th{padding-block:8px;white-space:nowrap;font-weight:400;color:var(--secondary);background:var(--light-fill)}
th:first-child{border-radius:5px 0 0 5px}
th:last-child{border-radius:0 5px 5px 0}
th:first-child,td:first-child{width:32px;padding-right:0}
th button{color:inherit}
th button .iconify{height:13px;width:13px}
td{height:46px;border-bottom:1px solid color-mix(in srgb,var(--edge) 60%,transparent)}
tr:last-child td{border-bottom:0}
td a,.amount{font-weight:600}
td a:hover{text-decoration:underline}
tbody tr:hover{background:var(--light-fill)}
input[type=checkbox]{appearance:none;width:16px;height:16px;display:block;border-radius:4px;border:1px solid var(--edge);background:var(--portal-surface);box-shadow:0 1px 3px #0f172a08;cursor:pointer}
input[type=checkbox]:is(:checked,:indeterminate){background:var(--active-bar);border-color:var(--active-bar);display:grid;place-items:center}
input[type=checkbox]:checked:after{content:'';width:5px;height:9px;border:solid white;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-1px,-1px)}
input[type=checkbox]:indeterminate:after{content:'';width:8px;height:2px;background:white}
.contact{gap:8px}
.avatar{display:grid;place-items:center;border-radius:50%;width:23px;height:23px;flex-shrink:0;font-size:9px;font-weight:600;background:#dfebf6;color:#163954}
.tone-1{color:#147456;background:#d9f3e8}
.tone-2{color:#975511;background:#ffecd1}
.tone-3{color:#2e67ab;background:#dfecff}
.badge{display:inline-block;font-size:12px;line-height:1.4;padding:2px 7px;border-radius:5px;color:var(--portal-info);border:1px solid color-mix(in srgb,currentColor 65%,transparent);font-weight:500;white-space:nowrap}
.won{color:var(--chip)}.lost{color:var(--portal-danger)}.negotiation{color:var(--portal-warning)}.network{color:var(--secondary)}
.board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(210px,1fr);gap:10px;overflow-x:auto;padding-bottom:8px}
.board section{background:var(--light-fill);border-radius:7px;padding:10px;min-width:0}
.board h3{justify-content:space-between;font-size:12px}
.board a{display:grid;gap:4px;margin-top:10px;padding:12px;overflow-wrap:anywhere}
.board a:hover{border-color:var(--portal-subtle)}
.board strong{font-weight:600}
@container(max-width:930px){
  .filters{margin-left:0;flex:1}
  .search{flex:1;min-width:135px}
  th,td{padding-inline:7px;font-size:12px}
  td:nth-child(4),th:nth-child(4){display:none}
}
@container(max-width:700px){
  .opportunities{padding:12px}
  header{justify-content:space-between}
  .filters{flex-basis:100%}
  table,tbody{display:block}
  thead tr{display:flex;align-items:center}
  th{display:none}
  th:first-child,th:nth-child(5){display:block;background:transparent}
  th:nth-child(5){margin-left:auto}
  tbody tr{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:6px;align-items:center;padding:12px 0;border-top:1px solid var(--edge)}
  td,td:first-child{width:auto;height:auto;max-width:none;padding:0;border:none}
  td:first-child{grid-row:1;grid-column:1}
  td:nth-child(2){grid-row:1;grid-column:2;font-size:13px}
  td:nth-child(3){grid-column:2;grid-row:2}
  td:nth-child(5){grid-column:3;grid-row:1;text-align:right}
  td:nth-child(6){grid-column:2;grid-row:3;color:var(--secondary)}
  td:nth-child(7){grid-column:3;grid-row:2;text-align:right}
}
@container(max-width:405px){
  .filters{display:grid;grid-template-columns:1fr auto}
  .search{grid-column:1/-1;width:100%}
  .views button{padding-inline:6px}
  .board{grid-auto-columns:85%}
}
</style>

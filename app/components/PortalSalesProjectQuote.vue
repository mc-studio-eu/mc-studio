<script setup lang="ts">
import { salesDate, salesMoney } from '~/utils/portalSales'

const props = defineProps<{ projectId: string; quoteId: string }>()
const { data: quote, error, refresh } = useFetch('/api/portal/admin/sales-quote', {
  query: { projectId: props.projectId, quoteId: props.quoteId },
  server: false
})
</script>

<template>
  <article class="admin-card">
    <NuxtLink :to="{query: { tab: 'sales' }}">← Suivi commercial</NuxtLink>
    <p v-if="error" role="alert">Impossible d’ouvrir ce devis. <button class="quiet-button" @click="refresh()">Réessayer</button></p>
    <template v-else-if="quote">
      <h2>{{ quote.reference }} · {{ quote.title }}</h2>
      <p>{{ salesMoney(quote.amountCents) }} · {{ quote.signedAt ? 'Signé le ' + new Date(quote.signedAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : 'Valable jusqu’au ' + salesDate(quote.expiresAt) }}</p>
      <p class="terms">{{ quote.content }}</p>
    </template>
    <p v-else role="status">Chargement du devis…</p>
  </article>
</template>

<style scoped>
article{display:grid;gap:12px;overflow-wrap:anywhere}
a:hover{text-decoration:underline}
.terms{white-space:pre-wrap;line-height:1.6;border-top:1px solid var(--portal-line);padding-top:16px}
</style>

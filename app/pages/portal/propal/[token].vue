<script setup lang="ts">
import { proposalFigmaUrls } from '#shared/portal-proposal'

definePageMeta({ layout: false, key: route => route.path })
const route = useRoute()
const token = String(route.params.token || '')
const { data, error, status } = await useFetch<{ title: string; url: string }>(`/api/portal/proposal/public/${encodeURIComponent(token)}`)
const urls = computed(() => proposalFigmaUrls(data.value?.url))
const unavailable = computed(() => error.value?.statusCode === 404 || (!error.value && status.value === 'success' && !urls.value))
if (import.meta.server && error.value) {
 const event = useRequestEvent()
 if (event) setResponseStatus(event, error.value.statusCode === 404 ? 404 : 503)
}
useHead(() => ({
 title: data.value?.title ? `${data.value.title} · MC Studio` : 'Document partagé · MC Studio',
 meta: [{ name: 'robots', content: 'noindex,nofollow' }, { name: 'referrer', content: 'no-referrer' }],
}))
</script>

<template>
 <main class="public-proposal">
  <template v-if="data && urls && !error">
   <header :class="{ 'centered-title': data.title === 'Proposition Commerciale : Maatch' }">
    <div class="public-proposal-heading">
     <PortalBrand />
     <h1>{{ data.title }}</h1>
    </div>
    <a class="figma-link" :href="urls.url" target="_blank" rel="noopener noreferrer"><UIcon name="i-tabler-external-link"/>Ouvrir dans Figma</a>
   </header>
   <div class="public-proposal-viewer"><iframe :key="urls.embedUrl" :src="urls.embedUrl" :title="data.title + ' — aperçu Figma'" allow="fullscreen" allowfullscreen referrerpolicy="no-referrer"/></div>
   <p class="public-proposal-note">Si l’aperçu ne s’affiche pas, ouvrez le document dans Figma. Le fichier doit être accessible en lecture par lien.</p>
  </template>
  <div v-else-if="error || unavailable" class="public-proposal-message" role="alert">
   <h1>{{ unavailable ? 'Document indisponible' : 'Chargement impossible' }}</h1>
   <p>{{ unavailable ? 'Ce lien est invalide ou le document a été retiré. Demandez un nouveau lien à MC Studio.' : 'Le document ne peut pas être chargé pour le moment. Réessayez dans quelques instants.' }}</p>
  </div>
  <p v-else role="status">Chargement du document…</p>
 </main>
</template>

<style scoped>
.public-proposal{min-height:100vh;min-height:100dvh;background:var(--portal-bg);color:var(--portal-text);padding:clamp(16px,3vw,40px);font-family:Inter,Arial,sans-serif;box-sizing:border-box}.public-proposal header{display:flex;align-items:center;justify-content:space-between;gap:20px;margin:0 auto 20px;max-width:1600px}.public-proposal h1{font-family:inherit;font-weight:600;letter-spacing:-.035em;font-size:clamp(22px,3vw,32px);line-height:1.3;margin:0;color:var(--portal-text);background:none;-webkit-text-fill-color:currentColor;overflow-wrap:anywhere}.public-proposal .figma-link{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;gap:8px;border:1px solid var(--portal-line);border-radius:8px;padding:10px 14px;font-size:12px;font-weight:600;color:var(--portal-text);text-decoration:none}.public-proposal a:focus-visible{outline:2px solid var(--portal-accent);outline-offset:3px}.public-proposal-viewer{height:calc(100dvh - 180px);min-height:400px;max-width:1600px;margin:auto;overflow:hidden;border:1px solid var(--portal-line);border-radius:12px;background:var(--portal-surface)}.public-proposal iframe{display:block;width:100%;height:100%;border:0}.public-proposal-note{max-width:1600px;margin:12px auto 0;font-size:12px;line-height:1.6;color:var(--portal-muted)}.public-proposal-message{max-width:640px;margin:12vh auto}.public-proposal-message p{font-size:14px;line-height:1.7;color:var(--portal-muted);margin-top:16px}@media(max-width:680px){.public-proposal header{align-items:flex-start;flex-direction:column;gap:14px}.public-proposal-viewer{height:65vh;min-height:400px}}
.public-proposal-heading {
 display: flex;
 flex-wrap: wrap;
 align-items: center;
 gap: 12px 24px;
 min-width: 0;
}
.public-proposal-heading :deep(.portal-brand img) { width: 112px; }
@media (max-width: 680px) {
 .public-proposal-heading { flex-direction: column; align-items: flex-start; }
}
.public-proposal header.centered-title {
 display: grid;
 grid-template-columns: minmax(0, 1fr) fit-content(52%) minmax(0, 1fr);
 grid-template-areas: "brand title action";
 align-items: center;
}
.centered-title .public-proposal-heading { display: contents; }
.centered-title .portal-brand { grid-area: brand; justify-self: start; }
.centered-title h1 { grid-area: title; text-align: center; }
.centered-title .figma-link { grid-area: action; justify-self: end; }
@media (max-width: 760px) {
 .public-proposal header.centered-title {
  grid-template-columns: 1fr auto;
  grid-template-areas: "brand action" "title title";
 }
}
</style>

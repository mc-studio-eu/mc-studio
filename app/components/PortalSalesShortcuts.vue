<script setup lang="ts">
import { adminMenu, type AdminMenuId } from '#shared/portal-admin-menu'

const props = defineProps<{ hiddenPages: AdminMenuId[] }>()
const emit = defineEmits<{ navigate: [id: AdminMenuId] }>()
const query = ref('')
const open = ref(false)
const results = computed(() => adminMenu.filter(page => !props.hiddenPages.includes(page.id)
  && page.label.toLocaleLowerCase('fr').includes(query.value.toLocaleLowerCase('fr').trim())))
function close(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false
}
function go(id?: AdminMenuId) {
  if (!id) return
  open.value = false
  query.value = ''
  emit('navigate', id)
}
</script>

<template>
  <div class="shortcuts">
    <div class="finder" @focusout="close" @keydown.esc="open = false">
      <UIcon name="i-tabler-search" />
      <input v-model="query" aria-label="Rechercher une page" placeholder="Rechercher une page…"
        type="search" @focus="open = true" @input="open = true" @keydown.enter.prevent="go(results[0]?.id)" />
      <div v-if="open" class="results">
        <button v-for="page in results" :key="page.id" type="button" @mousedown.prevent @click="go(page.id)">
          <UIcon :name="page.icon" />{{ page.label }}
        </button>
        <span v-if="!results.length">Aucune page trouvée</span>
      </div>
    </div>
    <button type="button" aria-label="Notifications" title="Notifications" @click="go('notifications')"><UIcon name="i-tabler-mail" /></button>
    <NuxtLink :to="{query: { tab: 'commercial', opportunityId: 'new' }}" aria-label="Nouvelle opportunité" title="Nouvelle opportunité">
      <UIcon name="i-tabler-square-plus" />
    </NuxtLink>
  </div>
</template>

<style scoped>
.shortcuts,.finder,.shortcuts button,.shortcuts a{display:flex;align-items:center;gap:8px;color:var(--portal-text)}
.shortcuts{border-right:1px solid var(--portal-line);padding-right:12px}
.finder,.shortcuts>button,.shortcuts a,.results{border:1px solid var(--portal-line);box-shadow:0 1px 3px #10182808;border-radius:6px;background:var(--portal-surface)}
.finder,.shortcuts>button,.shortcuts a{height:36px;padding:0 9px;font-size:13px}
.finder{position:relative;width:215px}
.finder input{min-width:0;width:100%;outline:0!important}
.finder:focus-within{border-color:var(--portal-focus)}
.results{position:absolute;z-index:4;top:calc(100% + 6px);left:0;padding:5px;width:240px;max-height:50vh;overflow:auto;box-shadow:var(--portal-shadow)}
.results button,.results>span{width:100%;padding:8px;border-radius:4px}
.shortcuts button:hover,.shortcuts a:hover{background:var(--portal-raised)}
@media(max-width:1240px){.finder{display:none}}
@media(max-width:820px) and (min-width:701px){.shortcuts{display:none}}
@media(max-width:420px){.shortcuts{border:0;padding:0}.shortcuts>button,.shortcuts a{padding:0 6px}}
</style>

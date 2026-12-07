<script setup lang="ts">
import { proposalFigmaUrls, type PortalProposal } from '#shared/portal-proposal'
import { portalDate } from '~/types/portal'

const props = defineProps<{ projectId: string; documentId?: string; admin?: boolean }>()
const emit = defineEmits<{ changed: []; loaded: [projectId:string, documents:PortalProposal[]]; select:[id:string|undefined] }>()
const documents = ref<PortalProposal[]>([])
const selectedId = ref('')
const selected = computed(() => documents.value.find(doc => doc.id === selectedId.value))
const urls = computed(() => proposalFigmaUrls(selected.value?.url))
const draft = ref<{ id: string; title: string; url: string; revision: number } | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)
const addButton = ref<HTMLButtonElement|null>(null)
const loading = ref(true), busy = ref(false), canEdit = ref(false)
const error = ref(''), success = ref('')
const shareBusy = ref(false)
const shareUrl = ref('')
const shareInput = ref<HTMLInputElement|null>(null)
let shareSequence = 0
const projectName = ref('')
const removeTarget = ref<PortalProposal|null>(null)
const removeDialog = ref<HTMLDialogElement|null>(null)
const removeCancel = ref<HTMLButtonElement|null>(null)
let removeTrigger: HTMLElement|null = null
let sequence = 0
onBeforeUnmount(() => { sequence++; shareSequence++ })
function resetShare() { shareSequence++; shareBusy.value = false; shareUrl.value = ''; success.value = '' }
watch(selectedId, resetShare, { flush: 'sync' })

async function copyPublicLink() {
 const proposal = selected.value
 if (!proposal || !props.admin || !canEdit.value || busy.value || shareBusy.value) return
 const current = ++shareSequence, projectId = props.projectId, id = proposal.id
 const isCurrent = () => current === shareSequence && projectId === props.projectId && id === selectedId.value
 shareBusy.value = true; error.value = ''; success.value = ''; shareUrl.value = ''
 try {
  const data = await $fetch<{ url: string }>('/api/portal/proposal/share', { method: 'POST', body: { projectId, id } })
  if (!isCurrent()) return
  shareUrl.value = data.url
  let copied = false
  try { await navigator.clipboard.writeText(data.url); copied = true } catch { /* The selectable field below also works without clipboard permission. */ }
  if (!isCurrent()) return
  if (!copied) {
   await nextTick()
   if (!isCurrent()) return
   shareInput.value?.focus(); shareInput.value?.select()
   try { copied = document.execCommand('copy') } catch { /* Keep the link selected for manual copying. */ }
  }
  success.value = copied ? 'Lien public copié.' : 'Le lien est prêt. Copiez le lien sélectionné ci-dessous.'
 } catch (e: any) {
  if (isCurrent()) error.value = e?.data?.statusMessage || 'Impossible de créer le lien public.'
 } finally { if (isCurrent()) shareBusy.value = false }
}

async function load() {
 const current = ++sequence, projectId = props.projectId
 documents.value = []
 resetShare()
 selectedId.value = ''
 draft.value = null
 removeDialog.value?.close(); removeTarget.value=null
 canEdit.value = false
 busy.value = false
 success.value = ''
 error.value = ''
 loading.value = true
 try {
  const data = await $fetch<{ proposals: PortalProposal[]; canEdit: boolean; project:{name:string} }>('/api/portal/proposal', { query: { projectId } })
  if (current !== sequence) return
  documents.value = data.proposals
  selectedId.value = props.documentId || data.proposals[0]?.id || ''
  projectName.value=data.project.name
  if(props.documentId && !data.proposals.some(doc=>doc.id===props.documentId)) error.value='Ce document n’est plus disponible dans ce projet.'
  canEdit.value = data.canEdit
  emit('loaded',projectId,data.proposals)
 } catch (e: any) {
  if (current === sequence) error.value = e?.data?.statusMessage || 'Impossible de charger les documents.'
 } finally {
  if (current === sequence) loading.value = false
 }
}
watch(() => props.projectId, load, { immediate: true })
watch(()=>props.documentId,id=>{if(!loading.value){selectedId.value=id || documents.value[0]?.id || '';error.value=id&&!documents.value.some(doc=>doc.id===id)?'Ce document n’est plus disponible dans ce projet.':''}})
function selectDocument(id:string){selectedId.value=id;error.value='';success.value='';emit('select',id)}
async function confirmRemove(doc:PortalProposal){removeTrigger=document.activeElement as HTMLElement|null;removeTarget.value=doc;await nextTick();removeDialog.value?.showModal();removeCancel.value?.focus()}
function closeRemove(){removeDialog.value?.close();removeTarget.value=null;removeTrigger?.focus()}
async function remove(){
 const target=removeTarget.value,current=sequence,projectId=props.projectId
 if(!target || !props.admin || !canEdit.value || busy.value)return
 busy.value=true;error.value=''
 try{
  await $fetch('/api/portal/proposal',{method:'DELETE',body:{projectId,id:target.id,revision:target.revision}})
  if(current!==sequence)return
  documents.value=documents.value.filter(doc=>doc.id!==target.id)
  selectedId.value=documents.value[0]?.id || ''
  closeRemove();success.value='Document retiré du portail.'
  emit('select',selectedId.value || undefined)
  emit('loaded',projectId,documents.value);emit('changed')
  await nextTick();if(current===sequence)addButton.value?.focus()
 }catch(e:any){if(current===sequence){closeRemove();error.value=e?.data?.statusMessage || 'Impossible de retirer ce document.'}}
 finally{if(current===sequence)busy.value=false}
}

async function edit(doc?: PortalProposal) {
 draft.value = doc ? { ...doc } : { id: crypto.randomUUID(), title: '', url: '', revision: 0 }
 success.value = ''
 error.value = ''
 await nextTick()
 titleInput.value?.focus()
}

async function save() {
 const form = draft.value
 if (!props.admin || !canEdit.value || busy.value || !form) return
 if (!form.title.trim()) { error.value = 'Saisissez un titre.'; return }
 if (!proposalFigmaUrls(form.url)) { error.value = 'Ajoutez un lien HTTPS de fichier Figma valide.'; return }
 const current = sequence
 busy.value = true
 error.value = ''
 try {
  const { proposal } = await $fetch<{ proposal: PortalProposal }>('/api/portal/proposal', {
   method: 'PUT', body: { ...form, title: form.title.trim(), projectId: props.projectId }
  })
  if (current !== sequence) return
  const index = documents.value.findIndex(doc => doc.id === proposal.id)
  if (index < 0) documents.value.push(proposal)
  else documents.value.splice(index, 1, proposal)
  selectedId.value = proposal.id
  draft.value = null
  success.value = 'Document enregistré.'
  emit('loaded',props.projectId,documents.value)
  emit('select',proposal.id)
  emit('changed')
 } catch (e: any) {
  if (current === sequence) error.value = e?.data?.statusMessage || 'Enregistrement impossible.'
 } finally {
  if (current === sequence) busy.value = false
 }
}
</script>

<template>
 <section class="pp">
  <header class="pp-heading">
   <div><h2>Propal / Annexe</h2><p>{{ admin ? 'Partagez vos propositions et annexes Figma avec votre client.' : 'Retrouvez les propositions et annexes de votre projet.' }}</p></div>
   <button ref="addButton" v-if="admin && canEdit && !draft" type="button" class="pp-primary" @click="edit()"><UIcon name="i-tabler-plus"/>Ajouter un document</button>
  </header>
  <p v-if="error" class="pp-error" role="alert">{{ error }} <button type="button" class="pp-secondary" :disabled="busy" @click="load">Actualiser</button></p>
  <button v-if="error && !selected && documents.length" type="button" class="pp-secondary" @click="selectDocument(documents[0]!.id)">Voir les documents disponibles</button>
  <p v-if="success" class="pp-success" role="status">{{ success }}</p>
  <p v-if="loading" role="status">Chargement des documents…</p>
  <form v-else-if="draft" class="pp-panel pp-editor" @submit.prevent="save">
   <label>Titre<input ref="titleInput" v-model="draft.title" required maxlength="160" placeholder="Ex. Annexe technique" :disabled="busy"></label>
   <label>Lien Figma<input v-model="draft.url" type="url" required maxlength="2000" placeholder="https://www.figma.com/design/…" :disabled="busy"><small>Pour le lien public, autorisez la lecture du fichier Figma à toute personne disposant du lien.</small></label>
   <div class="pp-actions"><button type="button" class="pp-secondary" :disabled="busy" @click="draft=null;error=''">Annuler</button><button type="submit" class="pp-primary" :disabled="busy">{{ busy ? 'Enregistrement…' : 'Enregistrer' }}</button></div>
  </form>
  <template v-else-if="selected && urls">
   <div v-if="documents.length > 1" class="pp-documents" role="group" aria-label="Documents du projet">
    <button v-for="doc in documents" :key="doc.id" type="button" :aria-pressed="selectedId === doc.id" @click="selectDocument(doc.id)">
     <UIcon name="i-tabler-file-description"/><span>{{ doc.title }}</span>
    </button>
   </div>
   <div class="pp-viewer-heading">
    <div><h3>{{ selected.title }}</h3><span>Mis à jour le {{ portalDate(selected.updatedAt) }}</span></div>
    <div class="pp-tools">
     <button v-if="admin && canEdit" type="button" class="pp-secondary" :disabled="busy || shareBusy" @click="copyPublicLink"><UIcon name="i-tabler-link"/>{{ shareBusy ? 'Préparation…' : 'Copier le lien public' }}</button>
     <button v-if="admin && canEdit" type="button" class="pp-secondary" @click="edit(selected)"><UIcon name="i-tabler-pencil"/>Modifier</button>
     <button v-if="admin && canEdit" type="button" class="pp-secondary pp-remove" :disabled="busy" @click="confirmRemove(selected)"><UIcon name="i-tabler-trash"/>Retirer du portail</button>
     <a :href="urls.url" target="_blank" rel="noopener noreferrer"><UIcon name="i-tabler-external-link"/>Ouvrir dans Figma</a>
    </div>
   </div>
   <div v-if="admin && canEdit && shareUrl" class="pp-share">
    <label>Lien public<input ref="shareInput" :value="shareUrl" readonly @focus="($event.target as HTMLInputElement).select()"></label>
    <p class="pp-note">Toute personne disposant de ce lien peut consulter ce document. Le fichier Figma doit aussi être accessible en lecture par lien.</p>
   </div>
   <div class="pp-viewer"><iframe :key="urls.embedUrl" :src="urls.embedUrl" :title="selected.title + ' — aperçu Figma'" allow="fullscreen" allowfullscreen referrerpolicy="no-referrer"/></div>
   <p class="pp-note">Si l’aperçu ne s’affiche pas, vérifiez que vous avez accès au document dans Figma.</p>
  </template>
  <div v-else-if="!error" class="pp-panel pp-empty"><UIcon name="i-tabler-file-description"/><h3>Aucun document pour le moment</h3><p>{{ admin ? 'Ajoutez votre première proposition ou annexe Figma.' : 'Les documents apparaîtront ici lorsque MC Studio les partagera.' }}</p></div>
  <dialog ref="removeDialog" class="pp-remove-dialog" aria-labelledby="proposal-remove-title" @cancel.prevent="!busy && closeRemove()" @click.self="!busy && closeRemove()">
   <h3 id="proposal-remove-title">Retirer ce document du portail ?</h3>
   <p><strong>{{ removeTarget?.title }}</strong> · Projet <strong>{{ projectName }}</strong></p>
   <p>Le client ne pourra plus consulter ce document dans le portail. Le fichier Figma est conservé.</p>
   <div class="pp-actions"><button ref="removeCancel" type="button" class="pp-secondary" :disabled="busy" @click="closeRemove">Annuler</button><button type="button" class="pp-primary" :disabled="busy" @click="remove">{{ busy ? 'Retrait…' : 'Confirmer le retrait' }}</button></div>
  </dialog>
 </section>
</template>

<style scoped>
.pp{color:var(--portal-text);min-width:0}.pp-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin-bottom:24px}.pp h2{font-size:20px;font-weight:600;margin:0 0 8px}.pp-heading p,.pp-note,.pp-empty p{font-size:13px;color:var(--portal-muted);line-height:1.6;margin:0}.pp-primary,.pp-secondary,.pp-viewer-heading a{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:8px;padding:10px 14px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none}.pp-primary{background:var(--portal-accent);color:var(--portal-accent-ink);border:1px solid var(--portal-accent)}.pp-secondary{background:var(--portal-surface);color:var(--portal-text);border:1px solid var(--portal-line)}.pp button:disabled{opacity:.55;cursor:wait}.pp button:focus-visible,.pp a:focus-visible,.pp input:focus-visible{outline:2px solid var(--portal-accent);outline-offset:3px}.pp-panel{padding:24px;border:1px solid var(--portal-line);background:var(--portal-surface);border-radius:12px}.pp-editor{margin-bottom:24px}.pp-editor label{display:grid;gap:9px;font-size:13px;font-weight:600}.pp-editor input{width:100%;box-sizing:border-box;border:1px solid var(--portal-line);background:var(--portal-control);color:var(--portal-text);border-radius:8px;padding:12px;font:inherit;font-weight:400}.pp-editor small{color:var(--portal-muted);font-size:12px;font-weight:400}.pp-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}.pp-error,.pp-success{padding:12px 16px;border-radius:8px;font-size:13px;line-height:1.6;margin:0 0 20px}.pp-error{background:var(--portal-danger-soft);color:var(--portal-danger)}.pp-success{background:var(--portal-success-soft);color:var(--portal-success)}.pp-error button{margin-left:10px}.pp-viewer-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;color:var(--portal-muted);margin-bottom:12px}.pp-viewer-heading a{margin-left:auto;color:var(--portal-text);border:1px solid var(--portal-line)}.pp-viewer{height:clamp(480px,75vh,1000px);overflow:hidden;border:1px solid var(--portal-line);border-radius:12px;background:var(--portal-surface)}.pp-viewer iframe{width:100%;height:100%;border:0;display:block}.pp-note{margin-top:12px}.pp-empty{text-align:center;padding:50px 24px}.pp-empty>.iconify{font-size:28px;color:var(--portal-muted)}.pp-empty h3{font-size:15px;font-weight:600;margin:16px 0 10px}@media(max-width:680px){.pp-heading{flex-direction:column}.pp-heading>.pp-primary{width:100%}.pp-panel{padding:18px}.pp-viewer{height:65vh;min-height:400px}.pp-viewer-heading{align-items:flex-start;flex-direction:column}.pp-viewer-heading a{margin-left:0}}
.pp-documents,.pp-tools{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.pp-documents{margin:0 0 20px}
.pp-documents button{display:inline-flex;align-items:center;gap:8px;max-width:100%;border:1px solid var(--portal-line);border-radius:8px;background:var(--portal-surface);color:var(--portal-text);padding:10px 14px;text-align:left;cursor:pointer}
.pp-documents button[aria-pressed=true]{border-color:var(--portal-accent);color:var(--portal-accent)}
.pp-documents button span,.pp-viewer-heading h3{overflow-wrap:anywhere}
.pp-viewer-heading h3{font-size:16px;color:var(--portal-text);margin:0 0 4px}
.pp-editor label + label{margin-top:16px}
.pp-share{margin-bottom:16px}.pp-share label{display:grid;gap:8px;font-size:12px;color:var(--portal-muted)}.pp-share input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--portal-line);border-radius:8px;background:var(--portal-control);color:var(--portal-text);font:inherit}
.pp-remove{color:var(--portal-danger)}.pp-remove-dialog{border:1px solid var(--portal-line);border-radius:12px;background:var(--portal-surface);color:var(--portal-text);padding:24px;max-width:480px;width:calc(100% - 32px)}.pp-remove-dialog::backdrop{background:#0009}.pp-remove-dialog h3{font-size:18px;margin-bottom:16px}.pp-remove-dialog p{font-size:13px;line-height:1.6;margin:12px 0;overflow-wrap:anywhere}
</style>

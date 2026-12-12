<script setup lang="ts">
type Recipient = { id: string; name: string; email: string }
type EmailPreview = {
  recipients: Recipient[]
  subject: string
  message: string
  link: string
  emailReady: boolean
}
type EmailRequest = {
  projectId: string
  tab: string
  recipientId: string
  email: string
  subject: string
  message: string
  link: string
  requestId: string
}

const props = defineProps<{ projectId: string; projectName: string; tab: string }>()
const dialog = ref<HTMLDialogElement>()
const preview = ref<EmailPreview>()
const recipientId = ref('')
const message = ref('')
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const result = ref('')
const attemptedRequest = ref<EmailRequest>()
const outdated = ref(false)
const titleId = useId()
const descriptionId = useId()
const recipientFieldId = useId()
const messageFieldId = useId()
const messageHelpId = useId()
let generation = 0
let requestId = ''
let context = { projectId: '', tab: '' }

const recipient = computed(() => preview.value?.recipients.find(item => item.id === recipientId.value))
const canSend = computed(() => !outdated.value && !!preview.value?.emailReady && !!recipient.value &&
  !!message.value.trim() && message.value.length <= 2000 && !loading.value && !busy.value)

function errorMessage(cause: unknown, fallback: string) {
  const failure = cause as { data?: { statusMessage?: string; message?: string; data?: { message?: string } } }
  return failure?.data?.data?.message || failure?.data?.statusMessage || failure?.data?.message || fallback
}

async function loadPreview() {
  const currentGeneration = ++generation
  const query = { ...context }
  loading.value = true
  preview.value = undefined
  recipientId.value = ''
  message.value = ''
  error.value = ''
  try {
    const response = await $fetch<EmailPreview>('/api/portal/notifications/project-email', { query })
    if (currentGeneration !== generation) return
    preview.value = response
    message.value = response.message
    recipientId.value = response.recipients.length === 1 ? response.recipients[0]!.id : ''
  } catch (cause) {
    if (currentGeneration === generation) error.value = errorMessage(cause, 'Impossible de préparer l’e-mail. Réessayez.')
  } finally {
    if (currentGeneration === generation) loading.value = false
  }
}

function open() {
  if (busy.value || !props.projectId || dialog.value?.open) return
  context = { projectId: props.projectId, tab: props.tab }
  requestId = crypto.randomUUID()
  result.value = ''
  dialog.value?.showModal()
  void loadPreview()
}

function reset() {
  generation++
  dialog.value?.close()
  preview.value = undefined
  recipientId.value = ''
  message.value = ''
  loading.value = false
  busy.value = false
  error.value = ''
  requestId = ''
  attemptedRequest.value = undefined
  outdated.value = false
}

function close() {
  if (!busy.value) reset()
}

async function send() {
  if (!canSend.value || !preview.value || !recipient.value) return
  const currentGeneration = generation
  const target = recipient.value
  const body = attemptedRequest.value || {
    ...context,
    recipientId: target.id,
    email: target.email,
    subject: preview.value.subject,
    message: message.value.trim(),
    link: preview.value.link,
    requestId,
  }
  attemptedRequest.value = body
  busy.value = true
  error.value = ''
  try {
    const response = await $fetch<{ sent: boolean }>('/api/portal/notifications/project-email', { method: 'POST', body })
    if (currentGeneration !== generation) return
    if (!response.sent) throw new Error('Email not sent')
    reset()
    result.value = `E-mail envoyé à ${target.name || target.email}.`
  } catch (cause) {
    if (currentGeneration !== generation) return
    outdated.value = (cause as { status?: number })?.status === 409
    error.value = errorMessage(cause, 'Impossible de confirmer l’envoi. Réessayez avec les mêmes informations pour éviter un doublon.')
  } finally {
    if (currentGeneration === generation) busy.value = false
  }
}

watch(() => [props.projectId, props.tab], () => {
  reset()
  result.value = ''
}, { flush: 'sync' })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <div class="project-email">
    <p>Les modifications n’envoient pas d’e-mail au client.</p>
    <button type="button" class="prepare-button" :disabled="busy || !projectId" aria-haspopup="dialog" @click="open">
      <UIcon name="i-tabler-mail" aria-hidden="true" /> Prévenir le client
    </button>
    <p v-if="result" class="send-result" role="status">{{ result }}</p>
    <dialog ref="dialog" class="email-dialog" :aria-labelledby="titleId" :aria-describedby="descriptionId" @cancel.prevent="close">
      <form :aria-busy="loading || busy" @submit.prevent="send">
        <h2 :id="titleId">Prévenir le client</h2>
        <p :id="descriptionId">Envoyez un e-mail pour inviter le client à consulter cette rubrique du projet « {{ projectName }} ».</p>
        <p v-if="loading" role="status">Préparation de l’e-mail…</p>
        <template v-else-if="preview">
          <p v-if="!preview.emailReady" class="preview-notice" role="status">L’envoi d’e-mails est indisponible pour le moment.</p>
          <p v-if="!preview.recipients.length" class="preview-notice" role="status">Aucun membre actif de ce projet n’a les notifications par e-mail activées.</p>
          <template v-else>
            <div class="email-field">
              <label :for="recipientFieldId">Destinataire</label>
              <select :id="recipientFieldId" v-model="recipientId" :disabled="busy || !!attemptedRequest" required>
                <option value="" disabled>Choisir une personne…</option>
                <option v-for="item in preview.recipients" :key="item.id" :value="item.id">{{ item.name ? `${item.name} · ${item.email}` : item.email }}</option>
              </select>
            </div>
            <dl class="email-subject"><dt>Objet</dt><dd>{{ preview.subject }}</dd></dl>
            <div class="email-field">
              <label :for="messageFieldId">Message</label>
              <textarea :id="messageFieldId" v-model="message" :disabled="busy || !!attemptedRequest" :aria-describedby="messageHelpId" maxlength="2000" rows="6" required />
              <p :id="messageHelpId" class="message-help">{{ message.length }} / 2 000 caractères · Le lien ci-dessous sera ajouté à l’e-mail.</p>
            </div>
            <div class="email-link"><span>Lien vers la rubrique</span><p>{{ preview.link }}</p></div>
          </template>
        </template>
        <p v-if="error" role="alert" class="error-message">{{ error }}</p>
        <p v-if="error && attemptedRequest && !outdated">Pour modifier l’e-mail, annulez et préparez-en un nouveau.</p>
        <footer>
          <button type="button" :disabled="busy" autofocus @click="close">Annuler</button>
          <button v-if="!loading && !preview" type="button" :disabled="busy" @click="loadPreview">Réessayer</button>
          <button type="submit" class="send-button" :disabled="!canSend">{{ busy ? 'Envoi en cours…' : 'Envoyer l’e-mail' }}</button>
        </footer>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.project-email{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:-2px 0 20px;color:var(--portal-text,#eee)}
p{margin:0;color:var(--portal-muted,#999);font-size:13px;line-height:1.6}
button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 14px;border:1px solid var(--portal-line,#444);border-radius:8px;background:var(--portal-raised,#252525);color:inherit;font:inherit;font-size:13px;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--portal-accent,#d4ad5b);outline-offset:3px}
.prepare-button{background:transparent}
.send-result{flex-basis:100%;color:var(--portal-success,#76cda6)}
.email-dialog{position:fixed;inset:0;margin:auto;padding:clamp(1rem,3vw,1.5rem);width:min(600px,calc(100% - 24px));max-width:none;max-height:calc(100dvh - 24px);overflow:auto;border:1px solid var(--portal-line,#333);border-radius:var(--portal-radius,8px);background:var(--portal-surface,#191919);color:var(--portal-text,#eee)}
.email-dialog::backdrop{background:rgba(0,0,0,.68)}
form{display:grid;gap:20px;min-width:0}
h2{margin:0;font-size:20px;font-weight:600;line-height:1.4}
.email-field{display:grid;gap:8px;min-width:0}
label,.email-subject dt,.email-link>span{font-size:13px;font-weight:500;line-height:1.5}
select,textarea{display:block;width:100%;min-width:0;min-height:44px;padding:10px 12px;border:1px solid var(--portal-line,#444);border-radius:8px;background:var(--portal-control,#202020);color:var(--portal-text,#eee);font:inherit;font-size:14px;line-height:1.6}
textarea{resize:vertical}
.email-subject{display:grid;gap:8px;margin:0}
.email-subject dd{margin:0;font-size:14px;line-height:1.6;overflow-wrap:anywhere}
.message-help{font-size:12px}
.email-link{display:grid;gap:8px;min-width:0;padding:12px;border:1px solid var(--portal-line,#333);border-radius:8px}
.email-link p{overflow-wrap:anywhere}
.preview-notice{padding:12px;border:1px solid var(--portal-line,#333);border-radius:8px;color:var(--portal-text,#eee)}
.error-message{padding:12px;border:1px solid var(--portal-danger,#ed9393);border-radius:8px;background:var(--portal-danger-soft,#ef44441a);color:var(--portal-danger,#ed9393)}
footer{display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap;padding-top:4px}
.send-button{background:var(--portal-accent,#d4ad5b);border-color:var(--portal-accent,#d4ad5b);color:var(--portal-accent-ink,#171717)}
@media(max-width:500px){.project-email{align-items:flex-start}.email-dialog{padding:20px 16px}select,textarea{font-size:16px}footer{flex-direction:column-reverse}footer button{width:100%}}
</style>

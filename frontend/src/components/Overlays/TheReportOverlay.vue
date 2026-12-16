<template>
  <Overlay :show="overlayStore.showReport" title="Report Issue / Suggestion" @close-dialog="hide">
    <form v-if="!submitSuccess" class="report-form" @submit.prevent="submitReport">
      <!-- Report Type -->
      <div class="form-group">
        <label for="reportType">Type: <span class="required">*</span></label>
        <select id="reportType" v-model="reportType" required>
          <option disabled value="">
            Please select one
          </option>
          <option value="Bug report">
            Bug report
          </option>
          <option value="Feature Request">
            Feature Request
          </option>
          <option value="Question">
            Question
          </option>
        </select>
        <small v-if="attemptedSubmit && !reportType" class="error-message">Type is required.</small>
      </div>

      <!-- Title -->
      <div class="form-group">
        <label for="title">Title: <span class="required">*</span></label>
        <input
          id="title" v-model.trim="title" type="text" required
          minlength="1" placeholder="Short summary of the issue/request">
        <small v-if="attemptedSubmit && !title" class="error-message">Title is required.</small>
      </div>

      <!-- Name -->
      <div class="form-group">
        <label for="name">Your Name: <span class="required">*</span></label>
        <input
          id="name" v-model.trim="name" type="text" required
          minlength="1" placeholder="So we know who to thank/contact">
        <small v-if="attemptedSubmit && !name" class="error-message">Name is required.</small>
      </div>

      <!-- Email -->
      <div class="form-group">
        <label for="email">Your Email: <span class="required">*</span></label>
        <input
          id="email" v-model.trim="email" type="email" required
          placeholder="For potential follow-up questions">
        <small v-if="attemptedSubmit && !isValidEmail" class="error-message">A valid email address is required.</small>
      </div>

      <!-- Report Markdown + Preview -->
      <div class="form-group markdown-group">
        <label for="reportMarkdown">Details (Markdown supported): <span class="required">*</span> ({{ reportMarkdown.length }} / {{ MAX_DISCORD_LENGTH }})</label>
        <div class="markdown-editor">
          <textarea
            id="reportMarkdown"
            v-model="reportMarkdown"
            required
            minlength="1"
            :maxlength="MAX_DISCORD_LENGTH"
            placeholder="Describe the bug, feature, or question in detail. You can use Markdown for formatting."
            rows="8" />
          <!-- eslint-disable-next-line vue/no-v-html --> <!-- markdownPreview is user's own input sanitized by marked -->
          <div class="markdown-preview" v-html="markdownPreview" />
        </div>
        <small v-if="attemptedSubmit && reportMarkdown.length === 0" class="error-message">Details are required.</small>
        <small v-if="reportMarkdown.length > MAX_DISCORD_LENGTH" class="error-message">Details cannot exceed {{ MAX_DISCORD_LENGTH }} characters.</small>
      </div>

      <!-- Attachments: collected when the popup opens, sent only when checked -->
      <fieldset class="attachments">
        <legend>Attach to the report</legend>

        <div class="attachment">
          <input
            id="attachSources" v-model="attachSources" type="checkbox" :disabled="!sources?.files.length"
            @change="touched.sources = true">
          <div class="attachment-text">
            <label for="attachSources">Source code</label>
            <small v-if="!sources" class="collecting"><span class="spinner" aria-hidden="true" />Collecting…</small>
            <small v-else-if="sources.files.length === 0">Not available: no source files found.</small>
            <small v-else>
              {{ sources.origin === 'debug session' ? 'From the running debug session' : 'From the editor' }}:
              {{ sources.files.map(file => file.localUri).join(', ') }} ({{ formatSize(sourcesSize) }})
            </small>
            <details v-if="sources?.files.length">
              <summary>Preview</summary>
              <pre>{{ sourcesPreview }}</pre>
            </details>
          </div>
        </div>

        <div class="attachment">
          <input
            id="attachScreenshot" v-model="attachScreenshot" type="checkbox" :disabled="!screenshot"
            @change="touched.screenshot = true">
          <div class="attachment-text">
            <label for="attachScreenshot">Screenshot of JavaWiz</label>
            <small v-if="screenshotState === 'collecting'" class="collecting"><span class="spinner" aria-hidden="true" />Collecting…</small>
            <small v-else-if="!screenshot">Not available: the screenshot could not be taken.</small>
            <small v-else>The current JavaWiz window, without this popup ({{ formatSize(screenshot.blob.size) }})</small>
          </div>
          <img
            v-if="screenshot" class="thumbnail" :class="{ enlarged: screenshotEnlarged }" :src="screenshot.dataUrl"
            alt="Screenshot of JavaWiz" title="Click to enlarge" @click="screenshotEnlarged = !screenshotEnlarged">
        </div>

        <div class="attachment">
          <input
            id="attachLogs" v-model="attachLogs" type="checkbox" :disabled="logs.length === 0"
            @change="touched.logs = true">
          <div class="attachment-text">
            <label for="attachLogs">Diagnostic logs</label>
            <small>
              Logs of the current JavaWiz session. They contain your Java and operating-system details, your user folder path,
              the beginning of your source code, and text you typed into the console. No environment variables.
            </small>
            <small v-if="logsCollecting" class="collecting"><span class="spinner" aria-hidden="true" />Collecting…</small>
            <ul class="file-list">
              <li v-for="logFile in logs" :key="logFile.fileName">
                <details>
                  <summary>{{ logFile.fileName }} ({{ formatSize(logFile.blob.size) }})</summary>
                  <pre>{{ firstLines(logFile.text) }}</pre>
                </details>
              </li>
            </ul>
            <small v-for="note in logNotes" :key="note">{{ note }}</small>
          </div>
        </div>

        <small class="attachments-note">
          Checked items are sent to the JavaWiz team's Discord channel together with your message. Uncheck anything you do not want to share.
        </small>
      </fieldset>

      <!-- Submission Area -->
      <div class="submission-area">
        <button type="submit" :disabled="isSubmitting || !isFormValid">
          {{ isSubmitting ? 'Submitting...' : 'Submit Report' }}
        </button>
        <small v-if="attemptedSubmit && !isFormValid && !isSubmitting" class="error-message general-error">Please fix the errors above.</small>
        <small v-if="submitError" class="error-message general-error">{{ submitError }}</small>
      </div>
    </form>

    <!-- Success Message -->
    <div v-if="submitSuccess" class="success-message">
      <h3>Thank You!</h3>
      <p>Your report has been submitted successfully.</p>
      <button @click="closeAndReset">
        Close
      </button>
    </div>
  </Overlay>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue'
import {marked} from 'marked'
import {toPng} from 'html-to-image'
import Overlay from '@/components/Overlays/Overlay.vue'
import {useOverlayStore} from '@/store/OverlayStore'
import {useGeneralStore} from '@/store/GeneralStore'
import {ExtensionCommunication} from '@/helpers/ExtensionCommunication'
import {getConsoleText} from '@/helpers/consoleCapture'
import {
  buildDiscordFormData,
  chooseReportSources,
  MAX_DISCORD_ATTACHMENTS,
  MAX_DISCORD_UPLOAD_BYTES,
  type ReportAttachment,
  sourceAttachments,
  totalSize
} from '@/helpers/bugReportAttachments'
import type {DebuggerProtocol} from '@/dto/DebuggerProtocol'

/** A log file to attach, with its text kept for the preview. */
type LogAttachment = ReportAttachment & { readonly text: string }

const overlayStore = useOverlayStore()
const generalStore = useGeneralStore()

// Form State
const reportType = ref<'Bug report' | 'Feature Request' | 'Question' | ''>('');
const title = ref('');
const name = ref('');
const email = ref('');
const reportMarkdown = ref('');

// Attachments, collected each time the popup opens
const sources = ref<{ origin: 'debug session' | 'editor', files: readonly DebuggerProtocol.ClassContent[] }>()
const screenshotState = ref<'collecting' | 'done'>('collecting')
const screenshot = ref<{ dataUrl: string, blob: Blob }>()
const screenshotEnlarged = ref(false)
const logs = ref<LogAttachment[]>([])
const logNotes = ref<string[]>([])
const logsCollecting = ref(false)
const attachSources = ref(false)
const attachScreenshot = ref(false)
const attachLogs = ref(false)
// A checkbox the user changed keeps the user's choice; the others follow the report type and what is available.
const touched = reactive({ sources: false, screenshot: false, logs: false })
// Results of an older opening of the popup are dropped when they arrive after a newer one started.
let collectionRun = 0

// Submission State
const isSubmitting = ref(false);
const submitError = ref<string | null>(null);
const submitSuccess = ref(false);
const attemptedSubmit = ref(false); // Track if submit was clicked, for showing validation errors

// Constants
const MAX_DISCORD_LENGTH = 2000 // even though this is not ref() we can somehow access this from the Vue template ...
const PREVIEW_LINES = 200

// --- Remote Webhook Config ---
const WEBHOOK_EXT_REMOTE_URL = 'https://ssw.jku.at/General/Staff/Weninger/Projects/JavaWiz/bug_reporting.txt'
const webhookExt = ref<string | null>(null)

// --- Computed Properties ---

const markdownPreview = computed(() => {
  // Basic sanitization (consider a more robust sanitizer like DOMPurify in production)
  return marked.parse(reportMarkdown.value, {breaks: true, gfm: true});
});

const isValidEmail = computed(() => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.value);
});

const isFormValid = computed(() => {
  return !!reportType.value &&
    title.value.length > 0 &&
    name.value.length > 0 &&
    isValidEmail.value &&
    reportMarkdown.value.length > 0 &&
    reportMarkdown.value.length <= MAX_DISCORD_LENGTH
});

const sourcesSize = computed(() => sources.value?.files.reduce((sum, file) => sum + new Blob([file.content]).size, 0) ?? 0)

const sourcesPreview = computed(() =>
  firstLines(sources.value?.files.map(file => `===== ${file.localUri} =====\n${file.content}`).join('\n\n') ?? ''))

// --- Methods ---

function hide () {
  // Don't reset form on simple close, only on successful submit or explicit reset
  overlayStore.showReport = false; // Assumes showReport exists in store
}

function resetForm () {
  reportType.value = '';
  title.value = '';
  name.value = '';
  email.value = '';
  reportMarkdown.value = '';
  isSubmitting.value = false;
  submitError.value = null;
  submitSuccess.value = false;
  attemptedSubmit.value = false;
  Object.assign(touched, { sources: false, screenshot: false, logs: false });
  setCheckboxesForType();
}

function closeAndReset () {
  resetForm();
  hide();
}

function formatSize (bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function firstLines (text: string): string {
  const lines = text.split('\n')
  return lines.length > PREVIEW_LINES
    ? lines.slice(0, PREVIEW_LINES).join('\n') + `\n… (${lines.length - PREVIEW_LINES} more lines in the file)`
    : text
}

function textAttachment (fileName: string, text: string): LogAttachment {
  return { fileName, text, blob: new Blob([text], { type: 'text/plain' }) }
}

/**
 * Bug reports attach everything that is available by default; feature requests and questions attach nothing
 * unless the user checks it. Checkboxes the user changed are left alone.
 */
function setCheckboxesForType () {
  const attach = reportType.value === 'Bug report'
  if (!touched.sources) attachSources.value = attach && !!sources.value?.files.length
  if (!touched.screenshot) attachScreenshot.value = attach && !!screenshot.value
  if (!touched.logs) attachLogs.value = attach && logs.value.length > 0
}

/**
 * Collects the source code, the screenshot, and the logs in parallel when the popup opens, so the user can
 * preview them while filling in the form, and the screenshot shows JavaWiz as it was when the report started.
 */
async function collectAttachments () {
  const run = ++collectionRun
  sources.value = undefined
  screenshot.value = undefined
  screenshotState.value = 'collecting'
  logs.value = []
  logNotes.value = []
  logsCollecting.value = true
  const isCurrent = () => run === collectionRun

  // Taking the screenshot copies the whole page and keeps the browser busy for a moment. Waiting for the
  // next paint first lets the popup appear at once, with its spinners, instead of after that work.
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)))
  if (!isCurrent()) {
    return
  }

  await Promise.all([
    collectSources().then(result => { if (isCurrent()) sources.value = result }),
    takeScreenshot().then(result => {
      if (isCurrent()) {
        screenshot.value = result
        screenshotState.value = 'done'
      }
    }),
    collectLogs().then(({ files, notes }) => {
      if (isCurrent()) {
        logs.value = files
        logNotes.value = notes
        logsCollecting.value = false
      }
    })
  ])
  if (isCurrent()) {
    setCheckboxesForType()
  }
}

async function collectSources () {
  let editorSources: readonly DebuggerProtocol.ClassContent[] = []
  try {
    editorSources = generalStore.vscExtensionMode
      ? (await ExtensionCommunication.sendGetFileContents()).fileContents
      : Array.from(generalStore.fileManager.fileContents, ([localUri, content]) => ({ localUri, content }))
  } catch (e) {
    console.warn('Report: could not get the source files from the IDE', e)
  }
  return chooseReportSources({
    running: generalStore.debugger.running,
    compiledSources: generalStore.debugger.getCompiledSources(),
    editorSources
  })
}

async function takeScreenshot (): Promise<{ dataUrl: string, blob: Blob } | undefined> {
  try {
    const dataUrl = await toPng(document.body, {
      // The report popup is a <dialog>; leaving it out shows JavaWiz as the user saw it before opening the popup.
      filter: node => !(node instanceof HTMLDialogElement),
      pixelRatio: 1,
      cacheBust: true,
      backgroundColor: '#ffffff'
    })
    return { dataUrl, blob: await (await fetch(dataUrl)).blob() }
  } catch (e) {
    console.warn('Report: could not take the screenshot', e)
    return undefined
  }
}

async function collectLogs (): Promise<{ files: LogAttachment[], notes: string[] }> {
  const files: LogAttachment[] = []
  const notes: string[] = []

  const backend = generalStore.debugger.connected
    ? generalStore.debugger.requestDiagnostics().catch(e => { notes.push(`Backend logs not available: ${e.message}`) })
    : (notes.push('Backend logs not available: the JavaWiz backend is not connected.'), undefined)
  const ide = generalStore.vscExtensionMode
    ? ExtensionCommunication.sendGetDiagnostics().catch(e => { notes.push(`IDE log not available: ${e.message}`) })
    : undefined
  const [backendLogs, ideDiagnostics] = await Promise.all([backend, ide])

  if (backendLogs) {
    files.push(textAttachment('backend-stdout.log', backendLogs.stdoutLog))
    if (backendLogs.stderrLog) {
      files.push(textAttachment('backend-stderr.log', backendLogs.stderrLog))
    }
  }
  files.push(textAttachment('frontend-console.log', getConsoleText()))
  if (ideDiagnostics) {
    files.push(textAttachment(
      `${ideDiagnostics.integration}.log`,
      `IDE: ${ideDiagnostics.ide} ${ideDiagnostics.ideVersion}\nJavaWiz: ${ideDiagnostics.extensionVersion}\n\n${ideDiagnostics.log}`
    ))
  }
  return { files, notes }
}

/** Returns the checked attachments in the order they are sent: source code, screenshot, logs. */
function checkedAttachments (): ReportAttachment[] {
  const screenshotFiles = attachScreenshot.value && screenshot.value
    ? [{ fileName: 'screenshot.png', blob: screenshot.value.blob }]
    : []
  const logFiles = attachLogs.value ? logs.value : []
  const sourceFiles = attachSources.value && sources.value
    ? sourceAttachments(sources.value.files, MAX_DISCORD_ATTACHMENTS - screenshotFiles.length - logFiles.length)
    : []
  return [...sourceFiles, ...screenshotFiles, ...logFiles]
}

async function submitReport () {
  attemptedSubmit.value = true;
  if (!isFormValid.value) {
    submitError.value = 'Please correct the errors in the form before submitting.';
    return;
  }

  const attachments = checkedAttachments()
  const size = totalSize(attachments)
  if (size > MAX_DISCORD_UPLOAD_BYTES) {
    submitError.value = `The attachments are too large for Discord (${formatSize(size)} of 10 MB). Uncheck one of them.`
    return
  }

  isSubmitting.value = true;
  submitError.value = null;
  try {
    // Ensure webhook extension is loaded
    if (!webhookExt.value) {
      await loadWebhookExt()
    }
    const response = await fetch(buildWebhookUrl(), {
      method: 'POST',
      // No Content-Type header: the browser sets it, including the boundary between the multipart parts.
      body: buildDiscordFormData(generateDiscordPayload(attachments), attachments)
    });
    if (!response.ok) {
      // Attempt to read Discord's error message if possible
      let discordError = `HTTP error ${response.status}`;
      try {
        const errorBody = await response.json();
        discordError += `: ${JSON.stringify(errorBody.message || errorBody)}`;
      } catch (_e) { /* Ignore parsing error */
      }
      throw new Error(discordError)
    }
    submitSuccess.value = true;
  } catch (e) {
    const errorMessage = `Failed to send the report to Discord. ${e instanceof Error ? e.message : e}`
    console.error(errorMessage)
    submitError.value = errorMessage
  } finally {
    isSubmitting.value = false;
  }
}

function generateDiscordPayload (attachments: readonly ReportAttachment[]) : object {
  // Prepare Timestamps
  const now = new Date();
  const submissionDate = now.toISOString().split('T')[0]; // YYYY-MM-DD
  const submissionTime = now.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'}); // HH:MM
  const timestampISO = now.toISOString(); // Full ISO 8601 for embed

  const attachmentList = attachments.length === 0
    ? ''
    : `\nAttachments: ${attachments.map(attachment => attachment.fileName).join(', ')}` +
      (attachSources.value && sources.value ? ` (source from the ${sources.value.origin})` : '')
  const hasScreenshot = attachments.some(attachment => attachment.fileName === 'screenshot.png')

  return {
    content: (`New ${reportType.value} **${title.value}** by **${name.value}** (${email.value}) submitted on **${submissionDate}** at **${submissionTime}**.` +
      attachmentList).substring(0, MAX_DISCORD_LENGTH),
    embeds: [
      {
        title: reportType.value,
        description: `# ${reportType.value}: ${title.value}\n\n${reportMarkdown.value.substring(0, MAX_DISCORD_LENGTH)}`, // Ensure max length
        author: {name: `${name.value} (${email.value})`},
        timestamp: timestampISO,
        color: reportTypeToColor(),
        // Discord shows an attached image inside the embed when it is referenced as attachment://<file name>.
        ...(hasScreenshot ? { image: { url: 'attachment://screenshot.png' } } : {})
      }
    ],
    username: 'JavaWiz Communication Bot',
    avatar_url: 'https://www.treehugger.com/thmb/qSjoiKNpEOUzFE4xM8AaKFeSZSk=/750x0/filters:no_upscale():max_bytes(150000):strip_icc():format(webp)/__opt__aboutcom__coeus__resources__content_migration__mnn__images__2017__05__lady-bug-on-leaf-e3cd36cdc3024129b61926ddf6ef386e.jpg'
  }
}

function reportTypeToColor () : number {
  switch (reportType.value) {
    case 'Bug report':
      return 15548997 // Red
    case 'Feature Request':
      return 3447003 // Blue
    case 'Question':
      return 16448768 // Yellow
    default:
      return 0
  }
}

async function loadWebhookExt (): Promise<void> {
  const res = await fetch(WEBHOOK_EXT_REMOTE_URL, {cache: 'no-store'})
  if (!res.ok) {
    console.error('Failed to load webhook extension:', `HTTP ${res.status}`)
    webhookExt.value = null
    return
  }
  const raw = await res.text()
  // Helper to shift letter down by 1, wrapping around
  const shiftDown = (char: string): string => {
    if (/[a-z]/.test(char)) {
      return String.fromCharCode(((char.charCodeAt(0) - 97 - 1 + 26) % 26) + 97)
    } else if (/[A-Z]/.test(char)) {
      return String.fromCharCode(((char.charCodeAt(0) - 65 - 1 + 26) % 26) + 65)
    } else {
      return char
    }
  }
  // Process each line: trim, filter empty, shift characters, join lines
  webhookExt.value = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .map(l => l.split('').map(shiftDown)
      .join(''))
    .join('')
    .replace(/^["']|["']$/g, '')
}

function buildWebhookUrl (): string {
  const base = 'https://discord.com/api/webhooks/'
  const ext = (webhookExt.value ?? '').trim()
  if (!ext) {
    throw new Error('Webhook configuration could not be loaded.')
  }
  // If the remote already provides a full URL, use it directly; otherwise, append to base
  return /^https?:\/\//i.test(ext) ? ext : (base + ext)
}

// Watcher to clear general form error when user starts fixing the form
watch([reportType, title, name, email, reportMarkdown], () => {
  if (attemptedSubmit.value && submitError.value?.includes('correct the errors')) {
    submitError.value = null; // Clear the generic "fix errors" message
  }
});

// Collect the attachments each time the popup opens.
watch(() => overlayStore.showReport, show => {
  if (show) {
    collectAttachments()
  }
})

watch(reportType, setCheckboxesForType)

</script>

<style scoped>
/* The submit button sits in .report-form, the confirmation in .success-message. */
.report-form, .success-message {
  --report-success-color: #28a745; /* Bootstrap success color */
}

.report-form {
  display: flex;
  flex-direction: column;
  gap: 15px;
  padding: 10px 0; /* Add some vertical padding inside the form */
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

label {
  font-weight: bold;
  font-size: 0.9rem;
}

input[type="text"],
input[type="email"],
select,
textarea {
  padding: 8px 10px;
  border: 1px solid var(--jw-medium-gray);
  border-radius: 4px;
  font-size: 0.9rem;
  width: 100%; /* Make inputs fill container */
  box-sizing: border-box; /* Include padding and border in width */
}

input:focus,
select:focus,
textarea:focus {
  border-color: var(--jw-action-blue);
  outline: none;
  /* color-mix() makes the central blue translucent for the focus ring. */
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--jw-action-blue) 25%, transparent);
}


textarea {
  resize: vertical; /* Allow vertical resize only */
  min-height: 80px;
}

.required {
  color: red;
  margin-left: 2px;
}

.error-message {
  color: #dc3545; /* Bootstrap danger color */
  font-size: 0.8rem;
}

.general-error {
  text-align: center;
  font-weight: bold;
  margin-top: 5px;
}

.markdown-group {
  gap: 8px;
}

.markdown-editor {
  display: grid;
  grid-template-columns: 1fr 1fr; /* 50% 50% */
  gap: 10px;
  border: 1px solid var(--jw-light-medium-gray);
  border-radius: 4px;
  padding: 5px;
  min-height: 150px; /* Ensure some height even when empty */
}

.markdown-editor textarea {
  border: none; /* Remove border from internal textarea */
  outline: none;
  box-shadow: none;
  height: 100%; /* Fill the grid cell */
  min-height: 140px; /* Match parent slightly */
}

.markdown-preview {
  border-left: 1px solid var(--jw-light-medium-gray);
  padding-left: 10px;
  background-color: #fff;
  font-size: 0.9rem;
  overflow-y: auto; /* Allow scrolling if content overflows */
  max-height: 300px; /* Prevent excessive height */
  min-height: 140px;
  word-wrap: break-word; /* Prevent long words breaking layout */
}

/* Style basic markdown elements in preview */
.markdown-preview :deep(h1),
.markdown-preview :deep(h2),
.markdown-preview :deep(h3) {
  margin-top: 0.5em;
  margin-bottom: 0.25em;
}

.markdown-preview :deep(p) {
  margin-bottom: 0.5em;
}

.markdown-preview :deep(ul),
.markdown-preview :deep(ol) {
  padding-left: 20px;
}

.markdown-preview :deep(code) {
  background-color: var(--jw-light-gray);
  padding: 0.1em 0.3em;
  border-radius: 3px;
  font-size: 0.85em;
}

.markdown-preview :deep(pre) {
  background-color: var(--jw-light-gray);
  padding: 10px;
  border-radius: 4px;
  overflow-x: auto;
}

.markdown-preview :deep(pre) code {
  background-color: transparent;
  padding: 0;
}

.markdown-preview :deep(blockquote) {
  border-left: 3px solid var(--jw-light-medium-gray);
  padding-left: 10px;
  margin-left: 0;
  color: var(--jw-dark-gray);
}


.attachments {
  /* A fieldset is at least as wide as its content by default; this lets the previews below decide their width. */
  min-width: 0;
  border: 1px solid var(--jw-light-medium-gray);
  border-radius: 4px;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.attachments legend {
  font-weight: bold;
  font-size: 0.9rem;
}

.attachment {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid var(--jw-light-gray);
}

.attachment-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0; /* lets long file lists and previews wrap instead of widening the popup */
  font-size: 0.85rem;
}

.attachment-text small, .attachments-note {
  color: var(--jw-dark-gray);
}

.attachment details pre {
  /* The popup takes the width of its content. Width 0 with min-width 100% lets long log lines scroll
     inside the preview instead of widening the popup. */
  width: 0;
  min-width: 100%;
  box-sizing: border-box;
  max-height: 200px;
  overflow: auto;
  background-color: var(--jw-light-gray);
  padding: 6px;
  font-size: 0.75rem;
  white-space: pre;
}

.collecting {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* A rotating ring. A transform animation keeps turning while the page is busy taking the screenshot. */
.spinner {
  width: 10px;
  height: 10px;
  border: 2px solid var(--jw-light-medium-gray);
  border-top-color: var(--jw-action-blue);
  border-radius: 50%;
  animation: report-spinner 0.8s linear infinite;
}

@keyframes report-spinner {
  to {
    transform: rotate(360deg);
  }
}

.thumbnail {
  width: 120px;
  border: 1px solid var(--jw-medium-gray);
  cursor: zoom-in;
}

.thumbnail.enlarged {
  width: 100%;
  max-width: 600px;
  cursor: zoom-out;
}

.file-list {
  list-style: none;
  padding: 0;
  margin: 2px 0;
}

.file-list li {
  padding: 2px 0;
}

.submission-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 10px;
  gap: 8px;
}

button[type="submit"], .success-message button {
  padding: 10px 20px;
  background-color: var(--report-success-color);
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 1rem;
  transition: background-color 0.2s ease;
}

button[type="submit"]:hover:not(:disabled) {
  background-color: #218838;
}

button:disabled {
  background-color: var(--jw-light-medium-gray);
  cursor: not-allowed;
}

.success-message {
  text-align: center;
  padding: 20px;
}

.success-message h3 {
  color: var(--report-success-color);
  margin-bottom: 10px;
}

.success-message button {
  margin-top: 15px;
  background-color: var(--jw-action-blue);
}

.success-message button:hover {
  background-color: var(--jw-secondary-blue);
}

/* Adjustments for smaller screens if needed */
@media (max-width: 768px) {
  .markdown-editor {
    grid-template-columns: 1fr; /* Stack editor and preview */
  }

  .markdown-preview {
    border-left: none;
    border-top: 1px solid var(--jw-light-medium-gray);
    padding-left: 0;
    padding-top: 10px;
    margin-top: 10px;
  }
}

</style>

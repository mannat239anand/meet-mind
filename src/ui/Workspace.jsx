import ManualEditor from './ManualEditor.jsx'
import { buildReportInsights } from '../intelligence/index.js'
import { isIncludedTask } from '../system/review.js'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import './workspace.css'

const REVIEW_REASONS = { no_owner: 'Owner not identified', no_deadline: 'No deadline identified', deadline_hedged: 'Deadline was tentative', from_instruction: 'Assignment was phrased as an instruction', request_not_accepted: 'Request was not explicitly accepted', conditional_promise_dropped: 'Conditional action was not added as a task' }

const VIEWS = [
  { id: 'home', label: 'Home' },
  { id: 'new', label: 'New Meeting' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'history', label: 'History' },
  { id: 'results', label: 'Results' },
]

function getLocalDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseParticipants(rawText) {
  return rawText
    .split(/[,\n]+/)
    .map((name) => name.trim())
    .filter(Boolean)
}

function formatSeconds(value) {
  if (!Number.isFinite(value) || value < 0) return '—'
  const total = Math.floor(value)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatScore(score) {
  if (!Number.isFinite(score)) return null
  return `${Math.round(score)}%`
}

function toErrorMessage(error, fallback) {
  if (!error) return fallback
  if (typeof error === 'string' && error.trim()) return error
  if (typeof error.message === 'string' && error.message.trim()) return error.message
  return fallback
}

function hasValidId(value) {
  return value !== null && value !== undefined && value !== ''
}

function resolveSeekTime(item, segment) {
  if (item && Number.isFinite(item.timestamp) && item.timestamp >= 0) return item.timestamp
  if (segment && Number.isFinite(segment.start) && segment.start >= 0) return segment.start
  return null
}

function getParticipantNames(meeting) {
  if (!meeting || !Array.isArray(meeting.participants)) return []
  return meeting.participants
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter(Boolean)
}

/* ---------- Minimal Inline Icons ---------- */

function IconPlus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function IconMic() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  )
}

function IconUpload() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
    </svg>
  )
}

function IconClock() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

function IconShield() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
      <path d="M9.5 12l1.8 1.8 3.5-3.6" />
    </svg>
  )
}

function IconLink() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  )
}

function IconQuote() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6h16M4 12h12M4 18h8" />
    </svg>
  )
}

function IconClose() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  )
}

function IconFolder() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </svg>
  )
}

/* ---------- Inline Task Row ---------- */

function TaskRow({
  task,
  participantListId,
  disabled,
  segment,
  isSourceActive,
  hasAudio,
  onEditTask,
  onSelectSource,
  reviewReasons = [],
}) {
  const uid = useId()
  const descId = `${uid}-desc`
  const ownerId = `${uid}-owner`
  const deadlineId = `${uid}-deadline`
  const statusId = `${uid}-status`

  const [descDraft, setDescDraft] = useState(null)
  const [ownerDraft, setOwnerDraft] = useState(null)
  const [descError, setDescError] = useState('')
  const displayedDesc = descDraft ?? task.description ?? ''
  const displayedOwner = ownerDraft ?? task.owner ?? ''

  const reviewValue =
    task.review === 'confirmed' || task.review === 'rejected' ? task.review : 'unreviewed'
  const statusValue = task.status === 'done' ? 'done' : 'pending'

  const commitDescription = () => {
    if (descDraft === null) return
    const trimmed = descDraft.trim()
    if (!trimmed) {
      setDescError('Task description cannot be empty.')
      return
    }
    setDescError('')
    const currentValue = task.description ?? ''
    setDescDraft(null)
    if (trimmed === currentValue.trim()) return
    onEditTask(task.id, { description: trimmed }, () => {
      setDescDraft(null)
    })
  }

  const commitOwner = () => {
    if (ownerDraft === null) return
    const trimmed = ownerDraft.trim()
    const nextValue = trimmed === '' ? null : trimmed
    const currentValue = task.owner ?? null
    setOwnerDraft(null)
    if (nextValue === currentValue) {
      return
    }
    onEditTask(task.id, { owner: nextValue }, () => {
      setOwnerDraft(null)
    })
  }

  const handleDeadlineChange = (event) => {
    const raw = event.target.value
    const nextValue = raw === '' ? null : raw
    if (nextValue === (task.deadline ?? null)) return
    onEditTask(task.id, { deadline: nextValue })
  }

  const handleStatusChange = (event) => {
    const nextStatus = event.target.value === 'done' ? 'done' : 'pending'
    if (nextStatus === statusValue) return
    onEditTask(task.id, { status: nextStatus })
  }

  const handleReviewChange = (nextReview) => {
    if (nextReview === reviewValue) return
    onEditTask(task.id, { review: nextReview })
  }

  const reviewLabel =
    reviewValue === 'confirmed'
      ? 'Confirmed'
      : reviewValue === 'rejected'
        ? 'Rejected'
        : 'Unreviewed'
  const reviewBadgeClass =
    reviewValue === 'confirmed'
      ? 'mm-badge-review-confirmed'
      : reviewValue === 'rejected'
        ? 'mm-badge-review-rejected'
        : 'mm-badge-review-unreviewed'
  const seekTime = resolveSeekTime(task, segment)
  const hasSourceRef = hasValidId(task.segmentId) || seekTime !== null

  return (
    <article
      className={[
        'mm-task-card',
        statusValue === 'done' ? 'mm-task-card-done' : '',
        reviewValue === 'confirmed' ? 'mm-task-card-confirmed' : '',
        reviewValue === 'rejected' ? 'mm-task-card-rejected' : '',
        isSourceActive ? 'mm-task-card-active' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="mm-task-top">
        <div className="mm-task-desc-wrap">
          <label htmlFor={descId} className="mm-sr-only">
            Task description
          </label>
          <textarea
            id={descId}
            rows={2}
            className="mm-task-desc-input"
            value={displayedDesc}
            placeholder="Task description"
            disabled={disabled}
            onChange={(event) => {
              setDescDraft(event.target.value)
              if (descError) setDescError('')
            }}
            onBlur={commitDescription}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              } else if (event.key === 'Escape') {
                setDescDraft(null)
                setDescError('')
                event.currentTarget.blur()
              }
            }}
          />
          {descError && (
            <span className="mm-rejected-note" role="alert">
              {descError}
            </span>
          )}
        </div>
        <div className="mm-task-badges">
          <span className={`mm-badge ${reviewBadgeClass}`}>{reviewLabel}</span>
          <span className={`mm-badge ${statusValue === 'done' ? 'mm-badge-done' : 'mm-badge-pending'}`}>
            {statusValue === 'done' ? 'Done' : 'Pending'}
          </span>
        </div>
      </div>

      {reviewReasons.length > 0 && <p className="mm-rejected-note" role="note">Review: {reviewReasons.map((reason) => REVIEW_REASONS[reason] || reason).join('; ')}</p>}

      {task.sourceNote && <p className="mm-rejected-note" role="status">
        {task.review === 'confirmed' ? 'Confirmed by a reviewer. The original model evidence remains unverified.' : task.sourceNote}
      </p>}

      {task.evidenceQuote && <details className="mm-hint">
        <summary>{task.evidenceStatus === 'unverified' ? 'Cited transcript for review' : 'Supporting transcript'}</summary>
        <blockquote>{task.evidenceQuote}</blockquote>
      </details>}

      <div className="mm-task-fields">
        <div className="mm-task-field">
          <label htmlFor={ownerId}>Owner</label>
          <input
            id={ownerId}
            type="text"
            className="mm-input"
            list={participantListId}
            value={displayedOwner}
            placeholder="Unassigned"
            disabled={disabled}
            onChange={(event) => setOwnerDraft(event.target.value)}
            onBlur={commitOwner}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
          />
        </div>

        <div className="mm-task-field">
          <label htmlFor={deadlineId}>Deadline</label>
          <input
            id={deadlineId}
            type="date"
            className="mm-input mm-tabular"
            value={task.deadline ?? ''}
            disabled={disabled}
            onChange={handleDeadlineChange}
          />
          {task.deadlineNote && <p className="mm-rejected-note" role="status">Deadline needs review. {task.deadlineNote}</p>}
        </div>

        <div className="mm-task-field">
          <label htmlFor={statusId}>Completion</label>
          <select
            id={statusId}
            className="mm-select"
            value={statusValue}
            disabled={disabled}
            onChange={handleStatusChange}
          >
            <option value="pending">Pending</option>
            <option value="done">Done</option>
          </select>
        </div>
      </div>

      <div className="mm-task-review-bar" role="group" aria-label="Task review actions">
        <span className="mm-task-review-label">Review:</span>
        <button
          type="button"
          className="mm-task-review-btn mm-task-review-btn-confirm"
          aria-pressed={reviewValue === 'confirmed'}
          disabled={disabled}
          onClick={() => handleReviewChange('confirmed')}
        >
          Confirm
        </button>
        <button
          type="button"
          className="mm-task-review-btn mm-task-review-btn-reject"
          aria-pressed={reviewValue === 'rejected'}
          disabled={disabled}
          onClick={() => handleReviewChange('rejected')}
        >
          Reject
        </button>
        {reviewValue !== 'unreviewed' && (
          <button
            type="button"
            className="mm-task-review-btn"
            disabled={disabled}
            onClick={() => handleReviewChange('unreviewed')}
          >
            {reviewValue === 'rejected' ? 'Restore for review' : 'Mark unreviewed'}
          </button>
        )}
      </div>

      {reviewValue === 'rejected' && (
        <p className="mm-rejected-note">
          Excluded from accountability score, reminders, and PDF minutes until restored.
        </p>
      )}

      <div className="mm-task-footer">
        {hasSourceRef ? (
          <button
            type="button"
            className="mm-source-link mm-tabular"
            aria-pressed={isSourceActive}
            onClick={() => onSelectSource(task)}
          >
            {hasAudio ? <IconLink /> : <IconQuote />}
            <span>
              {seekTime !== null ? `Source · ${formatSeconds(seekTime)}` : 'View source'}
              {!hasAudio && segment ? ' (text)' : ''}
            </span>
          </button>
        ) : (
          <span className="mm-hint">No source segment linked</span>
        )}
        {hasValidId(task.id) && (
          <span className="mm-hint mm-mono">ID: {String(task.id)}</span>
        )}
      </div>
    </article>
  )
}

/* ---------- Main Workspace ---------- */

export default function Workspace({ app }) {
  const safeApp = app ?? {}
  const meeting = safeApp.meeting ?? null
  const audio = safeApp.audio ?? null
  const history = useMemo(
    () => (Array.isArray(safeApp.history) ? safeApp.history : []),
    [safeApp.history],
  )
  const isBusy = Boolean(safeApp.busy)
  const controllerRecording = Boolean(safeApp.recording)
  const isOnline = typeof safeApp.online === 'boolean' ? safeApp.online : null
  const isShellCached = Boolean(safeApp.shellCached)
  const statusMessage = typeof safeApp.message === 'string' ? safeApp.message : ''
  const hasDashboard = Boolean(safeApp.dashboard && typeof safeApp.dashboard === 'object')
  const dashboardData = hasDashboard ? safeApp.dashboard : null
  const dashTotals = dashboardData?.totals ?? null
  const rawDashTasks = dashboardData?.tasks
  const rawDashReminders = dashboardData?.reminders
  const rawDashChanges = dashboardData?.changes
  const dashTasks = useMemo(
    () => (Array.isArray(rawDashTasks) ? rawDashTasks : []),
    [rawDashTasks],
  )
  const dashReminders = useMemo(
    () => (Array.isArray(rawDashReminders) ? rawDashReminders : []),
    [rawDashReminders],
  )
  const dashChanges = useMemo(
    () => (Array.isArray(rawDashChanges) ? rawDashChanges : []),
    [rawDashChanges],
  )

  const [view, setView] = useState(() => (meeting ? 'results' : 'home'))
  const [notice, setNotice] = useState(null) // { type: 'error' | 'success', title, detail }
  const [localBusy, setLocalBusy] = useState(false)

  // New Meeting form state
  const [analysisMode, setAnalysisMode] = useState(import.meta.env.VITE_DEFAULT_ANALYSIS_MODE === 'hosted' ? 'hosted' : 'ollama')
  const [cloudConsent, setCloudConsent] = useState(false)
  const [hostedStatus, setHostedStatus] = useState(null)
  const [llmStatus, setLlmStatus] = useState(null)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(getLocalDateString)
  const [participantsText, setParticipantsText] = useState('')
  const [audioSourceMode, setAudioSourceMode] = useState('file') // 'file' | 'mic' | 'meeting'
  const [selectedFile, setSelectedFile] = useState(null)
  const [recordedBlob, setRecordedBlob] = useState(null)
  const [recordedDuration, setRecordedDuration] = useState(0)
  const [consentChecked, setConsentChecked] = useState(false)

  // Recording state
  const [recState, setRecState] = useState('idle') // 'idle' | 'requesting' | 'recording' | 'paused' | 'stopping' | 'error'
  const [recSeconds, setRecSeconds] = useState(0)
  const [recError, setRecError] = useState('')
  const recorderRef = useRef(null)
  const fileInputRef = useRef(null)

  // Dashboard filter state
  const [dashStatusFilter, setDashStatusFilter] = useState('all') // 'all' | 'pending' | 'done' | 'overdue' | 'due_today'
  const [dashOwnerFilter, setDashOwnerFilter] = useState('all')
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyFrom, setHistoryFrom] = useState('')
  const [historyTo, setHistoryTo] = useState('')
  const [includeTranscript, setIncludeTranscript] = useState(false)
  const [pendingNavigation, setPendingNavigation] = useState(null)

  // Results & source verification state
  const [activeSegmentId, setActiveSegmentId] = useState(null)
  const [sourceNote, setSourceNote] = useState('')
  const [showManualEditor, setShowManualEditor] = useState(false)
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('meetmind-theme') === 'dark')
  useEffect(() => { document.documentElement.dataset.theme = darkMode ? 'dark' : 'light'; localStorage.setItem('meetmind-theme', darkMode ? 'dark' : 'light') }, [darkMode])
  const [transcriptMode, setTranscriptMode] = useState('segments') // 'segments' | 'raw'
  const [taskReviewFilter, setTaskReviewFilter] = useState('all') // 'all' | 'active' | 'rejected'
  const [linkingDecisionIndex, setLinkingDecisionIndex] = useState(null)
  const [linkCandidateValue, setLinkCandidateValue] = useState('')
  const audioRef = useRef(null)
  const pendingSeekRef = useRef(null)
  const segmentRefs = useRef(new Map())
  const [deleteTarget, setDeleteTarget] = useState(null) // { id, title }
  const cancelDeleteBtnRef = useRef(null)
  const mainRef = useRef(null)

  const prevMeetingIdRef = useRef(meeting?.id ?? null)
  const pendingOpenResultsRef = useRef(false)

  const formDisabled = isBusy || localBusy
  const parsedParticipants = useMemo(() => parseParticipants(participantsText), [participantsText])
  const activeAudioBlob = audioSourceMode === 'file' ? selectedFile : recordedBlob
  const localRecordingActive =
    recState === 'requesting' || recState === 'recording' || recState === 'paused' || recState === 'stopping'
  const isRecordingActive = localRecordingActive || controllerRecording
  const actionDisabled = formDisabled || isRecordingActive


  // IDs for form labels
  const titleInputId = useId()
  const dateInputId = useId()
  const participantsInputId = useId()
  const fileInputId = useId()
  const consentInputId = useId()
  const participantListId = useId()
  const deleteTitleId = useId()

  // Navigate cleanly when a meeting opens after process() or open()
  useEffect(() => {
    const nextId = meeting?.id ?? null
    if (nextId !== prevMeetingIdRef.current) {
      prevMeetingIdRef.current = nextId
      setActiveSegmentId(null)
      setSourceNote('')
      pendingSeekRef.current = null
      if (nextId !== null && pendingOpenResultsRef.current) {
        pendingOpenResultsRef.current = false
        setView('results')
      }
    }
  }, [meeting?.id])

  // Manage temporary audio object URLs safely across StrictMode and always release on close/change/unmount
  const hasAudio = Boolean(audio && meeting)

  useEffect(() => {
    const player = audioRef.current
    if (view !== 'results' || !hasAudio || !audio || !player) return undefined
    const url = URL.createObjectURL(audio)
    player.src = url
    return () => {
      player.pause()
      player.removeAttribute('src')
      player.load()
      URL.revokeObjectURL(url)
    }
  }, [hasAudio, audio, view])

  // Elapsed timer while recording
  useEffect(() => {
    if (recState !== 'recording') return undefined
    const timer = window.setInterval(() => {
      setRecSeconds((prev) => prev + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [recState])

  // Clean up dialog focus and Escape key
  useEffect(() => {
    if (!deleteTarget) return undefined
    cancelDeleteBtnRef.current?.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !formDisabled) {
        setDeleteTarget(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [deleteTarget, formDisabled])

  const showError = useCallback((actionLabel, error, fallback) => {
    setNotice({
      type: 'error',
      title: actionLabel,
      detail: toErrorMessage(error, fallback),
    })
  }, [])

  const showSuccess = useCallback((actionLabel, detail = '') => {
    setNotice({ type: 'success', title: actionLabel, detail })
  }, [])

  const applyNavigation = useCallback((nextView) => {
    if (nextView === 'new' && view !== 'new') {
      setTitle(''); setDate(getLocalDateString()); setParticipantsText('')
      setSelectedFile(null); setRecordedBlob(null); setRecordedDuration(0)
      setCloudConsent(false)
      setConsentChecked(false); setRecSeconds(0); setRecError(''); setAudioSourceMode('file')
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
    setView(nextView)
    mainRef.current?.focus({ preventScroll: true })
  }, [view])

  const navigate = useCallback((nextView) => {
    if (safeApp.dirty && meeting && nextView !== view) {
      setPendingNavigation({ type: 'navigate', view: nextView })
      return
    }
    applyNavigation(nextView)
  }, [safeApp.dirty, meeting, view, applyNavigation])

  // Run an app action safely so unavailable placeholders or rejections are always visible
  const runAction = useCallback(
    async (label, fn, { onSuccess, onError, openResultsOnResolve = false } = {}) => {
      if (isBusy || localBusy) return
      if (typeof fn !== 'function') {
        showError(label, new Error('This action is not connected yet.'))
        onError?.()
        return
      }
      setNotice(null)
      setLocalBusy(true)
      if (openResultsOnResolve) pendingOpenResultsRef.current = true
      try {
        const result = await fn()
        onSuccess?.(result)
      } catch (error) {
        if (openResultsOnResolve) pendingOpenResultsRef.current = false
        showError(label, error, 'Could not complete this action.')
        onError?.(error)
      } finally {
        setLocalBusy(false)
      }
    },
    [isBusy, localBusy, showError],
  )

  /* ---------- Recording Handlers ---------- */

  const handleStartRecording = async () => {
    if (formDisabled || isRecordingActive) return
    if (!consentChecked) {
      setRecError('Confirm participant consent before recording.')
      return
    }
    if (typeof safeApp.startRecording !== 'function') {
      setRecState('error')
      setRecError('Recording is not connected yet.')
      return
    }

    setNotice(null)
    setRecError('')
    setRecordedBlob(null)
    setRecordedDuration(0)
    setRecSeconds(0)
    setRecState('requesting')

    try {
      const controls = await safeApp.startRecording({ source: audioSourceMode === 'meeting' ? 'meeting' : 'microphone' })
      if (!controls || typeof controls.stop !== 'function') {
        throw new Error('Recording controls are unavailable.')
      }
      recorderRef.current = controls
      setRecState('recording')
    } catch (error) {
      recorderRef.current = null
      setRecState('error')
      setRecError(
        toErrorMessage(
          error,
          'Microphone access was denied or unavailable. Check browser permissions and try again.',
        ),
      )
    }
  }

  const handlePauseRecording = async () => {
    const controls = recorderRef.current
    if (!controls || recState !== 'recording') return
    try {
      if (typeof controls.pause !== 'function') {
        throw new Error('Pause control is not available.')
      }
      await controls.pause()
      setRecState('paused')
    } catch (error) {
      showError('Could not pause recording', error)
    }
  }

  const handleResumeRecording = async () => {
    const controls = recorderRef.current
    if (!controls || recState !== 'paused') return
    try {
      if (typeof controls.resume !== 'function') {
        throw new Error('Resume control is not available.')
      }
      await controls.resume()
      setRecState('recording')
    } catch (error) {
      showError('Could not resume recording', error)
    }
  }

  const handleStopRecording = async () => {
    const controls = recorderRef.current
    if (!controls || (recState !== 'recording' && recState !== 'paused')) return
    const elapsed = recSeconds
    setRecState('stopping')
    setRecError('')
    try {
      const blob = await controls.stop()
      recorderRef.current = null
      if (!blob) {
        throw new Error('No audio recording was returned.')
      }
      setRecordedBlob(blob)
      setRecordedDuration(elapsed)
      setRecState('idle')
      showSuccess('Recording ready', 'Review the meeting details and select Process meeting.')
    } catch (error) {
      recorderRef.current = null
      setRecState('error')
      setRecError(toErrorMessage(error, 'Could not finish the recording. Please try again.'))
    }
  }

  const handleCancelRecording = async () => {
    const controls = recorderRef.current
    recorderRef.current = null
    setRecError('')
    setRecSeconds(0)
    setRecState('idle')
    if (controls && typeof controls.cancel === 'function') {
      try {
        await controls.cancel()
      } catch (error) {
        showError('Could not cancel recording cleanly', error)
      }
    }
  }

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] ?? null
    setSelectedFile(file)
    setNotice(null)
  }

  const handleClearFile = () => {
    setSelectedFile(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  /* ---------- Process Meeting ---------- */

  const handleProcessSubmit = (event) => {
    event.preventDefault()
    if (formDisabled) return

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      showError('Meeting title required', new Error('Enter a title before processing.'))
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showError('Valid date required', new Error('Choose a local date in YYYY-MM-DD format.'))
      return
    }
    if (isRecordingActive) {
      showError('Recording in progress', new Error('Stop or cancel the recording before processing.'))
      return
    }
    if (!activeAudioBlob) {
      showError(
        'Audio required',
        new Error('Choose an audio file or record with your microphone first.'),
      )
      return
    }

    if (analysisMode === 'hosted' && !cloudConsent) {
      showError('Hosted analysis permission required', new Error('Confirm that meeting details and transcript text may be sent to Groq.'))
      return
    }

    const details = {
      title: trimmedTitle,
      analysisMode,
      cloudConsent,
      date,
      participants: parsedParticipants,
    }

    runAction('Could not process meeting', () => safeApp.process(activeAudioBlob, details), {
      openResultsOnResolve: true,
    })
  }

  /* ---------- Meeting Actions ---------- */

  const handleEditTask = (taskId, patch, onRevert) => {
    runAction('Could not update task', () => safeApp.editTask(taskId, patch), {
      onError: onRevert,
    })
  }

  const handleLinkDecision = (index, previous) => {
    runAction('Could not update decision link', () => safeApp.linkDecision(index, previous), {
      onSuccess: () => {
        setLinkingDecisionIndex(null)
        setLinkCandidateValue('')
      },
    })
  }

  const handleSaveMeeting = () => {
    runAction('Could not save meeting', () => safeApp.save(), {
      onSuccess: () => showSuccess('Meeting saved', 'Stored locally in your browser history.'),
    })
  }

  const handleExportPDF = () => {
    runAction('Could not export PDF', () => safeApp.exportPDF(includeTranscript ? { includeTranscript: true } : undefined))
  }

  const handleCloseMeeting = () => {
    runAction('Could not close meeting', () => safeApp.clear(), {
      onSuccess: () => {
        setActiveSegmentId(null)
        setSourceNote('')
        pendingSeekRef.current = null
        navigate('home')
      },
    })
  }

  const requestCloseMeeting = () => {
    if (safeApp.dirty && meeting) setPendingNavigation({ type: 'close' })
    else handleCloseMeeting()
  }

  const handleOpenMeeting = (id) => {
    if (meeting && hasValidId(meeting.id) && String(meeting.id) === String(id)) {
      setView('results')
      return
    }
    if (safeApp.dirty && meeting) {
      setPendingNavigation({ type: 'open', id })
      return
    }
    runAction('Could not open meeting', () => safeApp.open(id), {
      openResultsOnResolve: true,
    })
  }

  const finishPendingNavigation = async (saveChanges) => {
    const pending = pendingNavigation
    if (!pending) return
    runAction(saveChanges ? 'Could not save changes' : 'Could not discard changes', async () => {
      if (saveChanges) await safeApp.save()
      await safeApp.clear()
      if (pending.type === 'open') await safeApp.open(pending.id)
    }, {
      openResultsOnResolve: pending.type === 'open',
      onSuccess: () => {
        setPendingNavigation(null)
        if (pending.type === 'navigate') applyNavigation(pending.view)
        else if (pending.type === 'close') applyNavigation('home')
        else setView('results')
      },
    })
  }

  const filteredHistory = history.filter((item) => {
    const query = historyQuery.trim().toLocaleLowerCase()
    return (!query || String(item.title || '').toLocaleLowerCase().includes(query)) &&
      (!historyFrom || (item.date || '') >= historyFrom) && (!historyTo || (item.date || '') <= historyTo)
  })

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    const targetId = deleteTarget.id
    const targetTitle = deleteTarget.title
    runAction('Could not delete meeting', () => safeApp.remove(targetId), {
      onSuccess: () => {
        setDeleteTarget(null)
        showSuccess('Meeting deleted', targetTitle ? `Removed "${targetTitle}" from history.` : '')
      },
      onError: () => {
        setDeleteTarget(null)
      },
    })
  }

  /* ---------- Source Verification & Audio Seek ---------- */

  const segments = useMemo(
    () => (meeting && Array.isArray(meeting.segments) ? meeting.segments : []),
    [meeting],
  )

  const segmentById = useMemo(() => {
    const map = new Map()
    for (const seg of segments) {
      if (seg && hasValidId(seg.id)) {
        map.set(String(seg.id), seg)
      }
    }
    return map
  }, [segments])

  const seekAudio = useCallback((seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return
    const player = audioRef.current
    if (!player) {
      pendingSeekRef.current = seconds
      return
    }
    if (player.readyState >= 1) {
      player.currentTime = seconds
      pendingSeekRef.current = null
      const playAttempt = player.play()
      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(() => {})
      }
    } else {
      pendingSeekRef.current = seconds
    }
  }, [])

  const handleAudioMetadataLoaded = () => {
    if (pendingSeekRef.current !== null && audioRef.current) {
      const target = pendingSeekRef.current
      pendingSeekRef.current = null
      audioRef.current.currentTime = target
      const playAttempt = audioRef.current.play()
      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(() => {})
      }
    }
  }

  const scrollToSegment = useCallback((segmentKey) => {
    window.requestAnimationFrame(() => {
      const node = segmentRefs.current.get(segmentKey)
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    })
  }, [])

  const handleSelectSource = (item) => {
    const matchedSegment = hasValidId(item?.segmentId)
      ? segmentById.get(String(item.segmentId)) ?? null
      : null

    if (matchedSegment) {
      const key = String(matchedSegment.id)
      setActiveSegmentId(key)
      setSourceNote('')
      setTranscriptMode('segments')
      scrollToSegment(key)
    } else {
      setActiveSegmentId(hasValidId(item?.segmentId) ? String(item.segmentId) : null)
      setSourceNote(
        hasValidId(item?.segmentId)
          ? `Segment ${String(item.segmentId)} was not found in the saved transcript.`
          : 'No transcript segment is linked to this item.',
      )
    }

    const seekSeconds = resolveSeekTime(item, matchedSegment)
    if (hasAudio && seekSeconds !== null) {
      seekAudio(seekSeconds)
    }
  }

  const handleSegmentClick = (segment) => {
    const key = String(segment.id)
    setActiveSegmentId(key)
    setSourceNote('')
    if (hasAudio && Number.isFinite(segment.start) && segment.start >= 0) {
      seekAudio(segment.start)
    }
  }

  /* ---------- Derived Meeting Data ---------- */

  const meetingParticipants = useMemo(() => getParticipantNames(meeting), [meeting])
  const reportInsights = useMemo(() => meeting ? buildReportInsights(meeting, meeting) : null, [meeting])
  const tasks = useMemo(
    () => (meeting && Array.isArray(meeting.tasks) ? meeting.tasks : []),
    [meeting],
  )
  const decisions = useMemo(
    () => (meeting && Array.isArray(meeting.decisions) ? meeting.decisions : []),
    [meeting],
  )
  const questions = meeting && Array.isArray(meeting.questions) ? meeting.questions : []
  const rejectedTaskCount = useMemo(
    () => tasks.filter((t) => t.review === 'rejected').length,
    [tasks],
  )
  const visibleTasks = useMemo(() => {
    if (taskReviewFilter === 'rejected') return tasks.filter((t) => t.review === 'rejected')
    if (taskReviewFilter === 'active') return tasks.filter(isIncludedTask)
    if (taskReviewFilter === 'verification') return tasks.filter(t => t.evidenceStatus === 'unverified' && t.review !== 'confirmed' && t.review !== 'rejected')
    return tasks
  }, [tasks, taskReviewFilter])

  // Eligible earlier decisions for linking replacements (matches controller.js validation)
  const earlierDecisions = useMemo(() => {
    if (!meeting) return []
    const items = []
    for (const row of history) {
      if (!row || row.id === meeting.id) continue
      if (meeting.date && row.date && row.date > meeting.date) continue
      if (!Array.isArray(row.decisions)) continue
      for (const d of row.decisions) {
        if (!d || d.segmentId == null) continue
        items.push({
          key: `${JSON.stringify(row.id)}::${JSON.stringify(d.segmentId)}`,
          meetingId: row.id,
          meetingTitle: row.title || 'Untitled meeting',
          date: row.date || '',
          segmentId: d.segmentId,
          text: d.text || 'Untitled decision',
        })
      }
    }
    return items
  }, [history, meeting])

  const earlierDecisionLookup = useMemo(() => {
    const map = new Map()
    for (const item of earlierDecisions) {
      map.set(item.key, item)
    }
    return map
  }, [earlierDecisions])

  const scoreText = formatScore(meeting?.accountabilityScore)
  const scoreClamped = Number.isFinite(meeting?.accountabilityScore)
    ? Math.max(0, Math.min(100, Math.round(meeting.accountabilityScore)))
    : 0
  const recentHistory = history.slice(0, 3)

  // Dashboard helpers derived directly from app.dashboard arrays (no re-calculation of totals/overdue)
  const dueTodayKeys = useMemo(() => {
    const keys = new Set()
    for (const item of dashReminders) {
      if (!item?.overdue) {
        keys.add(`${JSON.stringify(item.meetingId)}::${JSON.stringify(item.id)}`)
      }
    }
    return keys
  }, [dashReminders])

  const dashOwners = useMemo(() => {
    const set = new Set()
    for (const task of dashTasks) {
      if (task?.owner && typeof task.owner === 'string' && task.owner.trim()) {
        set.add(task.owner.trim())
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [dashTasks])

  const filteredDashTasks = useMemo(() => {
    return dashTasks.filter((task) => {
      if (!task) return false
      const key = `${JSON.stringify(task.meetingId)}::${JSON.stringify(task.id)}`
      if (dashStatusFilter === 'pending' && task.status === 'done') return false
      if (dashStatusFilter === 'done' && task.status !== 'done') return false
      if (dashStatusFilter === 'overdue' && !task.overdue) return false
      if (dashStatusFilter === 'due_today' && !dueTodayKeys.has(key)) return false
      if (dashOwnerFilter === '__unassigned__') {
        if (task.owner) return false
      } else if (dashOwnerFilter !== 'all' && task.owner !== dashOwnerFilter) {
        return false
      }
      return true
    })
  }, [dashTasks, dashStatusFilter, dashOwnerFilter, dueTodayKeys])

  /* ---------- Render Screens ---------- */

  const renderHome = () => (
    <section className="mm-home" aria-labelledby="mm-home-heading">
      <div className="mm-home-hero">
        <p className="mm-home-kicker">Your meeting workspace</p>
        <h1 id="mm-home-heading" className="mm-home-title">
          Meetings, with the details that matter.
        </h1>
        <p className="mm-home-subtitle">
          Record the conversation, review what was decided, and leave with clear next steps.
        </p>
        <div className="mm-home-actions">
          <button
            type="button"
            className="mm-btn mm-btn-primary"
            onClick={() => navigate('new')}
            disabled={isBusy}
          >
            <IconPlus />
            <span>Start a meeting</span>
          </button>
          <button type="button" className="mm-btn mm-btn-secondary mm-theme-toggle" aria-pressed={darkMode} onClick={() => setDarkMode(value => !value)}>{darkMode ? 'Light mode' : 'Dark mode'}</button>
        </div>

        {dashTotals && dashTotals.meetings > 0 && (
          <div className="mm-home-quick-stats" aria-label="Workspace overview">
            <button
              type="button"
              className="mm-home-stat-chip mm-tabular"
              onClick={() => navigate('dashboard')}
            >
              {dashTotals.pending} pending
            </button>
            {dashReminders.length > 0 && (
              <button
                type="button"
                className="mm-home-stat-chip mm-tabular"
                onClick={() => navigate('dashboard')}
              >
                {dashReminders.length} follow-up {dashReminders.length === 1 ? 'reminder' : 'reminders'}
              </button>
            )}
            {dashTotals.overdue > 0 && (
              <button
                type="button"
                className="mm-home-stat-chip mm-tabular"
                onClick={() => {
                  setDashStatusFilter('overdue')
                  navigate('dashboard')
                }}
              >
                {dashTotals.overdue} overdue
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mm-home-preview-cards">
        <article><h2>Recent meetings</h2><p>Open your saved notes and PDFs.</p><button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => navigate('history')}>View history</button></article>
        <article><h2>Tasks to review</h2><p>Check ownership and deadlines before work begins.</p><button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => navigate('dashboard')}>Review tasks</button></article>
        <article><h2>Offline preparation</h2><p>Download the speech model before you lose connection.</p><button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => navigate('new')}>Prepare model</button></article>
      </div>
      <hr className="mm-home-divider" />

      <div className="mm-home-section">
        <div className="mm-home-section-head">
          <h2>{meeting || history.length > 0 ? 'Recent activity' : 'Your workspace'}</h2>
          {history.length > 3 && (
            <button
              type="button"
              className="mm-btn mm-btn-ghost mm-btn-sm"
              onClick={() => navigate('history')}
            >
              View all
            </button>
          )}
        </div>

        {meeting || history.length > 0 ? (
          <div className="mm-home-grid">
            {meeting && (
              <button
                type="button"
                className="mm-home-card mm-home-card-active"
                onClick={() => navigate('results')}
              >
                <span className="mm-home-card-label">
                  <span className="mm-live-dot" aria-hidden="true" />
                  Open now
                </span>
                <p className="mm-home-card-title">{meeting.title || 'Untitled meeting'}</p>
                <p className="mm-home-card-meta mm-tabular">
                  {[
                    meeting.date || null,
                    Number.isFinite(meeting.duration) ? formatSeconds(meeting.duration) : null,
                    `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </button>
            )}

            {recentHistory.map((item) => {
              const itemScore = formatScore(item?.accountabilityScore)
              const itemTasks = Array.isArray(item?.tasks) ? item.tasks.length : null
              return (
                <button
                  key={String(item.id)}
                  type="button"
                  className="mm-home-card"
                  disabled={actionDisabled}
                  onClick={() => handleOpenMeeting(item.id)}
                >
                  <p className="mm-home-card-title">{item.title || 'Untitled meeting'}</p>
                  <p className="mm-home-card-meta mm-tabular">
                    {[
                      item.date || null,
                      itemTasks !== null ? `${itemTasks} ${itemTasks === 1 ? 'task' : 'tasks'}` : null,
                      itemScore !== null ? `Score ${itemScore}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Saved meeting'}
                  </p>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="mm-home-empty">
            <div className="mm-home-empty-icon" aria-hidden="true">
              <IconFolder />
            </div>
            <strong>No meetings yet</strong>
            <p>
              Start a new meeting to upload an audio file or record with your microphone. Saved meetings will appear here automatically.
            </p>
          </div>
        )}
      </div>

      <div className="mm-home-foot">
        <span>
          <IconShield />
          Local-first workspace
        </span>
        <span>
          <IconMic />
          Audio stays in memory
        </span>
        <span>
          <IconClock />
          Timestamps linked to transcript
        </span>
      </div>
    </section>
  )

  const renderDashboard = () => {
    if (!hasDashboard || !dashTotals) {
      return (
        <section aria-labelledby="mm-dash-empty-heading">
          <div className="mm-page-head">
            <div>
              <h1 id="mm-dash-empty-heading">Dashboard</h1>
              <p>Consolidated task status, follow-up reminders, and decision changes.</p>
            </div>
          </div>
          <div className="mm-empty">
            <h2>Dashboard unavailable</h2>
            <p>
              Dashboard summaries are supplied by the system controller. Connect Member 4&apos;s controller to view live totals and reminders.
            </p>
          </div>
        </section>
      )
    }

    const dueTodayCount = dueTodayKeys.size
    const hasDashFilters = dashStatusFilter !== 'all' || dashOwnerFilter !== 'all'

    return (
      <section className="mm-dashboard" aria-labelledby="mm-dash-heading">
        <div className="mm-page-head" style={{ marginBottom: 0 }}>
          <div>
            <h1 id="mm-dash-heading">Dashboard</h1>
            <p>Saved tasks, follow-up reminders, and decision changes across your local history.</p>
          </div>
          <button
            type="button"
            className="mm-btn mm-btn-secondary mm-btn-sm"
            onClick={() => navigate('history')}
          >
            Browse history
          </button>
        </div>

        {/* Stat totals supplied directly by app.dashboard.totals */}
        <div className="mm-stats-grid" aria-label="Workspace totals">
          <div className="mm-stat-card">
            <span className="mm-stat-label">Meetings</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.meetings}</span>
            <span className="mm-stat-sub">Saved locally</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">Total duration</span>
            <span className="mm-stat-value mm-tabular">{formatSeconds(dashTotals.seconds)}</span>
            <span className="mm-stat-sub">Recorded audio</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">Decisions</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.decisions}</span>
            <span className="mm-stat-sub">{dashChanges.length} linked changes</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">Active tasks</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.tasks}</span>
            <span className="mm-stat-sub">Confirmed &amp; unreviewed</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">Pending</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.pending}</span>
            <span className="mm-stat-sub">Open action items</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">Completed</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.completed}</span>
            <span className="mm-stat-sub">Marked done</span>
          </div>
          <div className={`mm-stat-card ${dashTotals.overdue > 0 ? 'mm-stat-card-danger' : ''}`}>
            <span className="mm-stat-label">Overdue</span>
            <span className="mm-stat-value mm-tabular">{dashTotals.overdue}</span>
            <span className="mm-stat-sub">Past deadline</span>
          </div>
          <div className={`mm-stat-card ${dueTodayCount > 0 ? 'mm-stat-card-warn' : ''}`}>
            <span className="mm-stat-label">Due today</span>
            <span className="mm-stat-value mm-tabular">{dueTodayCount}</span>
            <span className="mm-stat-sub">Local date {safeApp.today || getLocalDateString()}</span>
          </div>
        </div>

        <div className="mm-dash-grid">
          {/* Follow-up reminders */}
          <section className="mm-section-card" aria-labelledby="mm-reminders-heading">
            <div className="mm-section-head">
              <h2 id="mm-reminders-heading">
                Follow-up reminders
                <span className="mm-badge mm-badge-neutral mm-tabular">{dashReminders.length}</span>
              </h2>
            </div>

            {dashReminders.length === 0 ? (
              <p className="mm-muted-note">
                No pending tasks are due today or overdue. Reminders stay local inside this app.
              </p>
            ) : (
              <div className="mm-dash-list">
                {dashReminders.map((task) => (
                  <article
                    key={`rem-${JSON.stringify(task.meetingId)}-${JSON.stringify(task.id)}`}
                    className={`mm-dash-row ${task.overdue ? 'mm-dash-row-overdue' : 'mm-dash-row-today'}`}
                  >
                    <div className="mm-dash-row-info">
                      <p className="mm-dash-row-title">{task.description || 'Untitled task'}</p>
                      <div className="mm-dash-row-meta mm-tabular">
                        <span className={`mm-badge ${task.overdue ? 'mm-badge-overdue' : 'mm-badge-today'}`}>
                          {task.overdue ? 'Overdue' : 'Due today'}
                        </span>
                        <span>{task.owner || 'Unassigned'}</span>
                        <span>Due {task.deadline}</span>
                        <span>{task.meetingTitle || 'Saved meeting'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="mm-btn mm-btn-secondary mm-btn-sm"
                      disabled={actionDisabled}
                      onClick={() => handleOpenMeeting(task.meetingId)}
                    >
                      Open meeting
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Decision changes */}
          <section className="mm-section-card" aria-labelledby="mm-changes-heading">
            <div className="mm-section-head">
              <h2 id="mm-changes-heading">
                Decision changes
                <span className="mm-badge mm-badge-neutral mm-tabular">{dashChanges.length}</span>
              </h2>
            </div>

            {dashChanges.length === 0 ? (
              <p className="mm-muted-note">
                No decision changes linked yet. Open a meeting in Results to link a decision to an earlier one it replaces.
              </p>
            ) : (
              <div className="mm-dash-list">
                {dashChanges.map((change, index) => (
                  <article
                    key={`change-${JSON.stringify(change.current?.meetingId)}-${JSON.stringify(change.current?.segmentId)}-${index}`}
                    className="mm-dash-row"
                  >
                    <div className="mm-change-pair">
                      <div className="mm-change-side">
                        <strong>Previous decision</strong>
                        {change.previous ? (
                          <>
                            <p>{change.previous.text || 'Untitled decision'}</p>
                            <span className="mm-hint mm-tabular">
                              {change.previous.meetingTitle}
                              {change.previous.date ? ` · ${change.previous.date}` : ''}
                            </span>
                          </>
                        ) : (
                          <p className="mm-muted-note">Earlier meeting or decision is no longer available.</p>
                        )}
                      </div>
                      <div className="mm-change-side mm-change-side-new">
                        <strong>Updated decision</strong>
                        <p>{change.current?.text || 'Untitled decision'}</p>
                        <span className="mm-hint mm-tabular">
                          {change.current?.meetingTitle}
                          {change.current?.date ? ` · ${change.current.date}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="mm-decision-actions" style={{ width: '100%', justifyContent: 'flex-end' }}>
                      {change.previous && (
                        <button
                          type="button"
                          className="mm-btn mm-btn-ghost mm-btn-sm"
                          disabled={actionDisabled}
                          onClick={() => handleOpenMeeting(change.previous.meetingId)}
                        >
                          Open previous
                        </button>
                      )}
                      {change.current && (
                        <button
                          type="button"
                          className="mm-btn mm-btn-secondary mm-btn-sm"
                          disabled={actionDisabled}
                          onClick={() => handleOpenMeeting(change.current.meetingId)}
                        >
                          Open updated
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* All accepted & unreviewed tasks */}
        <section className="mm-section-card" aria-labelledby="mm-dash-tasks-heading">
          <div className="mm-section-head">
            <h2 id="mm-dash-tasks-heading">
              Tracked tasks
              <span className="mm-badge mm-badge-neutral mm-tabular">{filteredDashTasks.length}</span>
            </h2>
          </div>

          <div className="mm-dash-filter-bar">
            <div className="mm-field">
              <label htmlFor="mm-dash-status-filter" className="mm-label">
                Status
              </label>
              <select
                id="mm-dash-status-filter"
                className="mm-select"
                value={dashStatusFilter}
                onChange={(event) => setDashStatusFilter(event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="done">Completed</option>
                <option value="overdue">Overdue</option>
                <option value="due_today">Due today</option>
              </select>
            </div>

            <div className="mm-field">
              <label htmlFor="mm-dash-owner-filter" className="mm-label">
                Owner
              </label>
              <select
                id="mm-dash-owner-filter"
                className="mm-select"
                value={dashOwnerFilter}
                onChange={(event) => setDashOwnerFilter(event.target.value)}
              >
                <option value="all">All owners</option>
                <option value="__unassigned__">Unassigned</option>
                {dashOwners.map((owner) => (
                  <option key={owner} value={owner}>
                    {owner}
                  </option>
                ))}
              </select>
            </div>

            {hasDashFilters && (
              <button
                type="button"
                className="mm-btn mm-btn-ghost mm-btn-sm"
                onClick={() => {
                  setDashStatusFilter('all')
                  setDashOwnerFilter('all')
                }}
              >
                Clear filters
              </button>
            )}
          </div>

          {dashTasks.length === 0 ? (
            <p className="mm-muted-note">
              No active tasks in saved meetings yet. Rejected tasks are excluded automatically.
            </p>
          ) : filteredDashTasks.length === 0 ? (
            <p className="mm-muted-note">No tasks match the selected filters.</p>
          ) : (
            <div className="mm-dash-list">
              {filteredDashTasks.map((task) => {
                const taskKey = `${JSON.stringify(task.meetingId)}::${JSON.stringify(task.id)}`
                const isDueToday = dueTodayKeys.has(taskKey)
                const reviewLabel =
                  task.review === 'confirmed' ? 'Confirmed' : 'Unreviewed'
                return (
                  <article
                    key={taskKey}
                    className={`mm-dash-row ${task.overdue ? 'mm-dash-row-overdue' : isDueToday ? 'mm-dash-row-today' : ''}`}
                  >
                    <div className="mm-dash-row-info">
                      <p className="mm-dash-row-title">{task.description || 'Untitled task'}</p>
                      <div className="mm-dash-row-meta mm-tabular">
                        <span
                          className={`mm-badge ${
                            task.review === 'confirmed'
                              ? 'mm-badge-review-confirmed'
                              : 'mm-badge-review-unreviewed'
                          }`}
                        >
                          {reviewLabel}
                        </span>
                        <span
                          className={`mm-badge ${
                            task.status === 'done' ? 'mm-badge-done' : 'mm-badge-pending'
                          }`}
                        >
                          {task.status === 'done' ? 'Done' : 'Pending'}
                        </span>
                        {task.overdue && <span className="mm-badge mm-badge-overdue">Overdue</span>}
                        {!task.overdue && isDueToday && (
                          <span className="mm-badge mm-badge-today">Due today</span>
                        )}
                        <span>{task.owner || 'Unassigned'}</span>
                        <span>{task.deadline ? `Due ${task.deadline}` : 'No deadline'}</span>
                        <span>{task.meetingTitle || 'Saved meeting'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="mm-btn mm-btn-secondary mm-btn-sm"
                      disabled={actionDisabled}
                      onClick={() => handleOpenMeeting(task.meetingId)}
                    >
                      Open meeting
                    </button>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </section>
    )
  }

  const renderNewMeeting = () => (
    <section className="mm-form-wrap" aria-labelledby="mm-new-heading">
      <div className="mm-page-head">
        <div>
          <h1 id="mm-new-heading">New meeting</h1>
          <p>Add meeting details and choose a local audio file or record directly with consent.</p>
        </div>
      </div>

      <section className="mm-card mm-form" aria-labelledby="mm-offline-heading">
        <h2 id="mm-offline-heading">Offline transcription</h2>
        <p>Prepare once with internet access before your meeting. The first download is approximately 107 MB. Keep this browser profile and app address for offline use.</p>
        <p role="status">
          {safeApp.modelStatus?.cached
            ? 'Model and runtime ready for offline use.'
            : safeApp.modelStatus
              ? 'Offline preparation is incomplete. Connect to the internet and prepare the model.'
              : 'Model readiness has not been checked.'}
        </p>
        <div className="mm-form-actions">
          <button type="button" className="mm-btn mm-btn-primary" disabled={actionDisabled}
            onClick={() => runAction('Could not prepare model', () => safeApp.prepareOffline())}>
            Prepare offline transcription
          </button>
          <button type="button" className="mm-btn mm-btn-secondary" disabled={actionDisabled}
            onClick={() => runAction('Could not check model', () => safeApp.checkModel())}>
            Check model readiness
          </button>
        </div>
      </section>

      <section className="mm-card mm-form" aria-labelledby="mm-analysis-heading">
        <h2 id="mm-analysis-heading">Meeting analysis</h2>
        <label className="mm-label" htmlFor="mm-analysis-mode">Analysis method</label>
        <select id="mm-analysis-mode" className="mm-select" value={analysisMode} disabled={actionDisabled} onChange={event => setAnalysisMode(event.target.value)}>
          <option value="hosted">Hosted LLM — Groq Free plan</option>
          <option value="ollama" disabled={import.meta.env.VITE_LOCAL_OLLAMA_ENABLED === 'false'}>Ollama LLM — local summaries and task extraction</option>
          <option value="local">Local rules — limited extraction accuracy</option>
        </select>
        <p className="mm-hint">Choose hosted analysis to use the app without installing a local LLM. Ollama and local rules process text on this computer. Analysis never switches methods automatically.</p>
        {analysisMode === 'hosted' && <>
          <p>Meeting details and transcript text are sent to Groq for analysis. The recording stays in this browser. The app uses a shared Free-plan allowance, so availability is limited.</p>
          <p className="mm-hint"><a href="https://console.groq.com/docs/your-data" target="_blank" rel="noreferrer">Groq data handling and privacy controls</a></p>
          <label className="mm-consent-label">
            <input type="checkbox" checked={cloudConsent} disabled={actionDisabled} onChange={event => setCloudConsent(event.target.checked)} />
            I agree to send meeting details and transcript text to Groq for analysis.
          </label>
          <button type="button" className="mm-btn mm-btn-secondary" disabled={actionDisabled}
            onClick={() => runAction('Could not check hosted analysis', async () => {
              const response = await fetch('/api/hosted/status')
              if (!response.ok) throw new Error('Hosted analysis is unavailable. Ask the app owner to check the backend.')
              setHostedStatus(await response.json())
            })}>Check hosted analysis</button>
          <p role="status">{hostedStatus
            ? hostedStatus.ready ? 'Hosted analysis is configured. Shared free limits apply.' : hostedStatus.message
            : 'Select Check hosted analysis to check provider configuration.'}</p>
        </>}
        {analysisMode === 'ollama' && <>
          <button type="button" className="mm-btn mm-btn-secondary" disabled={actionDisabled}
            onClick={() => runAction('Could not check Ollama', async () => {
              const response = await fetch('/api/llm/status')
              if (!response.ok) throw new Error('Restart the local app server to enable Ollama.')
              const status = await response.json()
              setLlmStatus(status)
            })}>Check Ollama</button>
          <p role="status">{llmStatus
            ? llmStatus.ready ? `Ollama ready — ${llmStatus.model}` : llmStatus.running ? `Model missing. Run ollama pull ${llmStatus.model}.` : 'Ollama is not running. Start ollama serve.'
            : 'Select Check Ollama to verify the local model before processing.'}</p>
        </>}
      </section>

      <form className="mm-card mm-form" onSubmit={handleProcessSubmit} noValidate>
        <div className="mm-form-grid">
          <div className="mm-field">
            <label htmlFor={titleInputId} className="mm-label">
              Meeting title
            </label>
            <input
              id={titleInputId}
              type="text"
              className="mm-input"
              placeholder="Weekly product sync"
              value={title}
              disabled={formDisabled}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </div>

          <div className="mm-field">
            <label htmlFor={dateInputId} className="mm-label">
              Date
            </label>
            <input
              id={dateInputId}
              type="date"
              className="mm-input mm-tabular"
              value={date}
              disabled={formDisabled}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </div>
        </div>

        <div className="mm-field">
          <label htmlFor={participantsInputId} className="mm-label">
            Participant names (for task ownership)
          </label>
          <textarea
            id={participantsInputId}
            className="mm-textarea"
            placeholder="Separate names with commas or new lines"
            value={participantsText}
            disabled={formDisabled}
            onChange={(event) => setParticipantsText(event.target.value)}
            aria-describedby={`${participantsInputId}-hint`}
          />
          <p id={`${participantsInputId}-hint`} className="mm-hint">
            Enter each person’s name before processing, separated by commas or new lines. This helps identify who owns each action. You can continue without names, but accountability will show N/A.
          </p>
          {parsedParticipants.length > 0 && (
            <div className="mm-chips" aria-label="Parsed participant names">
              {parsedParticipants.map((name, index) => (
                <span key={`${name}-${index}`} className="mm-chip">
                  {name}
                </span>
              ))}
            </div>
          )}
        </div>

        <fieldset className="mm-fieldset" disabled={formDisabled}>
          <legend className="mm-legend">Audio source</legend>
          <div className="mm-source-tabs">
            <button
              type="button"
              className="mm-source-tab"
              aria-pressed={audioSourceMode === 'file'}
              disabled={isRecordingActive}
              onClick={() => setAudioSourceMode('file')}
            >
              <IconUpload />
              <span>Upload audio file</span>
            </button>
            <button
              type="button"
              className="mm-source-tab"
              aria-pressed={audioSourceMode === 'meeting'}
              disabled={isRecordingActive}
              onClick={() => setAudioSourceMode('meeting')}
            >
              <IconMic />
              <span>Record mic and screen</span>
            </button>
            <button
              type="button"
              className="mm-source-tab"
              aria-pressed={audioSourceMode === 'mic'}
              disabled={isRecordingActive}
              onClick={() => setAudioSourceMode('mic')}
            >
              <IconMic />
              <span>Mic only</span>
            </button>
          </div>

          <div className="mm-source-panel">
            {audioSourceMode === 'file' ? (
              <>
                <div className="mm-field">
                  <label htmlFor={fileInputId} className="mm-label">
                    Choose audio file
                  </label>
                  <input
                    ref={fileInputRef}
                    id={fileInputId}
                    type="file"
                    accept="audio/*"
                    className="mm-file-input"
                    onChange={handleFileChange}
                  />
                  <p className="mm-hint">Audio is kept in browser memory and never uploaded to the cloud.</p>
                </div>

                {selectedFile && (
                  <div className="mm-audio-summary">
                    <div className="mm-audio-summary-info">
                      <strong>{selectedFile.name}</strong>
                      <span className="mm-tabular">
                        {[selectedFile.type || 'Audio file', formatBytes(selectedFile.size)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mm-btn mm-btn-ghost mm-btn-sm"
                      onClick={handleClearFile}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="mm-rec-panel">
                {audioSourceMode === 'meeting' && (
                  <p className="mm-hint">Open Google Meet in another Chrome tab. When prompted, select that tab and turn on “Share tab audio”. MeetMind will also request your microphone. Use headphones to avoid echo. Screen video is not saved; only tab audio and microphone audio are recorded.</p>
                )}
                <label htmlFor={consentInputId} className="mm-consent-label">
                  <input
                    id={consentInputId}
                    type="checkbox"
                    checked={consentChecked}
                    disabled={isRecordingActive}
                    onChange={(event) => {
                      setConsentChecked(event.target.checked)
                      setRecError('')
                    }}
                  />
                  <span>
                    I have consent from all participants to record this meeting locally on this device.
                  </span>
                </label>

                {recError && (
                  <div className="mm-alert mm-alert-error" role="alert">
                    <div className="mm-alert-body">
                      <strong>Recording issue</strong>
                      <span>{recError}</span>
                    </div>
                    <button
                      type="button"
                      className="mm-btn mm-btn-secondary mm-btn-sm"
                      disabled={!consentChecked || isRecordingActive}
                      onClick={handleStartRecording}
                    >
                      Try again
                    </button>
                  </div>
                )}

                {!isRecordingActive ? (
                  <div className="mm-rec-controls">
                    <button
                      type="button"
                      className="mm-btn mm-btn-primary"
                      disabled={!consentChecked || formDisabled}
                      onClick={handleStartRecording}
                    >
                      <IconMic />
                      <span>{recordedBlob ? 'Record again' : audioSourceMode === 'meeting' ? 'Select Meet tab and record' : 'Start recording'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="mm-rec-status" role="status" aria-live="polite">
                      <span className="mm-rec-status-left">
                        <span
                          className={`mm-rec-dot ${recState === 'paused' ? 'mm-rec-dot-paused' : ''}`}
                          aria-hidden="true"
                        />
                        {recState === 'requesting' && (audioSourceMode === 'meeting' ? 'Waiting for Meet tab and microphone access…' : 'Requesting microphone access…')}
                        {recState === 'recording' && 'Recording'}
                        {recState === 'paused' && 'Paused'}
                        {recState === 'stopping' && 'Finalizing audio…'}
                        {(recState === 'idle' || recState === 'error') && controllerRecording && 'Recording in progress'}
                      </span>
                      <span className="mm-rec-timer mm-tabular">{formatSeconds(recSeconds)}</span>
                    </div>

                    <div className="mm-rec-controls">
                      {recState === 'recording' && (
                        <button
                          type="button"
                          className="mm-btn mm-btn-secondary"
                          onClick={handlePauseRecording}
                        >
                          Pause
                        </button>
                      )}
                      {recState === 'paused' && (
                        <button
                          type="button"
                          className="mm-btn mm-btn-secondary"
                          onClick={handleResumeRecording}
                        >
                          Resume
                        </button>
                      )}
                      <button
                        type="button"
                        className="mm-btn mm-btn-primary"
                        disabled={recState !== 'recording' && recState !== 'paused'}
                        onClick={handleStopRecording}
                      >
                        Stop &amp; use recording
                      </button>
                      <button
                        type="button"
                        className="mm-btn mm-btn-danger-outline"
                        disabled={recState === 'stopping'}
                        onClick={handleCancelRecording}
                      >
                        Cancel
                      </button>
                    </div>

                    <p className="mm-hint">Stop recording, then select Process meeting to transcribe audio locally and generate minutes using the selected analysis method.</p>
                  </>
                )}

                {recordedBlob && !isRecordingActive && (
                  <div className="mm-audio-summary">
                    <div className="mm-audio-summary-info">
                      <strong>Microphone recording ready</strong>
                      <span className="mm-tabular">
                        {[
                          formatSeconds(recordedDuration),
                          formatBytes(recordedBlob.size),
                          recordedBlob.type || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mm-btn mm-btn-ghost mm-btn-sm"
                      onClick={() => {
                        setRecordedBlob(null)
                        setRecordedDuration(0)
                      }}
                    >
                      Discard
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </fieldset>

        <div className="mm-form-actions">
          <button
            type="button"
            className="mm-btn mm-btn-ghost"
            onClick={() => navigate('home')}
            disabled={formDisabled}
          >
            Back
          </button>
          <button
            type="submit"
            className="mm-btn mm-btn-primary"
            disabled={formDisabled || isRecordingActive || !activeAudioBlob || !title.trim() || (analysisMode === 'hosted' && !cloudConsent)}
          >
            {isBusy ? 'Processing…' : 'Process meeting'}
          </button>
        </div>
      </form>
    </section>
  )

  const renderHistory = () => (
    <section aria-labelledby="mm-history-heading">
      <div className="mm-page-head">
        <div>
          <h1 id="mm-history-heading">History</h1>
          <p>Open a saved meeting to review its transcript, decisions, and tasks.</p>
        </div>
        <button
          type="button"
          className="mm-btn mm-btn-primary"
          onClick={() => navigate('new')}
          disabled={isBusy}
        >
          <IconPlus />
          <span>New meeting</span>
        </button>
      </div>

      {history.length > 0 && <div className="mm-section-card" style={{ marginBottom: 20 }}>
        <label>Search title <input value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} /></label>
        <label>From <input type="date" value={historyFrom} onChange={(event) => setHistoryFrom(event.target.value)} /></label>
        <label>To <input type="date" value={historyTo} onChange={(event) => setHistoryTo(event.target.value)} /></label>
        <button type="button" className="mm-btn mm-btn-ghost mm-btn-sm" onClick={() => { setHistoryQuery(''); setHistoryFrom(''); setHistoryTo('') }}>Clear filters</button>
        <label><input type="checkbox" checked={includeTranscript} onChange={(event) => setIncludeTranscript(event.target.checked)} /> Include transcript in PDF exports</label>
      </div>}
      {history.length === 0 ? (
        <div className="mm-empty">
          <div className="mm-home-empty-icon" aria-hidden="true">
            <IconFolder />
          </div>
          <h2>No saved meetings</h2>
          <p>
            Processed meetings you save will be listed here. MeetMind does not include placeholder or sample records.
          </p>
          <div className="mm-empty-actions">
            <button type="button" className="mm-btn mm-btn-primary" onClick={() => navigate('new')}>
              Create your first meeting
            </button>
          </div>
        </div>
      ) : (
        filteredHistory.length === 0 ? <div className="mm-empty"><h2>No meetings match</h2><p>Try changing or clearing the search filters.</p></div> : <div className="mm-history-list">
          {filteredHistory.map((item) => {
            const itemParticipants = getParticipantNames(item)
            const itemTasks = Array.isArray(item.tasks) ? item.tasks.length : null
            const itemScore = formatScore(item.accountabilityScore)
            const isOpenNow = meeting && hasValidId(meeting.id) && String(meeting.id) === String(item.id)

            return (
              <article key={String(item.id)} className="mm-history-item">
                <div className="mm-history-info">
                  <div className="mm-history-title-row">
                    <h2 className="mm-history-title">{item.title || 'Untitled meeting'}</h2>
                    {isOpenNow && <span className="mm-badge mm-badge-done">Open</span>}
                    {itemScore !== null && (
                      <span className="mm-badge mm-badge-neutral mm-tabular">
                        Score {itemScore}
                      </span>
                    )}
                  </div>
                  <div className="mm-history-meta mm-tabular">
                    <span>{item.date || 'No date'}</span>
                    {Number.isFinite(item.duration) && <span>{formatSeconds(item.duration)}</span>}
                    {item.language && <span>{item.language}</span>}
                    {itemTasks !== null && (
                      <span>
                        {itemTasks} {itemTasks === 1 ? 'task' : 'tasks'}
                      </span>
                    )}
                    {itemParticipants.length > 0 && (
                      <span>{itemParticipants.join(', ')}</span>
                    )}
                  </div>
                </div>

                <div className="mm-history-actions">
                  <button
                    type="button"
                    className="mm-btn mm-btn-secondary mm-btn-sm"
                    disabled={actionDisabled}
                    onClick={() => handleOpenMeeting(item.id)}
                  >
                    Open
                  </button>
                  {typeof safeApp.openArchive === 'function' && <button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => runAction('Could not open archived PDF', () => safeApp.openArchive(item.id))}>View PDF</button>}
                  {typeof safeApp.downloadArchive === 'function' && <button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => runAction('Could not download archived PDF', () => safeApp.downloadArchive(item.id))}>Download PDF</button>}
                  <button
                    type="button"
                    className="mm-btn mm-btn-danger-outline mm-btn-sm"
                    disabled={actionDisabled}
                    onClick={() =>
                      setDeleteTarget({
                        id: item.id,
                        title: item.title || 'Untitled meeting',
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )

  const renderResults = () => {
    if (!meeting) {
      return (
        <section aria-labelledby="mm-results-empty-heading">
          <div className="mm-empty">
            <h2 id="mm-results-empty-heading">No meeting open</h2>
            <p>
              Process a new recording or open a saved meeting from History to inspect the summary, tasks, and transcript evidence.
            </p>
            <div className="mm-empty-actions">
              <button type="button" className="mm-btn mm-btn-primary" onClick={() => navigate('new')}>
                New meeting
              </button>
              <button type="button" className="mm-btn mm-btn-secondary" onClick={() => navigate('history')}>
                View history
              </button>
            </div>
          </div>
        </section>
      )
    }

    return (
      <section aria-labelledby="mm-results-heading">
        <datalist id={participantListId}>
          {meetingParticipants.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <header className="mm-results-header">
          <div className="mm-results-title-block">
            <h1 id="mm-results-heading">{meeting.title || 'Untitled meeting'}</h1>
            <div className="mm-meta-row mm-tabular">
              <span>{meeting.date || 'No date'}</span>
              {Number.isFinite(meeting.duration) && (
                <span>Duration: {formatSeconds(meeting.duration)}</span>
              )}
              {meeting.language && <span>Language: {meeting.language}</span>}
              {hasValidId(meeting.id) && (
                <span className="mm-mono">ID: {String(meeting.id)}</span>
              )}
            </div>
            {meetingParticipants.length > 0 ? (
              <div className="mm-chips" aria-label="Participants">
                {meetingParticipants.map((name, index) => (
                  <span key={`${name}-${index}`} className="mm-chip">
                    {name}
                  </span>
                ))}
              </div>
            ) : (
              <span className="mm-hint">No participants listed</span>
            )}
          </div>

          <div className="mm-results-side">
            <div className="mm-score-pill" aria-label="Accountability score">
              <span className="mm-score-value mm-tabular">{scoreText ?? '—'}</span>
              <div className="mm-score-label">
                <strong>Accountability</strong>
                <span>{scoreText === null ? 'No tasks scored' : 'Owner & deadline fill'}</span>
                {scoreText !== null && (
                  <div className="mm-score-bar" aria-hidden="true">
                    <span style={{ width: `${scoreClamped}%` }} />
                  </div>
                )}
              </div>
            </div>

            <div className="mm-results-actions">
              <button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" disabled={actionDisabled} onClick={() => setShowManualEditor(true)}>Edit all details</button>
              <button
                type="button"
                className="mm-btn mm-btn-primary mm-btn-sm"
                disabled={actionDisabled}
                onClick={handleSaveMeeting}
              >
                Save
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-secondary mm-btn-sm"
                disabled={actionDisabled}
                onClick={handleExportPDF}
              >
                Export PDF
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-ghost mm-btn-sm"
                disabled={formDisabled}
                onClick={requestCloseMeeting}
              >
                Close
              </button>
            </div>
          </div>
        </header>

        <div className="mm-results-metrics">
          <div><span>Action items</span><strong>{String(tasks.length).padStart(2, '0')}</strong><small>{tasks.filter(task => task.owner).length} assigned · {tasks.filter(task => !task.owner).length} need an owner</small></div>
          <div><span>Decisions</span><strong>{String(decisions.length).padStart(2, '0')}</strong><small>Recorded from this meeting</small></div>
          <div><span>Open questions</span><strong>{String(questions.length).padStart(2, '0')}</strong><small>{questions.length ? 'Still need a response' : 'Nothing unanswered'}</small></div>
        </div>
        <div className="mm-results-layout">
          <div className="mm-results-column">
        <div className="mm-summary-card">
          <h2>Meeting summary</h2>
          {typeof safeApp.reanalyze === 'function' && import.meta.env.VITE_LOCAL_OLLAMA_ENABLED !== 'false' && <button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" disabled={actionDisabled}
            onClick={() => {
              if (window.confirm('Replace the current summary, tasks, decisions and open questions with a new Ollama analysis? Task edits will be replaced. Saved history changes only when you save.')) {
                runAction('Could not reanalyse meeting', () => safeApp.reanalyze('ollama'))
              }
            }}>Reanalyse with Ollama</button>}
          {typeof safeApp.reanalyze === 'function' && <button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" disabled={actionDisabled}
            onClick={() => {
              if (window.confirm('Send this meeting transcript and details to Groq for hosted analysis and replace the current summary and suggestions? Task edits will be replaced. Saved history changes only when you save.')) {
                runAction('Could not reanalyse meeting', () => safeApp.reanalyze('hosted', { cloudConsent: true }))
              }
            }}>Reanalyse with hosted LLM</button>}


              <p className="mm-hint">Analysis method — {meeting.analysisMode === 'hosted' ? 'Hosted Groq · ' + (meeting.analysisModel || 'hosted model') : meeting.analysisMode === 'ollama' ? `Ollama · ${meeting.analysisModel || 'local model'}` : 'Local rules · limited accuracy'}</p>
          <p>{meeting.summary ? meeting.summary : 'No summary was provided for this meeting.'}</p>
          {meeting.analysisState === 'failed' && <p role="status" className="mm-rejected-note">Analysis has not completed. Empty lists do not mean there were no tasks, decisions or open questions.</p>}
          {meeting.analysisWarnings?.length > 0 && <details className="mm-hint">
            <summary>Analysis review notices ({meeting.analysisWarnings.length})</summary>
            <ul>{meeting.analysisWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
          </details>}
          {meeting.analysisSuggestions?.length > 0 && <details className="mm-hint">
            <summary>Unverified decision and question suggestions ({meeting.analysisSuggestions.length})</summary>
            {meeting.analysisSuggestions.map((item, i) => <div key={i}>
              <strong>{item.kind === 'decision' ? 'Decision suggestion' : 'Question suggestion'}</strong>
              <p>{item.text}</p><p>{item.reason}</p>
              {item.evidenceQuote && <blockquote>{item.evidenceQuote}</blockquote>}
            </div>)}
          </details>}
        </div>

            {/* Tasks */}
            <section className="mm-section-card" aria-labelledby="mm-tasks-heading">
              <div className="mm-section-head">
                <h2 id="mm-tasks-heading">
                  Action items
                  <span className="mm-badge mm-badge-neutral mm-tabular">{tasks.length}</span>
                </h2>
                {tasks.length > 0 && (
                  <div className="mm-segmented-toggle" role="group" aria-label="Filter tasks by review">
                    <button
                      type="button"
                      aria-pressed={taskReviewFilter === 'all'}
                      onClick={() => setTaskReviewFilter('all')}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      aria-pressed={taskReviewFilter === 'active'}
                      onClick={() => setTaskReviewFilter('active')}
                    >
                      Active ({tasks.filter(isIncludedTask).length})
                    </button>
                    <button
                      type="button"
                      aria-pressed={taskReviewFilter === 'rejected'}
                      onClick={() => setTaskReviewFilter('rejected')}
                    >
                      Rejected ({rejectedTaskCount})
                    </button>
                    <button type="button"
                      aria-pressed={taskReviewFilter === 'verification'}
                      onClick={() => setTaskReviewFilter('verification')}>
                      Needs verification ({tasks.filter(t => t.evidenceStatus === 'unverified' && t.review !== 'confirmed' && t.review !== 'rejected').length})
                    </button>
                  </div>
                )}
              </div>

              {tasks.length === 0 ? (
                <p className="mm-muted-note">No tasks extracted from this meeting.</p>
              ) : visibleTasks.length === 0 ? (
                <p className="mm-muted-note">
                  {taskReviewFilter === 'rejected'
                    ? 'No rejected tasks in this meeting.'
                    : taskReviewFilter === 'verification'
                      ? 'No tasks need source verification.'
                      : 'No active tasks. Check the Needs verification or Rejected filters.'}
                </p>
              ) : (
                <div className="mm-task-list">
                  {visibleTasks.map((task, index) => {
                    const key = hasValidId(task.id) ? String(task.id) : `task-${index}`
                    const segment = hasValidId(task.segmentId)
                      ? segmentById.get(String(task.segmentId)) ?? null
                      : null
                    const isSourceActive =
                      hasValidId(task.segmentId) && activeSegmentId === String(task.segmentId)
                    return (
                      <TaskRow
                        key={key}
                        task={task}
                        participantListId={participantListId}
                        disabled={actionDisabled}
                        segment={segment}
                        isSourceActive={isSourceActive}
                        hasAudio={hasAudio}
                        onEditTask={handleEditTask}
                        onSelectSource={handleSelectSource}
                        reviewReasons={reportInsights?.reviewItems.filter((item) => item.taskId != null && String(item.taskId) === String(task.id)).flatMap((item) => item.reasons) || []}
                      />
                    )
                  })}
                </div>
              )}
            </section>

            {/* Decisions */}
            <section className="mm-section-card" aria-labelledby="mm-decisions-heading">
              <div className="mm-section-head">
                <h2 id="mm-decisions-heading">
                  Decisions
                  <span className="mm-badge mm-badge-neutral mm-tabular">{decisions.length}</span>
                </h2>
              </div>

              {decisions.length === 0 ? (
                <p className="mm-muted-note">No decisions extracted from this meeting.</p>
              ) : (
                <div className="mm-evidence-list">
                  {decisions.map((item, index) => {
                    const segment = hasValidId(item.segmentId)
                      ? segmentById.get(String(item.segmentId)) ?? null
                      : null
                    const seekTime = resolveSeekTime(item, segment)
                    const isActive =
                      hasValidId(item.segmentId) && activeSegmentId === String(item.segmentId)
                    const hasSourceRef = hasValidId(item.segmentId) || seekTime !== null
                    const replacesRef = item.replaces ?? null
                    const replacedMatch = replacesRef
                      ? earlierDecisionLookup.get(
                          `${JSON.stringify(replacesRef.meetingId)}::${JSON.stringify(replacesRef.segmentId)}`,
                        ) ?? null
                      : null
                    const isLinking = linkingDecisionIndex === index

                    return (
                      <article
                        key={`decision-${item.segmentId ?? 'none'}-${index}`}
                        className={`mm-evidence-item ${isActive ? 'mm-evidence-item-active' : ''}`}
                      >
                        <p>{item.text || 'Untitled decision'}</p>

                        {replacesRef && (
                          <div className="mm-replaces-box">
                            <strong>Replaces earlier decision</strong>
                            {replacedMatch ? (
                              <span>
                                {replacedMatch.meetingTitle}
                                {replacedMatch.date ? ` (${replacedMatch.date})` : ''} — {replacedMatch.text}
                              </span>
                            ) : (
                              <span>
                                Linked meeting {String(replacesRef.meetingId)}, segment #{String(replacesRef.segmentId)}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mm-decision-actions">
                          {hasSourceRef && (
                            <button
                              type="button"
                              className="mm-source-link mm-tabular"
                              aria-pressed={isActive}
                              onClick={() => handleSelectSource(item)}
                            >
                              {hasAudio ? <IconLink /> : <IconQuote />}
                              <span>
                                {seekTime !== null ? `Source · ${formatSeconds(seekTime)}` : 'View source'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            className="mm-task-review-btn"
                            disabled={actionDisabled}
                            onClick={() => {
                              if (isLinking) {
                                setLinkingDecisionIndex(null)
                                setLinkCandidateValue('')
                              } else {
                                setLinkingDecisionIndex(index)
                                setLinkCandidateValue(
                                  replacesRef
                                    ? `${JSON.stringify(replacesRef.meetingId)}::${JSON.stringify(replacesRef.segmentId)}`
                                    : '',
                                )
                              }
                            }}
                          >
                            {replacesRef ? 'Change link' : 'Link earlier decision'}
                          </button>

                          {replacesRef && (
                            <button
                              type="button"
                              className="mm-task-review-btn"
                              disabled={actionDisabled}
                              onClick={() => handleLinkDecision(index, null)}
                            >
                              Remove link
                            </button>
                          )}
                        </div>

                        {isLinking && (
                          <div className="mm-link-editor">
                            <label htmlFor={`mm-dec-link-${index}`} className="mm-task-review-label">
                              Select the earlier decision replaced by this one
                            </label>
                            {earlierDecisions.length === 0 ? (
                              <p className="mm-hint">
                                No saved decisions from earlier meetings are available to link yet.
                              </p>
                            ) : (
                              <select
                                id={`mm-dec-link-${index}`}
                                className="mm-select"
                                value={linkCandidateValue}
                                disabled={actionDisabled}
                                onChange={(event) => setLinkCandidateValue(event.target.value)}
                              >
                                <option value="">Choose an earlier decision…</option>
                                {earlierDecisions.map((cand) => (
                                  <option key={cand.key} value={cand.key}>
                                    {cand.date ? `${cand.date} · ` : ''}
                                    {cand.meetingTitle}: {cand.text}
                                  </option>
                                ))}
                              </select>
                            )}
                            <div className="mm-link-editor-actions">
                              <button
                                type="button"
                                className="mm-btn mm-btn-ghost mm-btn-sm"
                                onClick={() => {
                                  setLinkingDecisionIndex(null)
                                  setLinkCandidateValue('')
                                }}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="mm-btn mm-btn-primary mm-btn-sm"
                                disabled={actionDisabled || !linkCandidateValue}
                                onClick={() => {
                                  const selected = earlierDecisions.find((c) => c.key === linkCandidateValue)
                                  if (!selected) return
                                  handleLinkDecision(index, {
                                    meetingId: selected.meetingId,
                                    segmentId: selected.segmentId,
                                  })
                                }}
                              >
                                Link decision
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {reportInsights?.reviewItems.some((item) => item.taskId == null) && <section className="mm-section-card" aria-labelledby="mm-review-insights-heading"><div className="mm-section-head"><h2 id="mm-review-insights-heading">Other review items</h2></div>{reportInsights.reviewItems.filter((item) => item.taskId == null).map((item, index) => <article className="mm-evidence-item" key={`review-${index}`}><p>{item.text}</p><p className="mm-rejected-note">{item.reasons.map((reason) => REVIEW_REASONS[reason] || reason).join('; ')}</p></article>)}</section>}

            {/* Questions */}
            <section className="mm-section-card" aria-labelledby="mm-questions-heading">
              <div className="mm-section-head">
                <h2 id="mm-questions-heading">
                  Open questions
                  <span className="mm-badge mm-badge-neutral mm-tabular">{questions.length}</span>
                </h2>
              </div>

              {questions.length === 0 ? (
                <p className="mm-muted-note">{meeting.analysisState === 'failed' ? 'Analysis unavailable. Retry to extract open questions.' : meeting.analysisState === 'partial' ? 'No verified open questions extracted. Review the transcript.' : 'No unanswered questions found.'}</p>
              ) : (
                <div className="mm-evidence-list">
                  {questions.map((item, index) => {
                    const segment = hasValidId(item.segmentId)
                      ? segmentById.get(String(item.segmentId)) ?? null
                      : null
                    const seekTime = resolveSeekTime(item, segment)
                    const isActive =
                      hasValidId(item.segmentId) && activeSegmentId === String(item.segmentId)
                    const hasSourceRef = hasValidId(item.segmentId) || seekTime !== null

                    return (
                      <article
                        key={`question-${item.segmentId ?? 'none'}-${index}`}
                        className={`mm-evidence-item ${isActive ? 'mm-evidence-item-active' : ''}`}
                      >
                        <p>{item.text || 'Untitled question'}</p>
                        {hasSourceRef && (
                          <button
                            type="button"
                            className="mm-source-link mm-tabular"
                            aria-pressed={isActive}
                            onClick={() => handleSelectSource(item)}
                          >
                            {hasAudio ? <IconLink /> : <IconQuote />}
                            <span>
                              {seekTime !== null ? `Source · ${formatSeconds(seekTime)}` : 'View source'}
                            </span>
                          </button>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Audio & Source Transcript */}
          <aside className="mm-section-card mm-transcript-panel" aria-labelledby="mm-transcript-heading">
            <div className="mm-section-head">
              <h2 id="mm-transcript-heading">Transcript</h2>
              <div className="mm-segmented-toggle" role="group" aria-label="Transcript view">
                <button
                  type="button"
                  aria-pressed={transcriptMode === 'segments'}
                  onClick={() => setTranscriptMode('segments')}
                >
                  Segments
                </button>
                <button
                  type="button"
                  aria-pressed={transcriptMode === 'raw'}
                  onClick={() => setTranscriptMode('raw')}
                >
                  Full text
                </button>
              </div>
            </div>

            {hasAudio ? (
              <div className="mm-audio-box">
                <audio
                  ref={audioRef}
                  controls
                  preload="metadata"
                  onLoadedMetadata={handleAudioMetadataLoaded}
                  aria-label="Meeting audio playback"
                />
                <span className="mm-hint">Select any source link or segment to jump to that timestamp.</span>
              </div>
            ) : (
              <div className="mm-audio-unavailable">
                Audio playback is not available for this meeting. Source links highlight the saved transcript text instead.
              </div>
            )}

            {transcriptMode === 'segments' ? (
              segments.length === 0 ? (
                <p className="mm-muted-note">No timestamped transcript segments available.</p>
              ) : (
                <div className="mm-segment-list">
                  {segments.map((segment) => {
                    const key = String(segment.id)
                    const isActive = activeSegmentId === key
                    return (
                      <button
                        key={key}
                        type="button"
                        ref={(node) => {
                          if (node) segmentRefs.current.set(key, node)
                          else segmentRefs.current.delete(key)
                        }}
                        className={`mm-segment ${isActive ? 'mm-segment-active' : ''}`}
                        onClick={() => handleSegmentClick(segment)}
                      >
                        <span className="mm-segment-meta mm-tabular">
                          <span>
                            {formatSeconds(segment.start)}
                            {Number.isFinite(segment.end) ? ` – ${formatSeconds(segment.end)}` : ''}
                          </span>
                          {segment.speaker && (
                            <span className="mm-speaker-label">{segment.speaker}</span>
                          )}
                          <span className="mm-mono">#{key}</span>
                        </span>
                        <span className="mm-segment-text">{segment.text}</span>
                      </button>
                    )
                  })}
                </div>
              )
            ) : meeting.transcript ? (
              <pre className="mm-raw-transcript">{meeting.transcript}</pre>
            ) : (
              <p className="mm-muted-note">No transcript text available.</p>
            )}

            {sourceNote && (
              <p className="mm-source-fallback" role="status">
                {sourceNote}
              </p>
            )}
          </aside>
        </div>
      </section>
    )
  }

  return (
    <div className="mm-shell">
      <a href="#mm-main" className="mm-skip-link">
        Skip to content
      </a>

      <header className="mm-topbar">
        <div className="mm-topbar-inner">
          <button type="button" className="mm-brand" onClick={() => navigate('home')}>
            <img src="/meetmind-logo.svg" alt="" width="30" height="30" />
            <span>MeetMind</span>
          </button>

          <span className="mm-sidebar-label">Workspace</span>
          <nav className="mm-nav" aria-label="Workspace navigation">
            {VIEWS.map((tab) => {
              const isCurrent = view === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  className="mm-nav-btn"
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => navigate(tab.id)}
                >
                  <span className={`mm-nav-icon mm-nav-icon-${tab.id}`} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.id === 'dashboard' && dashReminders.length > 0 && (
                    <span className="mm-nav-count mm-tabular">{dashReminders.length}</span>
                  )}
                  {tab.id === 'history' && history.length > 0 && (
                    <span className="mm-nav-count mm-tabular">{history.length}</span>
                  )}
                  {tab.id === 'results' && meeting && (
                    <span className="mm-live-dot" aria-label="Meeting open" />
                  )}
                </button>
              )
            })}
          </nav>

          <div className="mm-sidebar-note"><span className="mm-sidebar-note-dot" />Local workspace<p>Meeting records stay in this browser.</p></div>
          <div className="mm-topbar-actions">
            {isRecordingActive && view !== 'new' && (
              <button
                type="button"
                className="mm-rec-pill mm-tabular"
                onClick={() => navigate('new')}
              >
                <span
                  className={`mm-rec-dot ${recState === 'paused' ? 'mm-rec-dot-paused' : ''}`}
                  aria-hidden="true"
                />
                <span>{recState === 'paused' ? 'Paused' : 'Rec'} {formatSeconds(recSeconds)}</span>
              </button>
            )}
            <button
              type="button"
              className="mm-btn mm-btn-primary mm-btn-sm mm-topbar-cta"
              onClick={() => navigate('new')}
              disabled={isBusy}
            >
              <IconPlus />
              <span>New</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mm-workspace-bar"><span>Workspace <span className="mm-workspace-slash">/</span> <strong>{view === 'new' ? 'New meeting' : view === 'results' ? 'Meeting results' : view === 'dashboard' ? 'Dashboard' : view === 'history' ? 'History' : 'Home'}</strong></span><div className="mm-workspace-bar-right"><span className="mm-workspace-state"><i />{view === 'results' && safeApp.dirty ? 'Review before saving' : 'Your meeting workspace'}</span><button type="button" className="mm-btn mm-btn-primary mm-btn-sm" onClick={() => navigate('new')} disabled={isBusy}><IconPlus /> New meeting</button></div></div>

      {safeApp.analysisDraft?.error && <section className="mm-card mm-form" aria-labelledby="mm-retained-transcript">
        <h2 id="mm-retained-transcript">Transcript retained</h2>
        <p><strong>{safeApp.analysisDraft.meeting.title}</strong> — {safeApp.analysisDraft.meeting.date}</p>
        <p>Transcription succeeded, but analysis did not complete. Retry without recording or transcribing again, or open the transcript to save it.</p>
        <p className="mm-hint">{safeApp.analysisDraft.error}</p>
        <details><summary>View retained transcript</summary><p>{safeApp.analysisDraft.meeting.transcript}</p></details>
        <div className="mm-form-actions">
          <button type="button" className="mm-btn mm-btn-primary" disabled={actionDisabled}
            onClick={() => {
              const hostedDraft = safeApp.analysisDraft.mode === 'hosted'
              if (hostedDraft && !window.confirm('Send this retained transcript and meeting details to Groq again for hosted analysis?')) return
              runAction('Could not retry analysis', () => safeApp.retryAnalysis({ cloudConsent: hostedDraft }), { openResultsOnResolve: true })
            }}>Retry analysis</button>
          <button type="button" className="mm-btn mm-btn-secondary" disabled={actionDisabled}
            onClick={() => runAction('Could not open transcript', () => safeApp.openTranscriptDraft(), { openResultsOnResolve: true })}>Open transcript to save</button>
          <button type="button" className="mm-btn mm-btn-ghost" disabled={actionDisabled}
            onClick={() => {
              if (window.confirm('Discard the retained transcript draft? Save or open it first if you need to keep the text.')) {
                runAction('Could not discard transcript', () => safeApp.discardAnalysisDraft())
              }
            }}>Discard retained transcript</button>
        </div>
      </section>}

      {(statusMessage || isBusy || notice || isOnline !== null || isShellCached) && (
        <div className="mm-status-region">
          <div className="mm-status-row">
            {(statusMessage || isBusy) && (
              <div
                className={`mm-status-bar ${isBusy ? 'mm-status-bar-busy' : ''}`}
                role="status"
                aria-live="polite"
                style={{ flex: '1 1 260px' }}
              >
                {isBusy && <span className="mm-spinner" aria-hidden="true" />}
                <span>{statusMessage || (isBusy ? 'Working…' : '')}</span>
              </div>
            )}

            {(isOnline !== null || isShellCached) && (
              <div className="mm-conn-group" aria-label="Connection and cache status">
                {isOnline !== null && (
                  <span
                    className={`mm-conn-pill ${isOnline ? 'mm-conn-online' : 'mm-conn-offline'}`}
                    title={
                      isOnline
                        ? 'Browser reports a network connection.'
                        : 'Browser is offline. Local history remains readable; speech models require prior download.'
                    }
                  >
                    <span className="mm-conn-dot" aria-hidden="true" />
                    {isOnline ? 'Online' : 'Offline'}
                  </span>
                )}
                {isShellCached && (
                  <span
                    className="mm-conn-pill mm-conn-cached"
                    title="Application assets are cached for offline launch. Speech transcription models may not be cached."
                  >
                    App shell cached
                  </span>
                )}
              </div>
            )}
          </div>

          {isOnline === false && (
            <p className="mm-cache-note">
              Offline mode active. Saved meetings remain accessible locally
              {isShellCached
                ? '; app assets are cached, though speech transcription models still depend on separate local availability.'
                : '; speech transcription models may be unavailable until downloaded.'}
            </p>
          )}

          {notice && (
            <div
              className={`mm-alert ${notice.type === 'error' ? 'mm-alert-error' : 'mm-alert-success'}`}
              role={notice.type === 'error' ? 'alert' : 'status'}
            >
              <div className="mm-alert-body">
                <strong>{notice.title}</strong>
                {notice.detail && <span>{notice.detail}</span>}
              </div>
              <button
                type="button"
                className="mm-btn-icon"
                aria-label="Dismiss notification"
                onClick={() => setNotice(null)}
              >
                <IconClose />
              </button>
            </div>
          )}
        </div>
      )}

      <main
        id="mm-main"
        ref={mainRef}
        tabIndex={-1}
        className={`mm-main ${view === 'home' ? 'mm-main-home' : ''}`}
      >
        {view === 'home' && renderHome()}
        {view === 'new' && renderNewMeeting()}
        {view === 'dashboard' && renderDashboard()}
        {view === 'history' && renderHistory()}
        {view === 'results' && renderResults()}
        {view === 'results' && meeting && showManualEditor && <ManualEditor meeting={meeting} disabled={actionDisabled} onClose={() => setShowManualEditor(false)} onSave={next => safeApp.replaceMeeting(next)} />}
      </main>

      {deleteTarget && (
        <div
          className="mm-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !formDisabled) {
              setDeleteTarget(null)
            }
          }}
        >
          <div
            className="mm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteTitleId}
          >
            <h2 id={deleteTitleId}>Delete saved meeting?</h2>
            <p>
              Remove <strong>{deleteTarget.title}</strong> from your local history. This cannot be undone.
            </p>
            <div className="mm-modal-actions">
              <button
                ref={cancelDeleteBtnRef}
                type="button"
                className="mm-btn mm-btn-secondary"
                disabled={formDisabled}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="mm-btn mm-btn-danger"
                disabled={formDisabled}
                onClick={handleConfirmDelete}
              >
                {localBusy ? 'Deleting…' : 'Delete meeting'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingNavigation && (
        <div className="mm-modal-backdrop">
          <section className="mm-modal" role="dialog" aria-modal="true" aria-labelledby="mm-unsaved-title">
            <h2 id="mm-unsaved-title">Unsaved meeting changes</h2>
            <p>Save your changes before leaving this meeting?</p>
            <div className="mm-modal-actions">
              <button type="button" className="mm-btn mm-btn-primary" disabled={formDisabled} onClick={() => finishPendingNavigation(true)}>Save</button>
              <button type="button" className="mm-btn mm-btn-danger-outline" disabled={formDisabled} onClick={() => finishPendingNavigation(false)}>Discard</button>
              <button type="button" className="mm-btn mm-btn-secondary" disabled={formDisabled} onClick={() => setPendingNavigation(null)}>Cancel</button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

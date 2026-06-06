import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Recorder, SAMPLE_RATE } from './recorder'
import './App.css'

type Status = 'idle' | 'recording' | 'transcribing'

// The settings window. Lives in the tray and shows on demand.
// The hotkey loop runs here: hotkey -> record mic -> send to backend ->
// backend runs whisper + pastes -> we show the result.
function App() {
  const platform = window.shuuuu?.platform ?? 'darwin'
  // On macOS the "Alt" accelerator IS the Option key, so we show ⌥ Option.
  const hotkey = platform === 'darwin' ? '⌥ Option + Space' : 'Ctrl + Space'

  const [status, setStatus] = useState<Status>('idle')
  const [lastText, setLastText] = useState('')
  const [language, setLanguage] = useState('en')
  const [autoPaste, setAutoPaste] = useState(true)
  const [playSound, setPlaySound] = useState(true)
  const [launchAtLogin, setLaunchAtLogin] = useState(false)

  const recorder = useRef(new Recorder())

  // Keep the latest language in a ref so the hotkey handler (registered once)
  // always reads the current dropdown value, not a stale one.
  const languageRef = useRef(language)
  languageRef.current = language

  // Subscribe to hotkey toggles from the backend (once).
  useEffect(() => {
    window.shuuuu?.onHotkey(async (isRecording) => {
      if (isRecording) {
        setStatus('recording')
        try {
          await recorder.current.start()
          console.log('[recorder] started')
        } catch (e) {
          console.error('[recorder] start failed:', e)
          setStatus('idle')
        }
        return
      }

      setStatus('transcribing')
      try {
        const pcm = await recorder.current.stop()
        console.log('[recorder] captured', pcm.length, 'samples (~' + (pcm.length / SAMPLE_RATE).toFixed(1) + 's)')
        const text = await window.shuuuu!.transcribe(pcm.buffer as ArrayBuffer, SAMPLE_RATE, languageRef.current)
        console.log('[transcribe] got:', JSON.stringify(text))
        setLastText(text)
      } catch (e) {
        console.error('[transcribe] failed:', e)
        setLastText('')
      } finally {
        setStatus('idle')
      }
    })
  }, [])

  const statusText: Record<Status, string> = {
    idle: 'Idle',
    recording: 'Recording…',
    transcribing: 'Transcribing…',
  }

  return (
    <div className="app">
      <header className="header">
        <div className="logo">🎙️</div>
        <div>
          <h1>Shuuuu</h1>
          <p className="subtitle">Local dictation — press, speak, done.</p>
        </div>
      </header>

      <section className={`status status-${status}`}>
        <span className="status-dot" />
        <div>
          <div className="status-title">{statusText[status]}</div>
          <div className="status-hint">
            {status === 'idle' && lastText
              ? `“${lastText}”`
              : (
                <>
                  Press <kbd>{hotkey}</kbd> to start dictating
                </>
              )}
          </div>
        </div>
      </section>

      <section className="settings">
        <h2 className="settings-heading">Settings</h2>

        <Row label="Global hotkey" hint="Press once to start, again to stop">
          <kbd>{hotkey}</kbd>
        </Row>

        <Row
          label="Language"
          hint={language === 'en' ? 'Fast (small model)' : 'Accurate (medium model, slower)'}
        >
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="en">English</option>
            <option value="kn">Kannada (ಕನ್ನಡ)</option>
            <option value="hi">Hindi (हिन्दी)</option>
            <option value="ta">Tamil (தமிழ்)</option>
            <option value="te">Telugu (తెలుగు)</option>
            <option value="auto">Auto-detect</option>
          </select>
        </Row>

        <Toggle
          label="Auto-paste"
          hint="Type the text straight into the active app"
          checked={autoPaste}
          onChange={setAutoPaste}
        />
        <Toggle
          label="Play sound"
          hint="Chime when recording starts and stops"
          checked={playSound}
          onChange={setPlaySound}
        />
        <Toggle
          label="Launch at login"
          hint="Start Shuuuu automatically in the tray"
          checked={launchAtLogin}
          onChange={setLaunchAtLogin}
        />
      </section>

      <footer className="footer">
        <span>100% local</span>
        <span>·</span>
        <span>no cloud</span>
        <span>·</span>
        <span>no API key</span>
      </footer>
    </div>
  )
}

function Row(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="row-text">
        <div className="row-label">{props.label}</div>
        {props.hint && <div className="row-hint">{props.hint}</div>}
      </div>
      <div className="row-control">{props.children}</div>
    </div>
  )
}

function Toggle(props: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <Row label={props.label} hint={props.hint}>
      <button
        type="button"
        className={`switch ${props.checked ? 'on' : ''}`}
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className="knob" />
      </button>
    </Row>
  )
}

export default App

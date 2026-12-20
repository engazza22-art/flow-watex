const SOUND_ENABLED_KEY = 'flow.notifications.soundEnabled'
const SEEN_IDS_PREFIX = 'flow.notifications.seenIds.'
const LOGIN_SOUND_PENDING_PREFIX = 'flow.notifications.loginSoundPending.'

export type NotificationSoundVariant = 'normal' | 'urgent'

let sharedAudioContext: AudioContext | null = null
let unlockRegistered = false
let pendingVariant: NotificationSoundVariant | null = null
const wavUrlCache: Partial<Record<NotificationSoundVariant, string>> = {}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null

  if (!sharedAudioContext) {
    sharedAudioContext = new Ctor()
  }
  return sharedAudioContext
}

export function isNotificationSoundEnabled(): boolean {
  try {
    const saved = localStorage.getItem(SOUND_ENABLED_KEY)
    return saved !== '0'
  } catch {
    return true
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

function buildWavDataUrl(variant: NotificationSoundVariant): string {
  const cached = wavUrlCache[variant]
  if (cached) return cached

  const sampleRate = 22050
  const notes =
    variant === 'urgent'
      ? [
          { freq: 880, start: 0.0, dur: 0.14, amp: 0.35 },
          { freq: 1174.66, start: 0.14, dur: 0.16, amp: 0.35 },
          { freq: 880, start: 0.36, dur: 0.14, amp: 0.38 },
          { freq: 1174.66, start: 0.5, dur: 0.24, amp: 0.38 },
        ]
      : [
          { freq: 659.25, start: 0.0, dur: 0.18, amp: 0.3 },
          { freq: 987.77, start: 0.15, dur: 0.32, amp: 0.3 },
        ]

  const totalDuration = variant === 'urgent' ? 0.78 : 0.52
  const numSamples = Math.floor(sampleRate * totalDuration)
  const buffer = new ArrayBuffer(44 + numSamples * 2)
  const view = new DataView(buffer)

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + numSamples * 2, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // Mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // Byte rate
  view.setUint16(32, 2, true) // Block align
  view.setUint16(34, 16, true) // Bits per sample
  writeStr(36, 'data')
  view.setUint32(40, numSamples * 2, true)

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate
    let sample = 0
    for (const note of notes) {
      if (t >= note.start && t <= note.start + note.dur) {
        const localT = t - note.start
        const attack = Math.min(1, localT / 0.015)
        const release = Math.min(1, (note.dur - localT) / 0.06)
        const env = attack * release
        const wave =
          variant === 'urgent'
            ? Math.sin(2 * Math.PI * note.freq * localT) * 0.7 +
              Math.sin(4 * Math.PI * note.freq * localT) * 0.3
            : Math.sin(2 * Math.PI * note.freq * localT)
        sample += wave * note.amp * env
      }
    }
    const clamped = Math.max(-1, Math.min(1, sample))
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true)
  }

  const blob = new Blob([buffer], { type: 'audio/wav' })
  const url = URL.createObjectURL(blob)
  wavUrlCache[variant] = url
  return url
}

function scheduleTone(
  ctx: AudioContext,
  frequency: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
) {
  const startAt = ctx.currentTime + startOffset
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()

  osc.type = type
  osc.frequency.setValueAtTime(frequency, startAt)

  gain.gain.setValueAtTime(0.0001, startAt)
  gain.gain.linearRampToValueAtTime(gainPeak, startAt + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)

  osc.connect(gain)
  gain.connect(ctx.destination)

  osc.start(startAt)
  osc.stop(startAt + duration + 0.02)
}

function flushPendingSound() {
  if (!pendingVariant) return
  const variant = pendingVariant
  pendingVariant = null
  void playNotificationSound(variant)
}

export function unlockNotificationAudio(): void {
  const resume = () => {
    const ctx = getAudioContext()
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          flushPendingSound()
        })
        .catch(() => {
          // Browser may still block until next gesture.
        })
    } else if (ctx && ctx.state === 'running') {
      flushPendingSound()
    }
  }

  resume()

  if (!unlockRegistered && typeof window !== 'undefined') {
    unlockRegistered = true
    const onGesture = () => {
      resume()
    }
    window.addEventListener('pointerdown', onGesture, { passive: true })
    window.addEventListener('keydown', onGesture, { passive: true })
  }
}

async function playViaWavFallback(variant: NotificationSoundVariant): Promise<boolean> {
  try {
    const audio = new Audio(buildWavDataUrl(variant))
    audio.volume = variant === 'urgent' ? 0.9 : 0.75
    await audio.play()
    return true
  } catch {
    return false
  }
}

export async function playNotificationSound(
  variant: NotificationSoundVariant = 'normal',
  force = false,
): Promise<boolean> {
  if (!force && !isNotificationSoundEnabled()) return false

  const ctx = getAudioContext()
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      if (ctx.state === 'running') {
        if (variant === 'urgent') {
          scheduleTone(ctx, 880, 0.0, 0.14, 0.28, 'triangle')
          scheduleTone(ctx, 1174.66, 0.14, 0.18, 0.28, 'triangle')
          scheduleTone(ctx, 880, 0.36, 0.14, 0.3, 'triangle')
          scheduleTone(ctx, 1174.66, 0.5, 0.24, 0.3, 'triangle')
        } else {
          scheduleTone(ctx, 659.25, 0.0, 0.18, 0.22, 'sine')
          scheduleTone(ctx, 987.77, 0.15, 0.32, 0.22, 'sine')
        }
        pendingVariant = null
        return true
      }
    } catch {
      // Fall through to HTMLAudioElement WAV fallback.
    }
  }

  const playedWav = await playViaWavFallback(variant)
  if (playedWav) {
    pendingVariant = null
    return true
  }

  // Remember to replay immediately on the user's next click/keypress if autoplay was blocked.
  pendingVariant = variant
  unlockNotificationAudio()
  return false
}

export function markLoginSoundPending(userId: string): void {
  try {
    sessionStorage.setItem(LOGIN_SOUND_PENDING_PREFIX + userId, '1')
    sessionStorage.removeItem(SEEN_IDS_PREFIX + userId)
  } catch {
    // Ignore storage errors.
  }
}

export function consumeLoginSoundPending(userId: string): boolean {
  try {
    const key = LOGIN_SOUND_PENDING_PREFIX + userId
    const pending = sessionStorage.getItem(key) === '1'
    if (pending) sessionStorage.removeItem(key)
    return pending
  } catch {
    return false
  }
}

export function clearSeenNotificationIds(userId?: string): void {
  try {
    if (userId) {
      sessionStorage.removeItem(SEEN_IDS_PREFIX + userId)
      sessionStorage.removeItem(LOGIN_SOUND_PENDING_PREFIX + userId)
      return
    }
    const keysToRemove: string[] = []
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i)
      if (
        key &&
        (key.startsWith(SEEN_IDS_PREFIX) || key.startsWith(LOGIN_SOUND_PENDING_PREFIX))
      ) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach((key) => sessionStorage.removeItem(key))
  } catch {
    // Ignore storage errors.
  }
}

export function readSeenNotificationIds(userId: string): Set<string> | null {
  try {
    const raw = sessionStorage.getItem(SEEN_IDS_PREFIX + userId)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : null
  } catch {
    return null
  }
}

export function saveSeenNotificationIds(userId: string, ids: Iterable<string>): void {
  try {
    const list = Array.from(ids).slice(-200)
    sessionStorage.setItem(SEEN_IDS_PREFIX + userId, JSON.stringify(list))
  } catch {
    // Ignore storage errors.
  }
}

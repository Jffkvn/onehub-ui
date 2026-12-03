import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FieldError } from '@/components/ui/Input'
import { extractErrorMessage } from '../lib/pendingOperations'

async function takePhoto(video: HTMLVideoElement, angle: string): Promise<File> {
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  const context = canvas.getContext('2d')
  if (!context || !canvas.width || !canvas.height) throw new Error('Wait for the camera preview before taking a photo.')
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
  if (!blob) throw new Error('Could not take the photo. Try again.')
  return new File([blob], `${angle}.jpg`, { type: 'image/jpeg' })
}

function CapturedPhoto({ file, angle }: { file: File; angle: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return url ? (
    <figure>
      <img className="aspect-square w-full rounded object-cover" src={url} alt={angle} />
      <figcaption className="mt-1 text-center text-xs capitalize text-soft">{angle}</figcaption>
    </figure>
  ) : null
}

export function LiveMotorbikeCamera({ angles, files, onChange, onOpen }: {
  angles: readonly string[]
  files: File[]
  onChange: (files: File[]) => void
  onOpen?: () => Promise<void>
}) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const active = useRef(false)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const angle = angles[files.length]
  const done = files.length === angles.length

  function stop() {
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      stop()
    }
  }, [])

  useEffect(() => {
    if (open && video.current) video.current.srcObject = stream.current
  }, [open])

  async function openCamera() {
    setBusy(true)
    setError('')
    onChange([])
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Open OneHub in an HTTPS browser with camera access.')
      }
      const camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
      if (!active.current) {
        camera.getTracks().forEach((track) => track.stop())
        return
      }
      stream.current = camera
      await onOpen?.()
      if (!active.current) return
      setReady(false)
      setOpen(true)
    } catch (cause) {
      stop()
      if (active.current) {
        setError(cause instanceof DOMException
          ? 'Could not open the camera. Check camera permission and try again.'
          : extractErrorMessage(cause))
      }
    } finally {
      if (active.current) setBusy(false)
    }
  }

  async function capture() {
    if (!video.current || !angle || !ready || busy) return
    setBusy(true)
    setError('')
    try {
      const photo = await takePhoto(video.current, angle)
      if (!active.current) return
      const next = [...files, photo]
      onChange(next)
      if (next.length === angles.length) {
        stop()
        setOpen(false)
      }
    } catch (cause) {
      if (active.current) setError(extractErrorMessage(cause))
    } finally {
      if (active.current) setBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
      <p className="font-medium text-ink">{angles.length > 1 ? 'Bike condition photos' : 'Damage photo'}</p>
      {angles.length > 1 && <p className="text-sm text-soft">Walk around the bike and take one photo of each side.</p>}
      <p aria-live="polite" className="text-sm text-soft">{files.length} of {angles.length} captured{angle && open ? ` · Next: ${angle}` : ''}</p>
      {files.length > 0 && (
        <div className="grid grid-cols-4 gap-1.5">
          {files.map((file, index) => <CapturedPhoto key={angles[index]} file={file} angle={angles[index]} />)}
        </div>
      )}
      {open ? (
        <>
          <video ref={video} autoPlay muted playsInline onPlaying={() => setReady(true)}
            className="aspect-video w-full rounded-md bg-black object-contain" aria-label="Live camera preview" />
          <Button type="button" onClick={() => void capture()} disabled={!ready || busy} className="min-h-11 w-full"
            leftIcon={<Camera className="h-4 w-4" />}>
            Take {angle} photo
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => {
            stop()
            setOpen(false)
            onChange([])
          }}>Stop camera</Button>
        </>
      ) : (
        <Button type="button" variant="outline" className="min-h-11" loading={busy} onClick={() => void openCamera()}
          leftIcon={<Camera className="h-4 w-4" />}>
          {done ? 'Retake photos' : 'Open camera'}
        </Button>
      )}
      {error && <FieldError error={error} />}
    </div>
  )
}

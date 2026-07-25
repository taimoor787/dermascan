"use client"

import { useCallback, useRef, useState } from "react"
import {
  Camera,
  Upload,
  Sparkles,
  Loader2,
  RefreshCw,
  X,
  AlertCircle,
  CheckCircle2,
} from "lucide-react"
import { Button } from "@/components/ui/button"

type Severity = "none" | "mild" | "moderate" | "severe"

type Concern = {
  name: string
  severity: Severity
  confidence: number
  description: string
}

type RecommendedProduct = {
  id: string
  name: string
  reason: string
  targetConcerns: string[]
}

type SkinAnalysis = {
  isFace: boolean
  skinType: "normal" | "dry" | "oily" | "combination" | "sensitive" | "unknown"
  skinScore: number
  concerns: Concern[]
  recommendations: string[]
  recommendedProducts: RecommendedProduct[]
  summary: string
}

const severityStyles: Record<Severity, string> = {
  none: "bg-muted text-muted-foreground",
  mild: "bg-primary/10 text-primary",
  moderate: "bg-amber-100 text-amber-700",
  severe: "bg-destructive/10 text-destructive",
}

export function SkinAnalyzer() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [cameraOn, setCameraOn] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SkinAnalysis | null>(null)

  const setImage = useCallback((file: File) => {
    setImageFile(file)
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return URL.createObjectURL(file)
    })
    setResult(null)
    setError(null)
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCameraOn(false)
  }, [])

  const startCamera = useCallback(async () => {
    setError(null)

    // getUserMedia is unavailable on insecure origins or when the preview
    // iframe isn't allowed camera access. Fail gracefully to the upload path.
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Camera isn't available in this browser context. Please upload a photo instead.")
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
      // Wait for the element to mount before attaching the stream.
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          // play() rejects with AbortError if the stream is interrupted; swallow it.
          videoRef.current.play().catch(() => {})
        }
      })
    } catch (err) {
      const name = err instanceof DOMException ? err.name : ""
      const message =
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera permission was blocked. Allow camera access in your browser, or upload a photo instead."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera was found on this device. Please upload a photo instead."
            : name === "NotReadableError"
              ? "Your camera is already in use by another app. Close it and try again, or upload a photo."
              : "Could not access the camera. Please upload a photo instead."
      setError(message)
      setCameraOn(false)
    }
  }, [])

  const capturePhoto = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const canvas = document.createElement("canvas")
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (!blob) return
        setImage(new File([blob], "selfie.jpg", { type: "image/jpeg" }))
        stopCamera()
      },
      "image/jpeg",
      0.92,
    )
  }, [setImage, stopCamera])

  const onFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) setImage(file)
    },
    [setImage],
  )

  const reset = useCallback(() => {
    setImageFile(null)
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setResult(null)
    setError(null)
  }, [])

  const analyze = useCallback(async () => {
    if (!imageFile) return
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const formData = new FormData()
      formData.append("image", imageFile)

      let res: Response
      try {
        res = await fetch("/api/analyze", { method: "POST", body: formData })
      } catch {
        // Network-level failure (offline, DNS, CORS, aborted connection).
        throw new Error("Network error. Please check your connection and try again.")
      }

      // The endpoint may return a non-JSON body (e.g. an HTML 500 page or an
      // empty response), so parse defensively instead of letting res.json() throw.
      const raw = await res.text()
      let data: { error?: string; analysis?: SkinAnalysis } = {}
      if (raw) {
        try {
          data = JSON.parse(raw)
        } catch {
          throw new Error(
            res.ok
              ? "Received an unexpected response from the server. Please try again."
              : `Analysis failed (${res.status}). Please try again.`,
          )
        }
      }

      if (!res.ok) {
        throw new Error(data.error || `Analysis failed (${res.status}). Please try again.`)
      }
      if (!data.analysis) {
        throw new Error("The analysis response was empty. Please try again.")
      }
      if (!data.analysis.isFace) {
        setError("We couldn't detect skin/a face in that image. Please try a clearer, well-lit photo.")
        return
      }
      setResult(data.analysis)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setLoading(false)
    }
  }, [imageFile])

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Capture / Upload panel */}
      <section className="rounded-2xl border bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-card-foreground">Capture or upload</h2>

        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border bg-muted">
          {cameraOn ? (
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          ) : previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl || "/placeholder.svg"} alt="Selected skin photo preview" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <Camera className="size-10" aria-hidden="true" />
              <p className="text-sm">Use your camera or upload a selfie</p>
            </div>
          )}

          {previewUrl && !cameraOn && (
            <button
              onClick={reset}
              aria-label="Remove photo"
              className="absolute right-3 top-3 rounded-full bg-background/80 p-1.5 text-foreground backdrop-blur transition hover:bg-background"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          {!cameraOn ? (
            <>
              <Button onClick={startCamera} variant="outline" className="gap-2">
                <Camera className="size-4" /> {previewUrl ? "Retake" : "Open camera"}
              </Button>
              <Button onClick={() => fileInputRef.current?.click()} variant="outline" className="gap-2">
                <Upload className="size-4" /> Upload photo
              </Button>
            </>
          ) : (
            <>
              <Button onClick={capturePhoto} className="gap-2">
                <Camera className="size-4" /> Capture
              </Button>
              <Button onClick={stopCamera} variant="outline" className="gap-2">
                <X className="size-4" /> Cancel
              </Button>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={onFileChange}
            className="hidden"
          />
        </div>

        <Button
          onClick={analyze}
          disabled={!imageFile || loading}
          size="lg"
          className="mt-4 w-full gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Analyzing your skin...
            </>
          ) : (
            <>
              <Sparkles className="size-4" /> Analyze Skin
            </>
          )}
        </Button>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{error}</p>
          </div>
        )}
      </section>

      {/* Results panel */}
      <section className="rounded-2xl border bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-card-foreground">Your analysis</h2>

        {loading ? (
          <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="size-8 animate-spin text-primary" />
            <p className="text-sm">Reading your skin and matching BIOCOS products...</p>
          </div>
        ) : result ? (
          <div className="flex flex-col gap-6">
            {/* Score + type */}
            <div className="flex items-center gap-4">
              <ScoreRing score={result.skinScore} />
              <div>
                <p className="text-sm text-muted-foreground">Skin type</p>
                <p className="text-xl font-semibold capitalize text-card-foreground">{result.skinType}</p>
              </div>
            </div>

            <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{result.summary}</p>

            {/* Concerns */}
            {result.concerns.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-card-foreground">Detected concerns</h3>
                <ul className="flex flex-col gap-2">
                  {result.concerns.map((c) => (
                    <li key={c.name} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium capitalize text-card-foreground">{c.name}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${severityStyles[c.severity]}`}>
                          {c.severity} · {Math.round(c.confidence * 100)}%
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Recommendations */}
            {result.recommendations.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-card-foreground">Recommendations</h3>
                <ul className="flex flex-col gap-1.5">
                  {result.recommendations.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Recommended products */}
            {result.recommendedProducts.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-card-foreground">Recommended BIOCOS products</h3>
                <ul className="flex flex-col gap-2">
                  {result.recommendedProducts.map((p) => (
                    <li key={p.id} className="rounded-lg border bg-primary/5 p-3">
                      <p className="font-medium text-card-foreground">{p.name}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{p.reason}</p>
                      {p.targetConcerns.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {p.targetConcerns.map((t) => (
                            <span key={t} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs capitalize text-primary">
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <Button onClick={reset} variant="outline" className="gap-2">
              <RefreshCw className="size-4" /> Analyze another photo
            </Button>
          </div>
        ) : (
          <div className="flex h-full min-h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <Sparkles className="size-8" aria-hidden="true" />
            <p className="text-sm">Your skin score, concerns, and product matches will appear here.</p>
          </div>
        )}
      </section>
    </div>
  )
}

function ScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score))
  return (
    <div
      className="relative flex size-20 shrink-0 items-center justify-center rounded-full"
      style={{
        background: `conic-gradient(var(--color-primary) ${clamped * 3.6}deg, var(--color-muted) 0deg)`,
      }}
      role="img"
      aria-label={`Skin score ${clamped} out of 100`}
    >
      <div className="flex size-15 flex-col items-center justify-center rounded-full bg-card">
        <span className="text-2xl font-bold text-card-foreground">{clamped}</span>
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">score</span>
      </div>
    </div>
  )
}

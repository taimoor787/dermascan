// Free, fully client-side skin analysis.
// No AI API, no network, no billing — everything runs on a <canvas> in the browser.

export type Severity = "none" | "mild" | "moderate" | "severe"

export type Concern = {
  name: string
  severity: Severity
  confidence: number
  description: string
}

export type RecommendedProduct = {
  id: string
  name: string
  reason: string
  targetConcerns: string[]
}

export type SkinType = "normal" | "dry" | "oily" | "combination" | "sensitive" | "unknown"

export type SkinAnalysis = {
  isFace: boolean
  skinType: SkinType
  skinScore: number
  concerns: Concern[]
  recommendations: string[]
  recommendedProducts: RecommendedProduct[]
  summary: string
}

/**
 * BIOCOS product catalog.
 * NOTE: Placeholder catalog — replace these entries with your real BIOCOS
 * product list (keep the same shape) and matching keeps working.
 */
const BIOCOS_PRODUCTS = [
  {
    id: "BIO-CLR-01",
    name: "BIOCOS Clarifying Gel Cleanser",
    targetConcerns: ["acne", "oiliness", "clogged pores"],
    skinTypes: ["oily", "combination"],
  },
  {
    id: "BIO-HYD-02",
    name: "BIOCOS Hydra Repair Serum",
    targetConcerns: ["dryness", "dehydration", "dullness"],
    skinTypes: ["dry", "normal", "combination"],
  },
  {
    id: "BIO-BRT-03",
    name: "BIOCOS Radiance Brightening Cream",
    targetConcerns: ["hyperpigmentation", "dark spots", "uneven tone"],
    skinTypes: ["normal", "dry", "combination"],
  },
  {
    id: "BIO-CLM-04",
    name: "BIOCOS Soothe Calming Moisturizer",
    targetConcerns: ["redness", "sensitivity", "irritation"],
    skinTypes: ["sensitive", "dry", "normal"],
  },
  {
    id: "BIO-SUN-05",
    name: "BIOCOS Daily Shield SPF 50",
    targetConcerns: ["sun damage", "premature aging", "hyperpigmentation"],
    skinTypes: ["normal", "dry", "oily", "combination", "sensitive"],
  },
  {
    id: "BIO-AGE-06",
    name: "BIOCOS Age Renew Night Retinol",
    targetConcerns: ["fine lines", "wrinkles", "loss of firmness", "uneven texture"],
    skinTypes: ["normal", "dry", "combination"],
  },
] as const

// --- Small helpers ---------------------------------------------------------

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

function severityOf(metric: number): Severity {
  if (metric < 0.12) return "none"
  if (metric < 0.3) return "mild"
  if (metric < 0.6) return "moderate"
  return "severe"
}

function confidenceOf(metric: number): number {
  // Heuristic analysis — keep confidence honest (never claim near-certainty).
  return Math.round(clamp01(0.45 + metric * 0.45) * 100) / 100
}

function luminance(r: number, g: number, b: number) {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

// Classic RGB + YCbCr skin-tone test (works across a broad range of tones).
function isSkin(r: number, g: number, b: number) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const rgbRule =
    r > 95 && g > 40 && b > 20 && max - min > 15 && Math.abs(r - g) > 15 && r > g && r > b
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
  const y = luminance(r, g, b)
  const ycbcrRule = y > 40 && cr > 135 && cr < 180 && cb > 85 && cb < 135
  return rgbRule || ycbcrRule
}

// --- Metrics ---------------------------------------------------------------

type Metrics = {
  isFace: boolean
  oiliness: number
  dryness: number
  redness: number
  darkAreas: number
  texture: number
  acne: number
  spotCount: number
  brightness: number
}

function computeMetrics(img: ImageData): Metrics {
  const { width: w, height: h, data } = img
  const lum = new Float32Array(w * h)
  const skin = new Uint8Array(w * h)

  let skinCount = 0
  let centerSkin = 0
  let centerTotal = 0
  let sumLum = 0
  let shine = 0
  let strongRed = 0
  let spotPixels = 0

  const cx0 = Math.floor(w * 0.2)
  const cx1 = Math.floor(w * 0.8)
  const cy0 = Math.floor(h * 0.15)
  const cy1 = Math.floor(h * 0.85)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const p = i * 4
      const r = data[p]
      const g = data[p + 1]
      const b = data[p + 2]
      const l = luminance(r, g, b)
      lum[i] = l

      const inCenter = x >= cx0 && x < cx1 && y >= cy0 && y < cy1
      if (inCenter) centerTotal++

      if (isSkin(r, g, b)) {
        skin[i] = 1
        skinCount++
        sumLum += l
        if (inCenter) centerSkin++

        const max = Math.max(r, g, b)
        const min = Math.min(r, g, b)
        const sat = max === 0 ? 0 : (max - min) / max
        // Specular shine: bright + low saturation highlight on skin.
        if (l > 205 && sat < 0.22) shine++
        // Redness: red channel clearly above the other two.
        const redExcess = r - Math.max(g, b)
        if (redExcess > 18) strongRed++
        // Inflamed spot pixels: strongly red midtones (acne / blemishes).
        if (redExcess > 26 && l > 60 && l < 225) spotPixels++
      }
    }
  }

  const totalPx = w * h
  const centerRatio = centerTotal ? centerSkin / centerTotal : 0
  const overallRatio = skinCount / totalPx
  const isFace = centerRatio > 0.25 && overallRatio > 0.1 && skinCount > 500

  if (!isFace || skinCount === 0) {
    return {
      isFace: false,
      oiliness: 0,
      dryness: 0,
      redness: 0,
      darkAreas: 0,
      texture: 0,
      acne: 0,
      spotCount: 0,
      brightness: 0,
    }
  }

  const meanLum = sumLum / skinCount

  // Standard deviation of luminance over skin pixels (tonal unevenness).
  let varAcc = 0
  for (let i = 0; i < w * h; i++) {
    if (skin[i]) {
      const d = lum[i] - meanLum
      varAcc += d * d
    }
  }
  const std = Math.sqrt(varAcc / skinCount)

  // Texture: average local luminance gradient over skin pixels.
  let gradAcc = 0
  let gradCount = 0
  let darkPixels = 0
  const darkThreshold = meanLum - 0.7 * std
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      if (!skin[i]) continue
      if (lum[i] < darkThreshold) darkPixels++
      const gx = Math.abs(lum[i + 1] - lum[i - 1])
      const gy = Math.abs(lum[i + w] - lum[i - w])
      gradAcc += gx + gy
      gradCount++
    }
  }
  const avgGrad = gradCount ? gradAcc / gradCount : 0

  const shineRatio = shine / skinCount
  const redRatio = strongRed / skinCount
  const spotRatio = spotPixels / skinCount
  const darkRatio = darkPixels / skinCount

  const oiliness = clamp01(shineRatio * 9)
  const redness = clamp01(redRatio * 5)
  const texture = clamp01(avgGrad / 36)
  const darkAreas = clamp01(darkRatio * 3.2)
  const acne = clamp01(spotRatio * 11)
  // Dryness rises with rough texture and falls with oily shine.
  const dryness = clamp01(texture * 0.7 + (1 - oiliness) * 0.35 - 0.22)
  const spotCount = Math.min(60, Math.round(spotRatio * skinCount * 0.06))

  return { isFace: true, oiliness, dryness, redness, darkAreas, texture, acne, spotCount, brightness: meanLum }
}

// --- Derived results -------------------------------------------------------

function deriveSkinType(m: Metrics): SkinType {
  const { oiliness: oil, dryness: dry, redness } = m
  if (oil >= 0.45 && dry >= 0.4) return "combination"
  if (oil >= 0.4 && oil > dry) return "oily"
  if (dry >= 0.4 && dry > oil) return "dry"
  if (redness >= 0.45) return "sensitive"
  if (oil >= 0.28 && dry >= 0.28) return "combination"
  return "normal"
}

function buildConcerns(m: Metrics): Concern[] {
  const defs: { name: string; metric: number; describe: (s: Severity) => string }[] = [
    {
      name: "acne spots",
      metric: m.acne,
      describe: (s) =>
        `Around ${m.spotCount} blemish-like spots detected. Localized inflammation appears ${s}.`,
    },
    {
      name: "redness",
      metric: m.redness,
      describe: (s) => `${cap(s)} redness detected across skin areas, suggesting possible sensitivity.`,
    },
    {
      name: "oiliness",
      metric: m.oiliness,
      describe: (s) => `${cap(s)} shine detected, indicating excess sebum in reflective areas.`,
    },
    {
      name: "dryness",
      metric: m.dryness,
      describe: (s) => `${cap(s)} dryness inferred from surface roughness and low shine.`,
    },
    {
      name: "dark areas",
      metric: m.darkAreas,
      describe: (s) => `${cap(s)} darker patches detected, which may reflect pigmentation or shadowing.`,
    },
    {
      name: "uneven texture",
      metric: m.texture,
      describe: (s) => `${cap(s)} textural unevenness detected across the skin surface.`,
    },
  ]

  return defs
    .map((d) => ({
      name: d.name,
      severity: severityOf(d.metric),
      confidence: confidenceOf(d.metric),
      description: d.describe(severityOf(d.metric)),
    }))
    .filter((c) => c.severity !== "none")
    .sort((a, b) => b.confidence - a.confidence)
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function scoreOf(concerns: Concern[]): number {
  const penalty: Record<Severity, number> = { none: 0, mild: 5, moderate: 12, severe: 20 }
  const total = concerns.reduce((sum, c) => sum + penalty[c.severity], 0)
  return Math.max(35, Math.min(99, Math.round(100 - total)))
}

function buildRecommendations(skinType: SkinType, concerns: Concern[]): string[] {
  const names = new Set(concerns.map((c) => c.name))
  const recs: string[] = []
  if (names.has("oiliness") || skinType === "oily")
    recs.push("Cleanse twice daily with a gentle gel cleanser to manage excess oil.")
  if (names.has("acne spots"))
    recs.push("Introduce a salicylic acid product gradually and avoid picking at blemishes.")
  if (names.has("dryness") || skinType === "dry")
    recs.push("Apply moisturizer while skin is still damp to lock in hydration.")
  if (names.has("redness") || skinType === "sensitive")
    recs.push("Use fragrance-free, soothing formulas and patch-test any new product.")
  if (names.has("dark areas"))
    recs.push("Pair vitamin C in the morning with daily SPF to help even out dark areas.")
  if (names.has("uneven texture"))
    recs.push("Exfoliate 1-2 times per week to gradually smooth uneven texture.")
  recs.push("Wear broad-spectrum SPF 30+ every morning, even indoors.")
  recs.push("Keep a consistent routine and stay hydrated for healthier-looking skin.")
  return Array.from(new Set(recs)).slice(0, 6)
}

function matchProducts(skinType: SkinType, concerns: Concern[]): RecommendedProduct[] {
  // Map detected concern names to catalog target keywords.
  const keywordMap: Record<string, string[]> = {
    "acne spots": ["acne", "clogged pores"],
    oiliness: ["oiliness", "clogged pores"],
    redness: ["redness", "sensitivity", "irritation"],
    dryness: ["dryness", "dehydration", "dullness"],
    "dark areas": ["hyperpigmentation", "dark spots", "uneven tone"],
    "uneven texture": ["uneven texture", "uneven tone", "fine lines"],
  }
  const detected = new Set<string>()
  concerns.forEach((c) => (keywordMap[c.name] || []).forEach((k) => detected.add(k)))

  const scored = BIOCOS_PRODUCTS.map((p) => {
    const matched = p.targetConcerns.filter((t) => detected.has(t))
    let score = matched.length
    if (p.skinTypes.includes(skinType as never)) score += 0.5
    return { p, score, matched }
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)

  // Always keep sunscreen relevant if we have room and nothing SPF selected.
  const picks = scored.slice(0, 4)
  if (!picks.some((s) => s.p.id === "BIO-SUN-05") && picks.length < 4) {
    const spf = BIOCOS_PRODUCTS.find((p) => p.id === "BIO-SUN-05")!
    picks.push({ p: spf, score: 0.5, matched: ["sun damage"] })
  }

  // Fallback for clear skin: gentle staples.
  if (picks.length === 0) {
    return [BIOCOS_PRODUCTS[1], BIOCOS_PRODUCTS[4]].map((p) => ({
      id: p.id,
      name: p.name,
      reason: "A gentle staple to maintain healthy, balanced skin.",
      targetConcerns: [],
    }))
  }

  return picks.map(({ p, matched }) => ({
    id: p.id,
    name: p.name,
    reason:
      matched.length > 0
        ? `Targets ${matched.join(", ")}${p.skinTypes.includes(skinType as never) ? ` and suits ${skinType} skin` : ""}.`
        : `A good fit for ${skinType} skin.`,
    targetConcerns: matched,
  }))
}

function buildSummary(skinType: SkinType, score: number, concerns: Concern[]): string {
  if (concerns.length === 0) {
    return `Your skin looks balanced and healthy with a score of ${score}/100. We mainly detected ${skinType} characteristics with no significant concerns — keep up your routine and daily sun protection.`
  }
  const top = concerns.slice(0, 2).map((c) => c.name).join(" and ")
  return `Based on the image, your skin reads as ${skinType} with an overall health score of ${score}/100. The most noticeable areas to focus on are ${top}. Follow the recommendations below and stay consistent for gradual improvement.`
}

// --- Public API ------------------------------------------------------------

async function fileToImageData(file: File): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  // Downscale for speed while keeping enough detail for texture analysis.
  const maxDim = 320
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("Canvas is not supported in this browser.")
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return ctx.getImageData(0, 0, w, h)
}

export async function analyzeSkinImage(file: File): Promise<SkinAnalysis> {
  const imageData = await fileToImageData(file)
  const m = computeMetrics(imageData)

  if (!m.isFace) {
    return {
      isFace: false,
      skinType: "unknown",
      skinScore: 0,
      concerns: [],
      recommendations: [],
      recommendedProducts: [],
      summary: "",
    }
  }

  const skinType = deriveSkinType(m)
  const concerns = buildConcerns(m)
  const skinScore = scoreOf(concerns)
  const recommendations = buildRecommendations(skinType, concerns)
  const recommendedProducts = matchProducts(skinType, concerns)
  const summary = buildSummary(skinType, skinScore, concerns)

  return { isFace: true, skinType, skinScore, concerns, recommendations, recommendedProducts, summary }
}

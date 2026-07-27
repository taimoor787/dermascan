import { generateText, Output } from "ai"
import { z } from "zod"

// Allow up to 60s for the vision model to respond
export const maxDuration = 60

// Vision-capable model served through the Vercel AI Gateway.
const MODEL = "openai/gpt-5.4-mini"

const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MB

/**
 * BIOCOS product catalog.
 * NOTE: This is a placeholder catalog. Replace these entries with your real
 * BIOCOS product list — keep the same shape and the endpoint keeps working.
 */
const BIOCOS_PRODUCTS = [
  {
    id: "BIO-CLR-01",
    name: "BIOCOS Clarifying Gel Cleanser",
    targetConcerns: ["acne", "oiliness", "clogged pores"],
    skinTypes: ["oily", "combination"],
    keyIngredients: ["salicylic acid", "green tea"],
  },
  {
    id: "BIO-HYD-02",
    name: "BIOCOS Hydra Repair Serum",
    targetConcerns: ["dryness", "dehydration", "dullness"],
    skinTypes: ["dry", "normal", "combination"],
    keyIngredients: ["hyaluronic acid", "vitamin B5"],
  },
  {
    id: "BIO-BRT-03",
    name: "BIOCOS Radiance Brightening Cream",
    targetConcerns: ["hyperpigmentation", "dark spots", "uneven tone"],
    skinTypes: ["normal", "dry", "combination"],
    keyIngredients: ["niacinamide", "vitamin C"],
  },
  {
    id: "BIO-CLM-04",
    name: "BIOCOS Soothe Calming Moisturizer",
    targetConcerns: ["redness", "sensitivity", "irritation"],
    skinTypes: ["sensitive", "dry", "normal"],
    keyIngredients: ["centella asiatica", "ceramides"],
  },
  {
    id: "BIO-SUN-05",
    name: "BIOCOS Daily Shield SPF 50",
    targetConcerns: ["sun damage", "premature aging", "hyperpigmentation"],
    skinTypes: ["normal", "dry", "oily", "combination", "sensitive"],
    keyIngredients: ["zinc oxide", "vitamin E"],
  },
  {
    id: "BIO-AGE-06",
    name: "BIOCOS Age Renew Night Retinol",
    targetConcerns: ["fine lines", "wrinkles", "loss of firmness"],
    skinTypes: ["normal", "dry", "combination"],
    keyIngredients: ["encapsulated retinol", "peptides"],
  },
] as const

const ConcernSchema = z.object({
  name: z.string().describe("Name of the skin concern, e.g. 'Acne', 'Dryness', 'Hyperpigmentation'."),
  severity: z.enum(["none", "mild", "moderate", "severe"]).describe("How pronounced this concern appears."),
  confidence: z.number().min(0).max(1).describe("Model confidence between 0 and 1."),
  description: z.string().describe("Short explanation of what was observed for this concern."),
})

const RecommendedProductSchema = z.object({
  id: z.string().describe("The BIOCOS product id, exactly as listed in the catalog."),
  name: z.string().describe("The BIOCOS product name, exactly as listed in the catalog."),
  reason: z.string().describe("Why this product suits the detected skin type and concerns."),
  targetConcerns: z.array(z.string()).describe("Which of the detected concerns this product addresses."),
})

const AnalysisSchema = z.object({
  isFace: z.boolean().describe("Whether the image clearly shows human skin / a face suitable for analysis."),
  skinType: z
    .enum(["normal", "dry", "oily", "combination", "sensitive", "unknown"])
    .describe("Overall skin type assessment."),
  skinScore: z.number().min(0).max(100).describe("General skin-health score from 0 (poor) to 100 (excellent)."),
  concerns: z.array(ConcernSchema).describe("List of detected skin concerns."),
  recommendations: z.array(z.string()).describe("Actionable, non-medical skincare recommendations."),
  recommendedProducts: z
    .array(RecommendedProductSchema)
    .describe("BIOCOS products selected ONLY from the provided catalog that best match the analysis."),
  summary: z.string().describe("A short, friendly paragraph summarizing the findings."),
})

export type SkinAnalysis = z.infer<typeof AnalysisSchema>

const SYSTEM_PROMPT = `You are a cosmetic skin-analysis assistant for the BIOCOS skincare brand. Given a photo, visually assess the skin and return structured findings plus BIOCOS product recommendations.

Rules:
- You are NOT a doctor. Never diagnose medical conditions. Provide general cosmetic observations and skincare guidance only.
- If the image does not clearly show human skin or a face, set "isFace" to false and leave other fields at neutral/empty defaults (empty concerns, empty recommendedProducts).
- Base every value strictly on what is visible in the image. Do not invent concerns.
- Keep recommendations general, safe, and non-prescriptive.

Product recommendation rules:
- You may ONLY recommend products from the BIOCOS catalog provided below. Never invent products or recommend items not in the catalog.
- Copy each recommended product's "id" and "name" EXACTLY as they appear in the catalog.
- Recommend products whose targetConcerns match the detected concerns and whose skinTypes include the detected skin type.
- Order recommendedProducts from most to least relevant, and include at most 4.

BIOCOS catalog (JSON):
${JSON.stringify(BIOCOS_PRODUCTS, null, 2)}`
Additional Rules:

- Return only 2 or 3 most relevant products.
- If acne is detected, recommend only acne products.
- If pigmentation is detected, recommend only pigmentation products.
- If dry skin is detected, recommend only dry skin products.
- If oily skin is detected, recommend only oily skin products.
- If dark circles are detected, recommend only dark circle products.
- Never recommend unrelated products.
- Keep recommendations consistent for the same image.

type ImageInput = { data: string | URL; mediaType?: string }

async function extractImage(req: Request): Promise<ImageInput | null> {
  const contentType = req.headers.get("content-type") || ""

  // multipart/form-data with an "image" file field
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData()
    const file = form.get("image")
    if (!file || typeof file === "string") return null
    if (file.size > MAX_IMAGE_BYTES) throw new Error("Image exceeds the 10 MB size limit.")
    const bytes = new Uint8Array(await file.arrayBuffer())
    return { data: `data:${file.type};base64,${Buffer.from(bytes).toString("base64")}` }
  }

  // JSON body: { imageUrl } or { imageBase64, mediaType? }
  if (contentType.includes("application/json")) {
    const body = (await req.json()) as {
      imageUrl?: string
      imageBase64?: string
      mediaType?: string
    }
    if (body.imageUrl) return { data: new URL(body.imageUrl) }
    if (body.imageBase64) {
      const value = body.imageBase64.startsWith("data:")
        ? body.imageBase64
        : `data:${body.mediaType || "image/jpeg"};base64,${body.imageBase64}`
      return { data: value }
    }
  }

  return null
}

export async function POST(req: Request) {
  let image: ImageInput | null
  try {
    image = await extractImage(req)
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid request body." },
      { status: 400 },
    )
  }

  if (!image) {
    return Response.json(
      {
        error:
          "No image provided. Send multipart/form-data with an 'image' file, or JSON with { imageUrl } or { imageBase64 }.",
      },
      { status: 400 },
    )
  }

  try {
    const { output } = await generateText({
      model: MODEL,
      system: SYSTEM_PROMPT,
      output: Output.object({ schema: AnalysisSchema }),
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Analyze the skin in this image and recommend suitable BIOCOS products." },
            { type: "image", image: image.data, mediaType: image.mediaType },
          ],
        },
      ],
    })

    return Response.json({ analysis: output })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.log("[v0] analyze error:", message)

    // The AI Gateway rejects requests until a payment method is on file.
    // Surface this clearly so the cause is actionable instead of generic.
    if (/credit card|payment method|billing|requires a valid/i.test(message)) {
      return Response.json(
        {
          error:
            "The AI service isn't enabled yet. The project owner needs to add a payment method to the Vercel AI Gateway to unlock free credits.",
        },
        { status: 402 },
      )
    }

    return Response.json({ error: "Failed to analyze the image. Please try again." }, { status: 502 })
  }
}

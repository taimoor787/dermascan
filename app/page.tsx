import { SkinAnalyzer } from "@/components/skin-analyzer"

export default function Page() {
  return (
    <main className="min-h-svh bg-background">
      <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
        <header className="mb-8 text-center">
          <p className="mb-2 text-sm font-medium uppercase tracking-widest text-primary">BIOCOS</p>
          <h1 className="text-balance text-3xl font-bold text-foreground sm:text-4xl">
            AI Skin Analyzer
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground">
            Take a selfie or upload a photo to get an instant skin assessment and personalized BIOCOS
            product recommendations.
          </p>
        </header>

        <SkinAnalyzer />

        <p className="mx-auto mt-8 max-w-xl text-center text-xs text-muted-foreground">
          This tool provides general cosmetic guidance only and is not a medical diagnosis.
        </p>
      </div>
    </main>
  )
}

import { handleSummary } from "@/lib/handler"

export const maxDuration = 30

export async function POST(request: Request): Promise<Response> {
  return handleSummary(request)
}

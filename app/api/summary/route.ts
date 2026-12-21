import { handleSummary } from "@/lib/handler"

export const maxDuration = 60

export async function POST(request: Request): Promise<Response> {
  return handleSummary(request)
}

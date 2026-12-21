import { ProviderError, summarize } from "./summary.ts"

const inputLimit = 20_000
const byteLimit = 128 * 1024
const headers = { "Cache-Control": "no-store" }

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status, headers })
}

export async function handleSummary(request: Request, processText = summarize): Promise<Response> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return error(415, "Ожидается запрос в формате JSON.")
  }

  let data: unknown
  try {
    if (!request.body) return error(400, "Введите текст встречи.")
    const stream = request.body.getReader()
    const decoder = new TextDecoder("utf-8", { fatal: true })
    let bytes = 0
    let body = ""
    while (true) {
      const { done, value } = await stream.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > byteLimit) {
        await stream.cancel().catch(() => undefined)
        return error(413, "Текст слишком большой. Сократите его и повторите запрос.")
      }
      body += decoder.decode(value, { stream: true })
    }
    data = JSON.parse(body + decoder.decode())
  } catch {
    return error(400, "Не удалось прочитать запрос.")
  }

  const text = data && typeof data === "object" && "text" in data ? data.text : null
  if (typeof text !== "string" || !text.trim()) return error(400, "Введите текст встречи.")
  if (text.trim().length > inputLimit) return error(413, "Введите не больше 20 000 символов.")

  try {
    return Response.json(await processText(text.trim()), { headers })
  } catch (cause) {
    if (cause instanceof ProviderError) return error(cause.status, cause.message)
    return error(500, "Произошла ошибка. Попробуйте ещё раз.")
  }
}

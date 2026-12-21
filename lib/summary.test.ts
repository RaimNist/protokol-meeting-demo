import { test } from "node:test"
import assert from "node:assert/strict"
import { handleSummary } from "./handler.ts"
import { summarize } from "./summary.ts"

function request(body: string, type = "application/json") {
  return new Request("http://localhost/api/summary", {
    method: "POST",
    headers: { "content-type": type },
    body,
  })
}

test("empty, malformed and oversized input is rejected before model invocation", async () => {
  const never = async () => { throw new Error("Model must not be called") }
  assert.equal((await handleSummary(request('{"text":"  "}'), never)).status, 400)
  assert.equal((await handleSummary(request("{"), never)).status, 400)
  assert.equal((await handleSummary(request(JSON.stringify({ text: "х".repeat(20001) })), never)).status, 413)
  assert.equal((await handleSummary(request("x".repeat(140000)), never)).status, 413)
  assert.equal((await handleSummary(request("x", "text/plain"), never)).status, 415)
})

test("valid requests use the stable response contract", async () => {
  const result = await handleSummary(request('{"text":" Встреча прошла "}'), async (text) => {
    assert.equal(text, "Встреча прошла")
    return { summary: "Встреча прошла", tasks: [] }
  })
  assert.equal(result.headers.get("cache-control"), "no-store")
  assert.deepEqual(await result.json(), { summary: "Встреча прошла", tasks: [] })
})

test("provider output strips absent task metadata and rejects malformed output", async () => {
  const originalKey = process.env.OPENAI_API_KEY
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_API_KEY
  process.env.OPENAI_API_KEY = "local-test-only"
  const fakeProvider = (payload: unknown): typeof fetch => async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    assert.equal(body.store, false)
    assert.equal(body.input, "Макет готовит Аня. Выпуск в пятницу.")
    assert.equal(body.text.format.strict, true)
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] }],
    })
  }
  try {
    const transcript = "Макет готовит Аня. Выпуск в пятницу."
    assert.deepEqual(JSON.parse(JSON.stringify(await summarize(transcript, fakeProvider({
      summary: "Релиз запланирован на пятницу",
      tasks: [{ title: "Подготовить макет", assignee: "Аня", deadline: null }],
    })))), { summary: "Релиз запланирован на пятницу", tasks: [{ title: "Подготовить макет", assignee: "Аня" }] })
    await assert.rejects(() => summarize(transcript, fakeProvider({ summary: "Релиз", tasks: [{}] })), { status: 502 })
  } finally {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalKey
    if (originalOpenRouterKey !== undefined) process.env.OPENROUTER_API_KEY = originalOpenRouterKey
  }
})

test("upstream timeouts return a safe retry message", async () => {
  const originalKey = process.env.OPENAI_API_KEY
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_API_KEY
  process.env.OPENAI_API_KEY = "local-test-only"
  try {
    const response = await handleSummary(request('{"text":"Обсудили релиз"}'), (text) =>
      summarize(text, async () => {
        throw new DOMException("Internal provider detail", "TimeoutError")
      }),
    )
    assert.equal(response.status, 504)
    assert.deepEqual(await response.json(), {
      error: "Обработка заняла слишком много времени. Попробуйте ещё раз.",
    })
  } finally {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalKey
    if (originalOpenRouterKey !== undefined) process.env.OPENROUTER_API_KEY = originalOpenRouterKey
  }
})

test("the free route pins the exact model and never retries on a paid endpoint", async () => {
  const originalOpenAiKey = process.env.OPENAI_API_KEY
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY
  process.env.OPENAI_API_KEY = "local-paid-route-test"
  process.env.OPENROUTER_API_KEY = "local-free-route-test"
  let calls = 0
  let responseStatus = 200
  try {
    const fakeProvider: typeof fetch = async (endpoint, init) => {
      calls++
      assert.equal(endpoint, "https://openrouter.ai/api/v1/responses")
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer local-free-route-test")
      const body = JSON.parse(String(init?.body))
      assert.equal(body.model, "deepseek/deepseek-v4.1-flash-1214:free")
      assert.equal(body.models, undefined)
      assert.equal(body.store, false)
      assert.equal(body.text.format.strict, true)
      assert.deepEqual(body.provider, {
        allow_fallbacks: false,
        require_parameters: true,
        max_price: { prompt: 0, completion: 0, request: 0 },
      })
      return Response.json({
        status: "completed",
        output: [{
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify({ summary: "Обсудили релиз", tasks: [] }) }],
        }],
      }, { status: responseStatus })
    }
    assert.deepEqual(await summarize("Обсудили релиз", fakeProvider), { summary: "Обсудили релиз", tasks: [] })
    responseStatus = 429
    await assert.rejects(() => summarize("Обсудили релиз", fakeProvider), { status: 429 })
    responseStatus = 503
    await assert.rejects(() => summarize("Обсудили релиз", fakeProvider), { status: 502 })
    assert.equal(calls, 3)
  } finally {
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = originalOpenAiKey
    if (originalOpenRouterKey === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = originalOpenRouterKey
  }
})

test("BeatAPI is opt-in and does not fall back to another provider", async () => {
  const names = ["BEATAPI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY"] as const
  const old = names.map(name => process.env[name])
  process.env.BEATAPI_API_KEY = "local-beat-test"
  process.env.OPENROUTER_API_KEY = "local-openrouter-test"
  process.env.OPENAI_API_KEY = "local-openai-test"
  let calls = 0
  let code = 200
  const fakeProvider: typeof fetch = async (endpoint, init) => {
    calls++
    assert.equal(endpoint, "https://direct.beatapi.io/v1/responses")
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer local-beat-test")
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, "deepseek-v4.1-flash-free")
    assert.equal(body.input, "Аня подготовит макет.")
    assert.match(body.instructions, /Верни только JSON/)
    assert.equal(body.text, undefined)
    return Response.json({
      status: "completed",
      model: "deepseek-v4.1-flash-free",
      output: [{ type: "message", content: [{
        type: "output_text",
        text: '\x60\x60\x60json\n{"summary":"Согласовали подготовку макета","tasks":[{"title":"Подготовить макет","assignee":"Аня","deadline":null}]}\n\x60\x60\x60',
      }] }],
    }, { status: code })
  }
  try {
    assert.deepEqual(await summarize("Аня подготовит макет.", fakeProvider), {
      summary: "Согласовали подготовку макета",
      tasks: [{ title: "Подготовить макет", assignee: "Аня", deadline: undefined }],
    })
    for (const [status, expected] of [[401, 502], [429, 429], [503, 502]]) {
      code = status
      await assert.rejects(() => summarize("Аня подготовит макет.", fakeProvider), { status: expected })
    }
    assert.equal(calls, 4)
  } finally {
    names.forEach((name, i) => {
      if (old[i] === undefined) delete process.env[name]
      else process.env[name] = old[i]
    })
  }
})

import { Ollama } from 'ollama'

export const ollama = new Ollama({ host: process.env.OLLAMA_HOST || 'http://127.0.0.1:11434' })
export const EMBED_MODEL = 'nomic-embed-text'
export const CHAT_MODEL = 'llama3.1:8b'

// Ollama lists untagged models as "name:latest", so treat "x" and "x:latest" as the same model.
const withTag = (name) => (name.includes(':') ? name : `${name}:latest`)

export async function checkStatus() {
  try {
    const { models } = await ollama.list()
    const names = new Set(models.map((m) => withTag(m.name)))
    const missing = [EMBED_MODEL, CHAT_MODEL].filter((n) => !names.has(withTag(n)))
    return { ollamaUp: true, missing }
  } catch {
    return { ollamaUp: false, missing: [EMBED_MODEL, CHAT_MODEL] }
  }
}

export function normalize(vec) {
  const len = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1
  return vec.map((x) => x / len) // length 1, so cosine = dot product
}

// Turns an array of strings into an array of vectors, in the same order.
// nomic-embed-text expects a prefix on every string: 'search_document: ' for
// book text (added by the indexer), 'search_query: ' for questions (embedQuery).
export async function embedTexts(texts) {
  const res = await ollama.embed({ model: EMBED_MODEL, input: texts })
  return res.embeddings.map(normalize)
}

export async function embedQuery(question) {
  const [vec] = await embedTexts(['search_query: ' + question])
  return Float32Array.from(vec)
}

// A vector as raw 32-bit floats, for the chunks.embedding BLOB column.
export const toBlob = (vec) => Buffer.from(Float32Array.from(vec).buffer)

// Streams the model's reply. Await it first, then loop over the parts:
//   const stream = await chatStream(messages)
//   for await (const part of stream) text += part.message.content
// stream.abort() stops the reply early (the loop then throws an AbortError).
export async function chatStream(messages, model = CHAT_MODEL) {
  return ollama.chat({
    model,
    messages,
    stream: true,
    options: { temperature: 0.2, num_ctx: 8192 }
  })
}

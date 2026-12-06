import { Ollama } from 'ollama'

export const ollama = new Ollama({ host: process.env.OLLAMA_HOST || 'http://127.0.0.1:11434' })
export const EMBED_MODEL = 'nomic-embed-text'
export const CHAT_MODEL = 'llama3.1:8b'

// Ollama lists untagged models as "name:latest", so treat "x" and "x:latest" as the same model.
const normalize = (name) => (name.includes(':') ? name : `${name}:latest`)

export async function checkStatus() {
  try {
    const { models } = await ollama.list()
    const names = new Set(models.map((m) => normalize(m.name)))
    const missing = [EMBED_MODEL, CHAT_MODEL].filter((n) => !names.has(normalize(n)))
    return { ollamaUp: true, missing }
  } catch {
    return { ollamaUp: false, missing: [EMBED_MODEL, CHAT_MODEL] }
  }
}

// Turns an array of strings into an array of vectors, in the same order.
// nomic-embed-text expects a prefix on every string: 'search_document: ' for
// book text, 'search_query: ' for questions. The caller adds it.
export async function embedTexts(texts) {
  const { embeddings } = await ollama.embed({ model: EMBED_MODEL, input: texts })
  return embeddings
}

// A vector as raw 32-bit floats, for the chunks.embedding BLOB column.
export const toBlob = (vec) => Buffer.from(Float32Array.from(vec).buffer)

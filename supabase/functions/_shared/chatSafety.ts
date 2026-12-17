// Pure helpers for the AI assistant edge function. No imports: runs under Deno
// and Vitest (src/test/chatSafety.test.ts).

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export const MAX_HISTORY_TURNS = 6;
export const MAX_TURN_CHARS = 2000;

/**
 * Keeps only well-formed user/assistant turns from client-supplied history.
 * A client must never be able to inject a 'system' (or 'tool') message that
 * would override the server prompt, nor an oversized or non-string payload.
 */
export function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ChatTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant') continue;
    if (typeof content !== 'string') continue;
    const text = content.trim();
    if (!text) continue;
    turns.push({ role, content: text.slice(0, MAX_TURN_CHARS) });
  }
  return turns.slice(-MAX_HISTORY_TURNS);
}

/** Normalizes the model's JSON answer; never trusts its shape. */
export function normalizeAssistantReply(raw: string): { content: string; suggestions: string[] } {
  const fallback = "Désolé, je n'ai pas pu formuler de réponse. Réessayez.";
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { content: raw.trim() || fallback, suggestions: [] };
  }
  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as { content?: unknown; suggestions?: unknown };
  const content = typeof obj.content === 'string' && obj.content.trim() ? obj.content : fallback;
  const suggestions = Array.isArray(obj.suggestions)
    ? obj.suggestions.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.slice(0, 160)).slice(0, 4)
    : [];
  return { content, suggestions };
}

// Normalize only completed assistant text. Never coerce unknown provider
// values or silently discard non-text parts to manufacture plan evidence.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const incomplete = item => item.error != null || item.refusal != null ||
  item.tool_calls != null || item.function_call != null || item.tool_call != null ||
  item.delta != null || item.partial === true || item.incomplete_details != null ||
  (item.status != null && item.status !== 'completed');

export function completionText(payload) {
  if (!object(payload) || incomplete(payload) || !Array.isArray(payload.choices)) return null;
  const choice = payload.choices[0];
  if (!object(choice) || incomplete(choice)) return null;
  // Some compatible backends omit finish_reason. An explicit null indicates
  // a streaming fragment, and length/filter/tool stops are incomplete.
  if (Object.hasOwn(choice, 'finish_reason') && choice.finish_reason !== 'stop') return null;
  const message = choice.message;
  if (!object(message) || incomplete(message) ||
      (Object.hasOwn(message, 'role') && message.role !== 'assistant')) return null;
  const { content } = message;
  if (typeof content === 'string') return content.trim() || null;
  if (!Array.isArray(content) || !content.length) return null;
  const text = [];
  for (const part of content) {
    if (!object(part) || incomplete(part) || part.type !== 'text' || typeof part.text !== 'string') return null;
    text.push(part.text);
  }
  return text.join('').trim() || null;
}

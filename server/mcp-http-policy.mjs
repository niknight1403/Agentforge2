function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
}

export function validateMcpToolCall(params) {
  if (!isPlainObject(params) || typeof params.name !== 'string' || !params.name.trim() || params.name.length > 160) {
    return { ok: false, error: 'params.name must be a non-empty tool name of at most 160 characters.' };
  }
  const argumentsObject = params.arguments;
  if (!isPlainObject(argumentsObject)) return { ok: false, error: 'params.arguments must be a JSON object.' };

  const rawVillaId = argumentsObject.villa_id ?? argumentsObject.villaId;
  const validVillaId = (typeof rawVillaId === 'number' && Number.isSafeInteger(rawVillaId) && rawVillaId > 0)
    || (typeof rawVillaId === 'string' && /^[1-9]\d*$/.test(rawVillaId) && Number.isSafeInteger(Number(rawVillaId)));
  if (!validVillaId) return { ok: false, error: 'params.arguments.villa_id must be a positive safe integer.' };
  if (Object.hasOwn(argumentsObject, 'args') && !isPlainObject(argumentsObject.args)) {
    return { ok: false, error: 'params.arguments.args must be a JSON object.' };
  }

  const toolArgs = Object.hasOwn(argumentsObject, 'args') ? argumentsObject.args : argumentsObject;
  let encodedArgs;
  try { encodedArgs = JSON.stringify(toolArgs); } catch { return { ok: false, error: 'params.arguments must contain only JSON values.' }; }
  if (typeof encodedArgs !== 'string' || Buffer.byteLength(encodedArgs) > 64 * 1024) {
    return { ok: false, error: 'params.arguments exceeds the 65536-byte tool argument limit.' };
  }

  return { ok: true, name: params.name, villaId: Number(rawVillaId), toolArgs };
}

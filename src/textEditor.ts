export interface TextState {
  fields: Record<string, string>;
  cards: Record<number, string>;
}

export function sanitizeSingleLine(input: string, multiline: boolean): string {
  return multiline ? input.replace(/\r\n/g, '\n') : input.replace(/[\r\n]+/g, ' ');
}

export function parseSavedState(raw: string | null): TextState {
  if (!raw) return {fields: {}, cards: {}};
  try {
    const parsed = JSON.parse(raw);
    return {
      fields: parsed && typeof parsed.fields === 'object' && parsed.fields ? parsed.fields : {},
      cards: parsed && typeof parsed.cards === 'object' && parsed.cards ? parsed.cards : {},
    };
  } catch {
    return {fields: {}, cards: {}};
  }
}

export function applyTextUpdate(
  state: TextState,
  key: string,
  value: string,
  multiline = false,
): TextState {
  return {
    ...state,
    fields: {
      ...state.fields,
      [key]: sanitizeSingleLine(value, multiline),
    },
  };
}

export function resetTextState(): TextState {
  return {fields: {}, cards: {}};
}

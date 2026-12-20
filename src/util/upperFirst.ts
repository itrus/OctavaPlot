/** The text with its first character in upper case ("mean difference" → "Mean difference"). */
export const upperFirst = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

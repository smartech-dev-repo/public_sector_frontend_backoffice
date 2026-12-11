/** Client login PINs are exactly this many digits. Same rule as the server (login-pin.util.ts). */
export const LOGIN_PIN_LENGTH = 6;
const PIN_PATTERN = /^\d{6}$/;

/** A PIN anyone would try first: one digit repeated, or a straight run such as 123456, 654321 or 890123. */
export function isGuessablePin(pin: string): boolean {
 if (/^(\d)\1+$/.test(pin)) return true;
 const steps = new Set<number>();
 for (let i = 1; i < pin.length; i++) steps.add((Number(pin[i]) - Number(pin[i - 1]) + 10) % 10);
 return steps.size === 1 && (steps.has(1) || steps.has(9));
}

/** Why the PIN pair can't be sent, or null when it can. */
export function pinProblem(pin: string, confirmPin: string): string | null {
 if (!PIN_PATTERN.test(pin)) return `The PIN must be exactly ${LOGIN_PIN_LENGTH} digits.`;
 if (isGuessablePin(pin)) return 'Choose a PIN that is harder to guess: not one digit repeated or a straight run such as 123456.';
 if (pin !== confirmPin) return "The two PINs don't match.";
 return null;
}

/** Keeps digits only, up to the PIN length. */
export const cleanPinInput = (value: string) => value.replace(/\D/g, '').slice(0, LOGIN_PIN_LENGTH);

/** What the API layer resolves with: a response, or `{ type: 'ERROR', status, data }` after a failure. */
export interface ApiResult<T = unknown> {
 type?: string;
 status?: number;
 data?: T;
}

/** The server's message from a resolved `{ type: 'ERROR' }` response (Nest sends a string or a list). */
export function serverMessage(res: ApiResult<{ message?: unknown }> | undefined, fallback: string): string {
 if (!res?.status) return "Couldn't reach the server. Check your connection and try again.";
 const message = res?.data?.message;
 if (Array.isArray(message) && message.length > 0) return message.join(' ');
 if (typeof message === 'string' && message.trim()) return message;
 return fallback;
}

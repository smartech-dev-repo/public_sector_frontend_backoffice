import { describe, expect, it } from 'vitest';
import { cleanPinInput, isGuessablePin, pinProblem, serverMessage } from './login-pin';

describe('isGuessablePin', () => {
 it.each(['000000', '111111', '999999'])('rejects one repeated digit: %s', (pin) => {
  expect(isGuessablePin(pin)).toBe(true);
 });

 it.each(['123456', '654321', '012345', '890123', '210987', '567890'])('rejects a straight run, wrapping past 9: %s', (pin) => {
  expect(isGuessablePin(pin)).toBe(true);
 });

 it.each(['135790', '112233', '482915', '123457', '246802', '121212'])('accepts %s', (pin) => {
  expect(isGuessablePin(pin)).toBe(false);
 });
});

describe('pinProblem', () => {
 it('needs exactly six digits', () => {
  expect(pinProblem('12345', '12345')).toMatch(/exactly 6 digits/);
  expect(pinProblem('1234567', '1234567')).toMatch(/exactly 6 digits/);
  expect(pinProblem('12a456', '12a456')).toMatch(/exactly 6 digits/);
  expect(pinProblem('', '')).toMatch(/exactly 6 digits/);
 });

 it('refuses a guessable PIN before checking the confirmation', () => {
  expect(pinProblem('123456', '')).toMatch(/harder to guess/);
 });

 it('needs both PINs to match', () => {
  expect(pinProblem('482915', '482916')).toMatch(/don't match/);
 });

 it('accepts a good matching pair', () => {
  expect(pinProblem('482915', '482915')).toBeNull();
 });
});

describe('cleanPinInput', () => {
 it('keeps up to six digits', () => {
  expect(cleanPinInput('12 34-5678')).toBe('123456');
  expect(cleanPinInput('abc')).toBe('');
 });
});

describe('serverMessage', () => {
 it('reads a string or a list from Nest', () => {
  expect(serverMessage({ type: 'ERROR', status: 400, data: { message: 'Bad PIN' } }, 'x')).toBe('Bad PIN');
  expect(serverMessage({ type: 'ERROR', status: 400, data: { message: ['a.', 'b.'] } }, 'x')).toBe('a. b.');
  expect(serverMessage({ type: 'ERROR', status: 500, data: {} }, 'fallback')).toBe('fallback');
 });

 it('explains a network failure', () => {
  expect(serverMessage({ type: 'ERROR', status: 0 }, 'x')).toMatch(/reach the server/);
 });
});

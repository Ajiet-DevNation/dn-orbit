export const USN_REGEX = /^[0-9][A-Z]{2}[0-9]{2}[A-Z]{2}[0-9]{3}$/;

export const USN_HTML_PATTERN = USN_REGEX.source;

export const USN_FORMAT_MESSAGE =
  "Enter 10 characters in uppercase: one digit, two letters, two digits, two letters, then three digits (e.g. 4JK24CS014).";

export function isValidUsn(value: string): boolean {
  return USN_REGEX.test(value);
}

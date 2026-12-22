import { PASSWORD_MIN_LENGTH } from '@deadair/shared';

/** A rough, dependency-free estimate: 0 empty, 1 weak, 2 fair, 3 strong. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 {
  if (password.length === 0) return 0;
  if (password.length < PASSWORD_MIN_LENGTH) return 1;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  const unique = new Set(password).size;
  if (unique < 4) return 1;
  if (password.length >= 14 || (password.length >= 10 && classes >= 3)) return 3;
  if (password.length >= 10 || classes >= 2) return 2;
  return 1;
}

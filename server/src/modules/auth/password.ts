import bcrypt from 'bcryptjs';
import { config } from '../../config';

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, config.bcryptRounds);
}

// Compared when the email does not exist, so login does not return faster
// for unknown accounts than for a wrong password.
const dummyHash = bcrypt.hashSync('not-a-real-password', config.bcryptRounds);

export async function verifyPassword(password: string, passwordHash: string | null): Promise<boolean> {
  const matches = await bcrypt.compare(password, passwordHash ?? dummyHash);
  return passwordHash !== null && matches;
}

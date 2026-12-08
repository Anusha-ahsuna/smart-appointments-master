import type { ZodType } from 'zod';
import { AppError } from '../errors';

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION', 'Some fields are invalid', result.error.flatten());
  }
  return result.data;
}

export function pageParams(input: { page?: number; limit?: number }) {
  const page = input.page ?? 1;
  const limit = input.limit ?? 20;
  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

export function pageResult<T>(data: T[], page: number, limit: number, total: number) {
  return {
    data,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

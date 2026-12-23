import type { PaginationMeta } from './api-response.js';

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginationInput {
  page?: number;
  limit?: number;
}

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export function resolvePagination(input: PaginationInput): PaginationParams {
  const page = Math.max(1, Math.floor(input.page ?? DEFAULT_PAGE));
  const rawLimit = Math.floor(input.limit ?? DEFAULT_LIMIT);
  const limit = Math.min(MAX_LIMIT, Math.max(1, rawLimit));
  return { page, limit };
}

export function toPrismaPagination(params: PaginationParams): { skip: number; take: number } {
  return { skip: (params.page - 1) * params.limit, take: params.limit };
}

export function buildPaginationMeta(params: PaginationParams, total: number): PaginationMeta {
  const totalPages = total === 0 ? 0 : Math.ceil(total / params.limit);
  return {
    page: params.page,
    limit: params.limit,
    total,
    totalPages,
    hasNextPage: params.page < totalPages,
    hasPreviousPage: params.page > 1 && totalPages > 0,
  };
}

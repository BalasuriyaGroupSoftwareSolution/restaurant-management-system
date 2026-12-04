import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { PaginationQueryDto } from './pagination-query.dto.js';
import { SortOrder } from '../enums/sort-order.enum.js';
import type { PaginatedResponse } from '../interfaces/pagination.interface.js';

export interface DefaultSortOptions {
  sortBy?: string;
  sortOrder?: SortOrder;
}

export async function paginate<T extends ObjectLiteral>(
  queryBuilder: SelectQueryBuilder<T>,
  query?: PaginationQueryDto,
  defaultSort?: DefaultSortOptions,
): Promise<PaginatedResponse<T>> {
  const page = Math.max(1, Number(query?.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query?.limit) || 10));
  const skip = (page - 1) * limit;

  const sortBy = query?.sortBy || defaultSort?.sortBy;
  if (sortBy) {
    const column = sortBy.includes('.') ? sortBy : `${queryBuilder.alias}.${sortBy}`;
    const sortOrder = query?.sortOrder ?? defaultSort?.sortOrder ?? SortOrder.DESC;
    queryBuilder.orderBy(column, sortOrder);
  }

  const [data, total] = await queryBuilder
    .skip(skip)
    .take(limit)
    .getManyAndCount();

  return {
    data,
    total,
    page,
    limit,
    totalPages: total > 0 ? Math.ceil(total / limit) : 0,
  };
}

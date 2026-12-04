import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { SelectQueryBuilder } from 'typeorm';
import { paginate } from './paginate.util.js';
import { SortOrder } from '../enums/sort-order.enum.js';

describe('paginate utility', () => {
  let mockQb: SelectQueryBuilder<any>;

  beforeEach(() => {
    mockQb = {
      alias: 'user',
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([[{ id: '1', name: 'Alice' }], 25]),
    } as unknown as SelectQueryBuilder<any>;
  });

  it('should apply default page=1 and limit=10 when no query is passed', async () => {
    const result = await paginate(mockQb);

    expect(mockQb.skip).toHaveBeenCalledWith(0);
    expect(mockQb.take).toHaveBeenCalledWith(10);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(result.total).toBe(25);
    expect(result.totalPages).toBe(3);
  });

  it('should calculate skip correctly for custom page and limit', async () => {
    const result = await paginate(mockQb, { page: 3, limit: 10 });

    expect(mockQb.skip).toHaveBeenCalledWith(20);
    expect(mockQb.take).toHaveBeenCalledWith(10);
    expect(result.page).toBe(3);
  });

  it('should enforce min page=1 and cap limit at 100', async () => {
    await paginate(mockQb, { page: -5, limit: 500 });

    expect(mockQb.skip).toHaveBeenCalledWith(0);
    expect(mockQb.take).toHaveBeenCalledWith(100);
  });

  it('should handle zero total items correctly', async () => {
    vi.mocked(mockQb.getManyAndCount).mockResolvedValueOnce([[], 0]);

    const result = await paginate(mockQb);

    expect(result.total).toBe(0);
    expect(result.totalPages).toBe(0);
  });

  it('should apply custom sortBy and sortOrder', async () => {
    await paginate(mockQb, { sortBy: 'email', sortOrder: SortOrder.ASC });

    expect(mockQb.orderBy).toHaveBeenCalledWith('user.email', SortOrder.ASC);
  });

  it('should apply default sort when query has none', async () => {
    await paginate(mockQb, {}, { sortBy: 'createdAt', sortOrder: SortOrder.DESC });

    expect(mockQb.orderBy).toHaveBeenCalledWith('user.createdAt', SortOrder.DESC);
  });
});

export { SortOrder } from '../enums/sort-order.enum.js';
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

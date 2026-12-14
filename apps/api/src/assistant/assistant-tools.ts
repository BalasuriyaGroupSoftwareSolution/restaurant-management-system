import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { permissionsOf } from '../tenancy/context/permission.guard.js';
import { RolePermissionsEntity } from '../tenancy/entities/role-permissions.entity.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { InsightService } from '../insight/insight.service.js';
import type { AssistantTool } from './assistant-model.js';

const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD' };
const BRANCH = { type: 'string', description: 'A branch id from list_branches. Leave out for the whole business.' };
const RANGE = { from: DATE, to: DATE, branchId: BRANCH };

interface ToolDef {
  tool: AssistantTool;
  /** The module the tenant needs for this report, as for the report screen. */
  feature: string;
  /** ACTUAL for recorded figures, ESTIMATE for forecasts. */
  label: 'ACTUAL' | 'ESTIMATE';
  run: (ctx: TenantContext, input: Record<string, unknown>) => Promise<unknown>;
}
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/**
 * The only things the assistant can do: read the same reports the portal
 * shows, as the person asking, with their restaurant, branch access,
 * permissions and modules. It cannot change anything or run its own
 * queries.
 */
@Injectable()
export class AssistantTools {
  private readonly defs: ToolDef[];

  constructor(
    private readonly insight: InsightService,
    private readonly entitlements: EntitlementsService,
    @InjectRepository(RolePermissionsEntity) private readonly roles: Repository<RolePermissionsEntity>,
  ) {
    const A = FeatureKey.ANALYTICS_ADVANCED;
    this.defs = [
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'list_branches', description: 'The branches the person can see, with ids and codes, and sales for the last 7 days.', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
        run: async (ctx) => {
          const r = await this.insight.compare(ctx);
          return { currencyCode: r.currencyCode, branches: r.byBranch.map((b) => ({ branchId: b.branchId, code: b.code, name: b.name, salesMinor: b.salesMinor })) };
        },
      },
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'sales_summary', description: 'Sales, orders and average order value for a period against the period just before it, by branch, region and day. Money is in minor units (cents).', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.compare(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'item_sales', description: 'What sold: quantity and sales per item and category, and items that stopped selling.', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.products(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'busy_hours', description: 'Average sales by weekday and hour.', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.hours(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: FeatureKey.MENU_ENGINEERING,
        label: 'ACTUAL',
        tool: { name: 'menu_engineering', description: 'Each dish as star, plowhorse, puzzle or dog from popularity and margin.', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.menuEngineering(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: FeatureKey.ANALYTICS_FORECASTING,
        label: 'ESTIMATE',
        tool: { name: 'sales_forecast', description: 'Estimated sales for the coming days with a likely range. Always an estimate.', input_schema: { type: 'object', properties: { branchId: BRANCH, days: { type: 'integer', minimum: 1, maximum: 28 } }, additionalProperties: false } },
        run: (ctx, i) => this.insight.forecast(ctx, str(i.branchId), typeof i.days === 'number' ? i.days : 14),
      },
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'promotion_performance', description: 'Each automatic promotion: orders, discount given, average bill with it against bills with no promotion, change from the period before, and promotions that stopped being used.', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.promotions(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: A,
        label: 'ACTUAL',
        tool: { name: 'table_turnover', description: 'Dine-in bills, guests, median minutes seated and turns a day for each table.', input_schema: { type: 'object', properties: RANGE, additionalProperties: false } },
        run: (ctx, i) => this.insight.tableTurnover(ctx, str(i.from), str(i.to), str(i.branchId)),
      },
      {
        feature: FeatureKey.ANALYTICS_FORECASTING,
        label: 'ESTIMATE',
        tool: {
          name: 'stock_run_out',
          description: 'For one branch: stock items likely to run out, days left at the recent pace and a suggested order. Always an estimate.',
          input_schema: { type: 'object', properties: { branchId: { type: 'string', description: 'A branch id from list_branches.' } }, required: ['branchId'], additionalProperties: false },
        },
        run: (ctx, i) => this.insight.stockRunOut(ctx, str(i.branchId) ?? ''),
      },
      {
        feature: FeatureKey.CRM_ADVANCED,
        label: 'ACTUAL',
        tool: { name: 'lapsed_customers', description: 'Regular customers who have not been back for a while, biggest spenders first, and whether they agreed to marketing.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 14, maximum: 365, description: 'No purchase for at least this many days. Default 45.' } }, additionalProperties: false } },
        run: (ctx, i) => this.insight.lapsedCustomers(ctx, typeof i.days === 'number' ? i.days : 45),
      },
    ];
  }

  /** Tools this person may use: they need report rights, and each tool its module. */
  async available(ctx: TenantContext) {
    const perms = await permissionsOf(this.roles, ctx.tenantId, ctx.role);
    if (!perms.includes(Permission.REPORTS_VIEW)) return [];
    const out: ToolDef[] = [];
    for (const d of this.defs) if (await this.entitlements.has(ctx.tenantId, d.feature)) out.push(d);
    return out;
  }

  async run(ctx: TenantContext, allowed: ToolDef[], name: string, input: Record<string, unknown>) {
    const d = allowed.find((x) => x.tool.name === name);
    if (!d) return { ok: false as const, label: null, content: `No tool called ${name} is available to this person.` };
    try {
      const data = await d.run(ctx, input ?? {});
      return { ok: true as const, label: d.label, content: JSON.stringify({ label: d.label, data }) };
    } catch (e) {
      return { ok: false as const, label: d.label, content: e instanceof Error ? e.message : 'The report failed' };
    }
  }
}

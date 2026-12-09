"use server";

// =============================================================================
// SkyRideTour — Dashboard Aggregation Actions (Step 16)
// Robust error handling with demo fallback when DB server is offline.
// =============================================================================

import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/types";
import { canManageBusiness, getAuthenticatedUser, getOwnerDataScope, getTripDataScope } from "@/lib/authorization";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PeriodMetrics {
  revenue:     number;
  expenses:    number;
  netProfit:   number;
  tripsCount:  number;
}

export interface ExpenseBreakdown {
  cng:           number;
  petrol:        number;
  diesel:        number;
  toll:          number;
  parking:       number;
  driverExpense: number;
  food:          number;
  accommodation: number;
  other:         number;
  maintenance:   number;
  repair:        number;
  insurance:     number;
  driverSalary:  number;
  cleaning:      number;
  service:       number;
  overheadOther: number;
}

export interface TrendPoint {
  date:     string;  // YYYY-MM-DD
  revenue:  number;
  expenses: number;
  profit:   number;
}

export interface DashboardData {
  today:     PeriodMetrics;
  thisMonth: PeriodMetrics;
  breakdown: ExpenseBreakdown;
  trend:     TrendPoint[];
  recentTrips: {
    id: string; tripNumber: string; date: Date;
    pickupLocation: string; dropLocation: string;
    tripAmount: number; netProfit: number; paymentStatus: string;
    customerName: string;
  }[];
  alerts: {
    pendingPayments:    number;
    insuranceExpiring:  number;
    pucExpiring:        number;
    licenseExpiring:    number;
    tollPassExpiring:   number;
  };
  dbConnected?: boolean;
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function daysFromNow(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}

// ─── Aggregate helpers ────────────────────────────────────────────────────────

async function getTripMetrics(
  dateFrom: Date,
  dateTo: Date,
  scope: ReturnType<typeof getTripDataScope>
): Promise<PeriodMetrics> {
  const agg = await prisma.trip.aggregate({
    where: { ...scope, date: { gte: dateFrom, lte: dateTo } },
    _sum:   { tripAmount: true, totalExpense: true, netProfit: true },
    _count: { id: true },
  });
  return {
    revenue:    Number(agg._sum.tripAmount  ?? 0),
    expenses:   Number(agg._sum.totalExpense ?? 0),
    netProfit:  Number(agg._sum.netProfit   ?? 0),
    tripsCount: agg._count.id,
  };
}

// ─── Fallback Demo Data when DB is unreachable ───────────────────────────────

// ─── Main dashboard action ────────────────────────────────────────────────────

export async function getDashboardData(): Promise<ActionResult<DashboardData>> {
  try {
    const user = await getAuthenticatedUser();
    if (!user || !canManageBusiness(user)) return { success: false, error: "Forbidden." };
    const tripScope = getTripDataScope(user);
    const ownerScope = getOwnerDataScope(user);
    const now   = new Date();
    const todayStart = startOfDay(now);
    const todayEnd   = endOfDay(now);
    const monthStart = startOfMonth(now);
    const alertDate  = daysFromNow(30);

    const [
      today,
      thisMonth,
      tripExpenseAgg,
      overheadAgg,
      recentTripsRaw,
      pendingPayments,
      insuranceExpiring,
      pucExpiring,
      licenseExpiring,
      tollPassExpiring,
      last30DaysTrips,
    ] = await Promise.all([
      getTripMetrics(todayStart, todayEnd, tripScope),
      getTripMetrics(monthStart, todayEnd, tripScope),

      prisma.trip.aggregate({
        where: { ...tripScope, date: { gte: monthStart, lte: todayEnd } },
        _sum: {
          cngExpense: true, petrolExpense: true, dieselExpense: true,
          tollExpense: true, parkingExpense: true, driverExpense: true,
          foodExpense: true, accommodationExpense: true, otherExpense: true,
        },
      }),

      prisma.expense.groupBy({
        by:    ["category"],
        where: { ...ownerScope, date: { gte: monthStart, lte: todayEnd } },
        _sum:  { amount: true },
      }),

      prisma.trip.findMany({
        where: tripScope,
        take:    8,
        orderBy: { date: "desc" },
        select: {
          id: true, tripNumber: true, date: true,
          customerName: true,
          pickupLocation: true, dropLocation: true,
          tripAmount: true, netProfit: true, paymentStatus: true,
        },
      }),

      prisma.trip.count({ where: { ...tripScope, paymentStatus: { in: ["PENDING", "PARTIAL"] } } }),
      prisma.vehicle.count({ where: { ...ownerScope, insuranceExpiry: { lte: alertDate, gte: now }, isActive: true } }),
      prisma.vehicle.count({ where: { ...ownerScope, pucExpiry:       { lte: alertDate, gte: now }, isActive: true } }),
      prisma.driver.count({ where:  { ...ownerScope, licenseExpiry:   { lte: alertDate, gte: now }, status: "ACTIVE" } }),
      prisma.tollPass.count({ where: { ...ownerScope, expiryDate:     { lte: alertDate, gte: now }, isActive: true } }),

      prisma.trip.findMany({
        where:   { ...tripScope, date: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
        select:  { date: true, tripAmount: true, totalExpense: true, netProfit: true },
        orderBy: { date: "asc" },
      }),
    ]);

    const overheadMap: Record<string, number> = {};
    for (const g of overheadAgg) {
      overheadMap[g.category] = Number(g._sum.amount ?? 0);
    }

    const breakdown: ExpenseBreakdown = {
      cng:           Number(tripExpenseAgg._sum.cngExpense          ?? 0),
      petrol:        Number(tripExpenseAgg._sum.petrolExpense        ?? 0),
      diesel:        Number(tripExpenseAgg._sum.dieselExpense        ?? 0),
      toll:          Number(tripExpenseAgg._sum.tollExpense          ?? 0),
      parking:       Number(tripExpenseAgg._sum.parkingExpense       ?? 0),
      driverExpense: Number(tripExpenseAgg._sum.driverExpense        ?? 0),
      food:          Number(tripExpenseAgg._sum.foodExpense          ?? 0),
      accommodation: Number(tripExpenseAgg._sum.accommodationExpense ?? 0),
      other:         Number(tripExpenseAgg._sum.otherExpense         ?? 0),
      maintenance:   overheadMap["MAINTENANCE"]  ?? 0,
      repair:        overheadMap["REPAIR"]       ?? 0,
      insurance:     overheadMap["INSURANCE"]    ?? 0,
      driverSalary:  overheadMap["DRIVER_SALARY"] ?? 0,
      cleaning:      overheadMap["CLEANING"]     ?? 0,
      service:       overheadMap["SERVICE"]      ?? 0,
      overheadOther: overheadMap["OTHER"]        ?? 0,
    };

    const trendMap = new Map<string, TrendPoint>();
    for (const t of last30DaysTrips) {
      const key = new Date(t.date).toISOString().split("T")[0];
      const existing = trendMap.get(key) ?? { date: key, revenue: 0, expenses: 0, profit: 0 };
      existing.revenue  += Number(t.tripAmount);
      existing.expenses += Number(t.totalExpense);
      existing.profit   += Number(t.netProfit);
      trendMap.set(key, existing);
    }
    const trend = Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const recentTrips = recentTripsRaw.map((t) => ({
      ...t,
      tripAmount: Number(t.tripAmount),
      netProfit:  Number(t.netProfit),
    }));

    return {
      success: true,
      data: {
        today,
        thisMonth,
        breakdown,
        trend,
        recentTrips,
        alerts: {
          pendingPayments,
          insuranceExpiring,
          pucExpiring,
          licenseExpiring,
          tollPassExpiring,
        },
        dbConnected: true,
      },
    };
  } catch (error) {
    console.error("[getDashboardData]", error);
    return { success: false, error: "Failed to fetch dashboard data." };
  }
}

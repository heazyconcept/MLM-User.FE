import { Injectable, inject, signal, computed } from '@angular/core';
import { Observable, forkJoin, of, throwError } from 'rxjs';
import { map, catchError, tap, finalize, shareReplay, switchMap } from 'rxjs/operators';
import { ApiService } from './api.service';
import { UserService } from './user.service';
import type { UsdtGatewayData } from './payment.service';
import { mapInitiatePaymentResponse } from './payment-initiate.mapper';
import type { PaidFromWalletType, ShopChannel } from './order.service';
import { normalizeMerchantType, type MerchantType } from '../core/utils/merchant-type.util';
import {
  resolveRegistrationFeeNgn,
  resolveRegistrationFeeUsd,
  resolveRegistrationPv,
} from '../core/utils/merchant-category-config.util';
export type { MerchantType, SelectableMerchantType } from '../core/utils/merchant-type.util';

/* ── Enums ─────────────────────────────────────────────────────── */
export type MerchantStatus = 'DRAFT' | 'PENDING' | 'ACTIVE' | 'SUSPENDED';
export type OrderStatus =
  | 'ASSIGNED_TO_MERCHANT'
  | 'READY_FOR_PICKUP'
  | 'PICKED_UP'
  | 'OFFLINE_DELIVERY_REQUESTED'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'PAID'
  | 'SENT';
export type FulfilmentMode = 'PICKUP' | 'OFFLINE_DELIVERY';
export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
export type AllocationStatus =
  'PENDING' | 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED' | 'RECEIVED' | 'ACCEPTED' | 'CANCELLED';
export type AllocationSource =
  | 'CATEGORY'
  | 'MERCHANT_REQUEST'
  | 'DISPUTE_REMAINDER'
  | 'ADMIN_REFILL';
export type StockDisputeStatus =
  'OPEN' | 'ADMIN_REJECTED' | 'ADMIN_ACCEPTED' | 'MERCHANT_ACKNOWLEDGED' | 'CLOSED';

export type MerchantHandoverStatus =
  | 'NONE'
  | 'REQUESTED'
  | 'SUPPLIER_APPROVED'
  | 'ADMIN_APPROVED'
  | 'READY_FOR_PICKUP'
  | 'COMPLETED'
  | 'REJECTED';

export type InventoryAdjustmentType = 'INCREASE' | 'DECREASE';

export type InventoryAdjustmentDisputeStatus =
  'OPEN' | 'ADMIN_APPROVED' | 'ADMIN_REJECTED' | 'CLOSED';
export type MerchantFeePaymentSource =
  | 'REGISTRATION_WALLET'
  | 'CASH_WALLET'
  | 'PAYSTACK'
  | 'FLUTTERWAVE'
  | 'KORAPAY'
  | 'USDT';

export function isMerchantGatewaySource(source: MerchantFeePaymentSource): boolean {
  return source === 'PAYSTACK' || source === 'FLUTTERWAVE' || source === 'KORAPAY';
}

export function isMerchantUsdtSource(source: MerchantFeePaymentSource): boolean {
  return source === 'USDT';
}

/* ── Interfaces ────────────────────────────────────────────────── */

export interface MerchantLocation {
  id?: string;
  countryCode?: string;
  subdivisionCode?: string;
  country: string;
  state: string;
  address: string;
  phoneNumber: string;
  isPrimary: boolean;
  detailsComplete?: boolean;
}

export interface MerchantProfile {
  id: string;
  userId: string;
  businessName?: string;
  phoneNumber?: string;
  address?: string;
  homeCountryCode?: string;
  type: MerchantType;
  status: MerchantStatus;
  serviceAreas: string[];
  locations?: MerchantLocation[];
  locationsComplete?: boolean;
  createdAt: string;
}

export interface MerchantProfileResponse {
  id?: string;
  userId?: string;
  businessName?: string;
  phoneNumber?: string;
  address?: string;
  homeCountryCode?: string;
  type?: MerchantType;
  status?: MerchantStatus;
  serviceAreas?: string[];
  locations?: MerchantLocation[];
  locationsComplete?: boolean;
  merchantFeePaidAt?: string | null;
  createdAt?: string;
  message?: string;
}

export interface UpdateMerchantProfileBody {
  /** Allowed before fee paid; locked after payment (403). */
  type?: MerchantType;
  businessName?: string;
  phoneNumber?: string;
  homeCountryCode?: string;
  address?: string;
  serviceAreas?: string[];
  locations?: MerchantLocation[];
}

export interface ApplyMerchantBody {
  phoneNumber: string;
  type: MerchantType;
  homeCountryCode: string;
  locations: MerchantLocation[];
  businessName?: string;
  /** Legacy fallback — prefer `locations`. */
  serviceAreas?: string[];
  address?: string;
}

export interface MerchantCategoryConfigItem {
  productId: string;
  productName?: string;
  quantity: number;
}

export interface MerchantCategoryConfig {
  id?: string;
  merchantType: MerchantType;
  deliveryCommissionPct: number;
  productCommissionPct: number;
  registrationFeeUsd: number;
  registrationFeeNGN?: number;
  registrationPV: number;
  onboardingItems: MerchantCategoryConfigItem[];
}

export interface AvailableMerchantProduct {
  id: string;
  name: string;
  sku: string;
  stockQuantity?: number;
  inStock?: boolean;
}

export interface AvailableMerchant {
  id: string;
  name?: string;
  businessName?: string;
  username?: string;
  phoneNumber: string;
  address?: string;
  locations: MerchantLocation[];
  locationsComplete: boolean;
  usingPrimaryAddressFallback: boolean;
  serviceAreas: string[];
  coversState?: boolean;
  products: AvailableMerchantProduct[];
  requestedProductInStock?: boolean | null;
  pickupAvailable: boolean;
}

export interface FetchPickupMerchantsParams {
  countryCode: string;
  subdivisionCode: string;
  state: string;
  productId?: string;
  quantity?: number;
}

export interface CheckoutAvailabilityItem {
  productId: string;
  quantity: number;
}

export interface CheckoutAvailabilityBody {
  countryCode: string;
  subdivisionCode: string;
  state: string;
  items: CheckoutAvailabilityItem[];
  selectedMerchantId?: string;
}

export interface MerchantWithStock {
  merchantId: string;
  username: string;
  businessName?: string;
  stockQuantity: number;
}

export interface MissingCheckoutItem {
  productId: string;
  quantityNeeded: number;
  merchantsWithStock: MerchantWithStock[];
  anyMerchantHasStock: boolean;
  adminDeliveryAvailable: boolean;
}

export interface SelectedMerchantAvailability {
  merchantId: string;
  canFulfillAll: boolean;
  missingItems: MissingCheckoutItem[];
}

export interface CheckoutAvailabilityResponse {
  merchants: AvailableMerchant[];
  selectedMerchant: SelectedMerchantAvailability | null;
}

export interface MerchantOrderItem {
  id: string;
  productId: string;
  productName: string;
  productImageUrl?: string;
  quantity: number;
  unitPrice: number;
  pv: number;
  directReferralPv?: number;
  cpv: number;
  merchantPv?: number;
}

export interface MerchantOrderUser {
  id: string;
  email: string;
  username?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
}

export type DeliveryCompletionType =
  | 'MERCHANT_CONFIRM_DELIVERY'
  | 'MERCHANT_MARK_PICKED_UP'
  | 'CUSTOMER_CONFIRMED'
  | 'ADMIN_RESOLVED'
  | string;

export interface DeliveryConfirmation {
  id: string;
  orderId: string;
  orderReference?: string;
  fulfilmentMode?: FulfilmentMode;
  orderStatus?: OrderStatus | string;
  completedAt?: string;
  completionType?: DeliveryCompletionType;
  confirmedBy: string;
  proof: string | null;
  notes: string | null;
  createdAt: string;
  customerEmail?: string | null;
  totalAmount?: number;
  currency?: string;
  order?: MerchantOrder;
}

export interface MerchantOrder {
  id: string;
  orderReference?: string;
  userId: string;
  status: OrderStatus;
  totalAmount: number;
  baseAmount: number;
  currency: string;
  paymentMethod: string;
  fulfilmentMode: FulfilmentMode;
  selectedMerchantId: string;
  buyerUsername?: string;
  buyerPhone?: string;
  deliveryAddress: string | null;
  items: MerchantOrderItem[];
  user: MerchantOrderUser;
  deliveryConfirmation: DeliveryConfirmation | null;
  channel?: ShopChannel;
  sourceLabel?: string;
  paidFromWalletType?: PaidFromWalletType;
  paidFromLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantOrdersResponse {
  orders: MerchantOrder[];
  total: number;
  limit: number;
  offset: number;
}

export interface MerchantOrdersQueryParams {
  status?: OrderStatus;
  channel?: ShopChannel;
  /** Buyer Segulah username; server-side filter on GET /merchants/orders */
  username?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

export interface MerchantEarningsByType {
  personalProduct: number;
  directReferralProduct: number;
  communityProduct: number;
  deliveryBonus: number;
  [key: string]: number;
}

export interface MerchantEarningsBlock {
  totalEarnings: number;
  availableEarnings: number;
  pendingEarnings: number;
  byType: MerchantEarningsByType;
}

export interface NetworkEarningsBlock {
  totalEarnings: number;
  availableEarnings: number;
  pendingEarnings: number;
  byType: Record<string, number>;
}

export interface MerchantEarningsSummary {
  merchantEarnings: MerchantEarningsBlock;
  networkEarnings: NetworkEarningsBlock;
  currency: string;
}

export type MerchantDashboardActivityType =
  | 'ORDER_RECEIVED'
  | 'DELIVERY_CONFIRMED'
  | 'EARNING_CREDITED'
  | 'ALLOCATION_DELIVERED'
  | 'STOCK_DISPUTE_OPENED';

export interface MerchantDashboardTrendPoint {
  date: string;
  amount: number;
}

export interface MerchantDashboardMonthlyOverview {
  month: string;
  label: string;
  amount: number;
}

export interface MerchantDashboardRecentActivity {
  id: string;
  type: MerchantDashboardActivityType;
  title: string;
  description: string;
  amount: number | null;
  currency: string | null;
  occurredAt: string;
  metadata?: Record<string, unknown>;
}

export interface MerchantDashboardInventoryCategory {
  categoryId: string;
  categoryName: string;
  productCount: number;
  totalStockQuantity: number;
}

export interface MerchantDashboardSummary {
  currency: string;
  sales: {
    totalSales: number;
    salesChangePct: number | null;
    trend: {
      period: string;
      points: MerchantDashboardTrendPoint[];
      changePctVsPreviousPeriod: number | null;
    };
    monthlyOverview: MerchantDashboardMonthlyOverview[];
  };
  orders: {
    pendingFulfillments: number;
    pendingByStatus?: Record<string, number>;
  };
  inventory: {
    totalProducts: number;
    totalStockQuantity?: number;
    lowStockCount: number;
    outOfStockCount: number;
    lowOrOutCount: number;
    byCategory?: MerchantDashboardInventoryCategory[];
  };
  earnings: {
    totalEarnings: number;
    availableEarnings: number;
    pendingEarnings: number;
    byType: MerchantEarningsByType;
  };
  allocations: {
    actionableCount: number;
  };
  recentActivity: MerchantDashboardRecentActivity[];
}

export interface MerchantAllocationProduct {
  id: string;
  name: string;
  sku: string;
}

export interface MerchantAllocationDispute {
  id: string;
  status: StockDisputeStatus;
  dispatchedQuantity: number;
  claimedReceivedQuantity: number;
}

export interface MerchantHandoverParty {
  id: string;
  businessName?: string;
  type?: MerchantType;
  phoneNumber?: string;
  address?: string;
  serviceAreas?: string[];
  locations?: MerchantLocation[];
  stockQuantity?: number;
}

export type MerchantEligibleSupplier = MerchantHandoverParty;

export interface MerchantAllocation {
  id: string;
  merchantId?: string;
  productId: string;
  productName: string;
  quantity: number;
  status: AllocationStatus;
  source: AllocationSource;
  requestNotes: string | null;
  requestedByUserId: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledByAdminId: string | null;
  quantityReceived: number | null;
  dispatchedAt: string | null;
  inTransitAt: string | null;
  deliveredAt: string | null;
  receivedAt: string | null;
  trackingReference: string | null;
  parentAllocationId: string | null;
  dispute: MerchantAllocationDispute | null;
  product?: MerchantAllocationProduct;
  createdAt?: string;
  handoverStatus: MerchantHandoverStatus;
  sourceMerchantId: string | null;
  sourceMerchant: MerchantHandoverParty | null;
  receiverMerchant: MerchantHandoverParty | null;
  supplierApprovedAt: string | null;
  adminApprovedAt: string | null;
  handoverReadyAt: string | null;
  handoverRejectedAt: string | null;
  handoverRejectedBy: string | null;
  handoverRejectReason: string | null;
}

export interface CreateStockRequestBody {
  productId: string;
  quantity: number;
  notes?: string;
}

export interface StockRequestsListParams {
  status?: AllocationStatus;
  limit?: number;
  offset?: number;
}

export interface MerchantStockDispute {
  id: string;
  status: StockDisputeStatus;
  dispatchedQuantity: number;
  claimedReceivedQuantity: number;
  allocationId?: string;
  productId?: string;
  productName?: string;
  merchantNotes?: string | null;
  createdAt?: string;
}

export interface ConfirmAllocationReceiptBody {
  quantityReceived: number;
  merchantNotes?: string;
  evidenceFiles?: File[];
}

export interface MerchantInventoryItem {
  merchantProductId: string;
  productId: string;
  productName: string;
  productSku: string;
  stockQuantity: number;
  /** Ledger-derived qty the platform recognizes. Falls back to stockQuantity when BE omits it. */
  authorizedQuantity: number;
  stockStatus: StockStatus | null;
  isActive: boolean;
  hasOpenAdjustmentDispute?: boolean;
  pendingRequestedQuantity?: number | null;
  /** Max units allowed on the next stock request. `null` means the cap does not apply. */
  maxRequestQuantity: number | null;
}

/** Default stock-request ceiling when `maxRequestQuantity` is null or missing. */
export const DEFAULT_STOCK_REQUEST_MAX = 10000;

export interface MerchantInventoryAdjustmentDispute {
  id: string;
  productId: string;
  productName: string;
  productSku?: string;
  authorizedQuantity: number;
  requestedQuantity: number;
  adjustmentType: InventoryAdjustmentType;
  reason: string;
  status: InventoryAdjustmentDisputeStatus;
  adminNotes?: string | null;
  createdAt?: string;
  resolvedAt?: string | null;
}

export interface SubmitInventoryAdjustmentBody {
  requestedQuantity: number;
  adjustmentType: InventoryAdjustmentType;
  reason: string;
}

export interface UpdateStockBody {
  stockQuantity?: number;
  stockStatus?: StockStatus;
}

export const INVENTORY_ADJUSTMENT_REASON_MIN_LENGTH = 10;

export interface InitiateMerchantFeeBody {
  source: MerchantFeePaymentSource;
  merchantId?: string;
  callbackUrl?: string;
}

export interface InitiateMerchantFeeResponse {
  message: string;
  paymentId?: string;
  reference?: string;
  amount?: number;
  currency?: 'NGN' | 'USD';
  gatewayUrl?: string;
  gatewayData?: UsdtGatewayData;
}

export interface VerifyMerchantFeeBody {
  reference: string;
}

export interface VerifyMerchantFeeResponse {
  success: true;
  payment: unknown;
  message: string;
}

/** Fee catch-up for the merchant's current tier (all types; name matches API docs). */
export interface RegionalPackageBalance {
  configuredFee: number;
  amountPaid: number;
  upgradeAmount: number;
}

export interface MerchantUpgradeOption {
  merchantType: MerchantType;
  upgradeAmount: number;
  registrationPV: number;
  deliveryCommissionPct: number;
  productCommissionPct: number;
}

export interface MerchantUpgradeOptionsResponse {
  currentType: MerchantType;
  packageBalance: RegionalPackageBalance | null;
  eligibleUpgrades: MerchantUpgradeOption[];
}

export interface InitiateMerchantUpgradeBody {
  source: MerchantFeePaymentSource;
  targetType: MerchantType;
  callbackUrl?: string;
}

export interface InitiateMerchantUpgradeResponse {
  paymentId: string;
  reference: string;
  amount: number;
  currency: 'NGN' | 'USD';
  gatewayUrl?: string;
  gatewayData?: UsdtGatewayData;
}

export interface VerifyMerchantUpgradeBody {
  reference: string;
}

export interface VerifyMerchantUpgradeResponse {
  success: true;
  payment: {
    id: string;
    reference: string;
    amount: number;
    currency: string;
    type: 'MERCHANT_UPGRADE';
    status: 'SUCCESS';
  };
  message: string;
}

export interface ConfirmDeliveryBody {
  proof?: string;
  notes?: string;
}

export interface DeliveriesResponse {
  confirmations: DeliveryConfirmation[];
  total: number;
}

export interface MerchantProductDeliveryTotal {
  productId: string;
  productName: string;
  totalQuantityDelivered: number;
}

export interface MerchantProductDeliverySummaryResponse {
  products: MerchantProductDeliveryTotal[];
  totalProducts: number;
  totalUnits: number;
}

export type MerchantInventoryMovementType =
  | 'ALLOCATION_RECEIVED'
  | 'HANDOVER_RECEIVED'
  | 'RESTOCK_APPROVED'
  | 'ADJUSTMENT_APPROVED_INCREASE'
  | 'ORDER_ASSIGNED'
  | 'ORDER_PICKUP_CONFIRMED'
  | 'ORDER_DELIVERY_CONFIRMED'
  | 'ADJUSTMENT_APPROVED_DECREASE'
  | 'RESTOCK_REQUESTED'
  | 'ADJUSTMENT_SUBMITTED'
  | 'ALLOCATION_DISPUTED'
  | 'HANDOVER_PENDING'
  | 'HANDOVER_REJECTED';

export type MerchantInventoryMovementDirection = 'IN' | 'OUT' | 'NONE';

export interface MerchantInventoryMovement {
  id: string;
  occurredAt: string;
  productId: string;
  productName: string;
  productSku: string;
  movementType: MerchantInventoryMovementType;
  direction: MerchantInventoryMovementDirection;
  quantityDelta: number;
  balanceAfter: number | null;
  referenceType: string | null;
  referenceId: string | null;
  referenceLabel: string | null;
  orderedBy: string | null;
  actor: string;
  description: string;
  metadata?: Record<string, unknown>;
}

export interface MerchantInventoryMovementFilters {
  productId?: string;
  movementType?: string;
  direction?: MerchantInventoryMovementDirection;
  referenceType?: string;
  from?: string;
  to?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface MerchantInventoryMovementsResponse {
  items: MerchantInventoryMovement[];
  total: number;
  notAvailable?: boolean;
}

export interface MerchantInventoryMovementSummary {
  productId: string;
  totalAllocated: number;
  totalFulfilled: number;
  currentBalance: number;
  lastMovementAt: string | null;
}

export const INVENTORY_MOVEMENT_TYPE_FILTER_OPTIONS: {
  label: string;
  value: MerchantInventoryMovementType | '';
}[] = [
  { label: 'All types', value: '' },
  { label: 'Allocation received', value: 'ALLOCATION_RECEIVED' },
  { label: 'Handover received', value: 'HANDOVER_RECEIVED' },
  { label: 'Restock approved', value: 'RESTOCK_APPROVED' },
  { label: 'Adjustment increase', value: 'ADJUSTMENT_APPROVED_INCREASE' },
  { label: 'Order assigned', value: 'ORDER_ASSIGNED' },
  { label: 'Pickup confirmed', value: 'ORDER_PICKUP_CONFIRMED' },
  { label: 'Delivery confirmed', value: 'ORDER_DELIVERY_CONFIRMED' },
  { label: 'Adjustment decrease', value: 'ADJUSTMENT_APPROVED_DECREASE' },
  { label: 'Restock requested', value: 'RESTOCK_REQUESTED' },
  { label: 'Adjustment submitted', value: 'ADJUSTMENT_SUBMITTED' },
  { label: 'Allocation disputed', value: 'ALLOCATION_DISPUTED' },
  { label: 'Handover pending', value: 'HANDOVER_PENDING' },
  { label: 'Handover rejected', value: 'HANDOVER_REJECTED' },
];

export const INVENTORY_MOVEMENT_DIRECTION_FILTER_OPTIONS: {
  label: string;
  value: MerchantInventoryMovementDirection | '';
}[] = [
  { label: 'All directions', value: '' },
  { label: 'Stock in', value: 'IN' },
  { label: 'Stock out', value: 'OUT' },
  { label: 'Pending / audit', value: 'NONE' },
];

/* ── Service ───────────────────────────────────────────────────── */

@Injectable({ providedIn: 'root' })
export class MerchantService {
  private api = inject(ApiService);
  private userService = inject(UserService);

  /* ── Signals ─────────────────────────────────────────────────── */
  private profileSignal = signal<MerchantProfileResponse | null>(null);
  private categoryConfigSignal = signal<MerchantCategoryConfig[]>([]);
  private ordersSignal = signal<MerchantOrder[]>([]);
  private ordersTotalSignal = signal(0);
  private ordersUsernameSearchClientSideSignal = signal(false);
  private clientUsernameOrdersCache: {
    username: string;
    status?: OrderStatus;
    channel?: ShopChannel;
    fromDate?: string;
    toDate?: string;
    filtered: MerchantOrder[];
  } | null = null;
  private orderDetailSignal = signal<MerchantOrder | null>(null);
  private deliveriesSignal = signal<DeliveryConfirmation[]>([]);
  private deliveriesTotalSignal = signal(0);
  private productDeliverySummarySignal = signal<MerchantProductDeliverySummaryResponse | null>(
    null,
  );
  private earningsSignal = signal<MerchantEarningsSummary | null>(null);
  private allocationsSignal = signal<MerchantAllocation[]>([]);
  private handoverRequestsSignal = signal<MerchantAllocation[]>([]);
  private stockRequestsSignal = signal<MerchantAllocation[]>([]);
  private stockRequestsTotalSignal = signal(0);
  private stockDisputesSignal = signal<MerchantStockDispute[]>([]);
  private inventoryAdjustmentDisputesSignal = signal<MerchantInventoryAdjustmentDispute[]>([]);
  private inventorySignal = signal<MerchantInventoryItem[]>([]);
  private dashboardSummarySignal = signal<MerchantDashboardSummary | null>(null);
  private dashboardLoadingSignal = signal(false);
  private loadingSignal = signal(false);
  private errorSignal = signal<string | null>(null);
  private actionLoadingSignal = signal(false);
  private profileRequest$: Observable<MerchantProfileResponse | null> | null = null;

  /* ── Public readonly signals ─────────────────────────────────── */
  readonly profile = this.profileSignal.asReadonly();
  readonly categoryConfig = this.categoryConfigSignal.asReadonly();
  readonly orders = this.ordersSignal.asReadonly();
  readonly ordersTotal = this.ordersTotalSignal.asReadonly();
  /** True when username search runs locally because API rejected `username` (e.g. 400). */
  readonly ordersUsernameSearchClientSide = this.ordersUsernameSearchClientSideSignal.asReadonly();
  readonly orderDetail = this.orderDetailSignal.asReadonly();
  readonly deliveries = this.deliveriesSignal.asReadonly();
  readonly deliveriesTotal = this.deliveriesTotalSignal.asReadonly();
  readonly productDeliverySummary = this.productDeliverySummarySignal.asReadonly();
  readonly earnings = this.earningsSignal.asReadonly();
  readonly allocations = this.allocationsSignal.asReadonly();
  readonly handoverRequests = this.handoverRequestsSignal.asReadonly();
  readonly stockRequests = this.stockRequestsSignal.asReadonly();
  readonly stockRequestsTotal = this.stockRequestsTotalSignal.asReadonly();
  readonly stockDisputes = this.stockDisputesSignal.asReadonly();
  readonly inventoryAdjustmentDisputes = this.inventoryAdjustmentDisputesSignal.asReadonly();
  readonly inventory = this.inventorySignal.asReadonly();
  readonly dashboardSummary = this.dashboardSummarySignal.asReadonly();
  readonly dashboardLoading = this.dashboardLoadingSignal.asReadonly();
  readonly loading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly actionLoading = this.actionLoadingSignal.asReadonly();

  /** Product IDs that already have a PENDING merchant top-up request. */
  readonly pendingStockRequestProductIds = computed(() => {
    const ids = new Set<string>();
    for (const req of this.stockRequestsSignal()) {
      if (req.source === 'MERCHANT_REQUEST' && req.status === 'PENDING' && req.productId) {
        ids.add(req.productId);
      }
    }
    return ids;
  });

  /* ── Computed helpers ────────────────────────────────────────── */

  readonly isMerchant = computed(() => {
    const p = this.profileSignal();
    return p != null && !p.message && !!p.id;
  });

  readonly merchantStatus = computed(() => {
    const p = this.profileSignal();
    return p?.status ?? null;
  });

  readonly isActiveMerchant = computed(() => this.merchantStatus() === 'ACTIVE');

  readonly isFeePaid = computed(() =>
    MerchantService.isFeePaidValue(this.profileSignal()?.merchantFeePaidAt),
  );

  /** Admin rejected application: SUSPENDED and registration fee refunded. */
  readonly canReapplyAsMerchant = computed(
    () => this.isMerchant() && this.merchantStatus() === 'SUSPENDED' && !this.isFeePaid(),
  );

  readonly needsPayment = computed(() => {
    if (this.canReapplyAsMerchant()) return true;
    if (!this.isMerchant()) return false;
    if (this.isFeePaid()) return false;
    const status = this.merchantStatus();
    return status !== 'ACTIVE' && status !== 'SUSPENDED';
  });

  readonly isAwaitingAdminApproval = computed(
    () => this.isMerchant() && this.isFeePaid() && this.merchantStatus() === 'PENDING',
  );

  readonly canUpgradeCategory = computed(
    () => this.isActiveMerchant() && this.profileSignal()?.type !== 'GLOBAL',
  );

  /** Active merchants of every type, including Global, may load catch-up / upgrade options. */
  readonly canLoadUpgradeOptions = computed(() => this.isActiveMerchant());

  readonly actionableAllocationCount = computed(() => {
    const handoverActionable = this.allocationsSignal().filter(
      (a) => MerchantService.canRequestHandover(a) || MerchantService.canConfirmHandoverReceipt(a),
    ).length;
    const delivered = this.allocationsSignal().filter((a) => a.status === 'DELIVERED').length;
    const rejectedDisputes = this.stockDisputesSignal().filter(
      (d) => d.status === 'ADMIN_REJECTED',
    ).length;
    return handoverActionable + delivered + rejectedDisputes;
  });

  /** Inbound supplier actions: approve requested or mark-ready after admin approval. */
  readonly actionableHandoverRequestCount = computed(
    () =>
      this.handoverRequestsSignal().filter(
        (a) => a.handoverStatus === 'REQUESTED' || a.handoverStatus === 'ADMIN_APPROVED',
      ).length,
  );

  readonly totalMerchantSales = computed(() => {
    return this.ordersSignal().reduce((sum, o) => sum + o.totalAmount, 0);
  });

  readonly pendingFulfilmentsCount = computed(() => {
    return this.ordersSignal().filter(
      (o) =>
        o.status === 'ASSIGNED_TO_MERCHANT' ||
        o.status === 'READY_FOR_PICKUP' ||
        o.status === 'OFFLINE_DELIVERY_REQUESTED',
    ).length;
  });

  readonly inventorySummary = computed(() => {
    const inv = this.inventorySignal();
    const total = inv.length;
    const lowOrOut = inv.filter(
      (i) => i.stockStatus === 'LOW_STOCK' || i.stockStatus === 'OUT_OF_STOCK',
    ).length;
    return { total, lowOrOut };
  });

  readonly openInventoryAdjustmentDisputesCount = computed(
    () => this.inventoryAdjustmentDisputesSignal().filter((d) => d.status === 'OPEN').length,
  );

  static resolveAdjustmentType(
    authorizedQuantity: number,
    requestedQuantity: number,
  ): InventoryAdjustmentType {
    return requestedQuantity >= authorizedQuantity ? 'INCREASE' : 'DECREASE';
  }

  /** Maps API `maxRequestQuantity`. A finite number is the cap; null/missing means no cap. */
  static mapMaxRequestQuantity(raw: unknown): number | null {
    if (raw == null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  /** Request-form max: the API cap when it is a number, otherwise the default 10000 ceiling. */
  static resolveStockRequestMax(maxRequestQuantity: number | null | undefined): number {
    return typeof maxRequestQuantity === 'number' && Number.isFinite(maxRequestQuantity)
      ? maxRequestQuantity
      : DEFAULT_STOCK_REQUEST_MAX;
  }

  static hasFeeCatchUp(upgradeAmount: number | null | undefined): boolean {
    return (upgradeAmount ?? 0) > 0;
  }

  /**
   * Profile category section: Regional/National keep the upgrade UI.
   * Global only sees it when they still owe the current fee.
   */
  static shouldShowMerchantCategorySection(params: {
    canUpgradeCategory: boolean;
    isActiveMerchant: boolean;
    upgradeAmount: number | null | undefined;
  }): boolean {
    if (params.canUpgradeCategory) return true;
    return params.isActiveMerchant && MerchantService.hasFeeCatchUp(params.upgradeAmount);
  }

  static shouldShowUpgradeBanner(params: {
    canUpgradeCategory: boolean;
    hasEligibleUpgrades: boolean;
    upgradeAmount: number | null | undefined;
  }): boolean {
    if (MerchantService.hasFeeCatchUp(params.upgradeAmount)) return true;
    return params.canUpgradeCategory && params.hasEligibleUpgrades;
  }

  static inventoryAdjustmentStatusLabel(status: InventoryAdjustmentDisputeStatus): string {
    const labels: Record<InventoryAdjustmentDisputeStatus, string> = {
      OPEN: 'Waiting for review',
      ADMIN_APPROVED: 'Approved',
      ADMIN_REJECTED: 'Not approved',
      CLOSED: 'Closed',
    };
    return labels[status] ?? status;
  }

  /* ── Application & Discovery ─────────────────────────────────── */

  /** POST /merchants/apply — creates DRAFT; returns observable so callers can chain payment */
  apply(
    type: MerchantType,
    phoneNumber: string,
    homeCountryCode: string,
    locations: MerchantLocation[],
    businessName?: string,
  ): Observable<MerchantProfile | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    const trimmedName = businessName?.trim();
    const body: ApplyMerchantBody = {
      phoneNumber,
      type,
      homeCountryCode,
      locations,
      ...(trimmedName ? { businessName: trimmedName } : {}),
    };
    return this.api.post<MerchantProfile>('merchants/apply', body).pipe(
      map((profile) => this.mapMerchantProfile(profile)),
      tap((profile) => {
        if (profile && profile.id) {
          const asResponse: MerchantProfileResponse = {
            ...profile,
            merchantFeePaidAt: null,
          };
          this.applyProfile(asResponse);
        }
      }),
      catchError((err) => {
        console.error('[MerchantService] apply failed', err);
        this.errorSignal.set(err?.error?.message || 'Failed to submit merchant application.');
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  /** GET /merchants/category-config (public) */
  fetchCategoryConfig(): void {
    this.loadingSignal.set(true);
    this.api
      .get<{ configs?: Record<string, unknown>[] }>('merchants/category-config')
      .pipe(
        tap((res) => {
          const rawConfigs = res.configs ?? [];
          this.categoryConfigSignal.set(
            rawConfigs
              .map((config) => this.mapCategoryConfig(config))
              .filter((config) => config.merchantType),
          );
        }),
        catchError((err) => {
          console.error('[MerchantService] fetchCategoryConfig failed', err);
          this.errorSignal.set('Failed to load merchant categories.');
          return of(null);
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/merchant-fee/initiate */
  initiateMerchantFeePayment(
    body: InitiateMerchantFeeBody,
  ): Observable<InitiateMerchantFeeResponse | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api.post<Record<string, unknown>>('merchants/merchant-fee/initiate', body).pipe(
      map((res) => this.mapMerchantFeeInitiateResponse(res)),
      switchMap((res) => this.refreshProfileFromApi().pipe(map(() => res))),
      catchError((err) => {
        console.error('[MerchantService] initiateMerchantFeePayment failed', err);
        this.errorSignal.set(err?.error?.message || 'Failed to initiate fee payment.');
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  /** POST /merchants/merchant-fee/verify */
  verifyMerchantFeePayment(
    body: VerifyMerchantFeeBody,
  ): Observable<VerifyMerchantFeeResponse | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api.post<VerifyMerchantFeeResponse>('merchants/merchant-fee/verify', body).pipe(
      switchMap((res) => this.refreshProfileFromApi().pipe(map(() => res))),
      catchError((err) => {
        console.error('[MerchantService] verifyMerchantFeePayment failed', err);
        this.errorSignal.set(err?.error?.message || 'Failed to verify fee payment.');
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  /** GET /merchants/me/upgrade-options */
  fetchUpgradeOptions(options?: {
    silent?: boolean;
  }): Observable<MerchantUpgradeOptionsResponse | null> {
    return this.api.get<Record<string, unknown>>('merchants/me/upgrade-options').pipe(
      map((res) => this.mapUpgradeOptionsResponse(res)),
      catchError((err) => {
        console.error('[MerchantService] fetchUpgradeOptions failed', err);
        if (!options?.silent) {
          this.errorSignal.set(err?.error?.message || 'Failed to load merchant upgrade options.');
        }
        return of(null);
      }),
    );
  }

  /** POST /merchants/merchant-upgrade/initiate */
  initiateMerchantUpgrade(
    body: InitiateMerchantUpgradeBody,
  ): Observable<InitiateMerchantUpgradeResponse | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api.post<Record<string, unknown>>('merchants/merchant-upgrade/initiate', body).pipe(
      map((res) => this.mapMerchantUpgradeInitiateResponse(res)),
      switchMap((res) => this.refreshProfileFromApi().pipe(map(() => res))),
      catchError((err) => {
        console.error('[MerchantService] initiateMerchantUpgrade failed', err);
        const msg = err?.error?.message;
        this.errorSignal.set(
          (typeof msg === 'string' ? msg : Array.isArray(msg) ? msg[0] : null) ??
            'Failed to initiate merchant upgrade.',
        );
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  /** POST /merchants/merchant-upgrade/verify */
  verifyMerchantUpgrade(
    body: VerifyMerchantUpgradeBody,
  ): Observable<VerifyMerchantUpgradeResponse | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api
      .post<VerifyMerchantUpgradeResponse>('merchants/merchant-upgrade/verify', body)
      .pipe(
        switchMap((res) => this.refreshProfileFromApi().pipe(map(() => res))),
        catchError((err) => {
          console.error('[MerchantService] verifyMerchantUpgrade failed', err);
          const msg = err?.error?.message;
          this.errorSignal.set(
            (typeof msg === 'string' ? msg : Array.isArray(msg) ? msg[0] : null) ??
              'Failed to verify merchant upgrade payment.',
          );
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** GET /merchants/available (public) */
  fetchAvailableMerchants(location?: string): Observable<AvailableMerchant[]> {
    const params: Record<string, string> = {};
    if (location) params['location'] = location;
    return this.fetchAvailableMerchantsFromApi(params);
  }

  /**
   * Pickup checkout: merchants in a state with address/phone for collection.
   * See mlm-user.fe/PICKUP_MERCHANTS_BY_STATE_API.md
   */
  fetchAvailableMerchantsForPickup(
    params: FetchPickupMerchantsParams,
  ): Observable<AvailableMerchant[]> {
    const qp: Record<string, string> = {
      countryCode: params.countryCode.trim().toUpperCase(),
      subdivisionCode: params.subdivisionCode.trim().toUpperCase(),
      state: params.state.trim(),
    };
    if (params.productId) {
      qp['productId'] = params.productId;
      qp['quantity'] = String(params.quantity ?? 1);
    }
    return this.fetchAvailableMerchantsFromApi(qp).pipe(
      catchError((err) => {
        console.error('[MerchantService] fetchAvailableMerchantsForPickup failed', err);
        return throwError(() => err);
      }),
    );
  }

  /** All active merchants in a state (never filtered by stock client-side). */
  fetchPickupMerchantsForCart(
    geography: Pick<FetchPickupMerchantsParams, 'countryCode' | 'subdivisionCode' | 'state'>,
    _cartItems?: { productId: string; quantity: number }[],
  ): Observable<AvailableMerchant[]> {
    return this.fetchAvailableMerchantsForPickup(geography);
  }

  /** POST /merchants/checkout/availability */
  checkCheckoutAvailability(
    body: CheckoutAvailabilityBody,
  ): Observable<CheckoutAvailabilityResponse> {
    return this.api
      .post<{ merchants?: unknown[]; selectedMerchant?: unknown }>(
        'merchants/checkout/availability',
        body,
      )
      .pipe(
        map((res) => ({
          merchants: (res.merchants ?? []).map((m) =>
            this.mapAvailableMerchant(m as Record<string, unknown>),
          ),
          selectedMerchant: res.selectedMerchant
            ? this.mapSelectedMerchantAvailability(res.selectedMerchant as Record<string, unknown>)
            : null,
        })),
        catchError((err) => {
          console.error('[MerchantService] checkCheckoutAvailability failed', err);
          return throwError(() => err);
        }),
      );
  }

  static extractApiErrorMessage(err: unknown, fallback: string): string {
    const body = (err as { error?: { message?: string | string[] } })?.error;
    const msg = body?.message;
    if (typeof msg === 'string' && msg.trim()) return msg;
    if (Array.isArray(msg) && typeof msg[0] === 'string') return msg[0];
    return fallback;
  }

  private fetchAvailableMerchantsFromApi(
    params: Record<string, string>,
  ): Observable<AvailableMerchant[]> {
    return this.api.get<{ merchants?: unknown[] }>('merchants/available', params).pipe(
      map((res) =>
        (res.merchants ?? []).map((m) => this.mapAvailableMerchant(m as Record<string, unknown>)),
      ),
      catchError((err) => {
        console.error('[MerchantService] fetchAvailableMerchants failed', err);
        return throwError(() => err);
      }),
    );
  }

  private mapAvailableMerchant(raw: Record<string, unknown>): AvailableMerchant {
    const productsRaw = raw['products'];
    const products: AvailableMerchantProduct[] = Array.isArray(productsRaw)
      ? productsRaw.map((p) => {
          const row = p as Record<string, unknown>;
          return {
            id: String(row['id'] ?? ''),
            name: String(row['name'] ?? ''),
            sku: String(row['sku'] ?? ''),
            stockQuantity: row['stockQuantity'] != null ? Number(row['stockQuantity']) : undefined,
            inStock: row['inStock'] != null ? Boolean(row['inStock']) : undefined,
          };
        })
      : [];

    const requested = raw['requestedProductInStock'];
    return {
      id: String(raw['id'] ?? ''),
      name: raw['name'] != null ? String(raw['name']) : undefined,
      businessName: raw['businessName'] != null ? String(raw['businessName']) : undefined,
      username: raw['username'] != null ? String(raw['username']) : undefined,
      phoneNumber: String(raw['phoneNumber'] ?? ''),
      address: raw['address'] != null ? String(raw['address']) : undefined,
      locations: this.mapMerchantLocations(raw),
      locationsComplete: Boolean(raw['locationsComplete'] ?? raw['locations_complete']),
      usingPrimaryAddressFallback: Boolean(
        raw['usingPrimaryAddressFallback'] ?? raw['using_primary_address_fallback'],
      ),
      serviceAreas: Array.isArray(raw['serviceAreas'])
        ? (raw['serviceAreas'] as unknown[]).map(String)
        : [],
      coversState: raw['coversState'] != null ? Boolean(raw['coversState']) : undefined,
      products,
      requestedProductInStock:
        requested === null || requested === undefined ? null : Boolean(requested),
      pickupAvailable: Boolean(raw['pickupAvailable']),
    };
  }

  private mapSelectedMerchantAvailability(
    raw: Record<string, unknown>,
  ): SelectedMerchantAvailability {
    const missingRaw = raw['missingItems'];
    const missingItems: MissingCheckoutItem[] = Array.isArray(missingRaw)
      ? missingRaw.map((item) => {
          const row = item as Record<string, unknown>;
          const merchantsRaw = row['merchantsWithStock'];
          return {
            productId: String(row['productId'] ?? ''),
            quantityNeeded: Number(row['quantityNeeded'] ?? 0),
            merchantsWithStock: Array.isArray(merchantsRaw)
              ? merchantsRaw.map((m) => {
                  const mr = m as Record<string, unknown>;
                  return {
                    merchantId: String(mr['merchantId'] ?? ''),
                    username: String(mr['username'] ?? ''),
                    businessName:
                      mr['businessName'] != null ? String(mr['businessName']) : undefined,
                    stockQuantity: Number(mr['stockQuantity'] ?? 0),
                  };
                })
              : [],
            anyMerchantHasStock: Boolean(row['anyMerchantHasStock']),
            adminDeliveryAvailable: Boolean(row['adminDeliveryAvailable']),
          };
        })
      : [];

    return {
      merchantId: String(raw['merchantId'] ?? ''),
      canFulfillAll: Boolean(raw['canFulfillAll']),
      missingItems,
    };
  }

  private readonly LOCAL_PROFILE_KEY = 'mlm_local_merchant_profile';

  private saveLocalMerchantProfile(profile: MerchantProfileResponse): void {
    try {
      localStorage.setItem(this.LOCAL_PROFILE_KEY, JSON.stringify(profile));
    } catch (e) {
      console.error('[MerchantService] Failed to save local profile', e);
    }
  }

  private getLocalMerchantProfile(): MerchantProfileResponse | null {
    try {
      const stored = localStorage.getItem(this.LOCAL_PROFILE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }

  private static isFeePaidValue(val: string | null | undefined): boolean {
    return val != null && val !== '' && val !== 'null';
  }

  /** Merge API profile with local preview fields; server fields always win. */
  private mergeProfileWithLocal(
    api: MerchantProfileResponse,
    local: MerchantProfileResponse | null,
  ): MerchantProfileResponse {
    if (!local || !api.id || api.id !== local.id) {
      return api;
    }
    return {
      ...api,
      businessName: api.businessName ?? local.businessName,
      phoneNumber: api.phoneNumber ?? local.phoneNumber,
      address: api.address ?? local.address,
      homeCountryCode: api.homeCountryCode ?? local.homeCountryCode,
      serviceAreas:
        api.serviceAreas && api.serviceAreas.length > 0 ? api.serviceAreas : local.serviceAreas,
      locations: api.locations && api.locations.length > 0 ? api.locations : local.locations,
      locationsComplete: api.locationsComplete ?? local.locationsComplete,
    };
  }

  private applyProfile(api: MerchantProfileResponse): void {
    const mapped = this.mapMerchantProfileResponse(api);
    const local = this.getLocalMerchantProfile();
    const merged = this.mergeProfileWithLocal(mapped, local);
    this.profileSignal.set(merged);
    this.saveLocalMerchantProfile(merged);
    if (merged.status === 'ACTIVE') {
      this.userService.markAsMerchant();
    }
  }

  private refreshProfileFromApi(): Observable<MerchantProfileResponse | null> {
    return this.api.get<unknown>('merchants/me').pipe(
      map((res) => this.mapMerchantProfileResponse(res)),
      tap((res) => {
        if (res && res.id && !res.message) {
          this.applyProfile(res);
        } else {
          this.profileSignal.set(res);
        }
      }),
    );
  }

  private mapMerchantProfile(raw: unknown): MerchantProfile {
    const data = (raw ?? {}) as Record<string, unknown>;
    const locations = this.mapMerchantLocations(data);
    const serviceAreas = this.deriveServiceAreas(data, locations);
    return {
      id: String(data['id'] ?? ''),
      userId: String(data['userId'] ?? data['user_id'] ?? ''),
      businessName: (data['businessName'] ?? data['business_name'] ?? undefined) as
        string | undefined,
      phoneNumber: (data['phoneNumber'] ?? data['phone_number'] ?? undefined) as string | undefined,
      address: (data['address'] ?? undefined) as string | undefined,
      homeCountryCode: (data['homeCountryCode'] ?? data['home_country_code'] ?? undefined) as
        string | undefined,
      type: normalizeMerchantType(String(data['type'] ?? 'REGIONAL')) ?? 'REGIONAL',
      status: String(data['status'] ?? 'DRAFT') as MerchantStatus,
      serviceAreas,
      locations,
      locationsComplete: Boolean(data['locationsComplete'] ?? data['locations_complete'] ?? false),
      createdAt: String(data['createdAt'] ?? data['created_at'] ?? ''),
    };
  }

  private mapMerchantProfileResponse(raw: unknown): MerchantProfileResponse {
    const data = (raw ?? {}) as Record<string, unknown>;
    if (data['message'] && !data['id']) {
      return { message: String(data['message']) };
    }

    const locations = this.mapMerchantLocations(data);
    const serviceAreas = this.deriveServiceAreas(data, locations);

    return {
      id: data['id'] != null ? String(data['id']) : undefined,
      userId: (data['userId'] ?? data['user_id'] ?? undefined) as string | undefined,
      businessName: (data['businessName'] ?? data['business_name'] ?? undefined) as
        string | undefined,
      phoneNumber: (data['phoneNumber'] ?? data['phone_number'] ?? undefined) as string | undefined,
      address: (data['address'] ?? undefined) as string | undefined,
      homeCountryCode: (data['homeCountryCode'] ?? data['home_country_code'] ?? undefined) as
        string | undefined,
      type: normalizeMerchantType(
        data['type'] != null ? String(data['type']) : undefined,
      ) ?? undefined,
      status: (data['status'] ?? undefined) as MerchantStatus | undefined,
      serviceAreas,
      locations,
      locationsComplete:
        data['locationsComplete'] != null || data['locations_complete'] != null
          ? Boolean(data['locationsComplete'] ?? data['locations_complete'])
          : locations.length === 0
            ? undefined
            : locations.every((loc) => loc.detailsComplete !== false),
      merchantFeePaidAt: (data['merchantFeePaidAt'] ?? data['merchant_fee_paid_at'] ?? null) as
        string | null,
      createdAt: (data['createdAt'] ?? data['created_at'] ?? undefined) as string | undefined,
      message: (data['message'] ?? undefined) as string | undefined,
    };
  }

  private mapMerchantLocations(data: Record<string, unknown>): MerchantLocation[] {
    const rawLocations = (data['locations'] ?? []) as unknown[];
    if (!Array.isArray(rawLocations) || rawLocations.length === 0) {
      return [];
    }

    return rawLocations.map((item, index) => {
      const loc = (item ?? {}) as Record<string, unknown>;
      const address = String(loc['address'] ?? '');
      const phoneNumber = String(loc['phoneNumber'] ?? loc['phone_number'] ?? '');
      const isPrimary = Boolean(loc['isPrimary'] ?? loc['is_primary'] ?? index === 0);
      const detailsCompleteRaw = loc['detailsComplete'] ?? loc['details_complete'];
      return {
        id: loc['id'] != null ? String(loc['id']) : undefined,
        countryCode:
          loc['countryCode'] != null || loc['country_code'] != null
            ? String(loc['countryCode'] ?? loc['country_code'])
            : undefined,
        subdivisionCode:
          loc['subdivisionCode'] != null || loc['subdivision_code'] != null
            ? String(loc['subdivisionCode'] ?? loc['subdivision_code'])
            : undefined,
        country: String(loc['country'] ?? ''),
        state: String(loc['state'] ?? ''),
        address,
        phoneNumber,
        isPrimary,
        detailsComplete:
          detailsCompleteRaw != null ? Boolean(detailsCompleteRaw) : address.trim().length > 0,
      };
    });
  }

  private deriveServiceAreas(
    data: Record<string, unknown>,
    locations: MerchantLocation[],
  ): string[] {
    if (Array.isArray(data['serviceAreas']) && data['serviceAreas'].length > 0) {
      return (data['serviceAreas'] as unknown[]).map(String);
    }
    if (Array.isArray(data['service_areas']) && (data['service_areas'] as unknown[]).length > 0) {
      return (data['service_areas'] as unknown[]).map(String);
    }
    return locations.map((loc) => loc.state).filter(Boolean);
  }

  isFeeAlreadyPaidError(message: string | null | undefined): boolean {
    if (!message) return false;
    const m = message.toLowerCase();
    return m.includes('already paid') || m.includes('fee already');
  }

  /** GET /merchants/me */
  fetchProfile$(): Observable<MerchantProfileResponse | null> {
    if (this.profileRequest$) {
      return this.profileRequest$;
    }

    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.profileRequest$ = this.refreshProfileFromApi().pipe(
      catchError((err) => {
        console.error('[MerchantService] fetchProfile failed', err);
        this.errorSignal.set('Failed to load merchant profile.');
        return of(null);
      }),
      finalize(() => {
        this.profileRequest$ = null;
        this.loadingSignal.set(false);
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );

    return this.profileRequest$;
  }

  fetchProfile(): void {
    this.fetchProfile$().subscribe();
  }

  /** PATCH /merchants/me — update profile; `type` allowed only before merchant fee is paid */
  updateProfile(body: UpdateMerchantProfileBody): Observable<MerchantProfileResponse | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);

    return this.api.patch<unknown>('merchants/me', body).pipe(
      map((updatedProfile) => this.mapMerchantProfileResponse(updatedProfile)),
      switchMap((updatedProfile) => {
        if (updatedProfile?.id && !updatedProfile.message) {
          this.applyProfile(updatedProfile);
          return of(updatedProfile);
        }
        return this.refreshProfileFromApi();
      }),
      catchError((err) => {
        console.error('[MerchantService] updateProfile failed', err);
        const msg = err?.error?.message;
        this.errorSignal.set(
          (typeof msg === 'string' ? msg : Array.isArray(msg) ? msg[0] : null) ??
            'Failed to update merchant profile.',
        );
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  /* ── Orders ──────────────────────────────────────────────────── */

  /** GET /merchants/orders */
  fetchOrders(params: MerchantOrdersQueryParams = {}): void {
    const username = this.normalizeMerchantOrderUsernameParam(params.username);
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;

    if (!username) {
      this.clearClientUsernameOrdersCache();
    } else if (this.canUseClientUsernameOrdersCache(params, username)) {
      this.applyClientUsernameOrdersPage(limit, offset);
      return;
    }

    this.loadingSignal.set(true);
    this.errorSignal.set(null);

    const qp = this.buildMerchantOrdersQueryParams(params, {
      includeUsername: true,
      limit,
      offset,
    });

    this.api
      .get<MerchantOrdersResponse>('merchants/orders', qp)
      .pipe(
        tap((res) => {
          this.clearClientUsernameOrdersCache();
          this.ordersSignal.set((res.orders ?? []).map((order) => this.mapMerchantOrder(order)));
          this.ordersTotalSignal.set(res.total ?? 0);
        }),
        catchError((err) => {
          if (username && (err as { status?: number }).status === 400) {
            console.warn(
              '[MerchantService] GET /merchants/orders rejected username query; using client-side search',
            );
            return this.fetchOrdersUsernameClientFallback$(params, username);
          }
          console.error('[MerchantService] fetchOrders failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load orders.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** GET /merchants/orders/:id */
  fetchOrderById(id: string): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .get<MerchantOrder>(`merchants/orders/${id}`)
      .pipe(
        tap((order) => this.orderDetailSignal.set(this.mapMerchantOrder(order))),
        catchError((err) => {
          console.error('[MerchantService] fetchOrderById failed', err);
          this.errorSignal.set('Failed to load order details.');
          return of(null);
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/orders/:id/mark-ready-for-pickup */
  markReadyForPickup(id: string): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message: string }>(`merchants/orders/${id}/mark-ready-for-pickup`, {})
      .pipe(
        tap(() => this.fetchOrderById(id)),
        catchError((err) => {
          console.error('[MerchantService] markReadyForPickup failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to mark order as ready for pickup.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/orders/:id/mark-delivery-requested */
  markDeliveryRequested(id: string): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message: string }>(`merchants/orders/${id}/mark-delivery-requested`, {})
      .pipe(
        tap(() => this.fetchOrderById(id)),
        catchError((err) => {
          console.error('[MerchantService] markDeliveryRequested failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to mark delivery requested.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/orders/:id/mark-sent */
  markSent(id: string): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message: string }>(`merchants/orders/${id}/mark-sent`, {})
      .pipe(
        tap(() => this.fetchOrderById(id)),
        catchError((err) => {
          console.error('[MerchantService] markSent failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to mark order as sent.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/orders/:id/mark-picked-up — PICKUP handoff to customer */
  markPickedUp(id: string): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message: string }>(`merchants/orders/${id}/mark-picked-up`, {})
      .pipe(
        tap(() => this.fetchOrderById(id)),
        catchError((err) => {
          console.error('[MerchantService] markPickedUp failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to mark order as picked up.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/orders/:id/confirm-delivery */
  confirmDelivery(id: string, body: ConfirmDeliveryBody = {}): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message: string }>(`merchants/orders/${id}/confirm-delivery`, body)
      .pipe(
        tap(() => this.fetchOrderById(id)),
        catchError((err) => {
          console.error('[MerchantService] confirmDelivery failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to confirm delivery.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  /* ── Deliveries ──────────────────────────────────────────────── */

  /** GET /merchants/deliveries */
  fetchDeliveries(limit?: number, offset?: number): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    const qp: Record<string, number> = {};
    if (limit != null) qp['limit'] = limit;
    if (offset != null) qp['offset'] = offset;

    this.api
      .get<DeliveriesResponse>('merchants/deliveries', qp)
      .pipe(
        tap((res) => {
          const confirmations = (res.confirmations ?? []).map((row) => ({
            ...row,
            order: row.order ? this.mapMerchantOrder(row.order) : undefined,
          }));
          this.deliveriesSignal.set(confirmations);
          this.deliveriesTotalSignal.set(res.total ?? 0);
        }),
        catchError((err) => {
          console.error('[MerchantService] fetchDeliveries failed', err);
          this.errorSignal.set('Failed to load deliveries.');
          return of(null);
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** GET /merchants/deliveries/product-summary — per-product delivered unit totals */
  fetchProductDeliverySummary(params?: { fromDate?: string; toDate?: string }): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    const qp: Record<string, string> = {};
    if (params?.fromDate) qp['fromDate'] = params.fromDate;
    if (params?.toDate) qp['toDate'] = params.toDate;

    this.api
      .get<MerchantProductDeliverySummaryResponse>('merchants/deliveries/product-summary', qp)
      .pipe(
        tap((res) => {
          this.productDeliverySummarySignal.set({
            products: res.products ?? [],
            totalProducts: res.totalProducts ?? res.products?.length ?? 0,
            totalUnits: res.totalUnits ?? 0,
          });
        }),
        catchError((err) => {
          console.error('[MerchantService] fetchProductDeliverySummary failed', err);
          this.productDeliverySummarySignal.set(null);
          this.errorSignal.set('Failed to load product delivery totals.');
          return of(null);
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /* ── Dashboard summary ───────────────────────────────────────── */

  /** GET /merchants/dashboard/summary */
  fetchDashboardSummary$(params?: {
    trendDays?: number;
    salesMonths?: number;
  }): Observable<MerchantDashboardSummary | null> {
    this.dashboardLoadingSignal.set(true);
    this.errorSignal.set(null);

    const query: Record<string, number> = {};
    if (params?.trendDays != null) query['trendDays'] = params.trendDays;
    if (params?.salesMonths != null) query['salesMonths'] = params.salesMonths;

    return this.api.get<unknown>('merchants/dashboard/summary', query).pipe(
      map((res) => this.mapDashboardSummary(res)),
      tap((summary) => this.dashboardSummarySignal.set(summary)),
      catchError((err) => {
        console.error('[MerchantService] fetchDashboardSummary failed', err);
        return this.handleOperationalFetchError(err, 'Failed to load dashboard summary.');
      }),
      finalize(() => this.dashboardLoadingSignal.set(false)),
    );
  }

  fetchDashboardSummary(params?: { trendDays?: number; salesMonths?: number }): void {
    this.fetchDashboardSummary$(params).subscribe();
  }

  /* ── Earnings ────────────────────────────────────────────────── */

  /** GET /merchants/earnings/summary */
  fetchEarningsSummary(): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .get<MerchantEarningsSummary>('merchants/earnings/summary')
      .pipe(
        tap((res) => this.earningsSignal.set(res)),
        catchError((err) => {
          console.error('[MerchantService] fetchEarningsSummary failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load earnings summary.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /* ── Allocations ─────────────────────────────────────────────── */

  /** GET /merchants/me/allocations */
  fetchAllocations(): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .get<
        MerchantAllocation[] | { data?: MerchantAllocation[]; allocations?: MerchantAllocation[] }
      >('merchants/me/allocations')
      .pipe(
        map((res) => this.normalizeAllocationsResponse(res)),
        tap((res) => this.allocationsSignal.set(res)),
        catchError((err) => {
          console.error('[MerchantService] fetchAllocations failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load allocations.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** GET /merchants/me/stock-requests */
  fetchStockRequests(params?: StockRequestsListParams): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    const query: Record<string, string | number> = {};
    if (params?.status) query['status'] = params.status;
    if (params?.limit != null) query['limit'] = params.limit;
    if (params?.offset != null) query['offset'] = params.offset;

    this.api
      .get<{ total?: number; requests?: unknown[] } | unknown[]>('merchants/me/stock-requests', query)
      .pipe(
        map((res) => this.normalizeStockRequestsResponse(res)),
        tap(({ total, requests }) => {
          this.stockRequestsSignal.set(requests);
          this.stockRequestsTotalSignal.set(total);
        }),
        catchError((err) => {
          console.error('[MerchantService] fetchStockRequests failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load stock requests.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/me/stock-requests */
  createStockRequest(body: CreateStockRequestBody): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);

    const payload: Record<string, unknown> = {
      productId: body.productId,
      quantity: body.quantity,
    };
    if (body.notes?.trim()) {
      payload['notes'] = body.notes.trim();
    }

    return this.api
      .post<{ message?: string; allocation?: unknown } | unknown>(
        'merchants/me/stock-requests',
        payload,
      )
      .pipe(
        map((res) => {
          const raw = (res ?? {}) as Record<string, unknown>;
          const allocationRaw = (raw['allocation'] ?? raw) as Record<string, unknown>;
          return this.mapAllocation(allocationRaw);
        }),
        tap((allocation) => {
          if (allocation?.id) {
            this.stockRequestsSignal.update((items) => {
              const without = items.filter((item) => item.id !== allocation.id);
              return [allocation, ...without];
            });
            this.stockRequestsTotalSignal.update((total) => Math.max(total, 0) + 1);
            this.fetchAllocations();
          }
        }),
        catchError((err) => {
          console.error('[MerchantService] createStockRequest failed', err);
          this.fetchInventory();
          const status = (err as { status?: number })?.status;
          const rawMsg = (err as { error?: { message?: string | string[] } })?.error?.message;
          const text = Array.isArray(rawMsg) ? rawMsg[0] : rawMsg;
          if (status === 409) {
            this.errorSignal.set(
              text || 'A pending stock request already exists for this product.',
            );
          } else if (status === 404) {
            this.errorSignal.set(text || 'Product not found in your inventory.');
          } else {
            this.errorSignal.set(text || 'Failed to submit stock request.');
          }
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** GET /merchants/me/stock-disputes */
  fetchStockDisputes(): void {
    this.api
      .get<
        | MerchantStockDispute[]
        | { data?: MerchantStockDispute[]; disputes?: MerchantStockDispute[] }
      >('merchants/me/stock-disputes')
      .pipe(
        map((res) => this.normalizeStockDisputesResponse(res)),
        tap((res) => this.stockDisputesSignal.set(res)),
        catchError((err) => {
          console.error('[MerchantService] fetchStockDisputes failed', err);
          return of([]);
        }),
      )
      .subscribe();
  }

  /** POST /merchants/me/allocations/:id/confirm-receipt */
  confirmAllocationReceipt(
    id: string,
    body: ConfirmAllocationReceiptBody,
  ): Observable<{ message?: string }> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);

    const formData = new FormData();
    formData.append('quantityReceived', String(body.quantityReceived));
    if (body.merchantNotes?.trim()) {
      formData.append('merchantNotes', body.merchantNotes.trim());
    }
    for (const file of body.evidenceFiles ?? []) {
      formData.append('evidence', file, file.name);
    }

    return this.api
      .post<{ message?: string }>(`merchants/me/allocations/${id}/confirm-receipt`, formData)
      .pipe(
        tap(() => {
          this.fetchAllocations();
          this.fetchStockDisputes();
          this.fetchInventory();
        }),
        catchError((err) => {
          console.error('[MerchantService] confirmAllocationReceipt failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to confirm receipt.');
          return throwError(() => err);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** POST /merchants/me/stock-disputes/:id/acknowledge */
  acknowledgeStockDispute(id: string): void {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .post<{ message?: string }>(`merchants/me/stock-disputes/${id}/acknowledge`, {})
      .pipe(
        tap(() => {
          this.fetchAllocations();
          this.fetchStockDisputes();
          this.fetchInventory();
        }),
        catchError((err) => {
          console.error('[MerchantService] acknowledgeStockDispute failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to acknowledge dispute.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      )
      .subscribe();
  }

  static canConfirmReceipt(allocation: MerchantAllocation): boolean {
    return allocation.status === 'DELIVERED';
  }

  static needsDisputeAcknowledgement(
    dispute: MerchantAllocationDispute | MerchantStockDispute,
  ): boolean {
    return dispute.status === 'ADMIN_REJECTED';
  }

  static canRequestHandover(allocation: MerchantAllocation): boolean {
    return (
      allocation.status === 'PENDING' &&
      (allocation.handoverStatus === 'NONE' || allocation.handoverStatus === 'REJECTED')
    );
  }

  static canConfirmHandoverReceipt(allocation: MerchantAllocation): boolean {
    return allocation.handoverStatus === 'READY_FOR_PICKUP';
  }

  static isHandoverActive(allocation: MerchantAllocation): boolean {
    const status = allocation.handoverStatus;
    return (
      status === 'REQUESTED' ||
      status === 'SUPPLIER_APPROVED' ||
      status === 'ADMIN_APPROVED' ||
      status === 'READY_FOR_PICKUP'
    );
  }

  static handoverStatusLabel(status: MerchantHandoverStatus): string {
    const labels: Record<MerchantHandoverStatus, string> = {
      NONE: 'No handover',
      REQUESTED: 'Handover requested',
      SUPPLIER_APPROVED: 'Supplier approved',
      ADMIN_APPROVED: 'Admin approved',
      READY_FOR_PICKUP: 'Ready for pickup',
      COMPLETED: 'Handover completed',
      REJECTED: 'Handover rejected',
    };
    return labels[status] ?? status;
  }

  static allocationStatusLabel(status: AllocationStatus): string {
    const labels: Record<AllocationStatus, string> = {
      PENDING: 'Pending dispatch',
      DISPATCHED: 'Dispatched',
      IN_TRANSIT: 'In transit',
      DELIVERED: 'Delivered',
      RECEIVED: 'Received',
      ACCEPTED: 'Accepted',
      CANCELLED: 'Cancelled',
    };
    return labels[status] ?? status;
  }

  static allocationSourceLabel(source: AllocationSource | string): string {
    const labels: Record<AllocationSource, string> = {
      CATEGORY: 'Onboarding',
      MERCHANT_REQUEST: 'Top-up',
      DISPUTE_REMAINDER: 'Dispute remainder',
      ADMIN_REFILL: 'Admin refill',
    };
    return labels[source as AllocationSource] ?? String(source);
  }

  /* ── Merchant-to-merchant stock handover ─────────────────────── */

  /** GET /merchants/me/allocations/:id/eligible-suppliers */
  fetchEligibleHandoverSuppliers(allocationId: string): Observable<MerchantEligibleSupplier[]> {
    this.errorSignal.set(null);
    return this.api
      .get<{ suppliers?: unknown[] } | unknown[]>(
        `merchants/me/allocations/${allocationId}/eligible-suppliers`,
      )
      .pipe(
        map((res) => this.normalizeEligibleSuppliersResponse(res)),
        catchError((err) => {
          console.error('[MerchantService] fetchEligibleHandoverSuppliers failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to load eligible suppliers.');
          return of([]);
        }),
      );
  }

  /** POST /merchants/me/allocations/:id/handover-request */
  requestHandover(
    allocationId: string,
    supplierMerchantId: string,
  ): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api
      .post<unknown>(`merchants/me/allocations/${allocationId}/handover-request`, {
        supplierMerchantId,
      })
      .pipe(
        map((res) => this.mapAllocation((res ?? {}) as Record<string, unknown>)),
        tap(() => this.fetchAllocations()),
        catchError((err) => {
          console.error('[MerchantService] requestHandover failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to request handover.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** POST /merchants/me/allocations/:id/confirm-handover-receipt */
  confirmHandoverReceipt(allocationId: string): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api
      .post<unknown>(`merchants/me/allocations/${allocationId}/confirm-handover-receipt`, {})
      .pipe(
        map((res) => this.mapAllocation((res ?? {}) as Record<string, unknown>)),
        tap(() => {
          this.fetchAllocations();
          this.fetchInventory();
        }),
        catchError((err) => {
          console.error('[MerchantService] confirmHandoverReceipt failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to confirm handover receipt.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** GET /merchants/me/handover-requests */
  fetchHandoverRequests(): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .get<
        | MerchantAllocation[]
        | { data?: unknown[]; requests?: unknown[]; items?: unknown[]; allocations?: unknown[] }
      >('merchants/me/handover-requests')
      .pipe(
        map((res) => this.normalizeHandoverRequestsResponse(res)),
        tap((res) => this.handoverRequestsSignal.set(res)),
        catchError((err) => {
          console.error('[MerchantService] fetchHandoverRequests failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load handover requests.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** POST /merchants/me/handover-requests/:allocationId/approve */
  approveHandoverRequest(allocationId: string): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api
      .post<unknown>(`merchants/me/handover-requests/${allocationId}/approve`, {})
      .pipe(
        map((res) => this.mapAllocation((res ?? {}) as Record<string, unknown>)),
        tap(() => this.fetchHandoverRequests()),
        catchError((err) => {
          console.error('[MerchantService] approveHandoverRequest failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to approve handover request.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** POST /merchants/me/handover-requests/:allocationId/reject */
  rejectHandoverRequest(
    allocationId: string,
    reason?: string,
  ): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    const body = reason?.trim() ? { reason: reason.trim() } : {};
    return this.api
      .post<unknown>(`merchants/me/handover-requests/${allocationId}/reject`, body)
      .pipe(
        map((res) => this.mapAllocation((res ?? {}) as Record<string, unknown>)),
        tap(() => this.fetchHandoverRequests()),
        catchError((err) => {
          console.error('[MerchantService] rejectHandoverRequest failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to reject handover request.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** POST /merchants/me/handover-requests/:allocationId/mark-ready */
  markHandoverReady(allocationId: string): Observable<MerchantAllocation | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api
      .post<unknown>(`merchants/me/handover-requests/${allocationId}/mark-ready`, {})
      .pipe(
        map((res) => this.mapAllocation((res ?? {}) as Record<string, unknown>)),
        tap(() => {
          this.fetchHandoverRequests();
          this.fetchInventory();
        }),
        catchError((err) => {
          console.error('[MerchantService] markHandoverReady failed', err);
          this.errorSignal.set(err?.error?.message || 'Failed to mark handover ready.');
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /* ── Inventory ───────────────────────────────────────────────── */

  /** GET /merchants/inventory */
  fetchInventory(): void {
    this.loadingSignal.set(true);
    this.errorSignal.set(null);
    this.api
      .get<{ items: unknown[] }>('merchants/inventory')
      .pipe(
        map((res) =>
          (res.items ?? []).map((raw) => this.mapInventoryItem(raw as Record<string, unknown>)),
        ),
        tap((items) => this.inventorySignal.set(items)),
        catchError((err) => {
          console.error('[MerchantService] fetchInventory failed', err);
          return this.handleOperationalFetchError(err, 'Failed to load inventory.');
        }),
        finalize(() => this.loadingSignal.set(false)),
      )
      .subscribe();
  }

  /** GET /merchants/me/inventory-adjustment-disputes */
  fetchInventoryAdjustmentDisputes(): void {
    this.api
      .get<
        | MerchantInventoryAdjustmentDispute[]
        | { disputes?: unknown[]; data?: unknown[]; items?: unknown[]; total?: number }
      >('merchants/me/inventory-adjustment-disputes')
      .pipe(
        map((res) => this.normalizeInventoryAdjustmentDisputesResponse(res)),
        tap((disputes) => this.inventoryAdjustmentDisputesSignal.set(disputes)),
        catchError((err) => {
          console.error('[MerchantService] fetchInventoryAdjustmentDisputes failed', err);
          return of([]);
        }),
      )
      .subscribe();
  }

  /**
   * POST /merchants/inventory/:productId/adjustment-requests
   * Creates a Product Dispute when requested qty differs from authorized qty.
   */
  submitInventoryAdjustmentRequest(
    productId: string,
    body: SubmitInventoryAdjustmentBody,
  ): Observable<MerchantInventoryAdjustmentDispute | null> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);

    return this.api
      .post<Record<string, unknown>>(`merchants/inventory/${productId}/adjustment-requests`, body)
      .pipe(
        map((raw) => this.mapInventoryAdjustmentDispute(raw)),
        tap(() => {
          this.fetchInventory();
          this.fetchInventoryAdjustmentDisputes();
        }),
        catchError((err) => {
          console.error('[MerchantService] submitInventoryAdjustmentRequest failed', err);
          const msg = MerchantService.extractApiErrorMessage(
            err,
            'Failed to submit adjustment request.',
          );
          this.errorSignal.set(msg);
          return of(null);
        }),
        finalize(() => this.actionLoadingSignal.set(false)),
      );
  }

  /** GET /merchants/inventory/movements — stock movement ledger */
  loadInventoryMovements(
    filters: MerchantInventoryMovementFilters = {},
  ): Observable<MerchantInventoryMovementsResponse> {
    const query: Record<string, string | number> = {};
    if (filters.productId) query['productId'] = filters.productId;
    if (filters.movementType) query['movementType'] = filters.movementType;
    if (filters.direction) query['direction'] = filters.direction;
    if (filters.referenceType) query['referenceType'] = filters.referenceType;
    if (filters.from) query['from'] = filters.from;
    if (filters.to) query['to'] = filters.to;
    if (filters.search) query['search'] = filters.search;
    if (filters.limit != null) query['limit'] = filters.limit;
    if (filters.offset != null) query['offset'] = filters.offset;

    return this.api
      .get<{ items?: unknown[]; total?: number }>('merchants/inventory/movements', query)
      .pipe(
        map((res) => ({
          items: (res.items ?? []).map((raw) =>
            MerchantService.mapInventoryMovement(raw as Record<string, unknown>),
          ),
          total: res.total ?? res.items?.length ?? 0,
        })),
        catchError((err) => {
          const status = (err as { status?: number })?.status;
          if (status === 404 || status === 501) {
            return of({ items: [], total: 0, notAvailable: true });
          }
          console.error('[MerchantService] loadInventoryMovements failed', err);
          return of({ items: [], total: 0 });
        }),
      );
  }

  /** GET /merchants/inventory/:productId/movement-summary */
  loadInventoryMovementSummary(
    productId: string,
  ): Observable<MerchantInventoryMovementSummary | null> {
    return this.api
      .get<Record<string, unknown>>(`merchants/inventory/${productId}/movement-summary`)
      .pipe(
        map((raw) => ({
          productId: String(raw['productId'] ?? productId),
          totalAllocated: Number(raw['totalAllocated'] ?? 0),
          totalFulfilled: Number(raw['totalFulfilled'] ?? 0),
          currentBalance: Number(raw['currentBalance'] ?? 0),
          lastMovementAt: raw['lastMovementAt'] != null ? String(raw['lastMovementAt']) : null,
        })),
        catchError(() => of(null)),
      );
  }

  static getInventoryMovementTypeLabel(type: MerchantInventoryMovementType | string): string {
    const labels: Record<string, string> = {
      ALLOCATION_RECEIVED: 'Allocation received',
      HANDOVER_RECEIVED: 'Handover received',
      RESTOCK_APPROVED: 'Restock approved',
      ADJUSTMENT_APPROVED_INCREASE: 'Adjustment increase',
      ORDER_ASSIGNED: 'Order assigned',
      ORDER_PICKUP_CONFIRMED: 'Pickup confirmed',
      ORDER_DELIVERY_CONFIRMED: 'Delivery confirmed',
      ADJUSTMENT_APPROVED_DECREASE: 'Adjustment decrease',
      RESTOCK_REQUESTED: 'Restock requested',
      ADJUSTMENT_SUBMITTED: 'Adjustment submitted',
      ALLOCATION_DISPUTED: 'Allocation disputed',
      HANDOVER_PENDING: 'Handover pending',
      HANDOVER_REJECTED: 'Handover rejected',
    };
    return labels[type] ?? type.replace(/_/g, ' ').toLowerCase();
  }

  static getInventoryMovementBadgeClass(type: MerchantInventoryMovementType | string): string {
    if (
      type === 'ALLOCATION_RECEIVED' ||
      type === 'HANDOVER_RECEIVED' ||
      type === 'RESTOCK_APPROVED' ||
      type === 'ADJUSTMENT_APPROVED_INCREASE'
    ) {
      return 'bg-brand-green-light text-brand-green-dark border border-brand-green-primary/20';
    }
    if (
      type === 'ORDER_ASSIGNED' ||
      type === 'ORDER_PICKUP_CONFIRMED' ||
      type === 'ORDER_DELIVERY_CONFIRMED' ||
      type === 'ADJUSTMENT_APPROVED_DECREASE'
    ) {
      return 'bg-mlm-red-50 text-mlm-red-700 border border-mlm-red-200';
    }
    return 'bg-slate-100 text-slate-600 border border-slate-200';
  }

  static formatInventoryMovementDelta(movement: MerchantInventoryMovement): string {
    if (movement.direction === 'NONE' || movement.quantityDelta === 0) return '—';
    const prefix = movement.quantityDelta > 0 ? '+' : '';
    return `${prefix}${movement.quantityDelta}`;
  }

  static resolveMovementReferenceLink(
    movement: MerchantInventoryMovement,
  ): { route: string[]; queryParams?: Record<string, string> } | null {
    if (!movement.referenceId && !movement.referenceLabel) return null;

    switch (movement.referenceType) {
      case 'ORDER':
        return movement.referenceId
          ? { route: ['/merchant/orders', movement.referenceId] }
          : null;
      case 'ALLOCATION':
        return { route: ['/merchant/allocations'] };
      case 'HANDOVER':
        return { route: ['/merchant/handovers'] };
      case 'STOCK_REQUEST':
        return { route: ['/merchant/inventory'], queryParams: { tab: 'topups' } };
      case 'INVENTORY_ADJUSTMENT_DISPUTE':
      case 'DISPUTE':
        return { route: ['/merchant/inventory'], queryParams: { tab: 'disputes' } };
      default:
        return null;
    }
  }

  /** PUT /merchants/inventory/:productId/stock — status-only or sync-to-authorized quantity */
  updateStock(productId: string, body: UpdateStockBody): Observable<unknown> {
    this.actionLoadingSignal.set(true);
    this.errorSignal.set(null);
    return this.api.put(`merchants/inventory/${productId}/stock`, body).pipe(
      tap(() => this.fetchInventory()),
      catchError((err) => {
        console.error('[MerchantService] updateStock failed', err);
        this.errorSignal.set(
          MerchantService.extractApiErrorMessage(err, 'Failed to update stock.'),
        );
        return of(null);
      }),
      finalize(() => this.actionLoadingSignal.set(false)),
    );
  }

  private static mapInventoryMovement(raw: Record<string, unknown>): MerchantInventoryMovement {
    const movementType = String(
      raw['movementType'] ?? raw['type'] ?? 'ALLOCATION_RECEIVED',
    ) as MerchantInventoryMovementType;
    const direction = String(raw['direction'] ?? 'NONE') as MerchantInventoryMovementDirection;

    return {
      id: String(raw['id'] ?? ''),
      occurredAt: String(raw['occurredAt'] ?? raw['createdAt'] ?? ''),
      productId: String(raw['productId'] ?? ''),
      productName: String(raw['productName'] ?? 'Product'),
      productSku: String(raw['productSku'] ?? raw['sku'] ?? '—'),
      movementType,
      direction,
      quantityDelta: Number(raw['quantityDelta'] ?? raw['quantity'] ?? 0),
      balanceAfter:
        raw['balanceAfter'] != null
          ? Number(raw['balanceAfter'])
          : raw['balance'] != null
            ? Number(raw['balance'])
            : null,
      referenceType: raw['referenceType'] != null ? String(raw['referenceType']) : null,
      referenceId: raw['referenceId'] != null ? String(raw['referenceId']) : null,
      referenceLabel:
        raw['referenceLabel'] != null
          ? String(raw['referenceLabel'])
          : raw['reference'] != null
            ? String(raw['reference'])
            : null,
      orderedBy:
        raw['orderedBy'] != null
          ? String(raw['orderedBy'])
          : raw['customerUsername'] != null
            ? String(raw['customerUsername'])
            : null,
      actor: String(raw['actor'] ?? 'SYSTEM'),
      description: String(raw['description'] ?? MerchantService.getInventoryMovementTypeLabel(movementType)),
      metadata:
        raw['metadata'] != null && typeof raw['metadata'] === 'object'
          ? (raw['metadata'] as Record<string, unknown>)
          : undefined,
    };
  }

  /* ── Helpers ─────────────────────────────────────────────────── */

  private static readonly MERCHANT_ORDERS_CLIENT_SEARCH_PAGE_SIZE = 50;
  private static readonly MERCHANT_ORDERS_CLIENT_SEARCH_MAX_ORDERS = 1000;

  private normalizeMerchantOrderUsernameParam(value: string | undefined): string {
    return value?.trim().replace(/^@+/, '') ?? '';
  }

  private buildMerchantOrdersQueryParams(
    params: MerchantOrdersQueryParams,
    options: { includeUsername: boolean; limit: number; offset: number },
  ): Record<string, string | number> {
    const qp: Record<string, string | number> = {};
    if (params.status) qp['status'] = params.status;
    if (params.channel) qp['channel'] = params.channel;
    const username = this.normalizeMerchantOrderUsernameParam(params.username);
    if (options.includeUsername && username) qp['username'] = username;
    if (params.fromDate) qp['fromDate'] = params.fromDate;
    if (params.toDate) qp['toDate'] = params.toDate;
    qp['limit'] = options.limit;
    qp['offset'] = options.offset;
    return qp;
  }

  private clearClientUsernameOrdersCache(): void {
    this.clientUsernameOrdersCache = null;
    this.ordersUsernameSearchClientSideSignal.set(false);
  }

  private canUseClientUsernameOrdersCache(
    params: MerchantOrdersQueryParams,
    username: string,
  ): boolean {
    const cache = this.clientUsernameOrdersCache;
    if (!cache || cache.username !== username) return false;
    return (
      cache.status === params.status &&
      cache.channel === params.channel &&
      cache.fromDate === params.fromDate &&
      cache.toDate === params.toDate
    );
  }

  private applyClientUsernameOrdersPage(limit: number, offset: number): void {
    const cache = this.clientUsernameOrdersCache;
    if (!cache) return;
    this.ordersSignal.set(cache.filtered.slice(offset, offset + limit));
    this.ordersTotalSignal.set(cache.filtered.length);
    this.errorSignal.set(null);
  }

  private fetchOrdersUsernameClientFallback$(
    params: MerchantOrdersQueryParams,
    username: string,
  ): Observable<null> {
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const pageSize = MerchantService.MERCHANT_ORDERS_CLIENT_SEARCH_PAGE_SIZE;

    return this.fetchAllAssignedMerchantOrders$(params, pageSize).pipe(
      tap((all) => {
        const term = username.toLowerCase();
        const filtered = all.filter((order) =>
          MerchantService.merchantOrderBuyerUsername(order).toLowerCase().includes(term),
        );
        this.clientUsernameOrdersCache = {
          username,
          status: params.status,
          channel: params.channel,
          fromDate: params.fromDate,
          toDate: params.toDate,
          filtered,
        };
        this.ordersUsernameSearchClientSideSignal.set(true);
        this.applyClientUsernameOrdersPage(limit, offset);
      }),
      map(() => null),
      catchError((err) => {
        console.error('[MerchantService] client-side username order search failed', err);
        return this.handleOperationalFetchError(err, 'Failed to load orders for that username.');
      }),
    );
  }

  private fetchAllAssignedMerchantOrders$(
    params: MerchantOrdersQueryParams,
    pageSize: number,
  ): Observable<MerchantOrder[]> {
    const baseParams: MerchantOrdersQueryParams = {
      status: params.status,
      channel: params.channel,
      fromDate: params.fromDate,
      toDate: params.toDate,
    };

    return this.api
      .get<MerchantOrdersResponse>(
        'merchants/orders',
        this.buildMerchantOrdersQueryParams(baseParams, {
          includeUsername: false,
          limit: pageSize,
          offset: 0,
        }),
      )
      .pipe(
        switchMap((first) => {
          const firstOrders = (first.orders ?? []).map((order) => this.mapMerchantOrder(order));
          const total = Math.min(
            first.total ?? firstOrders.length,
            MerchantService.MERCHANT_ORDERS_CLIENT_SEARCH_MAX_ORDERS,
          );
          if (total <= firstOrders.length) {
            return of(firstOrders);
          }
          const pageCount = Math.ceil(total / pageSize);
          const pageRequests: Observable<MerchantOrdersResponse>[] = [];
          for (let page = 1; page < pageCount; page++) {
            const offset = page * pageSize;
            pageRequests.push(
              this.api.get<MerchantOrdersResponse>(
                'merchants/orders',
                this.buildMerchantOrdersQueryParams(baseParams, {
                  includeUsername: false,
                  limit: pageSize,
                  offset,
                }),
              ),
            );
          }
          if (pageRequests.length === 0) {
            return of(firstOrders);
          }
          return forkJoin(pageRequests).pipe(
            map((pages) => {
              const rest = pages.flatMap((res) =>
                (res.orders ?? []).map((order) => this.mapMerchantOrder(order)),
              );
              return [...firstOrders, ...rest];
            }),
          );
        }),
      );
  }

  private static merchantOrderBuyerUsername(order: MerchantOrder): string {
    return order.buyerUsername ?? order.user.username ?? '';
  }

  private handleOperationalFetchError(err: unknown, message: string): Observable<null> {
    const status = (err as { status?: number })?.status;
    if (status === 403 && this.merchantStatus() !== 'ACTIVE') {
      return of(null);
    }
    this.errorSignal.set(message);
    return of(null);
  }

  private mapUpgradeOptionsResponse(raw: Record<string, unknown>): MerchantUpgradeOptionsResponse {
    const currentType =
      normalizeMerchantType(String(raw['currentType'] ?? '')) ?? 'REGIONAL';
    const packageBalance = this.mapRegionalPackageBalance(raw['packageBalance']);
    const rawUpgrades = (raw['eligibleUpgrades'] ?? []) as Record<string, unknown>[];
    let eligibleUpgrades: MerchantUpgradeOption[] = rawUpgrades
      .map((opt) => {
        const merchantType = normalizeMerchantType(String(opt['merchantType'] ?? ''));
        if (!merchantType) return null;
        return {
          merchantType,
          upgradeAmount: Number(opt['upgradeAmount'] ?? 0),
          registrationPV: Number(opt['registrationPV'] ?? 0),
          deliveryCommissionPct: Number(opt['deliveryCommissionPct'] ?? 0),
          productCommissionPct: Number(opt['productCommissionPct'] ?? 0),
        };
      })
      .filter((opt): opt is MerchantUpgradeOption => opt != null);

    if (packageBalance != null && packageBalance.upgradeAmount > 0) {
      eligibleUpgrades = eligibleUpgrades.filter((opt) => opt.merchantType !== currentType);
    }

    return { currentType, packageBalance, eligibleUpgrades };
  }

  private mapRegionalPackageBalance(raw: unknown): RegionalPackageBalance | null {
    if (raw == null || typeof raw !== 'object') return null;
    const row = raw as Record<string, unknown>;
    return {
      configuredFee: Number(row['configuredFee'] ?? 0),
      amountPaid: Number(row['amountPaid'] ?? 0),
      upgradeAmount: Number(row['upgradeAmount'] ?? 0),
    };
  }

  private mapCategoryConfig(raw: Record<string, unknown>): MerchantCategoryConfig {
    const merchantType =
      normalizeMerchantType(String(raw['merchantType'] ?? '')) ?? 'REGIONAL';
    const rawItems = (raw['onboardingItems'] ?? []) as Record<string, unknown>[];

    let onboardingItems: MerchantCategoryConfigItem[] = rawItems
      .filter((item) => item['productId'])
      .map((item) => ({
        productId: String(item['productId']),
        productName: item['productName'] ? String(item['productName']).trim() : undefined,
        quantity: Number(item['quantity'] ?? 0),
      }));

    const legacyProductId = raw['onboardingProductId'];
    if (onboardingItems.length === 0 && legacyProductId) {
      onboardingItems = [
        {
          productId: String(legacyProductId),
          quantity: Number(raw['onboardingQuantity'] ?? 1),
        },
      ];
    }

    const feeUsdRaw =
      raw['registrationFeeUsd'] === null || raw['registrationFeeUsd'] === undefined
        ? null
        : Number(raw['registrationFeeUsd']);
    const feeNgnRaw =
      raw['registrationFeeNGN'] === null || raw['registrationFeeNGN'] === undefined
        ? null
        : Number(raw['registrationFeeNGN']);
    const pvRaw =
      raw['registrationPV'] === null || raw['registrationPV'] === undefined
        ? null
        : Number(raw['registrationPV']);

    return {
      id: raw['id'] ? String(raw['id']) : undefined,
      merchantType,
      deliveryCommissionPct: Number(raw['deliveryCommissionPct'] ?? 0),
      productCommissionPct: Number(raw['productCommissionPct'] ?? 0),
      registrationFeeUsd: resolveRegistrationFeeUsd(merchantType, feeUsdRaw),
      registrationFeeNGN: resolveRegistrationFeeNgn(merchantType, feeNgnRaw),
      registrationPV: resolveRegistrationPv(merchantType, pvRaw),
      onboardingItems,
    };
  }

  clearError(): void {
    this.errorSignal.set(null);
  }

  private mapMerchantFeeInitiateResponse(
    res: Record<string, unknown>,
  ): InitiateMerchantFeeResponse {
    const mapped = mapInitiatePaymentResponse(res);
    return {
      message: String(res['message'] ?? ''),
      paymentId: mapped.paymentId,
      reference: mapped.reference,
      amount: mapped.amount,
      currency: mapped.currency,
      gatewayUrl: mapped.gatewayUrl,
      gatewayData: mapped.gatewayData,
    };
  }

  private mapMerchantUpgradeInitiateResponse(
    res: Record<string, unknown>,
  ): InitiateMerchantUpgradeResponse {
    const mapped = mapInitiatePaymentResponse(res);
    return {
      paymentId: mapped.paymentId ?? String(res['paymentId'] ?? ''),
      reference: mapped.reference,
      amount: mapped.amount ?? Number(res['amount'] ?? 0),
      currency: (mapped.currency ?? res['currency'] ?? 'USD') as 'NGN' | 'USD',
      gatewayUrl: mapped.gatewayUrl,
      gatewayData: mapped.gatewayData,
    };
  }

  private normalizeAllocationsResponse(
    res: MerchantAllocation[] | { data?: unknown; allocations?: unknown; items?: unknown },
  ): MerchantAllocation[] {
    const source = (
      Array.isArray(res)
        ? res
        : ((res['data'] ?? res['allocations'] ?? res['items'] ?? []) as unknown[])
    ) as Record<string, unknown>[];
    return source.map((raw) => this.mapAllocation(raw));
  }

  private normalizeStockDisputesResponse(
    res: MerchantStockDispute[] | { data?: unknown; disputes?: unknown; items?: unknown },
  ): MerchantStockDispute[] {
    const source = (
      Array.isArray(res)
        ? res
        : ((res['data'] ?? res['disputes'] ?? res['items'] ?? []) as unknown[])
    ) as Record<string, unknown>[];
    return source.map((raw) => this.mapStockDispute(raw));
  }

  private mapAllocationDispute(raw: Record<string, unknown>): MerchantAllocationDispute | null {
    if (!raw || typeof raw !== 'object' || !raw['id']) return null;
    return {
      id: String(raw['id']),
      status: String(raw['status'] ?? 'OPEN') as StockDisputeStatus,
      dispatchedQuantity: Number(raw['dispatchedQuantity'] ?? raw['dispatched_quantity'] ?? 0),
      claimedReceivedQuantity: Number(
        raw['claimedReceivedQuantity'] ?? raw['claimed_received_quantity'] ?? 0,
      ),
    };
  }

  private mapAllocation(raw: Record<string, unknown>): MerchantAllocation {
    const productRaw = (raw['product'] as Record<string, unknown> | undefined) ?? {};
    const handoverRaw = (raw['handover'] ??
      raw['handoverRequest'] ??
      raw['handover_request'] ??
      {}) as Record<string, unknown>;
    const productId = String(raw['productId'] ?? productRaw['id'] ?? '');
    const productName = String(
      raw['productName'] ?? productRaw['name'] ?? productRaw['productName'] ?? '—',
    );
    const disputeRaw = raw['dispute'] as Record<string, unknown> | null | undefined;
    const sourceMerchantRaw = (raw['sourceMerchant'] ??
      raw['source_merchant'] ??
      handoverRaw['sourceMerchant'] ??
      handoverRaw['source_merchant'] ??
      handoverRaw['supplierMerchant'] ??
      handoverRaw['supplier_merchant']) as Record<string, unknown> | null | undefined;
    const receiverMerchantRaw = (raw['receiverMerchant'] ??
      raw['receiver_merchant'] ??
      handoverRaw['receiverMerchant'] ??
      handoverRaw['receiver_merchant']) as Record<string, unknown> | null | undefined;

    return {
      id: String(raw['id'] ?? ''),
      merchantId: raw['merchantId'] ? String(raw['merchantId']) : undefined,
      productId,
      productName,
      quantity: Number(raw['quantity'] ?? 0),
      status: String(raw['status'] ?? 'PENDING') as AllocationStatus,
      source: this.mapAllocationSource(raw['source']),
      requestNotes: (raw['requestNotes'] ?? raw['request_notes'] ?? null) as string | null,
      requestedByUserId: (raw['requestedByUserId'] ?? raw['requested_by_user_id'] ?? null) as
        | string
        | null,
      cancelledAt: (raw['cancelledAt'] ?? raw['cancelled_at'] ?? null) as string | null,
      cancelReason: (raw['cancelReason'] ?? raw['cancel_reason'] ?? null) as string | null,
      cancelledByAdminId: (raw['cancelledByAdminId'] ?? raw['cancelled_by_admin_id'] ?? null) as
        | string
        | null,
      quantityReceived:
        raw['quantityReceived'] != null || raw['quantity_received'] != null
          ? Number(raw['quantityReceived'] ?? raw['quantity_received'])
          : null,
      dispatchedAt: (raw['dispatchedAt'] ?? raw['dispatched_at'] ?? null) as string | null,
      inTransitAt: (raw['inTransitAt'] ?? raw['in_transit_at'] ?? null) as string | null,
      deliveredAt: (raw['deliveredAt'] ?? raw['delivered_at'] ?? null) as string | null,
      receivedAt: (raw['receivedAt'] ?? raw['received_at'] ?? null) as string | null,
      trackingReference: (raw['trackingReference'] ?? raw['tracking_reference'] ?? null) as
        string | null,
      parentAllocationId: (raw['parentAllocationId'] ?? raw['parent_allocation_id'] ?? null) as
        string | null,
      dispute: disputeRaw ? this.mapAllocationDispute(disputeRaw) : null,
      product: productId
        ? {
            id: productId,
            name: productName,
            sku: String(productRaw['sku'] ?? raw['productSku'] ?? raw['product_sku'] ?? '—'),
          }
        : undefined,
      createdAt: (raw['createdAt'] ?? raw['created_at']) as string | undefined,
      handoverStatus: String(
        raw['handoverStatus'] ??
          raw['handover_status'] ??
          handoverRaw['handoverStatus'] ??
          handoverRaw['handover_status'] ??
          handoverRaw['status'] ??
          'NONE',
      ) as MerchantHandoverStatus,
      sourceMerchantId: (raw['sourceMerchantId'] ??
        raw['source_merchant_id'] ??
        handoverRaw['sourceMerchantId'] ??
        handoverRaw['source_merchant_id'] ??
        handoverRaw['supplierMerchantId'] ??
        handoverRaw['supplier_merchant_id'] ??
        null) as string | null,
      sourceMerchant: sourceMerchantRaw ? this.mapHandoverParty(sourceMerchantRaw) : null,
      receiverMerchant: receiverMerchantRaw ? this.mapHandoverParty(receiverMerchantRaw) : null,
      supplierApprovedAt: (raw['supplierApprovedAt'] ??
        raw['supplier_approved_at'] ??
        handoverRaw['supplierApprovedAt'] ??
        handoverRaw['supplier_approved_at'] ??
        null) as string | null,
      adminApprovedAt: (raw['adminApprovedAt'] ??
        raw['admin_approved_at'] ??
        handoverRaw['adminApprovedAt'] ??
        handoverRaw['admin_approved_at'] ??
        null) as string | null,
      handoverReadyAt: (raw['handoverReadyAt'] ??
        raw['handover_ready_at'] ??
        handoverRaw['handoverReadyAt'] ??
        handoverRaw['handover_ready_at'] ??
        handoverRaw['readyAt'] ??
        handoverRaw['ready_at'] ??
        null) as string | null,
      handoverRejectedAt: (raw['handoverRejectedAt'] ??
        raw['handover_rejected_at'] ??
        handoverRaw['handoverRejectedAt'] ??
        handoverRaw['handover_rejected_at'] ??
        handoverRaw['rejectedAt'] ??
        handoverRaw['rejected_at'] ??
        null) as string | null,
      handoverRejectedBy: (raw['handoverRejectedBy'] ??
        raw['handover_rejected_by'] ??
        handoverRaw['handoverRejectedBy'] ??
        handoverRaw['handover_rejected_by'] ??
        handoverRaw['rejectedBy'] ??
        handoverRaw['rejected_by'] ??
        null) as string | null,
      handoverRejectReason: (raw['handoverRejectReason'] ??
        raw['handover_reject_reason'] ??
        handoverRaw['handoverRejectReason'] ??
        handoverRaw['handover_reject_reason'] ??
        handoverRaw['rejectReason'] ??
        handoverRaw['reject_reason'] ??
        handoverRaw['reason'] ??
        null) as string | null,
    };
  }

  private mapAllocationSource(raw: unknown): AllocationSource {
    const value = String(raw ?? 'CATEGORY').toUpperCase();
    if (
      value === 'MERCHANT_REQUEST' ||
      value === 'DISPUTE_REMAINDER' ||
      value === 'CATEGORY' ||
      value === 'ADMIN_REFILL'
    ) {
      return value as AllocationSource;
    }
    return 'CATEGORY';
  }

  private normalizeStockRequestsResponse(
    res: { total?: number; requests?: unknown[] } | unknown[],
  ): { total: number; requests: MerchantAllocation[] } {
    if (Array.isArray(res)) {
      const requests = res.map((raw) => this.mapAllocation(raw as Record<string, unknown>));
      return { total: requests.length, requests };
    }
    const source = (res['requests'] ?? []) as unknown[];
    const requests = source.map((raw) => this.mapAllocation(raw as Record<string, unknown>));
    return {
      total: Number(res['total'] ?? requests.length),
      requests,
    };
  }

  private mapHandoverParty(raw: Record<string, unknown>): MerchantHandoverParty {
    const locationsRaw = (raw['locations'] ?? []) as unknown[];
    return {
      id: String(raw['id'] ?? ''),
      businessName: (raw['businessName'] ?? raw['business_name'] ?? undefined) as
        string | undefined,
      type: (raw['type'] ?? undefined) as MerchantType | undefined,
      phoneNumber: (raw['phoneNumber'] ?? raw['phone_number'] ?? undefined) as string | undefined,
      address: (raw['address'] ?? undefined) as string | undefined,
      serviceAreas: Array.isArray(raw['serviceAreas'] ?? raw['service_areas'])
        ? ((raw['serviceAreas'] ?? raw['service_areas']) as unknown[]).map(String)
        : undefined,
      stockQuantity:
        raw['stockQuantity'] != null || raw['stock_quantity'] != null
          ? Number(raw['stockQuantity'] ?? raw['stock_quantity'])
          : undefined,
      locations: Array.isArray(locationsRaw)
        ? locationsRaw.map((item) => {
            const loc = (item ?? {}) as Record<string, unknown>;
            return {
              id: loc['id'] != null ? String(loc['id']) : undefined,
              country: String(loc['country'] ?? 'Nigeria'),
              state: String(loc['state'] ?? ''),
              address: String(loc['address'] ?? ''),
              phoneNumber: String(loc['phoneNumber'] ?? loc['phone_number'] ?? ''),
              isPrimary: Boolean(loc['isPrimary'] ?? loc['is_primary']),
              detailsComplete:
                loc['detailsComplete'] != null || loc['details_complete'] != null
                  ? Boolean(loc['detailsComplete'] ?? loc['details_complete'])
                  : undefined,
            };
          })
        : undefined,
    };
  }

  private normalizeEligibleSuppliersResponse(
    res: { suppliers?: unknown[] } | unknown[],
  ): MerchantEligibleSupplier[] {
    const source = (Array.isArray(res) ? res : ((res['suppliers'] ?? []) as unknown[])) as Record<
      string,
      unknown
    >[];
    return source.map((raw) => this.mapHandoverParty(raw));
  }

  private normalizeHandoverRequestsResponse(
    res:
      | MerchantAllocation[]
      | { data?: unknown[]; requests?: unknown[]; items?: unknown[]; allocations?: unknown[] },
  ): MerchantAllocation[] {
    const source = (
      Array.isArray(res)
        ? res
        : ((res['requests'] ??
            res['data'] ??
            res['allocations'] ??
            res['items'] ??
            []) as unknown[])
    ) as Record<string, unknown>[];
    return source.map((raw) => this.mapAllocation(raw));
  }

  private mapStockDispute(raw: Record<string, unknown>): MerchantStockDispute {
    const allocation = (raw['allocation'] as Record<string, unknown> | undefined) ?? {};
    return {
      id: String(raw['id'] ?? ''),
      status: String(raw['status'] ?? 'OPEN') as StockDisputeStatus,
      dispatchedQuantity: Number(raw['dispatchedQuantity'] ?? raw['dispatched_quantity'] ?? 0),
      claimedReceivedQuantity: Number(
        raw['claimedReceivedQuantity'] ?? raw['claimed_received_quantity'] ?? 0,
      ),
      allocationId:
        String(raw['allocationId'] ?? raw['allocation_id'] ?? allocation['id'] ?? '') || undefined,
      productId: String(raw['productId'] ?? allocation['productId'] ?? '') || undefined,
      productName:
        String(raw['productName'] ?? allocation['productName'] ?? allocation['product'] ?? '') ||
        undefined,
      merchantNotes: (raw['merchantNotes'] ?? raw['merchant_notes'] ?? null) as string | null,
      createdAt: (raw['createdAt'] ?? raw['created_at']) as string | undefined,
    };
  }

  private mapInventoryItem(raw: Record<string, unknown>): MerchantInventoryItem {
    const stockQuantity = Number(raw['stockQuantity'] ?? raw['stock_quantity'] ?? 0);
    const authorizedRaw = raw['authorizedQuantity'] ?? raw['authorized_quantity'];
    const authorizedQuantity = authorizedRaw != null ? Number(authorizedRaw) : stockQuantity;

    return {
      merchantProductId: String(
        raw['merchantProductId'] ?? raw['merchant_product_id'] ?? raw['id'] ?? '',
      ),
      productId: String(raw['productId'] ?? raw['product_id'] ?? ''),
      productName: String(raw['productName'] ?? raw['product_name'] ?? '—'),
      productSku: String(raw['productSku'] ?? raw['product_sku'] ?? raw['sku'] ?? '—'),
      stockQuantity,
      authorizedQuantity,
      stockStatus: (raw['stockStatus'] ?? raw['stock_status'] ?? null) as StockStatus | null,
      isActive: raw['isActive'] !== false && raw['is_active'] !== false,
      hasOpenAdjustmentDispute: Boolean(
        raw['hasOpenAdjustmentDispute'] ?? raw['has_open_adjustment_dispute'],
      ),
      pendingRequestedQuantity:
        raw['pendingRequestedQuantity'] != null || raw['pending_requested_quantity'] != null
          ? Number(raw['pendingRequestedQuantity'] ?? raw['pending_requested_quantity'])
          : null,
      maxRequestQuantity: MerchantService.mapMaxRequestQuantity(
        raw['maxRequestQuantity'] ?? raw['max_request_quantity'],
      ),
    };
  }

  private normalizeInventoryAdjustmentDisputesResponse(
    res:
      | MerchantInventoryAdjustmentDispute[]
      | { disputes?: unknown[]; data?: unknown[]; items?: unknown[] },
  ): MerchantInventoryAdjustmentDispute[] {
    const source = (
      Array.isArray(res)
        ? res
        : ((res['disputes'] ?? res['data'] ?? res['items'] ?? []) as unknown[])
    ) as Record<string, unknown>[];
    return source.map((raw) => this.mapInventoryAdjustmentDispute(raw));
  }

  private mapDashboardSummary(raw: unknown): MerchantDashboardSummary {
    const data = (raw ?? {}) as Record<string, unknown>;
    const sales = (data['sales'] ?? {}) as Record<string, unknown>;
    const trend = (sales['trend'] ?? {}) as Record<string, unknown>;
    const orders = (data['orders'] ?? {}) as Record<string, unknown>;
    const inventory = (data['inventory'] ?? {}) as Record<string, unknown>;
    const earnings = (data['earnings'] ?? {}) as Record<string, unknown>;
    const allocations = (data['allocations'] ?? {}) as Record<string, unknown>;
    const rawActivity = (data['recentActivity'] ?? data['recent_activity'] ?? []) as unknown[];

    const trendPoints = ((trend['points'] ?? []) as unknown[]).map((point) => {
      const p = (point ?? {}) as Record<string, unknown>;
      return {
        date: String(p['date'] ?? ''),
        amount: Number(p['amount'] ?? 0),
      };
    });

    const monthlyOverview = (
      (sales['monthlyOverview'] ?? sales['monthly_overview'] ?? []) as unknown[]
    ).map((month) => {
      const m = (month ?? {}) as Record<string, unknown>;
      return {
        month: String(m['month'] ?? ''),
        label: String(m['label'] ?? ''),
        amount: Number(m['amount'] ?? 0),
      };
    });

    const byTypeRaw = (earnings['byType'] ?? earnings['by_type'] ?? {}) as Record<string, unknown>;
    const byType: MerchantEarningsByType = {
      personalProduct: Number(byTypeRaw['personalProduct'] ?? byTypeRaw['personal_product'] ?? 0),
      directReferralProduct: Number(
        byTypeRaw['directReferralProduct'] ?? byTypeRaw['direct_referral_product'] ?? 0,
      ),
      communityProduct: Number(
        byTypeRaw['communityProduct'] ?? byTypeRaw['community_product'] ?? 0,
      ),
      deliveryBonus: Number(byTypeRaw['deliveryBonus'] ?? byTypeRaw['delivery_bonus'] ?? 0),
    };

    return {
      currency: String(data['currency'] ?? 'NGN'),
      sales: {
        totalSales: Number(sales['totalSales'] ?? sales['total_sales'] ?? 0),
        salesChangePct: this.mapNullableNumber(
          sales['salesChangePct'] ?? sales['sales_change_pct'],
        ),
        trend: {
          period: String(trend['period'] ?? '7d'),
          points: trendPoints,
          changePctVsPreviousPeriod: this.mapNullableNumber(
            trend['changePctVsPreviousPeriod'] ?? trend['change_pct_vs_previous_period'],
          ),
        },
        monthlyOverview,
      },
      orders: {
        pendingFulfillments: Number(
          orders['pendingFulfillments'] ?? orders['pending_fulfillments'] ?? 0,
        ),
        pendingByStatus: (orders['pendingByStatus'] ?? orders['pending_by_status']) as
          Record<string, number> | undefined,
      },
      inventory: {
        totalProducts: Number(inventory['totalProducts'] ?? inventory['total_products'] ?? 0),
        totalStockQuantity:
          (inventory['totalStockQuantity'] ?? inventory['total_stock_quantity']) != null
            ? Number(inventory['totalStockQuantity'] ?? inventory['total_stock_quantity'])
            : undefined,
        lowStockCount: Number(inventory['lowStockCount'] ?? inventory['low_stock_count'] ?? 0),
        outOfStockCount: Number(
          inventory['outOfStockCount'] ?? inventory['out_of_stock_count'] ?? 0,
        ),
        lowOrOutCount: Number(inventory['lowOrOutCount'] ?? inventory['low_or_out_count'] ?? 0),
        byCategory: this.mapDashboardInventoryCategories(inventory),
      },
      earnings: {
        totalEarnings: Number(earnings['totalEarnings'] ?? earnings['total_earnings'] ?? 0),
        availableEarnings: Number(
          earnings['availableEarnings'] ?? earnings['available_earnings'] ?? 0,
        ),
        pendingEarnings: Number(earnings['pendingEarnings'] ?? earnings['pending_earnings'] ?? 0),
        byType,
      },
      allocations: {
        actionableCount: Number(
          allocations['actionableCount'] ?? allocations['actionable_count'] ?? 0,
        ),
      },
      recentActivity: rawActivity
        .map((item) => this.mapDashboardActivity(item))
        .filter((item): item is MerchantDashboardRecentActivity => item != null),
    };
  }

  private mapDashboardInventoryCategories(
    inventory: Record<string, unknown>,
  ): MerchantDashboardInventoryCategory[] | undefined {
    const rawCategories = (inventory['byCategory'] ?? inventory['by_category'] ?? []) as unknown[];
    if (!Array.isArray(rawCategories) || rawCategories.length === 0) {
      return undefined;
    }

    return rawCategories.map((item) => {
      const category = (item ?? {}) as Record<string, unknown>;
      return {
        categoryId: String(category['categoryId'] ?? category['category_id'] ?? ''),
        categoryName: String(
          category['categoryName'] ?? category['category_name'] ?? 'Uncategorized',
        ),
        productCount: Number(category['productCount'] ?? category['product_count'] ?? 0),
        totalStockQuantity: Number(
          category['totalStockQuantity'] ?? category['total_stock_quantity'] ?? 0,
        ),
      };
    });
  }

  private mapDashboardActivity(raw: unknown): MerchantDashboardRecentActivity | null {
    const data = (raw ?? {}) as Record<string, unknown>;
    const id = String(data['id'] ?? '');
    if (!id) return null;

    const type = String(data['type'] ?? 'ORDER_RECEIVED') as MerchantDashboardActivityType;
    const amountRaw = data['amount'];

    return {
      id,
      type,
      title: String(data['title'] ?? ''),
      description: String(data['description'] ?? ''),
      amount: amountRaw == null ? null : Number(amountRaw),
      currency: (data['currency'] ?? null) as string | null,
      occurredAt: String(data['occurredAt'] ?? data['occurred_at'] ?? ''),
      metadata: (data['metadata'] ?? undefined) as Record<string, unknown> | undefined,
    };
  }

  private mapMerchantOrder(raw: unknown): MerchantOrder {
    const order = raw as MerchantOrder;
    const data = raw as Record<string, unknown>;
    const channel =
      data['channel'] === 'LEGACY' || data['channel'] === 'NETWORK'
        ? (data['channel'] as ShopChannel)
        : undefined;
    const paidFromWalletTypeRaw = data['paidFromWalletType'];
    const paidFromWalletType: PaidFromWalletType | undefined =
      paidFromWalletTypeRaw === 'VOUCHER' || paidFromWalletTypeRaw === 'LEGACY_VOUCHER'
        ? paidFromWalletTypeRaw
        : paidFromWalletTypeRaw == null
          ? null
          : undefined;

    const itemsRaw = (data['items'] ?? order.items ?? []) as unknown[];
    const items = itemsRaw.map((item) => this.mapMerchantOrderItem(item));

    return {
      ...order,
      items,
      channel,
      sourceLabel: data['sourceLabel'] ? String(data['sourceLabel']) : undefined,
      paidFromWalletType,
      paidFromLabel: data['paidFromLabel'] ? String(data['paidFromLabel']) : undefined,
    };
  }

  private mapMerchantOrderItem(raw: unknown): MerchantOrderItem {
    const i = raw as Record<string, unknown>;
    const imageUrl = (i['productImageUrl'] ?? i['product_image_url'] ?? i['imageUrl']) as
      | string
      | undefined;
    return {
      id: String(i['id'] ?? ''),
      productId: String(i['productId'] ?? i['product_id'] ?? ''),
      productName: String(i['productName'] ?? i['product_name'] ?? '—'),
      productImageUrl: imageUrl,
      quantity: Number(i['quantity'] ?? 0),
      unitPrice: Number(i['unitPrice'] ?? i['unit_price'] ?? 0),
      pv: Number(i['pv'] ?? 0),
      directReferralPv:
        i['directReferralPv'] != null || i['direct_referral_pv'] != null
          ? Number(i['directReferralPv'] ?? i['direct_referral_pv'])
          : undefined,
      cpv: Number(i['cpv'] ?? 0),
      merchantPv: Number(i['merchantPv'] ?? i['merchant_pv'] ?? 0),
    };
  }

  private mapNullableNumber(value: unknown): number | null {
    if (value == null || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  private mapInventoryAdjustmentDispute(
    raw: Record<string, unknown>,
  ): MerchantInventoryAdjustmentDispute {
    const authorizedQuantity = Number(raw['authorizedQuantity'] ?? raw['authorized_quantity'] ?? 0);
    const requestedQuantity = Number(raw['requestedQuantity'] ?? raw['requested_quantity'] ?? 0);
    const adjustmentTypeRaw = String(
      raw['adjustmentType'] ?? raw['adjustment_type'] ?? '',
    ).toUpperCase();
    const adjustmentType: InventoryAdjustmentType =
      adjustmentTypeRaw === 'DECREASE'
        ? 'DECREASE'
        : MerchantService.resolveAdjustmentType(authorizedQuantity, requestedQuantity);

    return {
      id: String(raw['id'] ?? ''),
      productId: String(raw['productId'] ?? raw['product_id'] ?? ''),
      productName: String(raw['productName'] ?? raw['product_name'] ?? '—'),
      productSku: String(raw['productSku'] ?? raw['product_sku'] ?? '') || undefined,
      authorizedQuantity,
      requestedQuantity,
      adjustmentType,
      reason: String(raw['reason'] ?? ''),
      status: String(raw['status'] ?? 'OPEN') as InventoryAdjustmentDisputeStatus,
      adminNotes: (raw['adminNotes'] ?? raw['admin_notes'] ?? null) as string | null,
      createdAt: (raw['createdAt'] ?? raw['created_at']) as string | undefined,
      resolvedAt: (raw['resolvedAt'] ?? raw['resolved_at'] ?? null) as string | null,
    };
  }

  getCurrencySymbol(currency?: string): string {
    if (!currency) return '$';
    return currency === 'NGN' ? '₦' : '$';
  }

  formatCurrency(amount: number, currency?: string): string {
    const sym = this.getCurrencySymbol(currency);
    return `${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  getStatusLabel(status: OrderStatus): string {
    const labels: Record<OrderStatus, string> = {
      ASSIGNED_TO_MERCHANT: 'Assigned',
      READY_FOR_PICKUP: 'Ready for Pickup',
      PICKED_UP: 'Picked Up',
      OFFLINE_DELIVERY_REQUESTED: 'Delivery Requested',
      DELIVERED: 'Delivered',
      COMPLETED: 'Completed',
      CANCELLED: 'Cancelled',
      PAID: 'Paid',
      SENT: 'Sent',
    };
    return labels[status] ?? status;
  }

  getStockStatusLabel(status: StockStatus | null): string {
    if (!status) return '—';
    const labels: Record<StockStatus, string> = {
      IN_STOCK: 'In Stock',
      LOW_STOCK: 'Low Stock',
      OUT_OF_STOCK: 'Out of Stock',
    };
    return labels[status] ?? status;
  }
}

import { Injectable, signal, computed, inject } from '@angular/core';
import { Observable, of } from 'rxjs';
import { map, tap, catchError } from 'rxjs/operators';
import { ApiService } from './api.service';
import { ModalService } from './modal.service';
import { resolveWalletErrorMessage } from '../core/utils/wallet-error.util';
import {
  creditedTransferAmount,
  mapTransferChargeResponse,
  type TransferChargeResult,
} from '../core/utils/transfer-charge.util';
import { formatCashoutMoney } from '../core/utils/cashout-charge.util';

// API response types (OpenAPI has no schema; infer from API.md)
export type WalletType = 'CASH' | 'VOUCHER' | 'AUTOSHIP' | 'REGISTRATION';
export type TransferToWalletType =
  | 'REGISTRATION'
  | 'VOUCHER'
  | 'AUTOSHIP'
  | 'CASH'
  | 'LEGACY_VOUCHER'
  | 'LEGACY_CASHOUT';

export interface AutoshipStatus {
  nextAutoshipDate: string | null;
  status: 'Active' | 'Inactive';
  configuration: {
    monthlyAutoshipAmountUsd: number;
    deductFrom: string;
  };
}

export type TransferFromWalletType = 'CASH' | 'REGISTRATION' | 'VOUCHER' | 'LEGACY_VOUCHER';

export interface TransferRequest {
  fromWalletType: TransferFromWalletType;
  toWalletType: TransferToWalletType;
  amount: number;
  currency: 'NGN' | 'USD';
}

export interface TransferResponse extends TransferChargeResult {}

export interface FundTransferRequest {
  recipientUsername: string;
  fromWalletType: 'CASH' | 'REGISTRATION';
  toWalletType: WalletType;
  amount: number;
  currency: 'NGN' | 'USD';
  pin: string;
}

export interface FundTransferResponse extends TransferChargeResult {}

export interface InsufficientBalanceError {
  error: 'Insufficient balance';
  fromWalletType: WalletType;
  toWalletType: WalletType;
  currency: 'NGN' | 'USD';
  requestedDisplayAmount: number;
  requiredAmountBase: number;
  availableBalanceBase: number;
  availableDisplayAmount: number;
}

export interface ApiWalletItem {
  id: string;
  type?: WalletType;
  balance: number;
  currency?: 'NGN' | 'USD';
  status?: string;
  cash_balance?: number;
  voucher_balance?: number;
  autoship_balance?: number;
}

export interface Wallet {
  id: string;
  currency: 'NGN' | 'USD';
  balance: number;
  cashBalance: number;
  voucherBalance: number;
  autoshipBalance: number;
  registrationBalance: number;
  cashStatus?: string;
  registrationStatus?: string;
}

export interface Transaction {
  id: string;
  date: string;
  type: 'Deposit' | 'Commission' | 'Withdrawal';
  amount: number;
  currency: 'NGN' | 'USD';
  status: 'Pending' | 'Approved' | 'Rejected';
  description?: string;
}

/** API response shape for GET/POST withdrawals (WithdrawalResponseDto) */
export interface WithdrawalResponseDto {
  id: string;
  userId?: string;
  walletId?: string;
  amount: number;
  feeAmount?: number | null;
  netAmount?: number | null;
  baseAmount?: number;
  currency: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
  reason?: string | null;
  payoutReference?: string | null;
  approvedAt?: string | null;
  paidAt?: string | null;
  rejectedAt?: string | null;
  approvedById?: string | null;
  rejectedById?: string | null;
  paidById?: string | null;
  createdAt: string;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
}

export interface WithdrawalRequest {
  id: string;
  date: string;
  currency: 'NGN' | 'USD';
  amount: number;
  feeAmount: number | null;
  netAmount: number | null;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Paid';
  bankName: string;
  accountNumber: string;
  accountName: string;
  reason?: string | null;
  payoutReference?: string | null;
  paidAt?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class WalletService {
  private api = inject(ApiService);
  private modalService = inject(ModalService);

  private wallets = signal<Wallet[]>([]);
  private transactions = signal<Transaction[]>([]);
  private withdrawalRequests = signal<WithdrawalRequest[]>([]);
  private autoshipStatusSignal = signal<AutoshipStatus | null>(null);

  /**
   * Backend now returns CASH `balance` as available balance (ledger − liens).
   * No frontend deduction needed — pass through directly.
   */
  readonly allWallets = computed(() => this.wallets());
  readonly allTransactions = computed(() => this.transactions());
  readonly allWithdrawals = computed(() => this.withdrawalRequests());
  readonly autoshipStatus = this.autoshipStatusSignal.asReadonly();

  readonly totalBalance = computed(() =>
    this.allWallets().reduce((sum, w) => sum + w.balance, 0)
  );
  readonly totalCashBalance = computed(() =>
    this.allWallets().reduce((sum, w) => sum + w.cashBalance, 0)
  );
  readonly totalVoucherBalance = computed(() =>
    this.allWallets().reduce((sum, w) => sum + w.voucherBalance, 0)
  );
  readonly totalAutoshipBalance = computed(() =>
    this.allWallets().reduce((sum, w) => sum + w.autoshipBalance, 0)
  );
  readonly totalRegistrationBalance = computed(() =>
    this.allWallets().reduce((sum, w) => sum + w.registrationBalance, 0)
  );

  getWallet(currency: 'NGN' | 'USD') {
    return computed(() => this.allWallets().find(w => w.currency === currency));
  }

  isCashWalletLocked(currency: 'NGN' | 'USD'): boolean {
    const wallet = this.allWallets().find(w => w.currency === currency);
    return wallet?.cashStatus?.toUpperCase() === 'LOCKED';
  }

  private isImpersonationBlocked(err: unknown): boolean {
    const error = err as { status?: number; error?: { error?: string; code?: string } } | undefined;
    return (
      error?.status === 403 &&
      (error?.error?.error === 'IMPERSONATION_ACTION_BLOCKED' ||
        error?.error?.code === 'IMPERSONATION_ACTION_BLOCKED')
    );
  }

  /**
   * Maps API response to Wallet[]. Handles:
   * - Array of per-type wallets (CASH, VOUCHER, AUTOSHIP) grouped by currency
   * - Single wallet object with cash/voucher/autoship balances
   */
  private mapApiWalletsToWallets(raw: unknown): Wallet[] {
    if (!raw) return [];

    const items = Array.isArray(raw) ? raw : (raw as { wallets?: unknown[] }).wallets ?? [];
    if (!Array.isArray(items) || items.length === 0) {
      // Single summary object (multiple possible shapes)
      const obj = raw as Record<string, unknown>;

      // Shape A: aggregated balances { cash, voucher, autoship, currency }
      let cash = Number(obj['cash'] ?? obj['cashBalance'] ?? 0);
      let voucher = Number(obj['voucher'] ?? obj['voucherBalance'] ?? 0);
      let autoship = Number(obj['autoship'] ?? obj['autoshipBalance'] ?? 0);
      let currency = (obj['currency'] ?? 'NGN') as 'NGN' | 'USD';

      // Shape B: separate wallets { cashWallet, voucherWallet, autoshipWallet, registrationWallet }
      const cashWallet = obj['cashWallet'] as
        | { balance?: unknown; currency?: unknown; status?: unknown }
        | undefined;
      const voucherWallet = obj['voucherWallet'] as { balance?: unknown; currency?: unknown } | undefined;
      const autoshipWallet = obj['autoshipWallet'] as { balance?: unknown; currency?: unknown } | undefined;

      const registrationWallet = obj['registrationWallet'] as
        | { balance?: unknown; currency?: unknown; status?: unknown }
        | undefined;

      if (cashWallet || voucherWallet || autoshipWallet || registrationWallet) {
        const derivedCurrency =
          (cashWallet?.currency ??
            voucherWallet?.currency ??
            autoshipWallet?.currency ??
            registrationWallet?.currency ??
            'NGN') as 'NGN' | 'USD';
        cash = Number(cashWallet?.balance ?? cash ?? 0);
        voucher = Number(voucherWallet?.balance ?? voucher ?? 0);
        autoship = Number(autoshipWallet?.balance ?? autoship ?? 0);
        const registration = Number(registrationWallet?.balance ?? 0);
        currency = derivedCurrency;

        if (cash === 0 && voucher === 0 && autoship === 0 && registration === 0) return [];
        return [{
          id: '1',
          currency,
          balance: cash + voucher + autoship + registration,
          cashBalance: cash,
          voucherBalance: voucher,
          autoshipBalance: autoship,
          registrationBalance: registration,
          cashStatus: cashWallet?.status != null ? String(cashWallet.status) : undefined,
          registrationStatus:
            registrationWallet?.status != null ? String(registrationWallet.status) : undefined,
        }];
      }

      if (cash === 0 && voucher === 0 && autoship === 0) return [];
      return [{
        id: '1',
        currency,
        balance: cash + voucher + autoship,
        cashBalance: cash,
        voucherBalance: voucher,
        autoshipBalance: autoship,
        registrationBalance: 0
      }];
    }

    const byCurrency = new Map<
      string,
      {
        cash: number;
        voucher: number;
        autoship: number;
        registration: number;
        id: string;
        cashStatus?: string;
        registrationStatus?: string;
      }
    >();
    for (const item of items as ApiWalletItem[]) {
      const type = (item.type ?? 'CASH').toUpperCase();
      const currency = (item.currency ?? 'NGN') as 'NGN' | 'USD';
      const balance = Number(item.balance ?? 0);
      const cash = Number(item.cash_balance ?? (type === 'CASH' ? balance : 0));
      const voucher = Number(item.voucher_balance ?? (type === 'VOUCHER' ? balance : 0));
      const autoship = Number(item.autoship_balance ?? (type === 'AUTOSHIP' ? balance : 0));

      const key = currency;
      const existing = byCurrency.get(key);
      if (existing) {
        existing.cash += type === 'CASH' ? balance : cash;
        existing.voucher += type === 'VOUCHER' ? balance : voucher;
        existing.autoship += type === 'AUTOSHIP' ? balance : autoship;
        existing.registration += type === 'REGISTRATION' ? balance : 0;
        if (type === 'CASH' && item.status) {
          existing.cashStatus = String(item.status);
        }
        if (type === 'REGISTRATION' && item.status) {
          existing.registrationStatus = String(item.status);
        }
      } else {
        byCurrency.set(key, {
          id: item.id,
          cash: type === 'CASH' ? balance : cash,
          voucher: type === 'VOUCHER' ? balance : voucher,
          autoship: type === 'AUTOSHIP' ? balance : autoship,
          registration: type === 'REGISTRATION' ? balance : 0,
          cashStatus: type === 'CASH' && item.status ? String(item.status) : undefined,
          registrationStatus:
            type === 'REGISTRATION' && item.status ? String(item.status) : undefined,
        });
      }
    }

    return Array.from(byCurrency.entries()).map(([currency, data]) => ({
      id: data.id,
      currency: currency as 'NGN' | 'USD',
      balance: data.cash + data.voucher + data.autoship + data.registration,
      cashBalance: data.cash,
      voucherBalance: data.voucher,
      autoshipBalance: data.autoship,
      registrationBalance: data.registration,
      cashStatus: data.cashStatus,
      registrationStatus: data.registrationStatus,
    }));
  }

  /**
   * Maps API withdrawal item to WithdrawalRequest.
   */
  private mapApiWithdrawalToWithdrawal(item: Record<string, unknown>): WithdrawalRequest {
    const status = String(item['status'] ?? 'PENDING').toUpperCase();
    let mappedStatus: 'Pending' | 'Approved' | 'Rejected' | 'Paid' = 'Pending';
    if (status === 'PAID') mappedStatus = 'Paid';
    else if (status === 'APPROVED') mappedStatus = 'Approved';
    else if (status === 'REJECTED') mappedStatus = 'Rejected';

    const feeRaw = item['feeAmount'] ?? item['fee_amount'];
    const netRaw = item['netAmount'] ?? item['net_amount'];
    const amount = Number(item['amount'] ?? 0);

    return {
      id: String(item['id'] ?? ''),
      date: String(item['createdAt'] ?? item['date'] ?? new Date().toISOString()),
      currency: (item['currency'] ?? 'NGN') as 'NGN' | 'USD',
      amount,
      feeAmount: feeRaw == null ? null : Number(feeRaw),
      netAmount: netRaw == null ? null : Number(netRaw),
      status: mappedStatus,
      bankName: String(item['bankName'] ?? item['bank_name'] ?? ''),
      accountNumber: String(item['accountNumber'] ?? item['account_number'] ?? ''),
      accountName: String(item['accountName'] ?? item['account_name'] ?? ''),
      reason: item['reason'] != null ? String(item['reason']) : undefined,
      payoutReference: item['payoutReference'] != null ? String(item['payoutReference']) : undefined,
      paidAt: item['paidAt'] != null ? String(item['paidAt']) : undefined
    };
  }

  fetchWallets(): Observable<Wallet[]> {
    this.fetchWithdrawals().subscribe({ error: () => {} });
    return this.api.get<unknown>('wallets').pipe(
      map(raw => this.mapApiWalletsToWallets(raw)),
      tap(wallets => this.wallets.set(wallets)),
      catchError(err => {
        if (err?.status === 403) {
          this.wallets.set([]);
          return of([]);
        }
        throw err;
      })
    );
  }

  /**
   * TODO: No transactions endpoint in API.md. Returns empty for now.
   */
  fetchTransactions(currency?: 'NGN' | 'USD'): Observable<Transaction[]> {
    this.transactions.set([]);
    return of([]);
  }

  withdraw(params: {
    currency: 'NGN' | 'USD';
    amount: number;
    bankName: string;
    accountNumber: string;
    accountName: string;
    pin: string;
  }): Observable<WithdrawalRequest> {
    const { currency, amount, pin } = params;

    return this.api.post<Record<string, unknown>>('withdrawals/request', { amount, pin }).pipe(
      map(raw => this.mapApiWithdrawalToWithdrawal(raw as Record<string, unknown>)),
      tap(mapped => {
        const sym = currency === 'NGN' ? '₦' : '$';
        const bankLine =
          mapped.netAmount != null && mapped.feeAmount != null
            ? ` Expected bank payout ${sym}${mapped.netAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} after ${sym}${mapped.feeAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} charge.`
            : '';
        this.modalService.open(
          'success',
          'Withdrawal Submitted',
          `Your withdrawal of ${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} has been submitted and is pending admin approval.${bankLine}`,
          `/withdrawals/${mapped.id}`
        );
        this.fetchWallets().subscribe();
        this.fetchWithdrawals().subscribe();
      }),
      catchError(err => {
        const hasApiMessage =
          typeof err?.error?.message === 'string'
            ? err.error.message.trim().length > 0
            : Array.isArray(err?.error?.message) && err.error.message.length > 0;

        const msg = this.isImpersonationBlocked(err)
          ? 'Action disabled during impersonation.'
          : hasApiMessage
            ? resolveWalletErrorMessage(err.error.message, currency)
            : 'Could not submit withdrawal. Please try again or contact support.';
        this.modalService.open('error', 'Withdrawal Failed', msg);
        throw err;
      })
    );
  }

  fetchWithdrawals(limit = 20, offset = 0): Observable<WithdrawalRequest[]> {
    return this.api
      .get<{ items?: unknown[]; data?: unknown[] } | unknown[]>('withdrawals', { limit, offset })
      .pipe(
        map(raw => {
          const arr = Array.isArray(raw) ? raw : (raw as { items?: unknown[] }).items ?? (raw as { data?: unknown[] }).data ?? [];
          return (arr as Record<string, unknown>[]).map(item => this.mapApiWithdrawalToWithdrawal(item));
        }),
        tap(requests => this.withdrawalRequests.set(requests)),
        catchError(err => {
          if (err?.status === 403) {
            this.withdrawalRequests.set([]);
            return of([]);
          }
          throw err;
        })
      );
  }

  /** GET /withdrawals/{id} - fetch a single withdrawal by id */
  fetchWithdrawalById(id: string): Observable<WithdrawalRequest> {
    return this.api.get<Record<string, unknown>>(`withdrawals/${id}`).pipe(
      map(raw => this.mapApiWithdrawalToWithdrawal(raw as Record<string, unknown>))
    );
  }

  /** GET /wallets/autoship/status */
  fetchAutoshipStatus(): Observable<AutoshipStatus | null> {
    return this.api.get<Record<string, unknown>>('wallets/autoship/status').pipe(
      map(raw => {
        const config = (raw['configuration'] ?? {}) as Record<string, unknown>;
        return {
          nextAutoshipDate: raw['nextAutoshipDate'] ? String(raw['nextAutoshipDate']) : null,
          status: String(raw['status'] ?? 'Inactive') as 'Active' | 'Inactive',
          configuration: {
            monthlyAutoshipAmountUsd: Number(config['monthlyAutoshipAmountUsd'] ?? 10),
            deductFrom: String(config['deductFrom'] ?? 'AUTOSHIP')
          }
        };
      }),
      tap(status => this.autoshipStatusSignal.set(status)),
      catchError(() => {
        this.autoshipStatusSignal.set(null);
        return of(null);
      })
    );
  }

  private transferWalletLabel(type: TransferFromWalletType | TransferToWalletType): string {
    switch (type) {
      case 'AUTOSHIP':
        return 'Autoship';
      case 'VOUCHER':
        return 'Product Voucher';
      case 'REGISTRATION':
        return 'Registration';
      case 'LEGACY_VOUCHER':
        return 'Legacy product voucher';
      case 'LEGACY_CASHOUT':
        return 'Legacy cashout';
      case 'CASH':
        return 'Cash';
      default:
        return 'Wallet';
    }
  }

  showTransferSuccessModal(request: TransferRequest, response?: TransferResponse): void {
    const targetLabel = this.transferWalletLabel(request.toWalletType);
    const voucherBridge =
      (request.fromWalletType === 'VOUCHER' && request.toWalletType === 'LEGACY_VOUCHER') ||
      (request.fromWalletType === 'LEGACY_VOUCHER' && request.toWalletType === 'VOUCHER');
    const successPath = voucherBridge
      ? request.toWalletType === 'LEGACY_VOUCHER'
        ? '/legacy/voucher'
        : '/wallet'
      : request.toWalletType === 'LEGACY_VOUCHER'
        ? '/legacy/voucher'
        : request.toWalletType === 'LEGACY_CASHOUT'
          ? '/legacy/cashout'
          : '/wallet';
    const credited = creditedTransferAmount(response, request.amount);
    this.modalService.open(
      'success',
      'Transfer Successful',
      `${formatCashoutMoney(credited, request.currency)} was credited to your ${targetLabel} wallet.`,
      successPath,
    );
  }

  /** POST /wallets/transfer */
  transferBetweenWallets(
    request: TransferRequest,
    options?: { suppressSuccessModal?: boolean },
  ): Observable<TransferResponse> {
    return this.api.post<unknown>('wallets/transfer', request).pipe(
      map((raw) => mapTransferChargeResponse(raw, request.amount)),
      tap((response) => {
        this.fetchWallets().subscribe();
        if (!options?.suppressSuccessModal) {
          this.showTransferSuccessModal(request, response);
        }
      }),
      catchError(err => {
        const msg = resolveWalletErrorMessage(err?.error?.message, request.currency);
        this.modalService.open('error', 'Transfer Failed', msg);
        throw err;
      })
    );
  }

  /** POST /wallets/fund-transfer — send funds to another member by username */
  fundTransfer(request: FundTransferRequest): Observable<FundTransferResponse> {
    return this.api.post<unknown>('wallets/fund-transfer', request).pipe(
      map((raw) => mapTransferChargeResponse(raw, request.amount)),
      tap((response) => {
        const credited = creditedTransferAmount(response, request.amount);
        this.modalService.open(
          'success',
          'Transfer Completed',
          `${formatCashoutMoney(credited, request.currency)} was credited to the destination. Reference: ${response.transferId}`,
          '/wallet'
        );
        this.fetchWallets().subscribe();
      }),
      catchError((err) => {
        const msg = this.isImpersonationBlocked(err)
          ? 'Action disabled during impersonation.'
          : resolveWalletErrorMessage(err?.error?.message, request.currency);
        const isIncorrectPin = msg.toLowerCase().includes('incorrect transaction pin');
        if (!isIncorrectPin) {
          this.modalService.open('error', 'Fund Transfer Failed', msg);
        }
        throw { ...err, friendlyMessage: msg, isIncorrectPin };
      })
    );
  }
}

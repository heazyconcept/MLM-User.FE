import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  inject,
  signal,
  computed,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval } from 'rxjs';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { LegacyClubService } from '../../../services/legacy-club.service';
import { ModalService } from '../../../services/modal.service';
import { AuthService } from '../../../services/auth.service';
import { UserService } from '../../../services/user.service';
import { OnboardingService } from '../../../services/onboarding.service';
import {
  LegacyCashoutLedgerItem,
  LegacyCashoutTransferTarget,
  humanizeLegacyCashoutLedgerDescription,
  isLegacyMember,
  isLegacyCashoutHoldActive,
  legacyCashoutHoldCountdownLabel,
  LEGACY_ERROR_CODES,
} from '../../../core/models/legacy-club.models';
import { formatLegacyMoney } from '../../../core/utils/legacy-money.util';
import { legacyErrorMessage } from '../../../core/utils/legacy-error.util';
import { LegacyPageShellComponent } from '../components/legacy-page-shell.component';
import { LegacyPageHeaderComponent } from '../components/legacy-page-header.component';
import { LegacyPanelComponent } from '../components/legacy-panel.component';
import { LegacyBalanceBannerComponent } from '../components/legacy-balance-banner.component';
import { LegacyAddFundsComponent } from '../components/legacy-add-funds.component';
import { CashoutPolicyService } from '../../../services/cashout-policy.service';
import type { CashoutPolicy } from '../../../core/models/cashout-policy.model';
import { CashoutChargePreviewComponent } from '../../../components/cashout-charge-preview/cashout-charge-preview.component';
import { computeCashoutCharge } from '../../../core/utils/cashout-charge.util';
import { confirmCashoutCharge, confirmTransferCharge } from '../../../core/utils/cashout-confirm.util';
import { creditedTransferAmount } from '../../../core/utils/transfer-charge.util';
import { WalletService } from '../../../services/wallet.service';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { CashoutHoldCountdownComponent } from '../../../components/cashout-hold-countdown/cashout-hold-countdown.component';

type ActionStep = 'form' | 'pin';

@Component({
  selector: 'app-legacy-cashout',
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    ButtonModule,
    InputNumberModule,
    InputTextModule,
    SelectModule,
    LegacyPageShellComponent,
    LegacyPageHeaderComponent,
    LegacyPanelComponent,
    LegacyBalanceBannerComponent,
    LegacyAddFundsComponent,
    CashoutChargePreviewComponent,
    ConfirmDialogModule,
    CashoutHoldCountdownComponent,
  ],
  providers: [ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-legacy-page-shell>
      <app-legacy-page-header
        title="Legacy cashout"
        [subtitle]="restrictionHint()"
        backLink="/legacy/home"
        backLabel="Legacy Club"
      />

      <div class="flex max-w-4xl flex-col gap-8">
        <app-legacy-panel>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <app-legacy-balance-banner
              class="flex-1 min-w-0"
              label="Available balance"
              [amount]="money(balance())"
              [hint]="successlineHint()"
            />
            <span
              class="shrink-0 rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]"
              [class]="walletStatusChipClass()"
              role="status"
            >
              {{ walletStatusLabel() }}
            </span>
          </div>
        </app-legacy-panel>

        <app-legacy-add-funds destination="LEGACY_CASHOUT" (transferred)="reload()" />

        @if (isImpersonating()) {
          <app-legacy-panel>
            <p class="text-sm text-mlm-secondary">
              Cash out and move are disabled during impersonation.
            </p>
          </app-legacy-panel>
        } @else if (!canMoveFunds() && !canWithdrawToBank()) {
          <app-legacy-panel>
            <p class="text-sm text-mlm-secondary">{{ lockMessage() }}</p>
          </app-legacy-panel>
        } @else {
          <div class="grid gap-8 lg:grid-cols-2">
            <!-- Cash out -->
            <app-legacy-panel title="Cash out">
              @if (cashoutHoldActive()) {
                <app-cashout-hold-countdown
                  [unlocksAt]="cashoutUnlocksAt()"
                  title="Bank cashout unlocks in"
                  (expired)="reloadMe()"
                />
              } @else if (!canWithdrawToBank()) {
                <p class="text-sm text-mlm-secondary">{{ lockMessage() }}</p>
              } @else if (!hasPin()) {
                <div
                  class="rounded-xl border border-amber-100 bg-amber-50/50 p-5"
                  data-testid="legacy-cashout-pin-setup"
                >
                  <div class="flex items-start gap-3">
                    <i class="pi pi-shield mt-0.5 shrink-0 text-lg text-amber-600"></i>
                    <div>
                      <p class="font-semibold text-mlm-text">Set your Transaction PIN</p>
                      <p class="mt-1 text-sm leading-relaxed text-mlm-secondary">
                        You need a 4-digit PIN before you can cash out Legacy earnings.
                      </p>
                    </div>
                  </div>
                  <a
                    routerLink="/profile"
                    [queryParams]="{ pinAction: 'setup' }"
                    fragment="transaction-pin"
                    class="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-mlm-primary px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Set Transaction PIN
                  </a>
                </div>
              } @else if (withdrawStep() === 'pin') {
                <div class="space-y-6">
                  <div
                    class="rounded-xl border border-mlm-primary/10 bg-mlm-primary/5 p-5 text-center"
                  >
                    <div
                      class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-mlm-primary/10"
                    >
                      <i class="pi pi-shield text-xl text-mlm-primary"></i>
                    </div>
                    <h3 class="text-base font-bold text-mlm-text">Authorize cash out</h3>
                    <p class="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-mlm-secondary">
                      Enter your 4-digit Transaction PIN to authorize payout to
                      <strong class="text-mlm-text">{{ bankLabel() }}</strong>.
                    </p>
                    <app-cashout-charge-preview
                      class="mx-auto mt-4 block max-w-sm text-left"
                      [amount]="withdrawAmountConfirm()"
                      [feeRate]="feeRate()"
                      [currency]="legacyCashoutCurrency()"
                      variant="confirm"
                    />
                    <input
                      id="withdraw-pin"
                      pInputText
                      type="password"
                      inputmode="numeric"
                      maxlength="4"
                      autocomplete="off"
                      class="mx-auto mt-5 block w-full max-w-xs px-4 py-3 text-center text-xl font-mono font-bold tracking-[1.2em]"
                      placeholder="••••"
                      [ngModel]="withdrawPin()"
                      (ngModelChange)="onWithdrawPinChange($event)"
                    />
                  </div>
                  <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <p-button
                      label="Back"
                      [outlined]="true"
                      severity="secondary"
                      styleClass="w-full sm:w-auto"
                      [disabled]="busy()"
                      (onClick)="backFromWithdrawPin()"
                    />
                    <p-button
                      label="Confirm cash out"
                      styleClass="w-full sm:w-auto"
                      [loading]="busy()"
                      [disabled]="!canConfirmWithdraw()"
                      (onClick)="confirmWithdraw()"
                    />
                  </div>
                </div>
              } @else {
                @if (bankLabel()) {
                  <p class="text-sm text-mlm-secondary">Payout to {{ bankLabel() }}</p>
                } @else {
                  <div
                    class="rounded-xl border border-amber-100 bg-amber-50/50 p-4 text-sm text-mlm-secondary"
                  >
                    Add bank details in Profile before cashing out.
                    <a
                      routerLink="/profile"
                      class="ml-1 font-semibold text-mlm-primary hover:underline"
                      >Open profile</a
                    >
                  </div>
                }

                <div class="mt-6 flex flex-col gap-1.5">
                  <label class="text-sm font-semibold text-gray-700" for="withdraw-amount"
                    >Amount</label
                  >
                  <p-inputNumber
                    inputId="withdraw-amount"
                    [(ngModel)]="withdrawAmount"
                    [min]="1"
                    [max]="balance()"
                    mode="decimal"
                    styleClass="w-full"
                    inputStyleClass="w-full"
                    placeholder="Enter amount"
                  />
                  @if (withdrawAmountError()) {
                    <p class="text-xs font-medium text-red-600">{{ withdrawAmountError() }}</p>
                  }
                </div>

                @if (cashoutBlockReason(); as blockReason) {
                  <p class="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    {{ blockReason }}
                  </p>
                }

                <app-cashout-charge-preview
                  class="mt-4 block"
                  [amount]="withdrawPreviewAmount()"
                  [feeRate]="feeRate()"
                  [currency]="legacyCashoutCurrency()"
                />

                <p class="mt-4 text-xs leading-relaxed text-mlm-secondary">{{ payoutNotice() }}</p>

                <p-button
                  label="Continue"
                  styleClass="mt-6 w-full"
                  [disabled]="!hasBank() || voucherGateBlocked()"
                  (onClick)="beginWithdraw()"
                />
              }
            </app-legacy-panel>

            <!-- Move funds -->
            <app-legacy-panel title="Move to another wallet">
              @if (!canMoveFunds()) {
                <p class="text-sm text-mlm-secondary">{{ lockMessage() }}</p>
              } @else if (cashoutHoldActive()) {
                <p class="mb-4 text-sm text-mlm-secondary">
                  During the 7-day hold you can move funds only to your registration wallet (for
                  registration or upgrade).
                </p>
              }
              @if (canMoveFunds()) {
              @if (!hasPin()) {
                <div
                  class="rounded-xl border border-amber-100 bg-amber-50/50 p-5"
                  data-testid="legacy-transfer-pin-setup"
                >
                  <div class="flex items-start gap-3">
                    <i class="pi pi-shield mt-0.5 shrink-0 text-lg text-amber-600"></i>
                    <div>
                      <p class="font-semibold text-mlm-text">Set your Transaction PIN</p>
                      <p class="mt-1 text-sm leading-relaxed text-mlm-secondary">
                        You need a 4-digit PIN before you can move Legacy funds.
                      </p>
                    </div>
                  </div>
                  <a
                    routerLink="/profile"
                    [queryParams]="{ pinAction: 'setup' }"
                    fragment="transaction-pin"
                    class="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-mlm-primary px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    Set Transaction PIN
                  </a>
                </div>
              } @else if (transferStep() === 'pin') {
                <div class="space-y-6">
                  <div
                    class="rounded-xl border border-mlm-primary/10 bg-mlm-primary/5 p-5 text-center"
                  >
                    <div
                      class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-mlm-primary/10"
                    >
                      <i class="pi pi-shield text-xl text-mlm-primary"></i>
                    </div>
                    <h3 class="text-base font-bold text-mlm-text">Authorize transfer</h3>
                    <p class="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-mlm-secondary">
                      Enter your 4-digit Transaction PIN to move
                      <strong class="text-mlm-text">{{ money(transferAmountConfirm()!) }}</strong>
                      to
                      <strong class="text-mlm-text">{{ transferTargetLabel() }}</strong>.
                    </p>
                    @if (transferFeeRate() != null) {
                      <app-cashout-charge-preview
                        class="mx-auto mt-4 block max-w-sm text-left"
                        [amount]="transferAmountConfirm()"
                        [feeRate]="transferFeeRate()!"
                        [currency]="legacyCashoutCurrency()"
                        kind="transfer"
                      />
                    }
                    <input
                      id="transfer-pin"
                      pInputText
                      type="password"
                      inputmode="numeric"
                      maxlength="4"
                      autocomplete="off"
                      class="mx-auto mt-5 block w-full max-w-xs px-4 py-3 text-center text-xl font-mono font-bold tracking-[1.2em]"
                      placeholder="••••"
                      [ngModel]="transferPin()"
                      (ngModelChange)="onTransferPinChange($event)"
                    />
                  </div>
                  <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                    <p-button
                      label="Back"
                      [outlined]="true"
                      severity="secondary"
                      styleClass="w-full sm:w-auto"
                      [disabled]="busy()"
                      (onClick)="backFromTransferPin()"
                    />
                    <p-button
                      label="Confirm move"
                      styleClass="w-full sm:w-auto"
                      [loading]="busy()"
                      [disabled]="!canConfirmTransfer()"
                      (onClick)="confirmTransfer()"
                    />
                  </div>
                </div>
              } @else {
                <div class="flex flex-col gap-1.5">
                  <label class="text-sm font-semibold text-gray-700" for="transfer-target"
                    >Destination</label
                  >
                  <p-select
                    inputId="transfer-target"
                    [options]="transferTargetOptions()"
                    [(ngModel)]="transferTarget"
                    optionLabel="label"
                    optionValue="value"
                    styleClass="w-full"
                    placeholder="Select wallet"
                  />
                  <p class="mt-2 text-xs leading-relaxed text-mlm-secondary">
                    Autoship funds are credited to your Legacy product voucher — there is no
                    separate Legacy Autoship wallet.
                  </p>
                </div>

                <div class="mt-6 flex flex-col gap-1.5">
                  <label class="text-sm font-semibold text-gray-700" for="transfer-amount"
                    >Amount</label
                  >
                  <p-inputNumber
                    inputId="transfer-amount"
                    [ngModel]="transferAmount"
                    (ngModelChange)="onTransferAmountChange($event)"
                    [min]="1"
                    [max]="balance()"
                    mode="decimal"
                    styleClass="w-full"
                    inputStyleClass="w-full"
                    placeholder="Enter amount"
                  />
                  @if (transferAmountError()) {
                    <p class="text-xs font-medium text-red-600">{{ transferAmountError() }}</p>
                  }
                </div>

                @if (showTransferChargePreview()) {
                  <app-cashout-charge-preview
                    class="mt-4 block"
                    [amount]="transferPreviewAmount()"
                    [feeRate]="transferFeeRate()!"
                    [currency]="legacyCashoutCurrency()"
                    kind="transfer"
                  />
                }

                <p-button
                  label="Continue"
                  styleClass="mt-6 w-full"
                  (onClick)="beginTransfer()"
                />
              }
              }
            </app-legacy-panel>
          </div>
        }

        <app-legacy-panel title="Recent activity" [padded]="false">
          @if (previewItems().length === 0) {
            <p class="px-5 py-8 text-sm text-mlm-secondary sm:px-6">No activity yet.</p>
          } @else {
            <ul class="divide-y divide-gray-100">
              @for (item of previewItems(); track item.id) {
                <li class="flex items-start justify-between gap-3 px-5 py-4 text-sm sm:px-6">
                  <div>
                    <p class="font-medium text-mlm-text">{{ ledgerDescription(item.description) }}</p>
                    <p class="text-xs text-mlm-secondary">{{ item.date | date: 'medium' }}</p>
                  </div>
                  <span
                    class="font-semibold tabular-nums"
                    [class]="item.type === 'Credit' ? 'text-emerald-700' : 'text-mlm-text'"
                  >
                    {{ item.type === 'Credit' ? '+' : '−' }}{{ money(item.amount) }}
                  </span>
                </li>
              }
            </ul>
          }
          <div class="border-t border-gray-100 px-5 py-4 sm:px-6">
            <a
              routerLink="/legacy/history"
              class="inline-flex min-h-10 items-center text-sm font-semibold text-mlm-primary hover:underline"
            >
              View full membership history
            </a>
          </div>
        </app-legacy-panel>
      </div>
      <p-confirmDialog />
    </app-legacy-page-shell>
  `,
})
export class LegacyCashoutComponent implements OnInit {
  private legacyClub = inject(LegacyClubService);
  private auth = inject(AuthService);
  private userService = inject(UserService);
  private onboarding = inject(OnboardingService);
  private router = inject(Router);
  private modalService = inject(ModalService);
  private cashoutPolicyService = inject(CashoutPolicyService);
  private confirmationService = inject(ConfirmationService);
  private walletService = inject(WalletService);
  private destroyRef = inject(DestroyRef);

  balance = signal(0);
  cashoutPolicy = signal<CashoutPolicy | null>(null);
  successlineCount = signal(0);
  cashoutUnlocksAt = signal<string | null>(null);
  walletUnlocked = signal(true);
  walletStatus = signal<'ACTIVE' | 'LOCKED'>('ACTIVE');
  private holdClockTick = signal(0);
  items = signal<LegacyCashoutLedgerItem[]>([]);
  previewItems = computed(() => this.items().slice(0, 3));
  busy = signal(false);
  bank = signal<{ bankName: string; accountNumber: string; accountName: string } | null>(null);

  withdrawStep = signal<ActionStep>('form');
  transferStep = signal<ActionStep>('form');
  withdrawAmountConfirm = signal<number | null>(null);
  transferAmountConfirm = signal<number | null>(null);
  withdrawPin = signal('');
  transferPin = signal('');
  withdrawAmountError = signal('');
  transferAmountError = signal('');

  isImpersonating = computed(() => !!this.auth.impersonation());
  hasPin = computed(() => this.userService.currentUser()?.hasTransactionPin ?? false);
  hasBank = computed(() => !!this.bank());
  bankLabel = computed(() => {
    const b = this.bank();
    if (!b) return '';
    return `${b.bankName} · ${b.accountNumber}`;
  });

  feeRate = computed(() => this.cashoutPolicy()?.feeRate ?? 0.05);
  transferFeeRate = computed(() => this.cashoutPolicy()?.feeRate ?? null);

  voucherGateBlocked = computed(() => {
    const policy = this.cashoutPolicy();
    return policy != null && !policy.canCashout;
  });

  cashoutBlockReason = computed(() => {
    if (!this.voucherGateBlocked()) return null;
    return (
      this.cashoutPolicy()?.blockReason ??
      'Cashout is available when your product voucher is under ₦10,000.'
    );
  });

  payoutNotice = computed(
    () =>
      this.cashoutPolicy()?.payoutNotice ??
      'Withdrawals are paid within 24 to 72 hours on working days. We do not pay on weekends.',
  );

  withdrawPreviewAmount = computed(() => this.withdrawAmount ?? 0);

  withdrawNetConfirm = computed(() => {
    const amount = this.withdrawAmountConfirm();
    if (amount == null) return null;
    return computeCashoutCharge(amount, this.feeRate()).netAmount;
  });

  legacyCashoutCurrency = computed(
    () => (this.legacyClub.me()?.currency === 'USD' ? 'USD' : 'NGN') as 'NGN' | 'USD',
  );

  withdrawAmount: number | null = null;
  transferAmount: number | null = null;
  transferAmountValue = signal<number | null>(null);
  transferPreviewAmount = computed(() => this.transferAmountValue() ?? 0);
  showTransferChargePreview = computed(
    () => this.transferFeeRate() != null && (this.transferAmountValue() ?? 0) > 0,
  );

  private readonly allTransferTargets = [
    { label: 'Network Cashout', value: 'CASH' as const },
    { label: 'Registration wallet', value: 'REGISTRATION' as const },
    { label: 'Network Product Voucher', value: 'VOUCHER' as const },
    { label: 'Legacy product voucher', value: 'LEGACY_VOUCHER' as const },
  ];

  transferTarget: LegacyCashoutTransferTarget = 'REGISTRATION';

  cashoutHoldActive = computed(() => {
    this.holdClockTick();
    return isLegacyCashoutHoldActive(this.cashoutUnlocksAt());
  });

  holdCountdownLabel = computed(() => {
    this.holdClockTick();
    return legacyCashoutHoldCountdownLabel(this.cashoutUnlocksAt());
  });

  canWithdrawToBank = computed(() => {
    const me = this.legacyClub.me();
    return (
      !!me?.legacyCashout &&
      this.walletUnlocked() &&
      !!me.canCashoutLegacy &&
      !this.cashoutHoldActive()
    );
  });

  canMoveFunds = computed(() => {
    const me = this.legacyClub.me();
    if (!me?.legacyCashout || !this.walletUnlocked()) return false;
    return this.cashoutHoldActive() || !!me.canCashoutLegacy;
  });

  transferTargetOptions = computed(() => this.allTransferTargets);

  ngOnInit(): void {
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.cashoutHoldActive()) {
          this.holdClockTick.update((n) => n + 1);
        }
      });

    this.loadBank();
    this.cashoutPolicyService.getPolicy().subscribe((policy) => this.cashoutPolicy.set(policy));
    this.legacyClub.loadMe().subscribe({
      next: (me) => {
        if (!isLegacyMember(me)) {
          void this.router.navigate(['/legacy/home']);
          return;
        }
        const cashoutStatus = (me?.legacyCashout?.status ?? 'ACTIVE').toUpperCase();
        this.walletStatus.set(cashoutStatus === 'LOCKED' ? 'LOCKED' : 'ACTIVE');
        this.walletUnlocked.set(cashoutStatus !== 'LOCKED');
        this.cashoutUnlocksAt.set(me?.cashoutUnlocksAt ?? null);
        this.reload();
      },
    });
  }

  reloadMe(): void {
    this.legacyClub.loadMe().subscribe({
      next: (me) => {
        this.cashoutUnlocksAt.set(me?.cashoutUnlocksAt ?? null);
        this.reload();
      },
    });
    this.cashoutPolicyService.getPolicy().subscribe((policy) => this.cashoutPolicy.set(policy));
  }

  holdRestrictionMessage(): string {
    return (
      this.legacyClub.me()?.cashoutRestrictionReason ??
      'Withdrawals to your bank open after the 7-day hold.'
    );
  }

  restrictionHint(): string {
    if (this.cashoutHoldActive()) {
      return 'Bank cashout is on hold; wallet transfers stay available.';
    }
    if (this.canWithdrawToBank()) return 'Cash out to your bank or move funds to another wallet.';
    if (this.canMoveFunds()) return 'Move Legacy funds to another wallet.';
    return 'Legacy cashout ledger';
  }

  lockMessage(): string {
    return (
      this.legacyClub.me()?.cashoutRestrictionReason ??
      'Transfer and withdraw are locked until you reactivate or meet eligibility.'
    );
  }

  money(amount: number): string {
    return formatLegacyMoney(amount, this.legacyClub.me()?.currency ?? 'NGN');
  }

  successlineHint(): string {
    const count = this.successlineCount();
    return `${count} Successline${count === 1 ? '' : 's'} · unlocked`;
  }

  walletStatusLabel(): string {
    return this.walletStatus() === 'LOCKED' ? 'Locked' : 'Active';
  }

  walletStatusChipClass(): string {
    return this.walletStatus() === 'LOCKED'
      ? 'bg-red-100 text-red-800'
      : 'bg-emerald-100 text-emerald-800';
  }

  transferTargetLabel(): string {
    return (
      this.allTransferTargets.find((target) => target.value === this.transferTarget)?.label ??
      'selected wallet'
    );
  }

  ledgerDescription(description: string): string {
    return humanizeLegacyCashoutLedgerDescription(description);
  }

  onWithdrawPinChange(value: string): void {
    this.withdrawPin.set(value.replace(/\D/g, '').slice(0, 4));
  }

  onTransferPinChange(value: string): void {
    this.transferPin.set(value.replace(/\D/g, '').slice(0, 4));
  }

  onTransferAmountChange(value: number | null): void {
    this.transferAmount = value;
    this.transferAmountValue.set(value);
  }

  canConfirmWithdraw(): boolean {
    return /^\d{4}$/.test(this.withdrawPin()) && !this.busy();
  }

  canConfirmTransfer(): boolean {
    return /^\d{4}$/.test(this.transferPin()) && !this.busy();
  }

  beginWithdraw(): void {
    this.withdrawAmountError.set('');
    if (
      this.isImpersonating() ||
      !this.canWithdrawToBank() ||
      this.cashoutHoldActive() ||
      !this.hasPin() ||
      this.voucherGateBlocked()
    ) {
      return;
    }

    const amount = this.withdrawAmount;
    if (!amount || amount <= 0) {
      this.withdrawAmountError.set('Enter a valid amount.');
      return;
    }
    if (amount > this.balance()) {
      this.withdrawAmountError.set('Amount exceeds your available Legacy balance.');
      return;
    }
    if (!this.hasBank()) {
      this.modalService.open(
        'warning',
        'Bank details required',
        'Add bank details in Profile before cashing out.',
        '/profile',
        'Open profile',
      );
      return;
    }

    confirmCashoutCharge(this.confirmationService, {
      amount,
      feeRate: this.feeRate(),
      currency: this.legacyCashoutCurrency(),
      accept: () => {
        this.withdrawAmountConfirm.set(amount);
        this.withdrawPin.set('');
        this.withdrawStep.set('pin');
      },
    });
  }

  backFromWithdrawPin(): void {
    this.withdrawPin.set('');
    this.withdrawAmountConfirm.set(null);
    this.withdrawStep.set('form');
  }

  confirmWithdraw(): void {
    const amount = this.withdrawAmountConfirm();
    if (
      !amount ||
      !this.canConfirmWithdraw() ||
      this.isImpersonating() ||
      !this.canWithdrawToBank() ||
      this.cashoutHoldActive() ||
      this.voucherGateBlocked()
    ) {
      return;
    }

    const bank = this.bank();
    if (!bank) {
      this.modalService.open(
        'warning',
        'Bank details required',
        'Add bank details in Profile before cashing out.',
        '/profile',
        'Open profile',
      );
      this.backFromWithdrawPin();
      return;
    }

    this.busy.set(true);
    this.legacyClub
      .withdrawCashout({
        amount,
        currency: this.legacyClub.me()?.currency ?? 'NGN',
        pin: this.withdrawPin(),
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          this.withdrawAmount = null;
          this.backFromWithdrawPin();
          this.reload();
          const net =
            res.netAmount != null
              ? this.money(res.netAmount)
              : this.money(computeCashoutCharge(amount, this.feeRate()).netAmount);
          this.modalService.open(
            'success',
            'Cash out submitted',
            `Wallet debit ${this.money(amount)} submitted. Expected bank payout ${net} to ${bank.bankName}.`,
          );
        },
        error: (err) => {
          this.busy.set(false);
          this.withdrawPin.set('');
          this.modalService.open(
            'error',
            'Cash out failed',
            legacyErrorMessage(err),
          );
          if ((err as { code?: string })?.code === LEGACY_ERROR_CODES.LEGACY_CASHOUT_LOCKED) {
            return;
          }
        },
      });
  }

  beginTransfer(): void {
    this.transferAmountError.set('');
    if (this.isImpersonating() || !this.canMoveFunds() || !this.hasPin()) return;

    if (this.cashoutHoldActive() && this.transferTarget !== 'REGISTRATION') {
      this.transferAmountError.set(
        'During the hold you can only move to your registration wallet.',
      );
      return;
    }

    const amount = this.transferAmount;
    if (!amount || amount <= 0) {
      this.transferAmountError.set('Enter a valid amount.');
      return;
    }
    if (amount > this.balance()) {
      this.transferAmountError.set('Amount exceeds your available Legacy balance.');
      return;
    }

    this.transferAmountConfirm.set(amount);
    this.transferPin.set('');
    this.transferStep.set('pin');
  }

  backFromTransferPin(): void {
    this.transferPin.set('');
    this.transferAmountConfirm.set(null);
    this.transferStep.set('form');
  }

  confirmTransfer(): void {
    const amount = this.transferAmountConfirm();
    if (!amount || !this.canConfirmTransfer() || this.isImpersonating() || !this.canMoveFunds()) {
      return;
    }
    if (this.cashoutHoldActive() && this.transferTarget !== 'REGISTRATION') {
      return;
    }

    const rate = this.transferFeeRate();
    if (rate == null) {
      this.cashoutPolicyService.getPolicy().subscribe((policy) => {
        this.cashoutPolicy.set(policy);
        this.openTransferChargeConfirm(amount, policy.feeRate);
      });
      return;
    }
    this.openTransferChargeConfirm(amount, rate);
  }

  private openTransferChargeConfirm(amount: number, feeRate: number): void {
    confirmTransferCharge(this.confirmationService, {
      amount,
      feeRate,
      currency: this.legacyCashoutCurrency(),
      accept: () => this.executeTransfer(amount),
    });
  }

  private executeTransfer(amount: number): void {
    this.busy.set(true);
    this.legacyClub
      .transferCashout({
        toWalletType: this.transferTarget,
        amount,
        currency: this.legacyClub.me()?.currency ?? 'NGN',
        pin: this.transferPin(),
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          this.transferAmount = null;
          this.transferAmountValue.set(null);
          this.backFromTransferPin();
          this.reload();
          this.walletService.fetchWallets().subscribe();
          this.legacyClub.getVoucher().subscribe({ error: () => undefined });
          const credited = creditedTransferAmount(res, amount);
          this.modalService.open(
            'success',
            'Transfer complete',
            `${this.money(credited)} was credited to ${this.transferTargetLabel()}.`,
          );
        },
        error: (err) => {
          this.busy.set(false);
          this.transferPin.set('');
          this.modalService.open(
            'error',
            'Transfer failed',
            legacyErrorMessage(err),
          );
        },
      });
  }

  reload(): void {
    this.legacyClub.getCashout().subscribe({
      next: (res) => {
        this.balance.set(res.balance);
        this.successlineCount.set(res.directSuccesslineCount);
        const status = (res.walletStatus ?? 'ACTIVE').toUpperCase();
        this.walletStatus.set(status === 'LOCKED' ? 'LOCKED' : 'ACTIVE');
        this.walletUnlocked.set(status !== 'LOCKED');
        this.cashoutUnlocksAt.set(res.cashoutUnlocksAt ?? this.legacyClub.me()?.cashoutUnlocksAt ?? null);
        this.legacyClub.applyCashoutHoldFromResponse(res);
        if (this.cashoutHoldActive()) {
          this.transferTarget = 'REGISTRATION';
        }
        this.items.set(res.items);
      },
    });
  }

  private loadBank(): void {
    const user = this.userService.currentUser();
    if (user?.bankName && user?.accountNumber && user?.accountName) {
      this.bank.set({
        bankName: user.bankName,
        accountNumber: user.accountNumber,
        accountName: user.accountName,
      });
    }
    this.onboarding.getBankDetails().subscribe({
      next: (data: Record<string, unknown>) => {
        const bankName = String(data['bankName'] ?? data['bank_name'] ?? '');
        const accountNumber = String(data['accountNumber'] ?? data['account_number'] ?? '');
        const accountName = String(data['accountName'] ?? data['account_name'] ?? '');
        if (bankName && accountNumber && accountName) {
          this.bank.set({ bankName, accountNumber, accountName });
        }
      },
      error: () => undefined,
    });
  }
}

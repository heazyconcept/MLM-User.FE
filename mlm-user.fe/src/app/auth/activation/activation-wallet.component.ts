import {
  Component,
  inject,
  ChangeDetectionStrategy,
  signal,
  ChangeDetectorRef,
  OnInit,
  computed
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { startWith } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { RegistrationService, type RegistrationWallet } from '../../services/registration.service';
import { WalletService } from '../../services/wallet.service';
import { UserService } from '../../services/user.service';
import { CashoutPolicyService } from '../../services/cashout-policy.service';
import type { CashoutPolicy } from '../../core/models/cashout-policy.model';
import { CashoutChargePreviewComponent } from '../../components/cashout-charge-preview/cashout-charge-preview.component';
import { confirmTransferCharge } from '../../core/utils/cashout-confirm.util';
import { creditedTransferAmount } from '../../core/utils/transfer-charge.util';
import { formatCashoutMoney } from '../../core/utils/cashout-charge.util';
import { getRequiredAmount } from '../../core/constants/registration.constants';

@Component({
  selector: 'app-activation-wallet',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    ReactiveFormsModule,
    ButtonModule,
    InputNumberModule,
    SelectModule,
    MessageModule,
    ConfirmDialogModule,
    CashoutChargePreviewComponent,
  ],
  templateUrl: './activation-wallet.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ActivationWalletComponent implements OnInit {
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private fb = inject(FormBuilder);
  private registrationService = inject(RegistrationService);
  private walletService = inject(WalletService);
  private userService = inject(UserService);
  private cashoutPolicyService = inject(CashoutPolicyService);
  private confirmationService = inject(ConfirmationService);

  registrationWallet = signal<RegistrationWallet | null>(null);
  loading = signal(true);
  errorMessage = signal<string | null>(null);
  transferring = signal(false);
  activating = signal(false);
  successMessage = signal<string | null>(null);
  cashoutPolicy = signal<CashoutPolicy | null>(null);
  feeRate = computed(() => this.cashoutPolicy()?.feeRate ?? null);

  currencyOptions = [
    { label: 'NGN', value: 'NGN' },
    { label: 'USD', value: 'USD' }
  ];

  userCurrency = computed(() => this.userService.currentUser()?.currency ?? 'NGN');
  userPackage = computed(() => this.userService.currentUser()?.package ?? 'NICKEL');
  requiredAmount = computed(() =>
    getRequiredAmount(this.userPackage(), this.userCurrency())
  );
  cashBalance = computed(() => {
    const wallet = this.walletService.getWallet(this.userCurrency())();
    return wallet?.cashBalance ?? 0;
  });

  transferForm = this.fb.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    currency: ['NGN' as 'NGN' | 'USD', Validators.required]
  });

  amountValue = toSignal(
    this.transferForm.get('amount')!.valueChanges.pipe(
      startWith(this.transferForm.get('amount')!.value),
    ),
    { initialValue: this.transferForm.get('amount')!.value as number | null },
  );
  transferCurrency = toSignal(
    this.transferForm.get('currency')!.valueChanges.pipe(
      startWith(this.transferForm.get('currency')!.value),
    ),
    { initialValue: (this.transferForm.get('currency')!.value ?? 'NGN') as 'NGN' | 'USD' },
  );
  showChargePreview = computed(
    () => this.feeRate() != null && (this.amountValue() ?? 0) > 0,
  );

  canActivate = computed(() => {
    const wallet = this.registrationWallet();
    if (!wallet) return false;
    const required = this.requiredAmount();
    return wallet.balance >= required;
  });

  ngOnInit(): void {
    this.loadData();
    this.cashoutPolicyService.getPolicy().subscribe((policy) => this.cashoutPolicy.set(policy));
  }

  private loadData(): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.cdr.markForCheck();

    this.registrationService.getRegistrationWallet().subscribe({
      next: (wallet) => {
        this.registrationWallet.set(wallet);
        this.loading.set(false);
        this.cdr.markForCheck();
      },
      error: () => {
        this.registrationWallet.set(null);
        this.loading.set(false);
        this.cdr.markForCheck();
      }
    });

    // Skip fetchWallets when unactivated — GET /wallets returns 403 for unactivated users.
    // CASH balance will show 0; user can add funds or pay online.
    if (this.userService.isPaid()) {
      this.walletService.fetchWallets().subscribe({
        next: () => this.cdr.markForCheck(),
        error: () => {}
      });
    }
  }

  onTransfer(): void {
    if (!this.transferForm.valid) return;
    const { amount, currency } = this.transferForm.value;
    if (amount == null || amount <= 0 || !currency) return;

    const rate = this.feeRate();
    if (rate == null) {
      this.cashoutPolicyService.getPolicy().subscribe((policy) => {
        this.cashoutPolicy.set(policy);
        this.openChargeConfirm(amount, currency, policy.feeRate);
      });
      return;
    }
    this.openChargeConfirm(amount, currency, rate);
  }

  private openChargeConfirm(amount: number, currency: 'NGN' | 'USD', feeRate: number): void {
    confirmTransferCharge(this.confirmationService, {
      amount,
      feeRate,
      currency,
      accept: () => this.executeTransfer(amount, currency),
    });
  }

  private executeTransfer(amount: number, currency: 'NGN' | 'USD'): void {
    this.transferring.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.cdr.markForCheck();

    this.registrationService.transferToRegistration(amount, currency).subscribe({
      next: (res) => {
        this.transferring.set(false);
        this.transferForm.patchValue({ amount: 0 });
        const credited = creditedTransferAmount(res, amount);
        this.successMessage.set(
          `${formatCashoutMoney(credited, currency)} was credited to your Registration wallet.`,
        );
        this.loadData();
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.transferring.set(false);
        const msg = err?.error?.message ?? (Array.isArray(err?.error?.message) ? err.error.message?.[0] : null)
          ?? 'Transfer failed. Please try again.';
        this.errorMessage.set(msg);
        this.cdr.markForCheck();
      }
    });
  }

  onActivate(): void {
    if (!this.canActivate()) return;

    this.activating.set(true);
    this.errorMessage.set(null);
    this.cdr.markForCheck();

    this.registrationService.activate().subscribe({
      next: () => {
        this.activating.set(false);
        this.userService.fetchProfile().subscribe({
          next: () => {
            this.router.navigate(['/dashboard']);
          },
          error: () => this.router.navigate(['/dashboard']),
          complete: () => this.cdr.markForCheck()
        });
      },
      error: (err) => {
        this.activating.set(false);
        const msg = err?.error?.message ?? (Array.isArray(err?.error?.message) ? err.error.message?.[0] : null)
          ?? (typeof err?.error === 'string' ? err.error : null);
        const msgStr = typeof msg === 'string' ? msg : 'Activation failed. Please try again.';
        if (msgStr.toLowerCase().includes('already activated')) {
          this.userService.fetchProfile().subscribe(() => {
            this.router.navigate(['/dashboard']);
          });
          return;
        }
        this.errorMessage.set(msgStr);
        this.cdr.markForCheck();
      }
    });
  }

  formatAmount(amount: number, currency: 'NGN' | 'USD'): string {
    const sym = currency === 'NGN' ? '₦' : '$';
    return `${sym}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

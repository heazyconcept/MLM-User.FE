import {
  Component,
  ChangeDetectionStrategy,
  inject,
  OnInit,
  signal,
  computed,
  effect,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import { startWith } from 'rxjs';
import { RouterModule } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { CardModule } from 'primeng/card';
import { InputNumberModule } from 'primeng/inputnumber';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import { InputTextModule } from 'primeng/inputtext';
import {
  WalletService,
  type FundTransferRequest,
  type WalletType,
} from '../../../services/wallet.service';
import { UserService } from '../../../services/user.service';
import { AuthService } from '../../../services/auth.service';
import {
  FUND_TRANSFER_SOURCE_OPTIONS,
  getFundTransferTargetOptions,
  WALLET_TYPE_LABELS,
  type FundTransferSourceWallet,
} from '../../../core/constants/fund-transfer.constants';
import { CashoutPolicyService } from '../../../services/cashout-policy.service';
import type { CashoutPolicy } from '../../../core/models/cashout-policy.model';
import { CashoutChargePreviewComponent } from '../../../components/cashout-charge-preview/cashout-charge-preview.component';
import { confirmTransferCharge } from '../../../core/utils/cashout-confirm.util';
import { isChargedTransferSource } from '../../../core/utils/transfer-charge.util';

@Component({
  selector: 'app-fund-transfer',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    CardModule,
    InputNumberModule,
    ButtonModule,
    SelectModule,
    MessageModule,
    InputTextModule,
    ConfirmDialogModule,
    CashoutChargePreviewComponent,
  ],
  templateUrl: './fund-transfer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FundTransferComponent implements OnInit {
  private fb = inject(FormBuilder);
  private walletService = inject(WalletService);
  private userService = inject(UserService);
  private authService = inject(AuthService);
  private cashoutPolicyService = inject(CashoutPolicyService);
  private confirmationService = inject(ConfirmationService);

  isLoading = signal(true);
  isSubmitting = signal(false);
  pinError = signal<string | null>(null);
  recipientError = signal<string | null>(null);

  impersonation = this.authService.impersonation;
  isImpersonating = computed(() => !!this.impersonation());
  hasPin = computed(() => this.userService.currentUser()?.hasTransactionPin ?? false);
  currentUsername = computed(() => this.userService.currentUser()?.username ?? '');

  transferCurrency = signal<'NGN' | 'USD'>('NGN');
  currency = computed(() => this.transferCurrency());
  currencySymbol = computed(() => (this.transferCurrency() === 'NGN' ? '₦' : '$'));

  sourceOptions = FUND_TRANSFER_SOURCE_OPTIONS;

  transferForm = this.fb.group({
    recipientUsername: [
      '',
      [Validators.required, Validators.pattern(/\S+/), (c: AbstractControl) => this.selfTransferValidator(c)],
    ],
    fromWalletType: ['CASH' as FundTransferSourceWallet, Validators.required],
    toWalletType: ['REGISTRATION' as WalletType, Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(1)]],
    pin: ['', [Validators.required, Validators.pattern(/^\d{4}$/)]],
  });

  private fromWalletTypeValue = signal<FundTransferSourceWallet>('CASH');
  private toWalletTypeValue = signal<WalletType>('REGISTRATION');

  activeWallet = computed(() =>
    this.walletService.allWallets().find((w) => w.currency === this.transferCurrency()),
  );

  sourceBalance = computed(() => {
    const wallet = this.activeWallet();
    const source = this.fromWalletTypeValue();
    if (!wallet) return 0;
    return source === 'REGISTRATION' ? wallet.registrationBalance : wallet.cashBalance;
  });

  isCashLocked = computed(
    () =>
      this.fromWalletTypeValue() === 'CASH' &&
      this.walletService.isCashWalletLocked(this.transferCurrency()),
  );

  targetOptions = computed(() => getFundTransferTargetOptions(this.fromWalletTypeValue()));

  selectedSourceLabel = computed(() => {
    const val = this.fromWalletTypeValue();
    return FUND_TRANSFER_SOURCE_OPTIONS.find((o) => o.value === val)?.label ?? '';
  });

  selectedTargetLabel = computed(() => {
    const val = this.toWalletTypeValue();
    return WALLET_TYPE_LABELS[val] ?? '';
  });

  isFormDisabled = computed(
    () => this.isImpersonating() || this.isCashLocked() || this.isSubmitting(),
  );

  cashoutPolicy = signal<CashoutPolicy | null>(null);
  feeRate = computed(() => this.cashoutPolicy()?.feeRate ?? null);
  isCharged = computed(() => isChargedTransferSource(this.fromWalletTypeValue()));
  amountValue = toSignal(
    this.transferForm.get('amount')!.valueChanges.pipe(
      startWith(this.transferForm.get('amount')!.value),
    ),
    { initialValue: this.transferForm.get('amount')!.value as number | null },
  );
  showChargePreview = computed(
    () => this.isCharged() && this.feeRate() != null && (this.amountValue() ?? 0) > 0,
  );

  constructor() {
    this.transferForm
      .get('fromWalletType')!
      .valueChanges.pipe(takeUntilDestroyed())
      .subscribe((val) => {
        if (val) this.fromWalletTypeValue.set(val as FundTransferSourceWallet);
      });

    this.transferForm
      .get('toWalletType')!
      .valueChanges.pipe(takeUntilDestroyed())
      .subscribe((val) => {
        if (val) this.toWalletTypeValue.set(val as WalletType);
      });

    this.transferForm
      .get('recipientUsername')!
      .valueChanges.pipe(takeUntilDestroyed())
      .subscribe(() => {
        // Clear API-only recipient errors as soon as the user edits the field.
        this.recipientError.set(null);
      });

    effect(() => {
      const source = this.fromWalletTypeValue();
      const target = this.toWalletTypeValue();
      const validTargets = getFundTransferTargetOptions(source);
      if (!validTargets.some((t) => t.value === target)) {
        const next = validTargets[0]?.value ?? 'REGISTRATION';
        this.transferForm.patchValue({ toWalletType: next });
        this.toWalletTypeValue.set(next);
      }
    });

    effect(() => {
      const max = this.sourceBalance();
      const amountCtrl = this.transferForm.get('amount');
      if (amountCtrl) {
        amountCtrl.clearValidators();
        amountCtrl.setValidators([Validators.required, Validators.min(1), Validators.max(max)]);
        amountCtrl.updateValueAndValidity({ emitEvent: false });
      }
    });
  }

  ngOnInit(): void {
    const userCurrency = this.userService.displayCurrency();
    this.transferCurrency.set(userCurrency);

    this.walletService.fetchWallets().subscribe({
      next: () => this.isLoading.set(false),
      error: () => this.isLoading.set(false),
    });
    this.cashoutPolicyService.getPolicy().subscribe((policy) => this.cashoutPolicy.set(policy));
  }

  private selfTransferValidator(control: AbstractControl): ValidationErrors | null {
    const selfUsername = this.currentUsername().trim().toLowerCase();
    const recipient = String(control.value ?? '')
      .trim()
      .toLowerCase();
    if (selfUsername && recipient && recipient === selfUsername) {
      return { selfTransfer: true };
    }
    return null;
  }

  onSubmit(): void {
    if (!this.hasPin()) return;
    if (this.transferForm.invalid || this.isFormDisabled()) {
      this.transferForm.markAllAsTouched();
      return;
    }

    this.pinError.set(null);
    this.recipientError.set(null);

    const recipientUsername = (this.transferForm.value.recipientUsername ?? '').trim();
    const fromWalletType = this.transferForm.value.fromWalletType;
    const toWalletType = this.transferForm.value.toWalletType;
    const amount = this.transferForm.value.amount;
    const pin = this.transferForm.value.pin ?? '';

    if (!recipientUsername || !fromWalletType || !toWalletType || !amount || amount <= 0) {
      return;
    }

    const request: FundTransferRequest = {
      recipientUsername,
      fromWalletType,
      toWalletType,
      amount,
      currency: this.transferCurrency(),
      pin,
    };

    if (this.isCharged()) {
      const rate = this.feeRate();
      if (rate == null) {
        this.cashoutPolicyService.getPolicy().subscribe((policy) => {
          this.cashoutPolicy.set(policy);
          this.openChargeConfirm(request, policy.feeRate);
        });
        return;
      }
      this.openChargeConfirm(request, rate);
      return;
    }

    this.executeTransfer(request);
  }

  private openChargeConfirm(request: FundTransferRequest, feeRate: number): void {
    confirmTransferCharge(this.confirmationService, {
      amount: request.amount,
      feeRate,
      currency: request.currency,
      accept: () => this.executeTransfer(request),
    });
  }

  private executeTransfer(request: FundTransferRequest): void {
    this.isSubmitting.set(true);
    this.walletService.fundTransfer(request).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.transferForm.patchValue({
          recipientUsername: '',
          amount: null,
          pin: '',
        });
      },
      error: (err: { friendlyMessage?: string; isIncorrectPin?: boolean }) => {
        this.isSubmitting.set(false);
        if (err?.isIncorrectPin) {
          this.pinError.set(err.friendlyMessage ?? 'Incorrect transaction PIN.');
          this.transferForm.get('pin')?.setErrors({ incorrectPin: true });
          return;
        }
        if (err?.friendlyMessage?.toLowerCase().includes('recipient user not found')) {
          this.recipientError.set('Recipient user not found. Check the username and try again.');
        }
      },
    });
  }
}

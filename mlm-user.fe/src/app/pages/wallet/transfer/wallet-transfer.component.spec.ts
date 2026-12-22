import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmationService } from 'primeng/api';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { CashoutPolicyService } from '../../../services/cashout-policy.service';
import { UserService } from '../../../services/user.service';
import { WalletService } from '../../../services/wallet.service';
import { WalletTransferComponent } from './wallet-transfer.component';

describe('WalletTransferComponent cashout charge', () => {
  function create() {
    const transferBetweenWallets = vi.fn().mockReturnValue(of({ transferId: 'tr-1' }));

    TestBed.configureTestingModule({
      imports: [WalletTransferComponent],
      providers: [
        ConfirmationService,
        { provide: DynamicDialogConfig, useValue: { data: { fromWalletType: 'CASH', currency: 'NGN' } } },
        { provide: DynamicDialogRef, useValue: { close: vi.fn() } },
        {
          provide: UserService,
          useValue: { displayCurrency: signal('NGN') },
        },
        {
          provide: WalletService,
          useValue: {
            allWallets: signal([
              {
                id: '1',
                currency: 'NGN',
                balance: 20000,
                cashBalance: 20000,
                voucherBalance: 0,
                autoshipBalance: 0,
                registrationBalance: 8000,
              },
            ]),
            transferBetweenWallets,
          },
        },
        {
          provide: CashoutPolicyService,
          useValue: {
            getPolicy: vi.fn().mockReturnValue(
              of({
                feeRate: 0.05,
                voucherLimitNgn: 10000,
                voucherBalanceNgn: 20000,
                canCashout: false,
                blockReason: 'Voucher too high',
                payoutNotice: 'Notice',
              }),
            ),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(WalletTransferComponent);
    const confirm = vi.spyOn(TestBed.inject(ConfirmationService), 'confirm');
    fixture.detectChanges();
    return { fixture, transferBetweenWallets, confirm };
  }

  it('shows the 5% preview for a Cash source and hides it for Registration', () => {
    const { fixture } = create();
    const component = fixture.componentInstance;

    component.transferForm.patchValue({ fromWalletType: 'CASH', amount: 20000 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('You are transferring');
    expect(fixture.nativeElement.textContent).toContain('Admin charge (5%)');
    expect(fixture.nativeElement.textContent).toContain('Amount the destination receives');

    component.transferForm.patchValue({ fromWalletType: 'REGISTRATION', amount: 2000 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).toBeNull();
  });

  it('opens confirm before submit and posts the typed Cash amount', () => {
    const { fixture, transferBetweenWallets, confirm } = create();
    const component = fixture.componentInstance;

    component.transferForm.patchValue({
      fromWalletType: 'CASH',
      toWalletType: 'VOUCHER',
      amount: 20000,
    });
    component.onSubmit();

    expect(transferBetweenWallets).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);
    const options = confirm.mock.calls[0][0] as { message: string; accept: () => void };
    expect(options.message).toContain('You are transferring: ₦20,000.00');
    expect(options.message).toContain('Admin charge (5%): ₦1,000.00');
    expect(options.message).toContain('Amount the destination receives: ₦19,000.00');

    options.accept();
    expect(transferBetweenWallets).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 20000, fromWalletType: 'CASH' }),
    );
  });

  it('does not create a transfer when confirm is cancelled', () => {
    const { fixture, transferBetweenWallets, confirm } = create();
    const component = fixture.componentInstance;

    component.transferForm.patchValue({
      fromWalletType: 'CASH',
      toWalletType: 'VOUCHER',
      amount: 20000,
    });
    component.onSubmit();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(transferBetweenWallets).not.toHaveBeenCalled();
  });

  it('submits a Registration transfer immediately with no charge prompt', () => {
    const { fixture, transferBetweenWallets, confirm } = create();
    const component = fixture.componentInstance;

    component.transferForm.patchValue({
      fromWalletType: 'REGISTRATION',
      toWalletType: 'VOUCHER',
      amount: 2000,
    });
    fixture.detectChanges();
    component.onSubmit();

    expect(confirm).not.toHaveBeenCalled();
    expect(transferBetweenWallets).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 2000, fromWalletType: 'REGISTRATION' }),
    );
  });
});

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../services/auth.service';
import { CashoutPolicyService } from '../../../services/cashout-policy.service';
import { ModalService } from '../../../services/modal.service';
import { UserService } from '../../../services/user.service';
import { WalletService } from '../../../services/wallet.service';
import { FundTransferComponent } from './fund-transfer.component';

describe('FundTransferComponent cashout charge', () => {
  function create() {
    const fundTransfer = vi.fn().mockReturnValue(of({ transferId: 'ft-1' }));

    TestBed.configureTestingModule({
      imports: [FundTransferComponent],
      providers: [
        ConfirmationService,
        provideRouter([]),
        {
          provide: UserService,
          useValue: {
            currentUser: signal({
              username: 'member',
              hasTransactionPin: true,
            }),
            displayCurrency: signal('NGN'),
          },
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
            fetchWallets: vi.fn().mockReturnValue(of([])),
            isCashWalletLocked: vi.fn().mockReturnValue(false),
            fundTransfer,
          },
        },
        { provide: AuthService, useValue: { impersonation: signal(null) } },
        { provide: ModalService, useValue: { open: vi.fn() } },
        {
          provide: CashoutPolicyService,
          useValue: {
            getPolicy: vi.fn().mockReturnValue(
              of({
                feeRate: 0.05,
                voucherLimitNgn: 10000,
                voucherBalanceNgn: 0,
                canCashout: false,
                blockReason: 'blocked',
                payoutNotice: 'Notice',
              }),
            ),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(FundTransferComponent);
    const confirm = vi.spyOn(TestBed.inject(ConfirmationService), 'confirm');
    fixture.detectChanges();
    return { fixture, fundTransfer, confirm };
  }

  function fillForm(
    component: FundTransferComponent,
    fromWalletType: 'CASH' | 'REGISTRATION',
    amount: number,
  ): void {
    component.transferForm.patchValue({
      recipientUsername: 'janedoe',
      fromWalletType,
      toWalletType: 'REGISTRATION',
      amount,
      pin: '1234',
    });
  }

  it('shows charge preview for Cash and hides it for Registration', () => {
    const { fixture } = create();
    const component = fixture.componentInstance;

    fillForm(component, 'CASH', 20000);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).not.toBeNull();

    fillForm(component, 'REGISTRATION', 2000);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="transfer-charge-preview"]')).toBeNull();
  });

  it('confirms a Cash fund transfer and submits the typed amount', () => {
    const { fixture, fundTransfer, confirm } = create();
    const component = fixture.componentInstance;
    fillForm(component, 'CASH', 20000);
    fixture.detectChanges();

    component.onSubmit();
    expect(fundTransfer).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);

    const options = confirm.mock.calls[0][0] as { accept: () => void };
    options.accept();
    expect(fundTransfer).toHaveBeenCalledWith(expect.objectContaining({ amount: 20000, fromWalletType: 'CASH' }));
  });

  it('does not submit when the Cash confirm prompt is cancelled', () => {
    const { fixture, fundTransfer, confirm } = create();
    fillForm(fixture.componentInstance, 'CASH', 20000);
    fixture.detectChanges();

    fixture.componentInstance.onSubmit();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fundTransfer).not.toHaveBeenCalled();
  });

  it('submits a Registration fund transfer without a charge prompt', () => {
    const { fixture, fundTransfer, confirm } = create();
    fillForm(fixture.componentInstance, 'REGISTRATION', 2000);
    fixture.detectChanges();

    fixture.componentInstance.onSubmit();
    expect(confirm).not.toHaveBeenCalled();
    expect(fundTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 2000, fromWalletType: 'REGISTRATION' }),
    );
  });
});
